package main

import (
	"database/sql"
	"errors"
	"net/http"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

const contributionLeaderboardPageSize = 25

type contributionLeaderboardEntry struct {
	Rank                int64  `db:"rank" json:"rank"`
	DisplayName         string `db:"display_name" json:"displayName"`
	ProofreadEntryCount int64  `db:"proofread_entry_count" json:"proofreadEntryCount"`
	AdoptedCount        int64  `db:"adopted_count" json:"adoptedCount"`
	IsMe                bool   `db:"is_me" json:"isMe"`
}

// Use the latest recorded field provenance of the approved round. When it
// keeps a value from a matching submission, every matching submission gets
// credit. Older automatic approvals may predate final_adoption events.
const contributionLeaderboardSQL = `WITH approved AS MATERIALIZED (
 SELECT p.id, p.project, p.arbitrated_by, COALESCE(NULLIF(p.proofread_round,0),1) AS round,
  (SELECT v.id FROM verification_events v
   WHERE v.page=p.id AND v.project=p.project AND v.kind='final_adoption' AND v.assist_publication=''
     AND json_extract(CASE WHEN json_valid(v.context_json) THEN v.context_json END, '$.round')=COALESCE(NULLIF(p.proofread_round,0),1)
   ORDER BY v.created DESC,
     CAST(json_extract(CASE WHEN json_valid(v.payload_json) THEN v.payload_json END, '$.revision') AS INTEGER) DESC,
     v.id DESC LIMIT 1) AS adoption_id
 FROM pages p JOIN projects j ON j.id=p.project
 WHERE p.status='approved' AND p.source_empty IS NOT 1 AND j.purpose IS NOT 'practice'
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
   (p.adoption_id IS NULL AND p.arbitrated_by='')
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
 CASE WHEN pref.visibility='public' THEN TRIM(u.name) ELSE '' END AS display_name,
 totals.proofread_entry_count, totals.adopted_count, u.id={:viewer} AS is_me
FROM totals JOIN users u ON u.id=totals.proofreader
LEFT JOIN contribution_preferences pref ON pref.user=u.id
ORDER BY rank, u.id
LIMIT {:limit} OFFSET {:offset}`

func registerContributionLeaderboard(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		routes := e.Router.Group("/api/fangji/contribution-leaderboard")
		routes.Bind(apis.RequireAuth("users")).BindFunc(func(c *core.RequestEvent) error {
			c.Response.Header().Set("Cache-Control", "private, no-store")
			if c.Auth.GetBool("must_change_password") {
				return apis.NewForbiddenError("请先修改初始密码。", nil)
			}
			return c.Next()
		})
		routes.GET("", getContributionLeaderboard)
		routes.GET("/visibility", getContributionVisibility)
		routes.PATCH("/visibility", updateContributionVisibility).Bind(apis.BodyLimit(1024))
		return e.Next()
	})
}

func getContributionLeaderboard(c *core.RequestEvent) error {
	page := pageArgument(c.Request.URL.Query().Get("page"), 1, 1000000)
	entries := []contributionLeaderboardEntry{}
	err := c.App.ConcurrentDB().NewQuery(contributionLeaderboardSQL).WithContext(c.Request.Context()).Bind(dbx.Params{
		"viewer": c.Auth.Id,
		"limit":  contributionLeaderboardPageSize + 1,
		"offset": (page - 1) * contributionLeaderboardPageSize,
	}).All(&entries)
	if err != nil {
		return err
	}
	hasNext := len(entries) > contributionLeaderboardPageSize
	if hasNext {
		entries = entries[:contributionLeaderboardPageSize]
	}
	return c.JSON(http.StatusOK, map[string]any{"page": page, "hasNext": hasNext, "items": entries})
}

func getContributionVisibility(c *core.RequestEvent) error {
	visibility := "anonymous"
	record, err := c.App.FindFirstRecordByData("contribution_preferences", "user", c.Auth.Id)
	if err == nil {
		visibility = record.GetString("visibility")
	} else if !errors.Is(err, sql.ErrNoRows) {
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
			collection, err := tx.FindCachedCollectionByNameOrId("contribution_preferences")
			if err != nil {
				return err
			}
			preference = core.NewRecord(collection)
			preference.Set("user", user.Id)
		} else if err != nil {
			return err
		}
		preference.Set("visibility", visibility)
		return tx.Save(preference)
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, map[string]string{"visibility": visibility})
}
