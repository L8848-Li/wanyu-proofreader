package main

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

// SQLite data_version belongs to one physical connection. Reserve a reader
// so the ranking and its version come from the same transaction, and share
// one rebuild across requests. Only ranks and counts are stored here.
type contributionRankingCache struct {
	hooksDir string
	gate     chan struct{}
	db       *dbx.DB
	conn     *sql.Conn
	version  int64
	ranks    []contributionLeaderboardRank
}

func (s *contributionRankingCache) reset() {
	if s.conn != nil {
		_ = s.conn.Close()
	}
	s.conn, s.db, s.ranks = nil, nil, nil
}

func (s *contributionRankingCache) page(ctx context.Context, app core.App, auth *core.Record, page int) ([]contributionLeaderboardRank, error) {
	select {
	case s.gate <- struct{}{}:
		defer func() { <-s.gate }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	db, ok := app.ConcurrentDB().(*dbx.DB)
	if !ok {
		return nil, errors.New("contribution ranking reader unavailable")
	}
	if db.DB().Stats().MaxOpenConnections == 1 {
		// Leave the only pool connection available to authentication and other routes.
		s.reset()
		var ranks []contributionLeaderboardRank
		err := withRecordReadSnapshot(ctx, app, func(reader recordReader) error {
			if _, err := accountGeneration(reader, auth); err != nil {
				return err
			}
			var err error
			ranks, err = queryContributionRanks(ctx, reader, s.hooksDir)
			return err
		})
		return contributionRankingPage(ranks, page), err
	}
	if s.db != db {
		s.reset()
		conn, err := db.DB().Conn(ctx)
		if err != nil {
			return nil, err
		}
		s.db, s.conn = db, conn
	}

	var version int64
	ranks := s.ranks
	err := withConnReadSnapshot(ctx, db, s.conn, func(tx *dbx.Tx) error {
		reader := &snapshotReader{schema: app, tx: tx, ctx: ctx}
		// This SELECT establishes the read snapshot before checking data_version.
		if _, err := accountGeneration(reader, auth); err != nil {
			return err
		}
		if err := tx.NewQuery("PRAGMA main.data_version").WithContext(ctx).Row(&version); err != nil {
			return err
		}
		if ranks != nil && s.version == version {
			return nil
		}
		var err error
		ranks, err = queryContributionRanks(ctx, reader, s.hooksDir)
		return err
	})
	if err != nil {
		if errors.Is(err, sql.ErrConnDone) || errors.Is(err, driver.ErrBadConn) {
			s.reset()
		}
		return nil, err
	}
	s.version, s.ranks = version, ranks
	return contributionRankingPage(ranks, page), nil
}

func contributionRankingPage(ranks []contributionLeaderboardRank, page int) []contributionLeaderboardRank {
	start := min((page-1)*contributionLeaderboardPageSize, len(ranks))
	end := min(start+contributionLeaderboardPageSize+1, len(ranks))
	return ranks[start:end]
}
