package testdb

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Todari/pin-to-gather/apps/server/internal/db"
)

// New는 테스트 DB에 마이그레이션을 적용하고 모든 테이블을 비운 뒤 풀을 반환한다.
// TEST_DATABASE_URL이 없으면 테스트를 건너뛴다.
//
// DB 테스트는 t.Parallel()을 호출하면 안 되고, 패키지 간 병렬 실행(go test -p 1)도 금지한다.
// goose 마이그레이션이 패키지 전역 상태를 사용하고, 모든 DB 테스트가 같은 테스트 DB를
// TRUNCATE로 공유하기 때문에 병렬 실행 시 서로 다른 테스트의 데이터를 지우거나 경합이 발생한다.
func New(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL 미설정 — docker compose up -d 후 실행")
	}

	ctx := context.Background()
	if err := db.Migrate(ctx, url); err != nil {
		t.Fatalf("마이그레이션 실패: %v", err)
	}

	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatalf("풀 연결 실패: %v", err)
	}
	t.Cleanup(pool.Close)

	_, err = pool.Exec(ctx,
		`TRUNCATE users, boards, board_members, places, pins, favorites, pin_evaluations, search_logs RESTART IDENTITY CASCADE`)
	if err != nil {
		t.Fatalf("TRUNCATE 실패: %v", err)
	}
	return pool
}
