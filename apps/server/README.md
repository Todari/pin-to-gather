# server

핀투게더 Go 백엔드.

## 로컬 개발

- `docker compose up -d` (레포 루트) 후 `pnpm dev` / `pnpm test`
- 로컬 Postgres는 호스트 포트 **5436** (5432-5435는 다른 프로젝트가 점유)

## 코드 생성 (sqlc + tygo)

macOS에서 `pnpm generate`/`pnpm check:protocol`의 sqlc 단계가 CGO 컴파일 오류(pg_query_go의
strchrnul 충돌)로 실패하면 플래그를 붙여 실행한다 (Linux CI에는 불필요):

```sh
CGO_CFLAGS="-DHAVE_STRCHRNUL" pnpm generate
```
