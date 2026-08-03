# server

핀투게더 Go 백엔드.

## 로컬 개발

- `docker compose up -d` (레포 루트) 후 `pnpm dev` / `pnpm test`
- 로컬 Postgres는 호스트 포트 **5436** (5432-5435는 다른 프로젝트가 점유)

## 장소 검색 API 키 (네이버 지역검색)

`.env`에 `NAVER_CLIENT_ID`/`NAVER_CLIENT_SECRET`을 설정해야 검색·핀 생성이 동작한다
(비어 있으면 검색은 503을 반환한다):

1. [네이버 개발자센터](https://developers.naver.com/apps)에서 애플리케이션을 등록하고
   **검색** API(지역) 사용 설정을 추가한다.
2. 발급된 Client ID/Secret을 `apps/server/.env`에 채운다(`.env.example` 참고).
3. `PLACES_BASE_URL`은 기본값(`https://openapi.naver.com`)을 그대로 쓰면 된다 — 테스트에서만
   페이크 서버 URL로 오버라이드한다.

장소 조회(`GET /api/places/{id}`)와 핀 생성은 DB 캐시만 조회한다(외부 호출 없음) — 캐시는
검색 API 호출 시 채워지므로, 핀을 찍기 전에 반드시 검색을 먼저 호출해야 한다.

## 코드 생성 (sqlc + tygo)

macOS에서 `pnpm generate`/`pnpm check:protocol`의 sqlc 단계가 CGO 컴파일 오류(pg_query_go의
strchrnul 충돌)로 실패하면 플래그를 붙여 실행한다 (Linux CI에는 불필요):

```sh
CGO_CFLAGS="-DHAVE_STRCHRNUL" pnpm generate
```
