package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

func TestContributionRankingCache(t *testing.T) {
	app, owner, page := newAssistVisibilityFixture(t, newAssistVisibilityApp(t))
	page.Set("status", "approved")
	if err := app.Save(page); err != nil {
		t.Fatal(err)
	}
	attempts, err := app.FindCollectionByNameOrId("proofreading_attempts")
	if err != nil {
		t.Fatal(err)
	}
	attempt := core.NewRecord(attempts)
	for key, value := range map[string]any{
		"project": page.GetString("project"), "page": page.Id, "proofreader": owner.Id,
		"round": 1, "pass_no": 1, "kind": "proofread", "outcome": "matched", "row_json": page.GetString("ocr_row_json"),
	} {
		attempt.Set(key, value)
	}
	if err := app.SaveNoValidate(attempt); err != nil {
		t.Fatal(err)
	}

	cache := &contributionRankingCache{hooksDir: "pb_hooks", gate: make(chan struct{}, 1)}
	t.Cleanup(cache.reset)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	read := func(adopted int64) []contributionLeaderboardRank {
		t.Helper()
		ranks, err := cache.page(ctx, app, owner, 1)
		if err != nil || len(ranks) != 1 || ranks[0].UserID != owner.Id ||
			ranks[0].ProofreadEntryCount != 1 || ranks[0].AdoptedCount != adopted {
			t.Fatalf("ranking: %+v, err %v, want %d adopted", ranks, err, adopted)
		}
		return ranks
	}
	ranks := read(1)
	if next := read(1); &next[0] != &ranks[0] {
		t.Fatal("unchanged database rebuilt the ranking")
	}

	// Keep a write open across a cache read. Only a committed change may
	// invalidate the published ranking.
	writer, err := app.NonconcurrentDB().(*dbx.DB).Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Rollback()
	if _, err = writer.NewQuery("UPDATE pages SET verification_hold=1 WHERE id={:page}").
		Bind(dbx.Params{"page": page.Id}).Execute(); err != nil {
		t.Fatal(err)
	}
	if next := read(1); &next[0] != &ranks[0] {
		t.Fatal("uncommitted work invalidated the ranking")
	}
	if err = writer.Commit(); err != nil {
		t.Fatal(err)
	}
	read(0)

	// Projection deliberately takes the old numerical snapshot. The display
	// setting still takes effect on the next response, in both directions.
	visibility := func(mode, displayName string) {
		t.Helper()
		_, err := app.NonconcurrentDB().NewQuery(`INSERT INTO contribution_preferences (id, user, visibility)
VALUES ('fixturepref0001', {:user}, {:visibility}) ON CONFLICT(user) DO UPDATE SET visibility=excluded.visibility`).
			Bind(dbx.Params{"user": owner.Id, "visibility": mode}).Execute()
		if err != nil {
			t.Fatal(err)
		}
		items, hasNext, err := contributionLeaderboardPage(ctx, app, owner, ranks)
		if err != nil || hasNext || len(items) != 1 || !items[0].IsMe || items[0].DisplayName != displayName {
			t.Fatalf("visibility %s: %+v, hasNext %v, err %v", mode, items, hasNext, err)
		}
	}
	visibility("public", owner.GetString("name"))
	visibility("anonymous", "")

	// A cache-held connection cannot strand a one-reader pool.
	app.ConcurrentDB().(*dbx.DB).DB().SetMaxOpenConns(1)
	read(0)
	stale, err := app.FindRecordById("users", owner.Id)
	if err != nil {
		t.Fatal(err)
	}
	owner.RefreshTokenKey()
	if err = app.Save(owner); err != nil {
		t.Fatal(err)
	}
	if _, _, err := contributionLeaderboardPage(ctx, app, stale, ranks); err == nil {
		t.Fatal("ranking projection accepted a revoked session")
	}
}

func TestContributionRankingVersionFollowsReadSnapshot(t *testing.T) {
	app := newSchemaTestApp(t)
	db := app.ConcurrentDB().(*dbx.DB)
	writer := app.NonconcurrentDB()
	if _, err := writer.NewQuery("CREATE TABLE rank_snapshot_version(value INTEGER); INSERT INTO rank_snapshot_version VALUES(1)").Execute(); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	conn, err := db.DB().Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	var before, held, next, value int
	if err := withConnReadSnapshot(ctx, db, conn, func(tx *dbx.Tx) error {
		if err := tx.NewQuery("SELECT value FROM rank_snapshot_version").Row(&value); err != nil {
			return err
		}
		if err := tx.NewQuery("PRAGMA main.data_version").Row(&before); err != nil {
			return err
		}
		if _, err := writer.NewQuery("UPDATE rank_snapshot_version SET value=2").Execute(); err != nil {
			return err
		}
		return tx.NewQuery("PRAGMA main.data_version").Row(&held)
	}); err != nil {
		t.Fatal(err)
	}
	if err := conn.QueryRowContext(ctx, "PRAGMA main.data_version").Scan(&next); err != nil {
		t.Fatal(err)
	}
	if value != 1 || before != held || held == next {
		t.Fatalf("snapshot read %d, data versions before=%d held=%d next=%d", value, before, held, next)
	}
}

func TestContributionLeaderboardReadLimit(t *testing.T) {
	app, owner, _ := newAssistVisibilityFixture(t, newAssistVisibilityApp(t))
	registerContributionLeaderboard(app, "pb_hooks")
	t.Cleanup(func() { _ = app.OnTerminate().Trigger(&core.TerminateEvent{App: app}) })
	handler := accountTestRouter(t, app)
	token, err := owner.NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	path := "/api/fangji/contribution-leaderboard"
	for i := 0; i < contributionLeaderboardReadLimit; i++ {
		accountTestRequest(t, handler, http.MethodGet, path, token, nil, http.StatusOK)
	}
	rejected := accountTestRequest(t, handler, http.MethodGet, path, token, nil, http.StatusTooManyRequests)
	if rejected.Header().Get("Retry-After") != "60" || rejected.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("rate limit headers: %v", rejected.Header())
	}
	accountTestRequest(t, handler, http.MethodGet, path+"/visibility", token, nil, http.StatusOK)
	req := httptest.NewRequest(http.MethodGet, path, nil)
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusUnauthorized || res.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("unauthenticated response: %d %v", res.Code, res.Header())
	}

	cache := &contributionRankingCache{gate: make(chan struct{}, 1)}
	cache.gate <- struct{}{}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := cache.page(ctx, app, owner, 1); !errors.Is(err, context.Canceled) {
		t.Fatalf("queue ignored cancellation: %v", err)
	}
}
