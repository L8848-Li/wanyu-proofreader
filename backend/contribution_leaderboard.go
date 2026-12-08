package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

const (
	contributionLeaderboardPageSize    = 25
	contributionLeaderboardReviewBatch = 250
	contributionLeaderboardReadLimit   = 60
	contributionLeaderboardReadBudget  = 10 * time.Second
)

type contributionLeaderboardEntry struct {
	Rank                int64  `json:"rank"`
	DisplayName         string `json:"displayName"`
	ProofreadEntryCount int64  `json:"proofreadEntryCount"`
	AdoptedCount        int64  `json:"adoptedCount"`
	IsMe                bool   `json:"isMe"`
}

type contributionLeaderboardRank struct {
	UserID              string `db:"user_id"`
	Rank                int64  `db:"rank"`
	ProofreadEntryCount int64  `db:"proofread_entry_count"`
	AdoptedCount        int64  `db:"adopted_count"`
}

// Use the latest field provenance under the current basis of a completed page.
// When it keeps a value from a matching submission, every matching submission
// gets credit. Older automatic approvals may predate source-verification records.
const contributionLeaderboardSQL = `WITH approved AS MATERIALIZED (
 SELECT p.id, p.project, p.arbitrated_by, p.verification_basis, COALESCE(NULLIF(p.proofread_round,0),1) AS round,
  (SELECT v.id FROM verification_events v
   WHERE v.page=p.id AND v.project=p.project AND v.kind='final_adoption' AND v.assist_publication=''
     AND json_extract(CASE WHEN json_valid(v.context_json) THEN v.context_json END, '$.round')=COALESCE(NULLIF(p.proofread_round,0),1)
     AND json_extract(CASE WHEN json_valid(v.context_json) THEN v.context_json END, '$.basis')=completed.value
   ORDER BY CAST(COALESCE(json_extract(CASE WHEN json_valid(v.payload_json) THEN v.payload_json END, '$.revision'),0) AS INTEGER) DESC,
     v.created, v.id LIMIT 1) AS adoption_id
 FROM json_each({:completed}) completed JOIN pages p ON p.id=completed.key
), attributed_attempts AS MATERIALIZED (
 SELECT DISTINCT a.id, a.page, a.outcome FROM approved p
 JOIN verification_events v ON v.id=p.adoption_id
 JOIN json_each(CASE WHEN json_valid(v.payload_json) THEN v.payload_json END, '$.by_field') field
 JOIN proofreading_attempts a ON a.id=field.value AND a.page=p.id AND a.project=p.project AND a.round=p.round AND a.kind='proofread'
 WHERE field.type='text' AND json_type(CASE WHEN json_valid(v.payload_json) THEN v.payload_json END, '$.by_field')='object'
), adopted AS (
 SELECT id FROM attributed_attempts
 UNION
 SELECT a.id FROM approved p
 JOIN proofreading_attempts a ON a.page=p.id AND a.project=p.project AND a.round=p.round AND a.kind='proofread'
 WHERE a.outcome='matched' AND (
   (p.adoption_id IS NULL AND p.arbitrated_by='' AND p.verification_basis='' AND NOT EXISTS (
     SELECT 1 FROM verification_events v
     WHERE v.page=p.id AND v.project=p.project AND v.kind='final_adoption' AND v.assist_publication=''
       AND json_extract(CASE WHEN json_valid(v.context_json) THEN v.context_json END, '$.round')=p.round
   ))
   OR EXISTS (SELECT 1 FROM attributed_attempts source WHERE source.page=p.id AND source.outcome='matched')
 )
), totals AS (
 SELECT a.proofreader, COUNT(DISTINCT a.page) AS proofread_entry_count,
  COUNT(DISTINCT CASE WHEN adopted.id IS NOT NULL THEN a.page END) AS adopted_count
 FROM proofreading_attempts a
 JOIN pages p ON p.id=a.page AND p.project=a.project
 JOIN projects j ON j.id=a.project AND j.purpose IS NOT 'practice'
 LEFT JOIN adopted ON adopted.id=a.id
 WHERE a.kind='proofread'
 GROUP BY a.proofreader
)
SELECT RANK() OVER (ORDER BY totals.proofread_entry_count DESC, totals.adopted_count DESC) AS rank,
 u.id AS user_id, totals.proofread_entry_count, totals.adopted_count
FROM totals JOIN users u ON u.id=totals.proofreader
ORDER BY rank, u.id`

func contributionLeaderboardBases(app recordReader, hooksDir string) (map[string]string, error) {
	completed := make(map[string]string)
	var projects []string
	err := app.DB().NewQuery("SELECT id FROM projects WHERE purpose IS NOT 'practice'").Column(&projects)
	if err != nil || len(projects) == 0 {
		return completed, err
	}
	review, err := newSourceReviewEvaluator[map[string]string](app, hooksDir, "completedSourceBases")
	if err != nil {
		return nil, err
	}
	for _, project := range projects {
		after := ""
		for {
			var pages []*core.Record
			err := app.RecordQuery("pages").Select(
				"id", "project", "project_file", "page_number", "pdf_page", "ocr_row_json", "ocr_text",
				"row_headers_json", "proofread_round", "verification_source_revision", "verification_basis",
				"verification_hold", "verification_needs_recheck", "status", "source_empty",
			).AndWhere(dbx.NewExp(`
project={:project} AND id>{:after} AND status='approved' AND source_empty IS NOT 1
AND verification_hold IS NOT 1 AND verification_needs_recheck IS NOT 1
AND EXISTS (SELECT 1 FROM proofreading_attempts a
 WHERE a.page=pages.id AND a.project=pages.project AND a.kind='proofread'
 AND a.round=COALESCE(NULLIF(pages.proofread_round,0),1))`, dbx.Params{"project": project, "after": after})).
				OrderBy("id").Limit(contributionLeaderboardReviewBatch).All(&pages)
			if err != nil {
				return nil, err
			}
			if len(pages) == 0 {
				break
			}
			bases, err := review(pages)
			if err != nil {
				return nil, err
			}
			maps.Copy(completed, bases)
			if len(pages) < contributionLeaderboardReviewBatch {
				break
			}
			after = pages[len(pages)-1].Id
		}
	}
	return completed, nil
}

func registerContributionLeaderboard(app core.App, hooksDir string) {
	ranking := &contributionRankingCache{hooksDir: hooksDir, gate: make(chan struct{}, 1)}
	limiter := newAccountRateLimiter()
	app.OnTerminate().BindFunc(func(e *core.TerminateEvent) error {
		ranking.gate <- struct{}{}
		ranking.reset()
		<-ranking.gate
		return e.Next()
	})
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		routes := e.Router.Group("/api/fangji/contribution-leaderboard")
		routes.BindFunc(func(c *core.RequestEvent) error {
			c.Response.Header().Set("Cache-Control", "private, no-store")
			return c.Next()
		}).Bind(apis.RequireAuth("users")).BindFunc(func(c *core.RequestEvent) error {
			if c.Auth.GetBool("must_change_password") {
				return apis.NewForbiddenError("请先修改初始密码。", nil)
			}
			return c.Next()
		})
		routes.GET("", func(c *core.RequestEvent) error {
			if !limiter.allow(c.Auth.Id, contributionLeaderboardReadLimit, time.Minute) {
				c.Response.Header().Set("Retry-After", "60")
				return apis.NewApiError(http.StatusTooManyRequests, "排行榜读取过于频繁，请稍后重试。", nil)
			}
			return getContributionLeaderboard(c, ranking)
		})
		routes.GET("/visibility", getContributionVisibility)
		routes.PATCH("/visibility", updateContributionVisibility).Bind(apis.BodyLimit(1024))
		return e.Next()
	})
}

func getContributionLeaderboard(c *core.RequestEvent, ranking *contributionRankingCache) error {
	page := pageArgument(c.Request.URL.Query().Get("page"), 1, 1000000)
	ctx, cancel := context.WithTimeout(c.Request.Context(), contributionLeaderboardReadBudget)
	defer cancel()
	ranks, err := ranking.page(ctx, c.App, c.Auth, page)
	if err == nil {
		var entries []contributionLeaderboardEntry
		var hasNext bool
		entries, hasNext, err = contributionLeaderboardPage(ctx, c.App, c.Auth, ranks)
		if err == nil {
			return c.JSON(http.StatusOK, map[string]any{"page": page, "hasNext": hasNext, "items": entries})
		}
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		c.Response.Header().Set("Retry-After", "2")
		return apis.NewApiError(http.StatusServiceUnavailable, "排行榜暂时繁忙，请稍后重试。", nil)
	}
	return err
}

func contributionLeaderboardPage(ctx context.Context, app core.App, auth *core.Record, ranks []contributionLeaderboardRank) ([]contributionLeaderboardEntry, bool, error) {
	hasNext := len(ranks) > contributionLeaderboardPageSize
	if hasNext {
		ranks = ranks[:contributionLeaderboardPageSize]
	}
	entries := make([]contributionLeaderboardEntry, 0, len(ranks))
	ids := make([]string, 0, len(ranks))
	for _, rank := range ranks {
		ids = append(ids, rank.UserID)
	}
	err := withRecordReadSnapshot(ctx, app, func(reader recordReader) error {
		viewer, err := accountGeneration(reader, auth)
		if err != nil || len(ids) == 0 {
			return err
		}
		var names []struct {
			ID   string `db:"id"`
			Name string `db:"name"`
		}
		query := reader.DB().Select("users.id", "TRIM(users.name) AS name").From("users").
			InnerJoin("contribution_preferences pref", dbx.NewExp("pref.user=users.id AND pref.visibility='public'")).
			Where(dbx.In("users.id", toAnyStrings(ids)...))
		if err := query.WithContext(ctx).All(&names); err != nil {
			return err
		}
		publicNames := make(map[string]string, len(names))
		for _, name := range names {
			publicNames[name.ID] = name.Name
		}
		for _, rank := range ranks {
			entries = append(entries, contributionLeaderboardEntry{
				Rank: rank.Rank, ProofreadEntryCount: rank.ProofreadEntryCount, AdoptedCount: rank.AdoptedCount,
				DisplayName: publicNames[rank.UserID], IsMe: rank.UserID == viewer.Id,
			})
		}
		return nil
	})
	return entries, hasNext, err
}

func queryContributionRanks(ctx context.Context, app recordReader, hooksDir string) ([]contributionLeaderboardRank, error) {
	bases, err := contributionLeaderboardBases(app, hooksDir)
	if err != nil {
		return nil, err
	}
	completed, err := json.Marshal(bases)
	if err != nil {
		return nil, err
	}
	ranks := []contributionLeaderboardRank{}
	err = app.DB().NewQuery(contributionLeaderboardSQL).WithContext(ctx).Bind(dbx.Params{"completed": string(completed)}).All(&ranks)
	return ranks, err
}

func getContributionVisibility(c *core.RequestEvent) error {
	visibility := "anonymous"
	err := withRecordReadSnapshot(c.Request.Context(), c.App, func(reader recordReader) error {
		user, err := accountGeneration(reader, c.Auth)
		if err != nil {
			return err
		}
		record, err := reader.FindFirstRecordByFilter("contribution_preferences", "user={:user}", dbx.Params{"user": user.Id})
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err == nil && record.GetString("visibility") == "public" {
			visibility = "public"
		}
		return err
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, map[string]string{"visibility": visibility})
}

func updateContributionVisibility(c *core.RequestEvent) error {
	info, err := c.RequestInfo()
	if err != nil {
		return err
	}
	visibility, _ := info.Body["visibility"].(string)
	if len(info.Body) != 1 || (visibility != "anonymous" && visibility != "public") {
		return apis.NewBadRequestError("请选择匿名显示或公开昵称。", nil)
	}
	err = c.App.RunInTransaction(func(tx core.App) error {
		user, err := accountGeneration(tx, c.Auth)
		if err != nil {
			return err
		}
		preference, err := tx.FindFirstRecordByData("contribution_preferences", "user", user.Id)
		if errors.Is(err, sql.ErrNoRows) {
			if visibility == "anonymous" {
				return nil
			}
			collection, err := tx.FindCachedCollectionByNameOrId("contribution_preferences")
			if err != nil {
				return err
			}
			preference = core.NewRecord(collection)
			preference.Set("user", user.Id)
		} else if err != nil {
			return err
		}
		if preference.GetString("visibility") == visibility {
			return nil
		}
		preference.Set("visibility", visibility)
		return tx.Save(preference)
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, map[string]string{"visibility": visibility})
}
