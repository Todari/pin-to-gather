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
		 ('users','boards','board_members','places','pins','favorites','pin_evaluations','search_logs')`,
	).Scan(&count)
	if err != nil {
		t.Fatal(err)
	}
	if count != 8 {
		t.Fatalf("테이블 수 = %d, want 8", count)
	}

	err = pool.QueryRow(context.Background(),
		`SELECT count(*) FROM information_schema.columns
		 WHERE table_schema = 'public' AND table_name = 'places'
		   AND column_name IN ('description', 'naver_url')`,
	).Scan(&count)
	if err != nil {
		t.Fatal(err)
	}
	if count != 2 {
		t.Fatalf("places 상세 컬럼 수 = %d, want 2", count)
	}

	err = pool.QueryRow(context.Background(),
		`SELECT count(*) FROM information_schema.columns
		 WHERE table_schema = 'public'
		   AND (
		     (table_name = 'boards' AND column_name IN ('start_date', 'end_date'))
		     OR (table_name = 'pins' AND column_name IN ('scheduled_date', 'completed_at'))
		   )`,
	).Scan(&count)
	if err != nil {
		t.Fatal(err)
	}
	if count != 4 {
		t.Fatalf("여행 일정 컬럼 수 = %d, want 4", count)
	}
}
