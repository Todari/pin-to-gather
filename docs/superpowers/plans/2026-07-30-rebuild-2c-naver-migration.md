# 리빌드 Plan 2c/3: 네이버 지역검색 전환 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) 구문.

**Goal:** 장소 검색 프로바이더를 Google Places에서 네이버 지역검색 API로 교체하고, 캐시 정책을 "검색 시 스냅샷"으로 단순화한다 (스펙 2026-07-30 개정 반영).

**Architecture:** `internal/places`를 네이버 지역검색(openapi.naver.com, 카드 불요 무료) 클라이언트로 재작성. 지역검색은 단건 재조회 API가 없고 고유 ID도 없으므로: ID는 서버가 `sha256(title|roadAddress)` hex로 결정 생성, `GET /api/places/{id}`와 핀 생성은 캐시 전용(검색을 거친 장소만 존재 — 실사용 동선과 일치). 이로써 핀 생성 경로의 외부 HTTP 의존이 완전히 사라진다.

**Tech Stack:** 네이버 지역검색 API v1 (X-Naver-Client-Id/Secret 헤더), 기존 Go 스택.

## Global Constraints

- 에러 봉투 `{"error":"한국어"}`, ErrNoRows만 404, 그 외 500; 검색 무키 503 "장소 검색을 사용할 수 없습니다", 네이버 오류 502 "장소 검색에 실패했습니다" (기존 규약 유지)
- 네이버 Client Secret은 서버 전용, 로그·에러·응답 노출 금지
- 와이어 변경: `googlePlaceId` → `placeId` (프론트 미존재라 브레이크 자유) — 와이어 테스트 갱신 필수
- Go 테스트 `-race -p 1`, DB 테스트 t.Parallel 금지, macOS 코드젠 CGO 플래그
- 커밋 컨벤션 + 한국어. 브랜치 `feature/rebuild-2c`(dev에서 분기)

---

### Task 1: 네이버 지역검색 전환 (원자적)

**Files:**
- Rewrite: `apps/server/internal/places/places.go`, `places_test.go`, `fake/fake.go`
- Create: `apps/server/internal/db/migrations/00003_rename_external_place_id.sql`
- Modify: `internal/config/config.go`, `internal/db/queries/places.sql`(+재생성), `protocol/dto.go`, `protocol/protocol_test.go`, `internal/httpapi/{places,pins,search}.go`와 각 테스트, `main.go`, `.env.example`, `apps/server/README.md`(키 안내)
- 재생성: sqlc 생성물, `packages/protocol/src/generated.ts`

**Interfaces (binding):**
- `config.Config`: `GooglePlacesAPIKey` 제거 → `NaverClientID`, `NaverClientSecret` (기본 ""), `PlacesBaseURL` 기본 `https://openapi.naver.com`
- `places.New(baseURL, clientID, clientSecret string) *Client`
- `(*Client).SearchText(ctx, query string) ([]Place, error)` — `GET {base}/v1/search/local.json?query=<q>&display=5`, 헤더 `X-Naver-Client-Id`/`X-Naver-Client-Secret`. `Details` 메서드·`ErrNotFound` 제거(캐시 전용 정책)
- `places.Place{ExternalPlaceID, Name, Address string; Lat, Lng float64; Category string}`
- 응답 파싱: items[]의 `title`(HTML `<b></b>` 스트립 + `html.UnescapeString`), `roadAddress`(빈 값이면 `address` 폴백), `mapx`/`mapy` 문자열 → float/1e7 (mapx=Lng, mapy=Lat), `category`. `ExternalPlaceID = hex(sha256(Name+"|"+Address))` — 스트립·폴백 **후** 계산
- 마이그레이션 00003: `ALTER TABLE places RENAME COLUMN google_place_id TO external_place_id;` (+goose Down 역방향)
- 쿼리: `GetPlaceByGoogleID` → `GetPlaceByExternalID`, `UpsertPlace`는 컬럼명만 갱신
- protocol: `Place.GooglePlaceID` → `PlaceID` (json `placeId`), `UpsertPinRequest.GooglePlaceID` → `PlaceID` (json `placeId`). PinUpserted 와이어 테스트의 want 문자열 갱신
- httpapi:
  - `ensurePlace` 삭제 → `getCachedPlace(ctx, q *db.Queries, placeID string) (db.Place, error)`: GetPlaceByExternalID, ErrNoRows는 호출부에서 404 `"장소를 찾을 수 없습니다. 먼저 검색해주세요"`
  - `handleGetPlace`: 캐시 전용(30일 로직·places 클라이언트 의존·503 경로 제거)
  - `handleUpsertPin`: tx 시작 전 `getCachedPlace`(s.q) → 짧은 tx(UpsertTracePin)는 유지. 외부 HTTP 의존 완전 제거
  - `handleSearch`: 무키 판정 `s.places == nil || cfg.NaverClientID == ""` (Secret도 빈 값이면 503에 포함해도 무방 — 하나로 판정), 나머지 흐름(캐시 upsert→로그→발행) 불변
- `fake.NewServer()`: 네이버 응답 형태(`{"items":[{"title":"<b>카페</b>어쩌구","roadAddress":"...","mapx":"1270000000","mapy":"375000000","category":"..."}]}`)로 재작성, `Add(p places.Place)`(fake가 역변환해 서빙)·`CallCount`·`LastRequest` 유지. 헤더 단언은 X-Naver-*로
- 테스트 갱신: places_test(파싱·태그 스트립·좌표 스케일·헤더·display=5), httpapi places_test(30일 시나리오 삭제 → 검색으로 캐시 생성 후 GET 200 / 미캐시 404), pins_test(장소 준비를 "검색 API 먼저 호출해 캐시 생성" 흐름으로 — 기존 시나리오 (a)-(g)와 멤버십 테스트는 의미 유지), search_test(무키 503 판정 필드 변경 반영)

- [ ] **Step 1**: places 패키지 재작성 (TDD: 파싱·헤더 테스트 RED → 구현 GREEN)
- [ ] **Step 2**: 마이그레이션 00003 + 쿼리·protocol rename + `CGO_CFLAGS="-DHAVE_STRCHRNUL" pnpm --filter server generate` + 와이어 테스트 갱신
- [ ] **Step 3**: httpapi 적응 (getCachedPlace, 캐시 전용 GET, 핀 생성, 검색) + 전 테스트 갱신 → `pnpm --filter server test` 전부 PASS
- [ ] **Step 4**: main.go·.env.example·README 갱신. 루트 `pnpm build && pnpm lint`, `check:protocol`(CGO 플래그) 그린
- [ ] **Step 5**: Commit — `feat: 장소 검색을 네이버 지역검색으로 전환 (캐시 전용 정책)`

## 완료 기준

- 전 스위트 -race PASS(skip 없음), build/lint/check:protocol 그린
- grep으로 `google`이 apps/server 소스에서 사라짐(주석·문서 제외 허용)

## 사용자 준비물 (Plan 3 전)

- 네이버 개발자센터 앱의 Client ID/Secret (검색 API 사용 신청 포함) → `apps/server/.env`
- NCP 지도 ncpKeyId (기존 보유) → Plan 3에서 `NEXT_PUBLIC_NCP_KEY_ID`

---

## 실행 결과 (2026-07-30 완료)

원자적 전환 1커밋(77648ac), 리뷰 클린(Critical/Important 0), 실키 스모크 통과
(실제 네이버 지역검색 5건 파싱 + 검색→핀→즐겨찾기 전체 동선). 키는 apps/server/.env(미추적).
이연: malformed-coordinate 단위 테스트 1건(Plan 3 백로그).
