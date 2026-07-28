package db_test

import (
	"context"
	"testing"

	"github.com/Todari/pin-to-gather/apps/server/internal/testdb"
)

func TestMigrateCreatesAllTables(t *testing.T) {
	pool := testdb.New(t)

	var count int
	err := pool.QueryRow(context.Background(),
		`SELECT count(*) FROM information_schema.tables
		 WHERE table_schema = 'public' AND table_name IN
		 ('users','boards','board_members','places','pins','favorites','search_logs')`,
	).Scan(&count)
	if err != nil {
		t.Fatal(err)
	}
	if count != 7 {
		t.Fatalf("테이블 수 = %d, want 7", count)
	}
}
