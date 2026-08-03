# 리빌드 Plan 2b/3: 장소·핀·검색 API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Google Places 프록시(30일 캐시), 핀 생명주기(흔적→핀→즐겨찾기) API, 보드 검색을 구현하고, 변경 사항을 WS 허브로 실시간 브로드캐스트한다.

**Architecture:** `internal/places`에 Google Places API(New) 클라이언트(베이스 URL 주입식 — 테스트는 httptest 페이크). 핀 뮤테이션은 REST + 트랜잭션(sqlc WithTx), 커밋 후 `ws.Manager.Broadcast`로 보드 허브에 발행(스펙: 영속은 REST, 휘발·알림은 WS). 프로토콜에 Place/Pin DTO와 `search_activity`/`pin_upserted`/`favorite_changed` 메시지 추가. 선행: Plan 2a(dev 머지됨). 스펙: `docs/superpowers/specs/2026-07-28-rebuild-design.md`, 인계: Plan 1·2a 문서 말미.

**Tech Stack:** Go(chi·pgx·sqlc·gorilla), Google Places API (New) v1, tygo, Postgres 16(도커 5436).

## Global Constraints

- 좌표는 `{lat, lng}` 명명 필드. 새 와이어 타입마다 바이트 고정 테스트
- 프로토콜 슬라이스는 빈 슬라이스 초기화, 메시지 타입은 `protocol.Type*` 상수만
- 에러 응답 `{"error":"한국어"}`, pgx.ErrNoRows만 401/404, 그 외 500
- **내구성 연산은 ws의 드롭 채널(inbound) 금지** — 서버발 이벤트는 이번에 추가하는 블로킹 진입점(BroadcastEvent)만 사용
- Google 키는 서버 전용 env(`GOOGLE_PLACES_API_KEY`), 로그·응답에 노출 금지. 테스트는 페이크 서버(키 불요)
- Go 테스트 `go test -race -p 1 ./...`, DB 테스트 `t.Parallel()` 금지
- macOS 코드젠은 `CGO_CFLAGS="-DHAVE_STRCHRNUL"` (apps/server/README.md)
- 커밋 컨벤션 `feat:`/`fix:`/`refactor:` + 한국어. 브랜치 `feature/rebuild-2b`(dev에서 분기)

## File Structure

```
apps/server/
├── protocol/
│   ├── dto.go            # 수정: Place·Pin DTO, 요청 DTO(CreateBoardRequest 등) 추가
│   ├── protocol.go       # 수정: Type 상수 3종 + SearchActivity/PinUpserted/FavoriteChanged
│   └── protocol_test.go  # 수정: 신규 타입 와이어 테스트
├── internal/ws/
│   ├── hub.go            # 수정: events 채널(BroadcastEvent), 유휴 재무장 중앙화
│   ├── manager.go        # 수정: Broadcast(boardID, msg)
│   └── hub_test.go       # 수정: BroadcastEvent·유휴 재무장 테스트
├── internal/places/      # 신규
│   ├── places.go         # Google Places API(New) 클라이언트 (baseURL 주입)
│   ├── places_test.go    # httptest 페이크 대상 단위 테스트
│   └── fake/fake.go      # 테스트용 페이크 Places 서버 (httpapi 테스트도 재사용)
├── internal/config/config.go   # 수정: GooglePlacesAPIKey, PlacesBaseURL
├── internal/db/
│   ├── queries/places.sql, pins.sql, search.sql   # 신규
│   ├── queries/boards.sql                          # 수정 없음 (tx 래핑은 핸들러)
│   └── sqlc.yaml 널러블 override 추가 → 재생성
├── internal/httpapi/
│   ├── places.go, places_test.go     # GET /api/places/{googlePlaceID} (30일 캐시)
│   ├── search.go, search_test.go     # GET /api/boards/{id}/search?q= + 로그 + 발행
│   ├── pins.go, pins_test.go         # 핀·즐겨찾기 CRUD + 발행 + 보드 생성 tx 래핑
│   └── server.go                     # 수정: NewServer(cfg, pool, hubs, places) — pool 주입
└── main.go               # 수정: places 클라이언트 생성·주입
packages/protocol/src/generated.ts    # 재생성
```

---

### Task 1: 프로토콜 확장 — Place·Pin DTO, 메시지 3종, 요청 DTO

**Files:**
- Modify: `apps/server/protocol/protocol.go`, `apps/server/protocol/dto.go`, `apps/server/protocol/protocol_test.go`
- Generated: `packages/protocol/src/generated.ts`, `packages/protocol/src/index.ts` (유니언 확장)

**Interfaces:**
- Produces (이후 태스크·Plan 3이 소비):
  - 상수: `TypeSearchActivity = "search_activity"`, `TypePinUpserted = "pin_upserted"`, `TypeFavoriteChanged = "favorite_changed"`
  - `protocol.Place{GooglePlaceID,Name,Address string; Location LatLng; Category string}` (json: googlePlaceId/name/address/location/category)
  - `protocol.Pin{ID int64; BoardID string; Place Place; State string(tstype 'trace'|'pinned'); FirstViewedBy string; PinnedBy *string(omitempty); PinnedAt *time.Time(omitempty,tstype string); FavoriteCount int64; FavoritedByMe *bool(omitempty); CreatedAt time.Time(tstype string)}` — json 태그는 camelCase (id/boardId/place/state/firstViewedBy/pinnedBy/pinnedAt/favoriteCount/favoritedByMe/createdAt)
  - `protocol.SearchActivity{Type tstype:'search_activity'; UserID string json:"userId"; Query string json:"query"; At time.Time json:"at" tstype:"string"}`
  - `protocol.PinUpserted{Type tstype:'pin_upserted'; Pin Pin json:"pin"}`
  - `protocol.FavoriteChanged{Type tstype:'favorite_changed'; PinID int64 json:"pinId"; UserID string json:"userId"; Favorited bool json:"favorited"; FavoriteCount int64 json:"favoriteCount"}`
  - 요청 DTO: `CreateBoardRequest{Title string json:"title"}`, `UpsertPinRequest{GooglePlaceID string json:"googlePlaceId"}`, `SetPinStateRequest{State string json:"state" tstype:"'trace' | 'pinned'"}`
  - `FavoritedByMe`는 REST 응답에서만 설정(요청자 기준), 브로드캐스트에선 생략 — dto.go 주석으로 명문화
- `index.ts`의 `ServerMessage` 유니언에 SearchActivity/PinUpserted/FavoriteChanged 추가 (`ClientMessage`는 불변)

- [ ] **Step 1: 실패하는 와이어 테스트 작성** — `protocol_test.go`에 추가

```go
func TestSearchActivityWireFormat(t *testing.T) {
	at := time.Date(2026, 7, 30, 0, 0, 0, 0, time.UTC)
	got := marshal(t, protocol.SearchActivity{
		Type: protocol.TypeSearchActivity, UserID: "u1", Query: "성수 카페", At: at,
	})
	want := `{"type":"search_activity","userId":"u1","query":"성수 카페","at":"2026-07-30T00:00:00Z"}`
	if got != want {
		t.Fatalf("SearchActivity = %s, want %s", got, want)
	}
}

func TestPinUpsertedWireFormat(t *testing.T) {
	at := time.Date(2026, 7, 30, 0, 0, 0, 0, time.UTC)
	got := marshal(t, protocol.PinUpserted{
		Type: protocol.TypePinUpserted,
		Pin: protocol.Pin{
			ID: 7, BoardID: "b1",
			Place: protocol.Place{
				GooglePlaceID: "gp1", Name: "카페", Address: "서울",
				Location: protocol.LatLng{Lat: 37.5, Lng: 127}, Category: "cafe",
			},
			State: "trace", FirstViewedBy: "u1", FavoriteCount: 0, CreatedAt: at,
		},
	})
	want := `{"type":"pin_upserted","pin":{"id":7,"boardId":"b1","place":{"googlePlaceId":"gp1","name":"카페","address":"서울","location":{"lat":37.5,"lng":127},"category":"cafe"},"state":"trace","firstViewedBy":"u1","favoriteCount":0,"createdAt":"2026-07-30T00:00:00Z"}}`
	if got != want {
		t.Fatalf("PinUpserted = %s, want %s", got, want)
	}
}

func TestFavoriteChangedWireFormat(t *testing.T) {
	got := marshal(t, protocol.FavoriteChanged{
		Type: protocol.TypeFavoriteChanged, PinID: 7, UserID: "u1", Favorited: true, FavoriteCount: 2,
	})
	want := `{"type":"favorite_changed","pinId":7,"userId":"u1","favorited":true,"favoriteCount":2}`
	if got != want {
		t.Fatalf("FavoriteChanged = %s, want %s", got, want)
	}
}
```

핵심 검증 포인트: PinUpserted의 want에 `pinnedBy`/`pinnedAt`/`favoritedByMe`가 **없어야** 한다(omitempty).

- [ ] **Step 2: 실패 확인** — `go test -race ./protocol/` → undefined 컴파일 에러

- [ ] **Step 3: 구현** — 위 Interfaces 명세대로 상수·구조체 추가. `index.ts`:

```ts
import type {
	CursorIn, CursorOut, FavoriteChanged, PinUpserted, SearchActivity,
	UserJoined, UserLeft, ViewportIn, ViewportOut, Welcome,
} from './generated';

export type ClientMessage = ViewportIn | CursorIn;
export type ServerMessage =
	| Welcome | UserJoined | UserLeft | ViewportOut | CursorOut
	| SearchActivity | PinUpserted | FavoriteChanged;
```

- [ ] **Step 4: 통과 확인** — `pnpm --filter server test` 전부 PASS
- [ ] **Step 5: 재생성** — `CGO_CFLAGS="-DHAVE_STRCHRNUL" pnpm --filter server generate` 후 `pnpm --filter @pin-to-gather/protocol check-types`
- [ ] **Step 6: Commit** — `feat: 장소·핀 프로토콜 타입과 실시간 메시지 3종 추가`

---

### Task 2: Hub 서버발 이벤트 진입점 + 유휴 재무장 중앙화

**Files:**
- Modify: `apps/server/internal/ws/hub.go`, `apps/server/internal/ws/manager.go`, `apps/server/internal/ws/hub_test.go`

**Interfaces:**
- Produces: `(*Manager).Broadcast(boardID string, msg []byte)` — 허브 없으면(접속자 0) no-op, 있으면 전 클라이언트에 송신. HTTP 핸들러(Task 4·5)가 커밋 후 호출.
- Hub 내부: `events chan []byte`(cap 64) + `BroadcastEvent(msg []byte)` — **블로킹 송신**(done 시 탈출). 인계 사항 반영: 내구성 알림은 드롭되는 inbound와 분리.
- 유휴 재무장이 `removeClient`로 중앙화 — inbound 킥 캐스케이드 경로에서도 타이머가 재무장된다 (2a 최종 리뷰 Minor 2).

- [ ] **Step 1: 실패하는 테스트 작성** — `hub_test.go`에 추가

```go
func TestBroadcastEvent(t *testing.T) {
	m := NewManager(time.Hour)
	c1 := NewClient(nil, user("u1"))
	m.Register("board-1", c1)
	recv(t, c1) // welcome

	m.Broadcast("board-1", []byte(`{"type":"pin_upserted","pin":{}}`))
	typ, _ := recv(t, c1)
	if typ != protocol.TypePinUpserted {
		t.Fatalf("pin_upserted 기대, got %s", typ)
	}

	// 허브 없는 보드는 no-op (패닉·블록 없이 리턴)
	m.Broadcast("no-such-board", []byte(`{"type":"pin_upserted"}`))
	m.Shutdown()
}

func TestIdleRearmAfterKick(t *testing.T) {
	idleCh := make(chan string, 1)
	h := startHub(t, 100*time.Millisecond, func(id string) { idleCh <- id })
	slow := join(t, h, user("u1")) // welcome이 버퍼에 남고 읽지 않음
	fast := join(t, h, user("u2"))
	recv(t, fast) // welcome

	cur, _ := json.Marshal(protocol.CursorIn{
		Type: protocol.TypeCursor, Pos: protocol.LatLng{Lat: 1, Lng: 2},
	})
	for i := 0; i < sendBufferSize+2; i++ {
		h.Inbound(fast, cur) // slow 킥 유도
	}
	if typ, _ := recv(t, fast); typ != protocol.TypeUserLeft {
		t.Fatal("slow 킥의 user_left 기대")
	}
	h.Unregister(fast) // 마지막 클라이언트 정상 퇴장

	select {
	case <-idleCh: // 킥 경로 포함 어느 경로로든 비면 유휴 타이머가 재무장돼야 한다
	case <-time.After(2 * time.Second):
		t.Fatal("유휴 종료가 재무장되지 않음")
	}
	_ = slow
}
```

- [ ] **Step 2: 실패 확인** — `go test -race ./internal/ws/` → `m.Broadcast` undefined

- [ ] **Step 3: 구현**

`hub.go`:
1. `events chan []byte` 필드 추가, `newHub`에서 `make(chan []byte, 64)`.
2. 진입점:
```go
// BroadcastEvent는 서버발 알림(핀·검색 등 내구성 이벤트)을 전 클라이언트에 발행한다.
// inbound와 달리 드롭하지 않는다 — 허브가 소화할 때까지 블록(종료 시 탈출).
func (h *Hub) BroadcastEvent(msg []byte) {
	select {
	case h.events <- msg:
	case <-h.done:
	}
}
```
3. `run()` select에 `case msg := <-h.events: h.broadcast(msg)` 추가.
4. 유휴 재무장 중앙화: `idle` 타이머를 Hub 필드(`idleTimer *time.Timer`)로 승격해 `run()` 시작부에서 생성, `removeClient` 말미에 이동:
```go
	if len(h.clients) == 0 {
		h.idleTimer.Reset(h.idleTimeout)
	}
```
unregister 분기의 기존 Reset 제거(중복). register 분기의 stop+drain은 유지하되 `h.idleTimer` 참조로 변경. `idleTimer`는 run goroutine에서만 접근 — 계약 주석 갱신.

`manager.go`:
```go
// Broadcast는 보드 허브가 있으면 msg를 전 클라이언트에 발행한다. 허브 없음(접속자 0)은 no-op.
func (m *Manager) Broadcast(boardID string, msg []byte) {
	m.mu.Lock()
	h, ok := m.hubs[boardID]
	m.mu.Unlock()
	if ok {
		h.BroadcastEvent(msg)
	}
}
```

- [ ] **Step 4: 통과 확인** — `go test -race -count=5 ./internal/ws/` + 전체 스위트
- [ ] **Step 5: Commit** — `feat: 허브에 서버발 이벤트 진입점 추가 및 유휴 재무장 중앙화`

---

### Task 3: Places 클라이언트 + 캐시 + GET /api/places/{googlePlaceID}

**Files:**
- Create: `apps/server/internal/places/places.go`, `apps/server/internal/places/places_test.go`, `apps/server/internal/places/fake/fake.go`, `apps/server/internal/db/queries/places.sql`, `apps/server/internal/httpapi/places.go`, `apps/server/internal/httpapi/places_test.go`
- Modify: `apps/server/internal/config/config.go`, `apps/server/sqlc.yaml`(널러블 override), `apps/server/internal/httpapi/server.go`(**NewServer(cfg, pool, hubs, places)** — pool·places 주입), `apps/server/main.go`, 기존 테스트 3파일의 NewServer 호출부, `apps/server/.env.example`

**Interfaces:**
- `config.Config`에 `GooglePlacesAPIKey string`(기본 ""), `PlacesBaseURL string`(기본 `https://places.googleapis.com`) 추가
- `places.New(baseURL, apiKey string) *Client`, `(*Client).SearchText(ctx, query string) ([]Place, error)`, `(*Client).Details(ctx, googlePlaceID string) (Place, error)`, `places.Place{GooglePlaceID, Name, Address string; Lat, Lng float64; Category string}`. `ErrNotFound` 센티널(Details 404)
- Google Places API(New) 계약: SearchText는 `POST {base}/v1/places:searchText` body `{"textQuery":"...","languageCode":"ko"}`, Details는 `GET {base}/v1/places/{id}?languageCode=ko`. 헤더 `X-Goog-Api-Key`, `X-Goog-FieldMask: id,displayName,formattedAddress,location,primaryType`(SearchText는 `places.` 접두). 응답 필드: `id`, `displayName.text`, `formattedAddress`, `location.latitude/longitude`, `primaryType`
- `fake.NewServer()` — httptest 기반 페이크(등록된 장소 맵으로 응답, 요청 헤더·바디 검증), places·httpapi 테스트 공용
- sqlc: `UpsertPlace :one`(ON CONFLICT(google_place_id) DO UPDATE + fetched_at=now(), RETURNING *), `GetPlaceByGoogleID :one`
- `GET /api/places/{googlePlaceID}` (인증 필요): 캐시에 있고 `fetched_at`이 30일 이내면 DB에서, 아니면 Google 조회→upsert 후 반환. Google 404→우리도 404, 키 미설정→503 `"장소 검색을 사용할 수 없습니다"`. 응답: `protocol.Place`
- `httpapi.toPlace(db.Place) protocol.Place` 헬퍼 — Task 4·5 재사용
- sqlc.yaml에 추가(핀 테이블의 널러블 컬럼 대비, Task 5에서 소비):

```yaml
        - db_type: "uuid"
          nullable: true
          go_type:
            type: "string"
            pointer: true
        - db_type: "timestamptz"
          nullable: true
          go_type:
            type: "time.Time"
            pointer: true
```

- [ ] **Step 1: places 클라이언트 실패 테스트** — 페이크 서버에 장소 1건 등록, SearchText가 그 장소를 파싱해 돌려주는지·헤더(X-Goog-Api-Key, FieldMask)가 실렸는지, Details 정상·404 케이스. 코드는 표준 httptest 패턴 — fake.NewServer가 기록한 마지막 요청 헤더를 노출해 단언한다.
- [ ] **Step 2: RED 확인 → 구현 → GREEN.** places.go는 순수 HTTP 클라이언트(재시도 없음, 타임아웃 10s의 자체 http.Client). 응답 파싱 구조체는 places.go 내부 비공개로.
- [ ] **Step 3: 쿼리 작성 + `pnpm --filter server generate`** (널러블 override 포함 재생성 — 기존 생성물 diff에 places 쿼리만 추가돼야 함)
- [ ] **Step 4: httpapi 통합.** `NewServer(cfg config.Config, pool *pgxpool.Pool, hubs *ws.Manager, pl *places.Client)` 로 시그니처 변경(내부에서 `q: db.New(pool)`, pool은 Task 5의 트랜잭션용으로 보관; pl은 nil 허용 — nil이면 503 경로). 기존 테스트 헬퍼(users_test의 newTestServer, server_test, middleware_test) 갱신: `newTestServer`는 `fake.NewServer()`를 t.Cleanup과 함께 만들어 places 클라이언트를 주입한다. places_test.go: 캐시 미스→Google 조회→DB 저장 확인, 캐시 히트(페이크 호출 카운트 불변), 30일 경과(테스트가 DB의 fetched_at을 `UPDATE places SET fetched_at = now() - interval '31 days'`로 조작)→재조회, 404, 무키 503.
- [ ] **Step 5: main.go** — `pl := places.New(cfg.PlacesBaseURL, cfg.GooglePlacesAPIKey)` (키 비어도 생성; 핸들러가 키 유무로 503 판단), `.env.example`에 두 변수 추가. 전체 검증: `pnpm --filter server test` + `go vet` + 루트 build/lint.
- [ ] **Step 6: Commit** — `feat: Google Places 클라이언트와 30일 캐시 장소 조회 API 추가`

---

### Task 4: 보드 검색 API + search_logs + search_activity 발행

**Files:**
- Create: `apps/server/internal/db/queries/search.sql`(`InsertSearchLog :exec`), `apps/server/internal/httpapi/search.go`, `apps/server/internal/httpapi/search_test.go`

**Interfaces:**
- `GET /api/boards/{boardID}/search?q=<쿼리>` (인증 필요): 보드 검증(404, uuid 선검증), q trim 후 빈 값 400 `"검색어를 입력해주세요"`, places.SearchText 호출, 결과의 각 장소를 `UpsertPlace`로 캐시(검색 결과는 이미 상세 필드를 다 갖고 있으므로), `search_logs` 기록, `hubs.Broadcast(boardID, SearchActivity{UserID, Query, At: time.Now().UTC()})` 발행, 응답 `{"items": []protocol.Place}` (빈 결과는 빈 배열)
- Google 오류는 502 `"장소 검색에 실패했습니다"`, 무키 503 (Task 3과 동일 규약)

- [ ] **Step 1: 실패 테스트** — search_test.go: (a) 정상 검색: 페이크에 장소 2건 등록 → 200 + items 2건 + DB places에 캐시됨 + search_logs에 (board,user,query) 1행 (b) WS 구독자 수신: dialWS로 접속한 다른 유저가 `search_activity`(userId=검색자, query 일치)를 수신 — ws_test.go의 기존 헬퍼(dialWS/readWS/createBoard) 재사용 (c) 빈 q 400 (d) 없는 보드 404 (e) 무인증 401
- [ ] **Step 2: RED → 구현 → GREEN.** 발행은 커밋 후(로그 insert 성공 후) — Broadcast는 허브 부재 시 no-op이므로 (a) 케이스처럼 구독자가 없어도 안전하다는 걸 테스트가 함께 입증.
- [ ] **Step 3: 전체 검증 + Commit** — `feat: 보드 장소 검색 API와 검색 활동 실시간 공유 추가`

---

### Task 5: 핀·즐겨찾기 API (트랜잭션) + 실시간 발행 + 보드 생성 tx 래핑

**Files:**
- Create: `apps/server/internal/db/queries/pins.sql`, `apps/server/internal/httpapi/pins.go`, `apps/server/internal/httpapi/pins_test.go`, `apps/server/internal/db/migrations/00002_fk_indexes.sql` (Plan 1 인계 — FK 보조 인덱스: `pins(place_id)`, `favorites(user_id)`, `board_members(user_id)`, `search_logs(user_id)`; goose Up/Down)
- Modify: `apps/server/internal/httpapi/boards.go`(CreateBoard+UpsertBoardMember를 WithTx로 — Plan 1 인계), `apps/server/internal/httpapi/server.go`(라우트)

**Interfaces:**
- 쿼리(sqlc):
  - `UpsertTracePin :one` — `INSERT INTO pins (board_id, place_id, state, first_viewed_by) VALUES ($1,$2,'trace',$3) ON CONFLICT (board_id, place_id) DO UPDATE SET state = pins.state RETURNING *` (자기 대입으로 기존 행도 RETURNING — 이미 pinned면 pinned 유지)
  - `GetPin :one`(id로, place 조인 없이), `SetPinState :one` — `UPDATE pins SET state=$2, pinned_by = CASE WHEN $2='pinned' THEN $3 END, pinned_at = CASE WHEN $2='pinned' THEN now() END WHERE id=$1 RETURNING *` (trace 전환 시 CASE의 ELSE 생략 = NULL)
  - `AddFavorite :exec`(ON CONFLICT DO NOTHING), `RemoveFavorite :exec`, `CountFavorites :one`, `IsFavoritedBy :one`
  - `ListBoardPins :many` — pins JOIN places + 서브쿼리 favorite_count + EXISTS($2) favorited_by_me, board_id 필터, created_at 정렬
- 라우트(보호 그룹):
  - `GET /api/boards/{boardID}/pins` → `{"items": []protocol.Pin}` (favoritedByMe는 요청자 기준으로 설정)
  - `POST /api/boards/{boardID}/pins` body `UpsertPinRequest{googlePlaceId}` → **tx**: 장소 확보(캐시/Places 조회 — Task 3의 조회 로직 재사용) → UpsertTracePin → 201 `protocol.Pin` + `pin_upserted` 발행(FavoritedByMe 생략)
  - `PATCH /api/pins/{pinID}` body `SetPinStateRequest{state}` → state 검증(trace|pinned 외 400), 404, 갱신 후 200 + `pin_upserted` 발행. 발행·응답용 Pin 조립은 공용 헬퍼 `buildPin(ctx, q, db.Pin, viewerID *string) (protocol.Pin, error)`
  - `PUT /api/pins/{pinID}/favorite` → 204 + `favorite_changed{favorited:true, favoriteCount}` 발행 / `DELETE` → 204 + `favorited:false`
  - pinID는 정수 파싱 실패 시 404
- `handleCreateBoard`를 `pool.Begin`→`q.WithTx`로 래핑(CreateBoard+UpsertBoardMember 원자화)
- 발행 시 boardID: pin 행의 board_id 사용

- [ ] **Step 1: 실패 테스트** — pins_test.go: (a) trace 생성: POST pins → 201 state=trace, GET pins에 1건, place 필드 채워짐 (b) 멱등: 같은 장소 재-POST → 201 & 여전히 1건 (c) pinned 전환: PATCH → state=pinned, pinnedBy=나, pinnedAt 존재; trace 복귀 시 pinnedBy/pinnedAt null (d) 즐겨찾기: PUT → GET pins에서 favoriteCount=1·favoritedByMe=true, 타 유저 GET에선 favoritedByMe=false; DELETE 후 0 (e) WS: 구독자가 pin_upserted(생성·전환)와 favorite_changed를 순서대로 수신, 브로드캐스트 JSON에 favoritedByMe 키 부재 확인 (f) 잘못된 state 400, 없는 pinID 404, 무인증 401 (g) pinned 상태에서 재-POST(trace upsert)해도 pinned 유지
- [ ] **Step 2: RED → 쿼리+generate → 구현 → GREEN** (`-race -p 1` 전체 스위트)
- [ ] **Step 3: 보드 생성 tx 래핑 + 기존 boards 테스트 무수정 통과 확인**
- [ ] **Step 4: 전체 검증(build/lint/check:protocol 포함) + Commit** — `feat: 핀 생명주기·즐겨찾기 API와 실시간 발행 추가`

---

## 완료 기준 (Plan 2b)

- `pnpm --filter server test` 전부 PASS(-race -p 1, 페이크 Places·WS 발행 검증 포함, skip 없음)
- `pnpm build && pnpm lint` 그린, `check:protocol` 통과(macOS는 CGO 플래그)
- 실서버 + 실키(사용자 제공 시): 검색→핀→즐겨찾기 수동 스모크. 키 없으면 페이크로 대체 가능

## 사용자 액션 필요 (Plan 3 전까지)

Google Cloud 프로젝트에서 **Places API (New)** 활성화 후 서버용 API 키 발급 →
`apps/server/.env`의 `GOOGLE_PLACES_API_KEY`. Plan 3에서 지도 렌더링용 브라우저 키
(Maps JavaScript API, 도메인 제한)가 하나 더 필요하다.

## 다음 계획 (Plan 3)

apps/web 재작성(@vis.gl/react-google-maps, zustand presence, TanStack Query), 클라이언트
스로틀(뷰포트 250ms·커서 50ms), Playwright 멀티컨텍스트 스모크, GitHub Actions CI
(tygo·sqlc drift 체크, turbo build outputs, packages/protocol 편입).
클라이언트 가이드는 Plan 2a 문서 말미 참조.

---

## 실행 결과 및 Plan 3 인계 (2026-07-30 실행 완료)

5개 태스크 전부 구현·리뷰 완료(Task 2·5는 opus 심층 리뷰). 최종 웨이브: CreateBoardRequest
연결, 검색 발행 mustJSON 통일.

### Plan 3 전 fast-follow 커밋 (서버, 착수 전 필수)

1. **핀 뮤테이션 멤버십 검사**: PATCH /pins/{id}·favorite 라우트가 정수 ID 순회로 모르는
   보드의 핀을 조작 가능 — 핀 로드 후 board_members 존재 검사 추가 (컨트롤러 판정:
   스펙의 "UUID를 아는 사람만" 모델 복원, 라우트·와이어 무변경).
2. **POST 핀 tx 분리**: 장소 확보(외부 HTTP 포함)를 tx 밖으로, UpsertTracePin만 짧은 tx로
   (풀 고갈 벡터 제거 — opus 리뷰 판정).

### Plan 3 클라이언트 가이드 (2a 가이드에 추가)

- `pin_upserted`는 행위자 본인에게도 온다. 브로드캐스트엔 `favoritedByMe` 키가 없으므로
  통째 치환하면 로컬 값이 undefined로 덮인다 — 기존 값 보존 병합할 것.
- `favorite_changed`는 델타가 아니라 스냅샷(favoriteCount 절대값 + 행위자 최종 상태) —
  멱등 반영.
- 검색 결과는 이미 서버가 places 캐시에 저장하므로 핀 POST는 googlePlaceId만 보내면 됨.

### Plan 3 백로그 (하드닝·정리)

- q 길이 상한 + 검색 rate limit (Google 과금 방어), WS 메시지 타입별 rate limit
- 키 미설정 시 캐시 히트도 503인 문제, 502/500 업스트림 오류 코드 통일
- ListBoardPins ORDER BY에 p.id 타이브레이커, packages/protocol CI 편입(prettier 포함)
- 운영 데이터 축적 후 인덱스 마이그레이션은 CONCURRENTLY

- (fast-follow에서 확정) 핀 뮤테이션은 board_members 멤버십 필요 — 클라이언트는 보드 진입 시
  WS를 먼저 연결한 뒤 핀 조작 UI를 활성화할 것 (생성은 UUID capability로 가능하나 조작은 멤버 한정).
