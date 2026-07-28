# 리빌드 Plan 1/3: 백엔드 기반 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 레포를 정리하고 Go 서버의 뼈대(HTTP·DB·인증·프로토콜 코드젠)를 세워, users/boards REST API가 테스트와 함께 동작하는 상태를 만든다.

**Architecture:** Turborepo 모노레포에 `apps/server`(Go)를 추가한다. chi 라우터 + pgx/Postgres + goose 마이그레이션 + sqlc 쿼리 생성. WS 프로토콜 타입은 `apps/server/protocol`의 Go 구조체가 정본이고 tygo로 `packages/protocol`의 TS 타입을 생성한다. 스펙: `docs/superpowers/specs/2026-07-28-rebuild-design.md`.

**Tech Stack:** Go 1.24+, chi v5, pgx v5, goose v3, sqlc, tygo, Postgres 16 (docker-compose), pnpm 9 + Turborepo.

## Global Constraints

- Go 모듈 경로: `github.com/Todari/pin-to-gather/apps/server`
- 좌표는 항상 `{lat, lng}` 명명 필드. 배열·순서 의존 금지 (스펙 확정 사항)
- Go 테스트는 항상 `go test -race ./...`
- DB 통합 테스트는 `TEST_DATABASE_URL` 미설정 시 `t.Skip` (로컬은 `docker compose up -d` 후 실행)
- 커밋 메시지는 기존 컨벤션: `feat:`/`fix:`/`chore:`/`docs:` + 한국어 요약
- API 에러 응답은 항상 `{"error": "<한국어 메시지>"}` JSON
- 모든 작업은 `feature/rebuild` 브랜치에서 진행

## File Structure (이 계획이 만드는 것)

```
docker-compose.yml                      # Postgres 16 (dev + test DB)
apps/server/
├── go.mod, go.sum
├── package.json                        # turbo 연동 (dev/build/test/lint/generate)
├── .env.example
├── main.go                             # config → migrate → pool → router → graceful shutdown
├── sqlc.yaml, tygo.yaml
├── scripts/create-test-db.sql
├── protocol/
│   ├── protocol.go                     # WS 메시지 Go 구조체 (tygo 소스)
│   └── protocol_test.go
└── internal/
    ├── config/config.go
    ├── auth/auth.go, auth_test.go      # 토큰 생성·해시
    ├── identity/identity.go, identity_test.go  # 닉네임·색상 랜덤 부여
    ├── db/
    │   ├── migrations/00001_init.sql   # goose 마이그레이션 (전체 스키마)
    │   ├── migrate.go                  # embed + goose 실행
    │   ├── queries/users.sql, boards.sql
    │   └── (sqlc 생성물: db.go, models.go, users.sql.go, boards.sql.go)
    ├── testdb/testdb.go                # 통합 테스트 헬퍼 (마이그레이션+TRUNCATE)
    └── httpapi/
        ├── server.go                   # Server 구조체, 라우터, 미들웨어
        ├── respond/respond.go          # JSON 응답 헬퍼
        ├── users.go, users_test.go
        └── boards.go, boards_test.go
packages/protocol/
├── package.json, tsconfig.json
└── src/
    ├── generated.ts                    # tygo 생성물 (수동 편집 금지)
    └── index.ts                        # 유니언 타입 조립
```

이후 계획과의 경계: Plan 2가 WS 허브(`internal/ws/`)와 places/pins/search API·프로토콜 메시지 추가를, Plan 3가 `apps/web` 재작성과 CI를 맡는다.

---

### Task 1: 레포 정리

**Files:**
- Delete: `apps/docs/` (전체), `apps/landing/` (미추적 잔재)

**Interfaces:**
- Produces: `apps/*`에 web만 남은 깨끗한 워크스페이스. turbo build·lint 그린.

- [ ] **Step 1: 삭제**

```bash
cd /Users/lth/workspace/projects/pin-to-gather
git rm -r apps/docs
rm -rf apps/landing
```

- [ ] **Step 2: 워크스페이스가 여전히 그린인지 확인**

Run: `pnpm install && pnpm build && pnpm lint`
Expected: web·ui만 빌드되고 성공 (docs 관련 태스크가 사라짐)

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "chore: 리빌드 대상이 아닌 apps/docs, apps/landing 제거"
```

---

### Task 2: Go 서버 스캐폴드 (chi + healthz + graceful shutdown)

**Files:**
- Create: `apps/server/go.mod`, `apps/server/main.go`, `apps/server/package.json`, `apps/server/.env.example`, `apps/server/internal/config/config.go`, `apps/server/internal/httpapi/server.go`, `apps/server/internal/httpapi/server_test.go`
- Modify: `turbo.json` (test 태스크 추가), 루트 `.gitignore`

**Interfaces:**
- Produces: `config.Load() config.Config` (필드: `Port`, `DatabaseURL`, `CORSOrigin` — 모두 string), `httpapi.NewServer(cfg config.Config) *Server`, `(*Server).Router() http.Handler`. Task 4에서 `NewServer`에 DB 인자가 추가된다.

- [ ] **Step 1: 모듈 초기화와 의존성**

```bash
mkdir -p apps/server/internal/{config,httpapi}
cd apps/server
go mod init github.com/Todari/pin-to-gather/apps/server
go get github.com/go-chi/chi/v5 github.com/go-chi/cors github.com/joho/godotenv
```

- [ ] **Step 2: 실패하는 테스트 작성** — `internal/httpapi/server_test.go`

```go
package httpapi_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Todari/pin-to-gather/apps/server/internal/config"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi"
)

func TestHealthz(t *testing.T) {
	srv := httpapi.NewServer(config.Config{CORSOrigin: "http://localhost:3000"})
	ts := httptest.NewServer(srv.Router())
	defer ts.Close()

	res, err := http.Get(ts.URL + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", res.StatusCode)
	}
}
```

- [ ] **Step 3: 실패 확인**

Run: `go test -race ./...`
Expected: FAIL — `undefined: httpapi.NewServer` 류의 컴파일 에러

- [ ] **Step 4: 구현**

`internal/config/config.go`:

```go
package config

import "os"

type Config struct {
	Port        string
	DatabaseURL string
	CORSOrigin  string
}

func Load() Config {
	return Config{
		Port:        getenv("PORT", "8080"),
		DatabaseURL: getenv("DATABASE_URL", "postgres://pin:pin@localhost:5436/pintogather?sslmode=disable"),
		CORSOrigin:  getenv("CORS_ORIGIN", "http://localhost:3000"),
	}
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
```

`internal/httpapi/server.go`:

```go
package httpapi

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"

	"github.com/Todari/pin-to-gather/apps/server/internal/config"
)

type Server struct {
	cfg config.Config
}

func NewServer(cfg config.Config) *Server {
	return &Server{cfg: cfg}
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{s.cfg.CORSOrigin},
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Authorization", "Content-Type"},
		AllowCredentials: false,
	}))

	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})

	return r
}
```

`main.go`:

```go
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	_ "github.com/joho/godotenv/autoload"

	"github.com/Todari/pin-to-gather/apps/server/internal/config"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi"
)

func main() {
	cfg := config.Load()
	srv := httpapi.NewServer(cfg)

	httpSrv := &http.Server{Addr: ":" + cfg.Port, Handler: srv.Router()}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("서버 시작: :%s", cfg.Port)
		if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("서버 오류: %v", err)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutdownCtx)
	log.Println("서버 종료")
}
```

`apps/server/package.json`:

```json
{
	"name": "server",
	"private": true,
	"scripts": {
		"dev": "go run .",
		"build": "go build -o bin/server .",
		"test": "TEST_DATABASE_URL=${TEST_DATABASE_URL:-postgres://pin:pin@localhost:5436/pintogather_test?sslmode=disable} go test -race ./...",
		"lint": "go vet ./..."
	}
}
```

`apps/server/.env.example`:

```
PORT=8080
DATABASE_URL=postgres://pin:pin@localhost:5436/pintogather?sslmode=disable
CORS_ORIGIN=http://localhost:3000
```

`turbo.json`의 `tasks`에 추가 (기존 항목 유지):

```json
"test": {
	"dependsOn": []
}
```

루트 `.gitignore`에 추가:

```
apps/server/bin/
apps/server/.env
```

- [ ] **Step 5: 통과 확인**

Run: `go test -race ./...` (apps/server에서), 그리고 루트에서 `pnpm turbo test --filter=server`
Expected: PASS (healthz 200)

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: Go 서버 스캐폴드 추가 (chi, healthz, graceful shutdown)"
```

---

### Task 3: Postgres — docker-compose, goose 마이그레이션, testdb 헬퍼

**Files:**
- Create: `docker-compose.yml` (레포 루트), `apps/server/scripts/create-test-db.sql`, `apps/server/internal/db/migrations/00001_init.sql`, `apps/server/internal/db/migrate.go`, `apps/server/internal/db/migrate_test.go`, `apps/server/internal/testdb/testdb.go`
- Modify: `apps/server/main.go` (부팅 시 마이그레이션 + 풀 연결)

**Interfaces:**
- Consumes: `config.Load()` (Task 2)
- Produces: `db.Migrate(ctx context.Context, databaseURL string) error`, `testdb.New(t *testing.T) *pgxpool.Pool` (마이그레이션 실행 + 전 테이블 TRUNCATE 후 풀 반환, URL 미설정 시 Skip). 스키마: users, boards, board_members, places, pins, favorites, search_logs + pin_state enum.

- [ ] **Step 1: 의존성**

```bash
cd apps/server
go get github.com/jackc/pgx/v5 github.com/jackc/pgx/v5/pgxpool github.com/jackc/pgx/v5/stdlib github.com/pressly/goose/v3
```

- [ ] **Step 2: docker-compose와 테스트 DB 초기화**

`docker-compose.yml` (레포 루트):

```yaml
services:
  db:
    image: postgres:16-alpine
    ports:
      - "5436:5432"
    environment:
      POSTGRES_USER: pin
      POSTGRES_PASSWORD: pin
      POSTGRES_DB: pintogather
    volumes:
      - ./apps/server/scripts/create-test-db.sql:/docker-entrypoint-initdb.d/create-test-db.sql
      - pgdata:/var/lib/postgresql/data
volumes:
  pgdata:
```

`apps/server/scripts/create-test-db.sql`:

```sql
CREATE DATABASE pintogather_test;
```

Run: `docker compose up -d` (레포 루트에서)

- [ ] **Step 3: 실패하는 테스트 작성** — `internal/db/migrate_test.go`

```go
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
```

- [ ] **Step 4: 실패 확인**

Run: `TEST_DATABASE_URL='postgres://pin:pin@localhost:5436/pintogather_test?sslmode=disable' go test -race ./internal/db/`
Expected: FAIL — `testdb`, `db.Migrate` 미정의 컴파일 에러

- [ ] **Step 5: 마이그레이션·헬퍼 구현**

`internal/db/migrations/00001_init.sql`:

```sql
-- +goose Up
CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nickname text NOT NULL,
    color text NOT NULL,
    token_hash bytea NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE boards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE board_members (
    board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (board_id, user_id)
);

CREATE TABLE places (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    google_place_id text NOT NULL UNIQUE,
    name text NOT NULL,
    address text NOT NULL DEFAULT '',
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    category text NOT NULL DEFAULT '',
    fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE pin_state AS ENUM ('trace', 'pinned');

CREATE TABLE pins (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    place_id bigint NOT NULL REFERENCES places(id),
    state pin_state NOT NULL DEFAULT 'trace',
    first_viewed_by uuid NOT NULL REFERENCES users(id),
    pinned_by uuid REFERENCES users(id),
    pinned_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (board_id, place_id)
);

CREATE TABLE favorites (
    pin_id bigint NOT NULL REFERENCES pins(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (pin_id, user_id)
);

CREATE TABLE search_logs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    query text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_pins_board ON pins (board_id);
CREATE INDEX idx_search_logs_board ON search_logs (board_id, created_at DESC);

-- +goose Down
DROP TABLE search_logs;
DROP TABLE favorites;
DROP TABLE pins;
DROP TYPE pin_state;
DROP TABLE places;
DROP TABLE board_members;
DROP TABLE boards;
DROP TABLE users;
```

`internal/db/migrate.go`:

```go
package db

import (
	"context"
	"database/sql"
	"embed"
	"fmt"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

func Migrate(ctx context.Context, databaseURL string) error {
	conn, err := sql.Open("pgx", databaseURL)
	if err != nil {
		return fmt.Errorf("db 연결 실패: %w", err)
	}
	defer conn.Close()

	goose.SetBaseFS(migrationsFS)
	if err := goose.SetDialect("postgres"); err != nil {
		return err
	}
	return goose.UpContext(ctx, conn, "migrations")
}
```

`internal/testdb/testdb.go`:

```go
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
		`TRUNCATE users, boards, board_members, places, pins, favorites, search_logs RESTART IDENTITY CASCADE`)
	if err != nil {
		t.Fatalf("TRUNCATE 실패: %v", err)
	}
	return pool
}
```

`main.go` 수정 — `cfg := config.Load()` 다음, `srv := httpapi.NewServer(cfg)` 앞에 삽입:

```go
	ctx := context.Background()
	if err := db.Migrate(ctx, cfg.DatabaseURL); err != nil {
		log.Fatalf("마이그레이션 실패: %v", err)
	}
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("db 연결 실패: %v", err)
	}
	defer pool.Close()
```

import에 `"github.com/jackc/pgx/v5/pgxpool"`, `"github.com/Todari/pin-to-gather/apps/server/internal/db"` 추가. (pool은 Task 4에서 `NewServer`로 전달된다. `defer pool.Close()`가 있어 미사용 컴파일 에러는 없다.)

- [ ] **Step 6: 통과 확인**

Run: `TEST_DATABASE_URL='postgres://pin:pin@localhost:5436/pintogather_test?sslmode=disable' go test -race ./...`
Expected: PASS. 그리고 `go run .`으로 서버가 마이그레이션 후 정상 기동하는지 확인.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: Postgres 스키마 마이그레이션과 테스트 DB 헬퍼 추가"
```

---

### Task 4: sqlc 셋업 + POST /api/users (게스트 생성·토큰 발급)

**Files:**
- Create: `apps/server/sqlc.yaml`, `apps/server/internal/db/queries/users.sql`, `apps/server/internal/auth/auth.go`, `apps/server/internal/auth/auth_test.go`, `apps/server/internal/identity/identity.go`, `apps/server/internal/identity/identity_test.go`, `apps/server/internal/httpapi/respond/respond.go`, `apps/server/internal/httpapi/users.go`, `apps/server/internal/httpapi/users_test.go`
- Modify: `apps/server/internal/httpapi/server.go` (Server에 Queries 주입, 라우트 추가), `apps/server/main.go`, `apps/server/internal/httpapi/server_test.go`, `apps/server/package.json` (generate 스크립트)

**Interfaces:**
- Consumes: `testdb.New(t)` (Task 3)
- Produces:
  - `auth.GenerateToken() (token string, hash []byte, err error)`, `auth.HashToken(token string) []byte` (sha256)
  - `identity.Random() (nickname string, color string)`
  - `respond.JSON(w http.ResponseWriter, status int, v any)`, `respond.Error(w http.ResponseWriter, status int, msg string)`
  - `httpapi.NewServer(cfg config.Config, q *db.Queries) *Server` — **시그니처 변경**
  - sqlc 생성물: `db.New(pool) *db.Queries`, `db.User` (Go 필드: `ID string`, `Nickname`, `Color string`, `TokenHash []byte`, `CreatedAt time.Time`), `CreateUser`, `GetUserByTokenHash`
  - `POST /api/users` → 201 `{"user":{"id","nickname","color"},"token":"..."}`

- [ ] **Step 1: sqlc 설정과 쿼리 작성**

`apps/server/sqlc.yaml`:

```yaml
version: "2"
sql:
  - engine: "postgresql"
    schema: "internal/db/migrations"
    queries: "internal/db/queries"
    gen:
      go:
        package: "db"
        out: "internal/db"
        sql_package: "pgx/v5"
        overrides:
          - db_type: "uuid"
            go_type: "string"
          - db_type: "timestamptz"
            go_type: "time.Time"
```

`internal/db/queries/users.sql`:

```sql
-- name: CreateUser :one
INSERT INTO users (nickname, color, token_hash)
VALUES ($1, $2, $3)
RETURNING *;

-- name: GetUserByTokenHash :one
SELECT * FROM users WHERE token_hash = $1;
```

`apps/server/package.json`의 scripts에 추가:

```json
"generate": "go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.28.0 generate"
```

Run: `pnpm --filter server generate`
Expected: `internal/db/`에 `db.go`, `models.go`, `users.sql.go` 생성

- [ ] **Step 2: 실패하는 테스트 작성**

`internal/auth/auth_test.go`:

```go
package auth_test

import (
	"bytes"
	"testing"

	"github.com/Todari/pin-to-gather/apps/server/internal/auth"
)

func TestGenerateToken(t *testing.T) {
	token1, hash1, err := auth.GenerateToken()
	if err != nil {
		t.Fatal(err)
	}
	token2, _, _ := auth.GenerateToken()

	if token1 == "" || token1 == token2 {
		t.Fatal("토큰은 매번 달라야 한다")
	}
	if !bytes.Equal(hash1, auth.HashToken(token1)) {
		t.Fatal("HashToken(token)은 발급 시 해시와 같아야 한다")
	}
	if len(auth.HashToken(token1)) != 32 {
		t.Fatal("sha256 해시는 32바이트")
	}
}
```

`internal/identity/identity_test.go`:

```go
package identity_test

import (
	"regexp"
	"testing"

	"github.com/Todari/pin-to-gather/apps/server/internal/identity"
)

func TestRandom(t *testing.T) {
	nickname, color := identity.Random()
	if nickname == "" {
		t.Fatal("닉네임이 비어 있음")
	}
	if !regexp.MustCompile(`^#[0-9A-F]{6}$`).MatchString(color) {
		t.Fatalf("색상 형식 오류: %s", color)
	}
}
```

`internal/httpapi/users_test.go`:

```go
package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Todari/pin-to-gather/apps/server/internal/config"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi"
	"github.com/Todari/pin-to-gather/apps/server/internal/testdb"
)

type userPayload struct {
	User struct {
		ID       string `json:"id"`
		Nickname string `json:"nickname"`
		Color    string `json:"color"`
	} `json:"user"`
	Token string `json:"token"`
}

func newTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	pool := testdb.New(t)
	srv := httpapi.NewServer(config.Config{CORSOrigin: "http://localhost:3000"}, db.New(pool))
	ts := httptest.NewServer(srv.Router())
	t.Cleanup(ts.Close)
	return ts
}

func createUser(t *testing.T, ts *httptest.Server) userPayload {
	t.Helper()
	res, err := http.Post(ts.URL+"/api/users", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("status = %d, want 201", res.StatusCode)
	}
	var p userPayload
	if err := json.NewDecoder(res.Body).Decode(&p); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestCreateUser(t *testing.T) {
	ts := newTestServer(t)
	p := createUser(t, ts)

	if p.User.ID == "" || p.User.Nickname == "" || p.User.Color == "" {
		t.Fatalf("유저 필드 누락: %+v", p.User)
	}
	if p.Token == "" {
		t.Fatal("토큰 누락")
	}
}
```

- [ ] **Step 3: 실패 확인**

Run: `pnpm --filter server test`
Expected: FAIL — auth·identity·NewServer 시그니처 미정의 컴파일 에러

- [ ] **Step 4: 구현**

`internal/auth/auth.go`:

```go
package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
)

func GenerateToken() (token string, hash []byte, err error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", nil, err
	}
	token = base64.RawURLEncoding.EncodeToString(raw)
	return token, HashToken(token), nil
}

func HashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}
```

`internal/identity/identity.go`:

```go
package identity

import "math/rand/v2"

var adjectives = []string{
	"명랑한", "느긋한", "재빠른", "수줍은", "용감한",
	"엉뚱한", "차분한", "씩씩한", "다정한", "호기심많은",
}

var animals = []string{
	"수달", "고슴도치", "펭귄", "사막여우", "알파카",
	"쿼카", "판다", "돌고래", "너구리", "고래",
}

var colors = []string{
	"#E8537A", "#F2994A", "#F2C94C", "#27AE60", "#2D9CDB",
	"#5A67D8", "#9B51E0", "#EB5757", "#219653", "#56CCF2",
}

func Random() (nickname string, color string) {
	nickname = adjectives[rand.IntN(len(adjectives))] + " " + animals[rand.IntN(len(animals))]
	color = colors[rand.IntN(len(colors))]
	return nickname, color
}
```

`internal/httpapi/respond/respond.go`:

```go
package respond

import (
	"encoding/json"
	"net/http"
)

func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

type errorBody struct {
	Error string `json:"error"`
}

func Error(w http.ResponseWriter, status int, msg string) {
	JSON(w, status, errorBody{Error: msg})
}
```

`internal/httpapi/users.go`:

```go
package httpapi

import (
	"net/http"

	"github.com/Todari/pin-to-gather/apps/server/internal/auth"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
	"github.com/Todari/pin-to-gather/apps/server/internal/identity"
)

type userDTO struct {
	ID       string `json:"id"`
	Nickname string `json:"nickname"`
	Color    string `json:"color"`
}

func toUserDTO(u db.User) userDTO {
	return userDTO{ID: u.ID, Nickname: u.Nickname, Color: u.Color}
}

type createUserResponse struct {
	User  userDTO `json:"user"`
	Token string  `json:"token"`
}

func (s *Server) handleCreateUser(w http.ResponseWriter, r *http.Request) {
	token, hash, err := auth.GenerateToken()
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "토큰 생성에 실패했습니다")
		return
	}
	nickname, color := identity.Random()

	u, err := s.q.CreateUser(r.Context(), db.CreateUserParams{
		Nickname: nickname, Color: color, TokenHash: hash,
	})
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "유저 생성에 실패했습니다")
		return
	}
	respond.JSON(w, http.StatusCreated, createUserResponse{User: toUserDTO(u), Token: token})
}
```

`internal/httpapi/server.go` 수정 — Server에 `q *db.Queries` 필드 추가, 생성자·라우트 변경:

```go
type Server struct {
	cfg config.Config
	q   *db.Queries
}

func NewServer(cfg config.Config, q *db.Queries) *Server {
	return &Server{cfg: cfg, q: q}
}
```

`Router()`의 healthz 아래에 추가:

```go
	r.Route("/api", func(r chi.Router) {
		r.Post("/users", s.handleCreateUser)
	})
```

import에 `"github.com/Todari/pin-to-gather/apps/server/internal/db"` 추가.

`server_test.go`의 `TestHealthz`도 새 시그니처로: `httpapi.NewServer(config.Config{CORSOrigin: "http://localhost:3000"}, nil)` (healthz는 DB를 안 쓰므로 nil 허용).

`main.go` 수정 — 기존 `srv := httpapi.NewServer(cfg)` 줄을 다음으로 교체:

```go
	srv := httpapi.NewServer(cfg, db.New(pool))
```

- [ ] **Step 5: 통과 확인**

Run: `pnpm --filter server test`
Expected: PASS (auth·identity 유닛 + users 통합. DB 없으면 통합만 skip)

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: sqlc 셋업과 게스트 유저 생성 API 추가"
```

---

### Task 5: 인증 미들웨어 (Bearer 토큰 → 유저)

**Files:**
- Create: `apps/server/internal/httpapi/middleware.go`, `apps/server/internal/httpapi/middleware_test.go`
- Modify: `apps/server/internal/httpapi/server.go` (보호 라우트 그룹 추가)

**Interfaces:**
- Consumes: `auth.HashToken`, `db.GetUserByTokenHash` (Task 4)
- Produces: `(*Server).requireUser(next http.Handler) http.Handler` 미들웨어, `userFrom(ctx context.Context) db.User` — 이후 모든 보호 핸들러(Task 6, Plan 2)가 사용. 보호 그룹은 `/api` 하위에 `r.Group`으로 존재하며 Task 6이 여기에 라우트를 추가한다.

- [ ] **Step 1: 실패하는 테스트 작성** — `internal/httpapi/middleware_test.go`

```go
package httpapi_test

import (
	"net/http"
	"testing"
)

func get(t *testing.T, url, token string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, url, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestRequireUser(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)

	// /api/me는 미들웨어 검증용 최소 보호 라우트
	if res := get(t, ts.URL+"/api/me", ""); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("토큰 없음: status = %d, want 401", res.StatusCode)
	}
	if res := get(t, ts.URL+"/api/me", "wrong-token"); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("잘못된 토큰: status = %d, want 401", res.StatusCode)
	}
	if res := get(t, ts.URL+"/api/me", me.Token); res.StatusCode != http.StatusOK {
		t.Fatalf("올바른 토큰: status = %d, want 200", res.StatusCode)
	}
}
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter server test`
Expected: FAIL — `/api/me` 404 (미들웨어·라우트 미구현)

- [ ] **Step 3: 구현**

`internal/httpapi/middleware.go`:

```go
package httpapi

import (
	"context"
	"net/http"
	"strings"

	"github.com/Todari/pin-to-gather/apps/server/internal/auth"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
)

type ctxKey int

const userCtxKey ctxKey = iota

func (s *Server) requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		const prefix = "Bearer "
		header := r.Header.Get("Authorization")
		if !strings.HasPrefix(header, prefix) {
			respond.Error(w, http.StatusUnauthorized, "인증이 필요합니다")
			return
		}
		u, err := s.q.GetUserByTokenHash(r.Context(), auth.HashToken(strings.TrimPrefix(header, prefix)))
		if err != nil {
			respond.Error(w, http.StatusUnauthorized, "유효하지 않은 토큰입니다")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userCtxKey, u)))
	})
}

func userFrom(ctx context.Context) db.User {
	u, _ := ctx.Value(userCtxKey).(db.User)
	return u
}
```

`server.go`의 `/api` 라우트에 보호 그룹 추가:

```go
	r.Route("/api", func(r chi.Router) {
		r.Post("/users", s.handleCreateUser)

		r.Group(func(r chi.Router) {
			r.Use(s.requireUser)
			r.Get("/me", func(w http.ResponseWriter, req *http.Request) {
				respond.JSON(w, http.StatusOK, toUserDTO(userFrom(req.Context())))
			})
		})
	})
```

import에 respond 추가.

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter server test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: Bearer 토큰 인증 미들웨어 추가"
```

---

### Task 6: boards API (생성·조회·참여자)

**Files:**
- Create: `apps/server/internal/db/queries/boards.sql`, `apps/server/internal/httpapi/boards.go`, `apps/server/internal/httpapi/boards_test.go`

**Interfaces:**
- Consumes: `requireUser`/`userFrom` (Task 5), `newTestServer`/`createUser` 테스트 헬퍼 (Task 4)
- Produces:
  - sqlc: `CreateBoard`, `GetBoard`, `ListBoardMembers`, `UpsertBoardMember`
  - `POST /api/boards` (body `{"title":"..."}`) → 201 board JSON, 생성자는 자동으로 멤버가 됨
  - `GET /api/boards/{boardID}` → 200 `{"id","title","createdAt","updatedAt","members":[{"id","nickname","color","joinedAt","lastSeenAt"}]}` / 없거나 uuid 형식 오류면 404
  - Plan 2가 재사용: `UpsertBoardMember` (WS 접속 시 호출)

- [ ] **Step 1: 쿼리 작성과 생성**

`internal/db/queries/boards.sql`:

```sql
-- name: CreateBoard :one
INSERT INTO boards (title) VALUES ($1) RETURNING *;

-- name: GetBoard :one
SELECT * FROM boards WHERE id = $1;

-- name: UpsertBoardMember :exec
INSERT INTO board_members (board_id, user_id)
VALUES ($1, $2)
ON CONFLICT (board_id, user_id) DO UPDATE SET last_seen_at = now();

-- name: ListBoardMembers :many
SELECT u.id, u.nickname, u.color, m.joined_at, m.last_seen_at
FROM board_members m
JOIN users u ON u.id = m.user_id
WHERE m.board_id = $1
ORDER BY m.joined_at;
```

Run: `pnpm --filter server generate`
Expected: `boards.sql.go` 생성 (`ListBoardMembersRow`에 ID/Nickname/Color/JoinedAt/LastSeenAt 필드)

- [ ] **Step 2: 실패하는 테스트 작성** — `internal/httpapi/boards_test.go`

```go
package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type boardPayload struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Members []struct {
		ID       string `json:"id"`
		Nickname string `json:"nickname"`
	} `json:"members"`
}

func postJSON(t *testing.T, ts *httptest.Server, path, token, body string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPost, ts.URL+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestCreateAndGetBoard(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)

	res := postJSON(t, ts, "/api/boards", me.Token, `{"title":"이천 여행"}`)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("생성 status = %d, want 201", res.StatusCode)
	}
	var created boardPayload
	_ = json.NewDecoder(res.Body).Decode(&created)
	res.Body.Close()

	got := get(t, ts.URL+"/api/boards/"+created.ID, me.Token)
	if got.StatusCode != http.StatusOK {
		t.Fatalf("조회 status = %d, want 200", got.StatusCode)
	}
	var fetched boardPayload
	_ = json.NewDecoder(got.Body).Decode(&fetched)
	got.Body.Close()

	if fetched.Title != "이천 여행" {
		t.Fatalf("title = %q", fetched.Title)
	}
	if len(fetched.Members) != 1 || fetched.Members[0].ID != me.User.ID {
		t.Fatalf("생성자가 멤버여야 함: %+v", fetched.Members)
	}
}

func TestBoardValidation(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)

	if res := postJSON(t, ts, "/api/boards", "", `{"title":"x"}`); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("무인증 생성: status = %d, want 401", res.StatusCode)
	}
	if res := postJSON(t, ts, "/api/boards", me.Token, `{"title":""}`); res.StatusCode != http.StatusBadRequest {
		t.Fatalf("빈 제목: status = %d, want 400", res.StatusCode)
	}
	if res := get(t, ts.URL+"/api/boards/not-a-uuid", me.Token); res.StatusCode != http.StatusNotFound {
		t.Fatalf("잘못된 uuid: status = %d, want 404", res.StatusCode)
	}
	if res := get(t, ts.URL+"/api/boards/00000000-0000-0000-0000-000000000000", me.Token); res.StatusCode != http.StatusNotFound {
		t.Fatalf("없는 보드: status = %d, want 404", res.StatusCode)
	}
}
```

- [ ] **Step 3: 실패 확인**

Run: `pnpm --filter server test`
Expected: FAIL — 라우트 미구현으로 404/405

- [ ] **Step 4: 구현** — `internal/httpapi/boards.go`

```go
package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
)

type memberDTO struct {
	ID         string    `json:"id"`
	Nickname   string    `json:"nickname"`
	Color      string    `json:"color"`
	JoinedAt   time.Time `json:"joinedAt"`
	LastSeenAt time.Time `json:"lastSeenAt"`
}

type boardDTO struct {
	ID        string      `json:"id"`
	Title     string      `json:"title"`
	CreatedAt time.Time   `json:"createdAt"`
	UpdatedAt time.Time   `json:"updatedAt"`
	Members   []memberDTO `json:"members"`
}

func (s *Server) handleCreateBoard(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Title string `json:"title"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respond.Error(w, http.StatusBadRequest, "잘못된 요청 본문입니다")
		return
	}
	title := strings.TrimSpace(body.Title)
	if title == "" || len([]rune(title)) > 100 {
		respond.Error(w, http.StatusBadRequest, "제목은 1~100자여야 합니다")
		return
	}

	me := userFrom(r.Context())
	board, err := s.q.CreateBoard(r.Context(), title)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 생성에 실패했습니다")
		return
	}
	if err := s.q.UpsertBoardMember(r.Context(), db.UpsertBoardMemberParams{
		BoardID: board.ID, UserID: me.ID,
	}); err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 생성에 실패했습니다")
		return
	}
	s.writeBoard(w, r, http.StatusCreated, board)
}

func (s *Server) handleGetBoard(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "boardID")
	if _, err := uuid.Parse(id); err != nil {
		respond.Error(w, http.StatusNotFound, "보드를 찾을 수 없습니다")
		return
	}
	board, err := s.q.GetBoard(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "보드를 찾을 수 없습니다")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 조회에 실패했습니다")
		return
	}
	s.writeBoard(w, r, http.StatusOK, board)
}

func (s *Server) writeBoard(w http.ResponseWriter, r *http.Request, status int, board db.Board) {
	rows, err := s.q.ListBoardMembers(r.Context(), board.ID)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "참여자 조회에 실패했습니다")
		return
	}
	members := make([]memberDTO, 0, len(rows))
	for _, m := range rows {
		members = append(members, memberDTO{
			ID: m.ID, Nickname: m.Nickname, Color: m.Color,
			JoinedAt: m.JoinedAt, LastSeenAt: m.LastSeenAt,
		})
	}
	respond.JSON(w, status, boardDTO{
		ID: board.ID, Title: board.Title,
		CreatedAt: board.CreatedAt, UpdatedAt: board.UpdatedAt,
		Members: members,
	})
}
```

의존성 추가: `go get github.com/google/uuid`

`server.go` 보호 그룹에 라우트 추가 (`/me` 아래):

```go
			r.Post("/boards", s.handleCreateBoard)
			r.Get("/boards/{boardID}", s.handleGetBoard)
```

- [ ] **Step 5: 통과 확인**

Run: `pnpm --filter server test`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: 보드 생성·조회 API와 참여자 목록 추가"
```

---

### Task 7: 프로토콜 패키지 + tygo 코드젠

**Files:**
- Create: `apps/server/protocol/protocol.go`, `apps/server/protocol/protocol_test.go`, `apps/server/tygo.yaml`, `packages/protocol/package.json`, `packages/protocol/tsconfig.json`, `packages/protocol/src/index.ts`
- Modify: `apps/server/package.json` (generate에 tygo 추가, check:protocol 스크립트)
- Generated: `packages/protocol/src/generated.ts`

**Interfaces:**
- Produces:
  - Go: `protocol.LatLng{Lat,Lng float64}`, `protocol.Bounds{MinLat,MinLng,MaxLat,MaxLng float64}`, `protocol.User{ID,Nickname,Color string}`, C→S `ViewportIn`/`CursorIn`, S→C `ViewportOut`/`CursorOut`/`UserJoined`/`UserLeft`/`PresenceEntry`/`Welcome` — Plan 2의 허브가 이 타입으로 마샬링
  - TS: `@pin-to-gather/protocol`에서 위 타입 전부 + `ClientMessage`/`ServerMessage` 유니언 — Plan 3의 web이 소비
  - Plan 2가 `SearchActivity`/`PinUpserted`/`FavoriteChanged`를 이 파일들에 추가한다

- [ ] **Step 1: 실패하는 테스트 작성** — `protocol/protocol_test.go`

JSON 태그(=프로토콜 와이어 포맷)를 고정하는 테스트. 좌표 필드명이 계약이다.

```go
package protocol_test

import (
	"encoding/json"
	"testing"

	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

func marshal(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestWireFormat(t *testing.T) {
	got := marshal(t, protocol.ViewportIn{
		Type:   "viewport",
		Bounds: protocol.Bounds{MinLat: 1, MinLng: 2, MaxLat: 3, MaxLng: 4},
		Zoom:   12,
	})
	want := `{"type":"viewport","bounds":{"minLat":1,"minLng":2,"maxLat":3,"maxLng":4},"zoom":12}`
	if got != want {
		t.Fatalf("ViewportIn = %s, want %s", got, want)
	}

	got = marshal(t, protocol.CursorOut{
		Type: "cursor", UserID: "u1", Pos: protocol.LatLng{Lat: 37.5, Lng: 127.0},
	})
	want = `{"type":"cursor","userId":"u1","pos":{"lat":37.5,"lng":127}}`
	if got != want {
		t.Fatalf("CursorOut = %s, want %s", got, want)
	}
}
```

- [ ] **Step 2: 실패 확인**

Run: `go test -race ./protocol/`
Expected: FAIL — 패키지 미존재

- [ ] **Step 3: 구현** — `protocol/protocol.go`

```go
// Package protocol은 WS 메시지의 정본이다. TS 타입은 tygo로 생성된다:
// pnpm --filter server generate  →  packages/protocol/src/generated.ts
package protocol

type LatLng struct {
	Lat float64 `json:"lat"`
	Lng float64 `json:"lng"`
}

type Bounds struct {
	MinLat float64 `json:"minLat"`
	MinLng float64 `json:"minLng"`
	MaxLat float64 `json:"maxLat"`
	MaxLng float64 `json:"maxLng"`
}

type User struct {
	ID       string `json:"id"`
	Nickname string `json:"nickname"`
	Color    string `json:"color"`
}

// ---- Client → Server ----

type ViewportIn struct {
	Type   string  `json:"type" tstype:"'viewport'"`
	Bounds Bounds  `json:"bounds"`
	Zoom   float64 `json:"zoom"`
}

type CursorIn struct {
	Type string `json:"type" tstype:"'cursor'"`
	Pos  LatLng `json:"pos"`
}

// ---- Server → Client ----

type ViewportOut struct {
	Type   string  `json:"type" tstype:"'viewport'"`
	UserID string  `json:"userId"`
	Bounds Bounds  `json:"bounds"`
	Zoom   float64 `json:"zoom"`
}

type CursorOut struct {
	Type   string `json:"type" tstype:"'cursor'"`
	UserID string `json:"userId"`
	Pos    LatLng `json:"pos"`
}

type UserJoined struct {
	Type string `json:"type" tstype:"'user_joined'"`
	User User   `json:"user"`
}

type UserLeft struct {
	Type   string `json:"type" tstype:"'user_left'"`
	UserID string `json:"userId"`
}

type ViewportState struct {
	Bounds Bounds  `json:"bounds"`
	Zoom   float64 `json:"zoom"`
}

type PresenceEntry struct {
	User     User           `json:"user"`
	Viewport *ViewportState `json:"viewport,omitempty"`
	Cursor   *LatLng        `json:"cursor,omitempty"`
}

type Welcome struct {
	Type         string          `json:"type" tstype:"'welcome'"`
	Self         User            `json:"self"`
	Participants []PresenceEntry `json:"participants"`
}
```

- [ ] **Step 4: 통과 확인**

Run: `go test -race ./protocol/`
Expected: PASS

- [ ] **Step 5: tygo 설정과 TS 패키지**

`apps/server/tygo.yaml`:

```yaml
packages:
  - path: "github.com/Todari/pin-to-gather/apps/server/protocol"
    output_path: "../../packages/protocol/src/generated.ts"
    indent: "  "
    frontmatter: |
      // 자동 생성 파일 — 수정 금지. 정본: apps/server/protocol/protocol.go
      // 재생성: pnpm --filter server generate
```

`apps/server/package.json` scripts 수정:

```json
"generate": "go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.28.0 generate && go run github.com/gzuidhof/tygo@v0.2.18 generate",
"check:protocol": "pnpm generate && git diff --exit-code ../../packages/protocol/src/generated.ts"
```

`packages/protocol/package.json`:

```json
{
	"name": "@pin-to-gather/protocol",
	"version": "0.0.0",
	"private": true,
	"exports": {
		".": "./src/index.ts"
	},
	"scripts": {
		"check-types": "tsc --noEmit"
	},
	"devDependencies": {
		"typescript": "5.7.3"
	}
}
```

`packages/protocol/tsconfig.json`:

```json
{
	"compilerOptions": {
		"strict": true,
		"noEmit": true,
		"target": "ES2022",
		"module": "ESNext",
		"moduleResolution": "Bundler"
	},
	"include": ["src"]
}
```

`packages/protocol/src/index.ts`:

```ts
export * from './generated';

import type {
	CursorIn,
	CursorOut,
	UserJoined,
	UserLeft,
	ViewportIn,
	ViewportOut,
	Welcome,
} from './generated';

/** 클라이언트가 서버로 보내는 모든 메시지 (Plan 2에서 확장) */
export type ClientMessage = ViewportIn | CursorIn;

/** 서버가 클라이언트로 보내는 모든 메시지 (Plan 2에서 확장) */
export type ServerMessage = Welcome | UserJoined | UserLeft | ViewportOut | CursorOut;
```

- [ ] **Step 6: 생성·검증**

```bash
pnpm --filter server generate
pnpm install   # protocol 워크스페이스 링크
pnpm --filter @pin-to-gather/protocol check-types
pnpm --filter server check:protocol
```

Expected: `generated.ts` 생성, 타입체크 통과, drift 체크 통과 (diff 없음)

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: WS 프로토콜 정본과 tygo 타입 생성 파이프라인 추가"
```

---

## 완료 기준 (Plan 1)

- `docker compose up -d` 후 `pnpm --filter server test` 전부 PASS (`-race` 포함)
- `go run .`으로 서버 기동 → `POST /api/users`, `POST /api/boards`, `GET /api/boards/{id}`가 curl로 동작
- `pnpm --filter server check:protocol` 통과 (생성물 드리프트 없음)
- `pnpm build`, `pnpm lint` 그린

## 다음 계획

- **Plan 2 — 실시간 허브 + 장소·핀 API**: `internal/ws/` 허브(HubManager/Hub/Client, ping·pong, 멀티탭), WS 접속 시 `UpsertBoardMember`, Places 프록시·30일 캐시, pins/favorites/search API + `SearchActivity`/`PinUpserted`/`FavoriteChanged` 프로토콜 확장
- **Plan 3 — 프론트엔드 + E2E·CI**: `apps/web` 재작성(@vis.gl/react-google-maps, zustand, TanStack Query), Playwright 스모크, GitHub Actions

---

## 실행 결과 및 Plan 2 인계 (2026-07-28 실행 완료)

7개 태스크 전부 구현·리뷰 완료, 최종 브랜치 리뷰(With fixes) 후 수정 웨이브까지 반영.
실행 중 확정된 일탈: DB 호스트 포트 5436(로컬 5432-5435 점유), go 툴체인 1.25.7(goose 요구),
macOS sqlc 코드젠은 `CGO_CFLAGS="-DHAVE_STRCHRNUL"` 필요(apps/server/README.md 참고).

### Plan 2 작성 전 스펙 결정 필요 (사용자)

1. **REST DTO의 단일 소스 편입**: 스펙은 "WS 메시지·API DTO의 TS 타입 자동 생성"을 명시하나
   현 구현은 WS 프로토콜만 tygo 대상. REST DTO(userDTO/boardDTO 등)를 tygo 스캔 패키지로
   옮길지, 스펙을 "WS만"으로 개정할지 결정.
2. **WS 인증 토큰 전달 방식**: 스펙의 `?token=` 쿼리스트링은 chi Logger가 URL째 기록해
   토큰이 로그에 적재됨. 헤더/서브프로토콜 전달 또는 로거 redact로 스펙 수정 필요.

### Plan 2 착수 체크리스트 (최종 리뷰에서 도출)

- 프로토콜 슬라이스 필드는 항상 빈 슬라이스로 초기화(nil→JSON null 방지), Welcome 빈 참여자
  와이어 테스트 포함. 새 메시지 타입마다 와이어 포맷 테스트 추가.
- UpsertBoardMember 경로 첫 수정 시 CreateBoard와 트랜잭션 래핑(WithTx 이미 생성돼 있음).
- protocol Type 필드 상수화(protocol.TypeViewport 등).
- path param은 핸들러 진입 시 uuid.Parse 선검증(handleGetBoard 패턴 유지).
- CI 구성 시: turbo build outputs에 apps/server `bin/**`, packages/protocol lint/check-types 편입,
  check:protocol의 diff 경로에 internal/db 생성물 포함.
- 스키마 후속: FK 보조 인덱스(pins.place_id 등), boards.updated_at 갱신 정책.
- sqlc 널러블 컬럼(Pin.PinnedBy 등)은 pgtype 타입으로 생성됨 — DTO 매핑 시 인지.
- DB 테스트 규칙: t.Parallel 금지, go test -p 1 유지 (testdb.go 주석 참고).
