# 리빌드 Plan 2a/3: 실시간 허브 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 보드별 WebSocket 허브(presence: 뷰포트·커서·입퇴장)와 서브프로토콜 인증을 구현하고, REST DTO를 프로토콜 단일 소스에 편입한다.

**Architecture:** `internal/ws`에 HubManager/Hub/Client(gorilla 정석 패턴)를 추가한다. Hub의 run goroutine이 참여자·presence 상태를 소유하고(뮤텍스 없음, 채널로만 접근), 클라이언트는 readPump/writePump 2개 goroutine + 버퍼드 send 채널. WS 인증은 Sec-WebSocket-Protocol 서브프로토콜로 토큰 전달(2026-07-28 스펙 확정). REST DTO(User/Board/Member)는 `apps/server/protocol`로 옮겨 tygo 생성 대상에 편입한다. 스펙: `docs/superpowers/specs/2026-07-28-rebuild-design.md`. 선행: Plan 1 (dev에 머지됨).

**Tech Stack:** Go 1.24+(툴체인 1.25.7), gorilla/websocket, chi, sqlc/pgx, tygo, Postgres 16(도커, 호스트 포트 5436).

## Global Constraints

- 좌표는 항상 `{lat, lng}` 명명 필드. 새 와이어 타입마다 바이트 고정 테스트 추가
- 프로토콜 슬라이스 필드는 항상 빈 슬라이스로 초기화 (nil → JSON `null` 금지)
- 메시지 타입 문자열 리터럴 직접 사용 금지 — `protocol.Type*` 상수만 사용
- Go 테스트는 항상 `go test -race -p 1 ./...` (package.json test 스크립트가 처리). DB 테스트 `t.Parallel()` 금지
- API·WS 핸드셰이크 에러 응답은 항상 `{"error": "<한국어 메시지>"}` JSON. 401/404/500 구분은 기존 미들웨어 규약(pgx.ErrNoRows만 401/404, 그 외 500)
- macOS에서 `pnpm --filter server generate`/`check:protocol`은 `CGO_CFLAGS="-DHAVE_STRCHRNUL"` 필요 (apps/server/README.md)
- 커밋 메시지: `feat:`/`fix:`/`refactor:` + 한국어 요약
- 모든 작업은 `feature/rebuild-2a` 브랜치(dev에서 분기)에서 진행

## File Structure (이 계획이 만드는 것)

```
apps/server/
├── protocol/
│   ├── protocol.go       # 수정: Type 상수, Envelope 추가
│   ├── dto.go            # 신규: REST DTO (CreateUserResponse, Board, BoardMember)
│   └── protocol_test.go  # 수정: Board·Welcome 빈 배열 와이어 테스트 추가
├── internal/ws/          # 신규 패키지
│   ├── client.go         # Client: readPump/writePump, send 버퍼
│   ├── hub.go            # Hub: run goroutine이 상태 소유, 입퇴장·릴레이·유휴 종료
│   ├── manager.go        # Manager: 보드ID→Hub 지연 생성, 유휴 제거, 전체 종료
│   └── hub_test.go       # 네트워크 없는 채널 단위 테스트
├── internal/httpapi/
│   ├── ws.go             # 신규: GET /ws/boards/{boardID} 핸들러 (서브프로토콜 인증)
│   ├── ws_test.go        # 신규: 실제 WS 다이얼 통합 테스트
│   ├── users.go          # 수정: userDTO → protocol.User
│   ├── boards.go         # 수정: boardDTO/memberDTO → protocol.Board/BoardMember
│   ├── server.go         # 수정: NewServer에 *ws.Manager 주입, WS 라우트, upgrader
│   └── middleware.go     # 수정: /api/me 응답을 protocol.User로
└── main.go               # 수정: Manager 생성, 종료 시 허브 드레인
packages/protocol/src/generated.ts  # tygo 재생성 (DTO 포함)
```

Plan 2b(다음 계획)가 이 위에 얹는 것: Places 프록시·핀·즐겨찾기·검색 API와
`SearchActivity`/`PinUpserted`/`FavoriteChanged` 메시지(Hub의 서버발 이벤트 브로드캐스트 소비).

---

### Task 1: 프로토콜 정비 — REST DTO 편입 + Type 상수

**Files:**
- Create: `apps/server/protocol/dto.go`
- Modify: `apps/server/protocol/protocol.go`, `apps/server/protocol/protocol_test.go`, `apps/server/internal/httpapi/users.go`, `apps/server/internal/httpapi/boards.go`, `apps/server/internal/httpapi/server.go` (/api/me 클로저의 toUserDTO → toUser)
- Generated: `packages/protocol/src/generated.ts`

**Interfaces:**
- Consumes: 기존 `protocol.User`, httpapi의 `userDTO`/`boardDTO`/`memberDTO`(제거 대상), `toUserDTO`(제거 대상)
- Produces:
  - `protocol.TypeViewport/TypeCursor/TypeWelcome/TypeUserJoined/TypeUserLeft` (string 상수), `protocol.Envelope{Type string}`
  - `protocol.CreateUserResponse{User User; Token string}`, `protocol.BoardMember{ID,Nickname,Color string; JoinedAt,LastSeenAt time.Time}`, `protocol.Board{ID,Title string; CreatedAt,UpdatedAt time.Time; Members []BoardMember}`
  - `httpapi.toUser(db.User) protocol.User` — Task 3의 WS 핸들러도 사용
  - JSON 태그는 기존 응답과 동일(camelCase) — **API 와이어 포맷 변화 없음**이 이 태스크의 합격 기준

- [ ] **Step 1: 실패하는 테스트 작성** — `protocol/protocol_test.go`에 추가

```go
func TestBoardWireFormat(t *testing.T) {
	at := time.Date(2026, 7, 28, 0, 0, 0, 0, time.UTC)
	got := marshal(t, protocol.Board{
		ID: "b1", Title: "제주", CreatedAt: at, UpdatedAt: at,
		Members: []protocol.BoardMember{},
	})
	want := `{"id":"b1","title":"제주","createdAt":"2026-07-28T00:00:00Z","updatedAt":"2026-07-28T00:00:00Z","members":[]}`
	if got != want {
		t.Fatalf("Board = %s, want %s", got, want)
	}
}

func TestWelcomeEmptyParticipants(t *testing.T) {
	got := marshal(t, protocol.Welcome{
		Type: protocol.TypeWelcome,
		Self: protocol.User{ID: "u1", Nickname: "n", Color: "#FFFFFF"},
		Participants: []protocol.PresenceEntry{},
	})
	want := `{"type":"welcome","self":{"id":"u1","nickname":"n","color":"#FFFFFF"},"participants":[]}`
	if got != want {
		t.Fatalf("Welcome = %s, want %s", got, want)
	}
}
```

(파일 상단 import에 `time` 추가)

- [ ] **Step 2: 실패 확인**

Run: `cd apps/server && go test -race ./protocol/`
Expected: FAIL — `undefined: protocol.Board`, `undefined: protocol.TypeWelcome`

- [ ] **Step 3: 구현**

`protocol/protocol.go`의 패키지 주석 아래에 추가:

```go
// 메시지 타입 상수. 와이어의 type 필드 값 — 문자열 리터럴 직접 사용 금지.
const (
	TypeViewport   = "viewport"
	TypeCursor     = "cursor"
	TypeWelcome    = "welcome"
	TypeUserJoined = "user_joined"
	TypeUserLeft   = "user_left"
)

// Envelope는 수신 메시지의 타입 판별에만 쓴다.
type Envelope struct {
	Type string `json:"type"`
}
```

`protocol/dto.go` 신규:

```go
package protocol

import "time"

// REST API 응답 DTO — Go가 정본, tygo로 TS 타입 생성 (스펙: WS 메시지·API DTO 단일 소스).
// 시간 필드는 RFC3339 문자열로 마샬되므로 TS에선 string이다.

type CreateUserResponse struct {
	User  User   `json:"user"`
	Token string `json:"token"`
}

type BoardMember struct {
	ID         string    `json:"id"`
	Nickname   string    `json:"nickname"`
	Color      string    `json:"color"`
	JoinedAt   time.Time `json:"joinedAt" tstype:"string"`
	LastSeenAt time.Time `json:"lastSeenAt" tstype:"string"`
}

type Board struct {
	ID        string        `json:"id"`
	Title     string        `json:"title"`
	CreatedAt time.Time     `json:"createdAt" tstype:"string"`
	UpdatedAt time.Time     `json:"updatedAt" tstype:"string"`
	Members   []BoardMember `json:"members"`
}
```

`internal/httpapi/users.go` — `userDTO`/`toUserDTO`/`createUserResponse` 정의를 삭제하고 교체:

```go
func toUser(u db.User) protocol.User {
	return protocol.User{ID: u.ID, Nickname: u.Nickname, Color: u.Color}
}
```

핸들러의 응답 생성부를 다음으로 교체 (import에 protocol 추가):

```go
	respond.JSON(w, http.StatusCreated, protocol.CreateUserResponse{User: toUser(u), Token: token})
```

`internal/httpapi/boards.go` — `memberDTO`/`boardDTO` 정의 삭제, `writeBoard`의 조립부를 교체:

```go
	members := make([]protocol.BoardMember, 0, len(rows))
	for _, m := range rows {
		members = append(members, protocol.BoardMember{
			ID: m.ID, Nickname: m.Nickname, Color: m.Color,
			JoinedAt: m.JoinedAt, LastSeenAt: m.LastSeenAt,
		})
	}
	respond.JSON(w, status, protocol.Board{
		ID: board.ID, Title: board.Title,
		CreatedAt: board.CreatedAt, UpdatedAt: board.UpdatedAt,
		Members: members,
	})
```

(import에서 `time` 제거·`protocol` 추가 — DTO 정의가 사라지므로)

`server.go`의 `/api/me` 클로저에서 `toUserDTO` → `toUser`.

- [ ] **Step 4: 통과 확인 (API 와이어 무변화 포함)**

Run: `pnpm --filter server test`
Expected: 전부 PASS — 기존 users/boards 통합 테스트가 그대로 통과해야 한다(JSON 태그가 동일하므로). protocol 신규 테스트 PASS.

- [ ] **Step 5: tygo 재생성 + drift 확인**

```bash
CGO_CFLAGS="-DHAVE_STRCHRNUL" pnpm --filter server generate
pnpm --filter @pin-to-gather/protocol check-types
git diff --stat packages/protocol/src/generated.ts   # Board/BoardMember/CreateUserResponse 추가 확인
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "refactor: REST DTO를 프로토콜 단일 소스로 편입하고 메시지 타입 상수화"
```

---

### Task 2: ws 패키지 — Hub/Client/Manager (네트워크 없는 단위 테스트)

**Files:**
- Create: `apps/server/internal/ws/client.go`, `apps/server/internal/ws/hub.go`, `apps/server/internal/ws/manager.go`, `apps/server/internal/ws/hub_test.go`

**Interfaces:**
- Consumes: `protocol.Type*` 상수, `protocol.Envelope/ViewportIn/CursorIn/ViewportOut/CursorOut/UserJoined/UserLeft/Welcome/PresenceEntry/ViewportState/LatLng/User` (Task 1)
- Produces (Task 3이 소비):
  - `ws.NewManager(idleTimeout time.Duration) *ws.Manager`
  - `(*Manager).Register(boardID string, c *Client) *Hub` — 유휴 종료 레이스를 재시도로 흡수
  - `(*Manager).Shutdown()` — 전체 허브 드레인 (graceful shutdown용)
  - `ws.NewClient(conn *websocket.Conn, user protocol.User) *Client`, `(*Client).Run()` — 펌프 시작, readPump 종료까지 블록
  - Hub 동작 계약: 접속 시 본인에게 `welcome`(participants는 자신 제외, 항상 빈 배열 이상), 유저 첫 접속에 타인들에게 `user_joined`, 마지막 연결 종료에 `user_left`, viewport/cursor는 presence 갱신 후 발신자 제외 릴레이, 송신 버퍼 가득 찬 클라이언트는 제거

- [ ] **Step 1: 의존성**

```bash
cd apps/server && go get github.com/gorilla/websocket
```

- [ ] **Step 2: 실패하는 테스트 작성** — `internal/ws/hub_test.go`

```go
package ws

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

func user(id string) protocol.User {
	return protocol.User{ID: id, Nickname: "테스트 " + id, Color: "#2D9CDB"}
}

// recv는 send 채널에서 메시지 하나를 timeout 안에 읽어 타입과 원문을 돌려준다.
func recv(t *testing.T, c *Client) (string, []byte) {
	t.Helper()
	select {
	case data, ok := <-c.send:
		if !ok {
			return "closed", nil
		}
		var env protocol.Envelope
		if err := json.Unmarshal(data, &env); err != nil {
			t.Fatalf("봉투 파싱 실패: %v (%s)", err, data)
		}
		return env.Type, data
	case <-time.After(2 * time.Second):
		t.Fatal("메시지 수신 타임아웃")
		return "", nil
	}
}

func recvNothing(t *testing.T, c *Client) {
	t.Helper()
	select {
	case data, ok := <-c.send:
		if ok {
			t.Fatalf("수신하면 안 되는 메시지: %s", data)
		}
	case <-time.After(150 * time.Millisecond):
	}
}

func startHub(t *testing.T, idle time.Duration, onIdle func(string)) *Hub {
	t.Helper()
	h := newHub("board-1", idle, onIdle)
	go h.run()
	t.Cleanup(h.Close)
	return h
}

func join(t *testing.T, h *Hub, u protocol.User) *Client {
	t.Helper()
	c := NewClient(nil, u)
	c.hub = h
	if !h.Register(c) {
		t.Fatal("Register 실패")
	}
	return c
}

func TestWelcomeAndJoinBroadcast(t *testing.T) {
	h := startHub(t, time.Hour, nil)

	c1 := join(t, h, user("u1"))
	typ, data := recv(t, c1)
	var w protocol.Welcome
	_ = json.Unmarshal(data, &w)
	if typ != protocol.TypeWelcome || w.Self.ID != "u1" || len(w.Participants) != 0 {
		t.Fatalf("welcome 불일치: %s", data)
	}

	c2 := join(t, h, user("u2"))
	typ, data = recv(t, c1)
	if typ != protocol.TypeUserJoined {
		t.Fatalf("c1이 user_joined를 받아야 함: %s", data)
	}
	_, data = recv(t, c2)
	_ = json.Unmarshal(data, &w)
	if len(w.Participants) != 1 || w.Participants[0].User.ID != "u1" {
		t.Fatalf("c2 welcome에 u1이 있어야 함: %s", data)
	}
}

func TestViewportRelayAndSnapshot(t *testing.T) {
	h := startHub(t, time.Hour, nil)
	c1 := join(t, h, user("u1"))
	recv(t, c1) // welcome
	c2 := join(t, h, user("u2"))
	recv(t, c1) // user_joined u2
	recv(t, c2) // welcome

	vp, _ := json.Marshal(protocol.ViewportIn{
		Type:   protocol.TypeViewport,
		Bounds: protocol.Bounds{MinLat: 33, MinLng: 126, MaxLat: 34, MaxLng: 127},
		Zoom:   12,
	})
	h.Inbound(c2, vp)

	typ, data := recv(t, c1)
	var out protocol.ViewportOut
	_ = json.Unmarshal(data, &out)
	if typ != protocol.TypeViewport || out.UserID != "u2" || out.Bounds.MinLat != 33 {
		t.Fatalf("뷰포트 릴레이 불일치: %s", data)
	}
	recvNothing(t, c2) // 발신자는 자기 메시지를 받지 않는다

	c3 := join(t, h, user("u3"))
	_, data = recv(t, c3)
	var w protocol.Welcome
	_ = json.Unmarshal(data, &w)
	found := false
	for _, p := range w.Participants {
		if p.User.ID == "u2" && p.Viewport != nil && p.Viewport.Zoom == 12 {
			found = true
		}
	}
	if !found {
		t.Fatalf("c3 welcome 스냅샷에 u2 뷰포트가 있어야 함: %s", data)
	}
}

func TestMultiTabLeave(t *testing.T) {
	h := startHub(t, time.Hour, nil)
	c1 := join(t, h, user("u1"))
	recv(t, c1) // welcome
	tabA := join(t, h, user("u2"))
	recv(t, c1) // user_joined u2
	recv(t, tabA)
	tabB := join(t, h, user("u2")) // 같은 유저 두 번째 탭 — user_joined 없어야 함
	recv(t, tabB)

	h.Unregister(tabA)
	recvNothing(t, c1) // 아직 연결이 남았으므로 user_left 없음

	h.Unregister(tabB)
	typ, data := recv(t, c1)
	var left protocol.UserLeft
	_ = json.Unmarshal(data, &left)
	if typ != protocol.TypeUserLeft || left.UserID != "u2" {
		t.Fatalf("user_left u2 기대: %s", data)
	}
}

func TestSlowClientKick(t *testing.T) {
	h := startHub(t, time.Hour, nil)
	slow := join(t, h, user("u1")) // welcome 1건이 버퍼에 남고, 이후 읽지 않는다
	fast := join(t, h, user("u2"))
	recv(t, fast) // welcome

	cur, _ := json.Marshal(protocol.CursorIn{
		Type: protocol.TypeCursor, Pos: protocol.LatLng{Lat: 33, Lng: 126},
	})
	for i := 0; i < sendBufferSize+2; i++ {
		h.Inbound(fast, cur)
	}

	// slow의 send가 결국 닫혀야 한다 (버퍼에 쌓인 것 소진 후 closed)
	deadline := time.After(2 * time.Second)
	for {
		select {
		case _, ok := <-slow.send:
			if !ok {
				goto kicked
			}
		case <-deadline:
			t.Fatal("느린 클라이언트가 제거되지 않음")
		}
	}
kicked:
	// fast는 u1의 user_left를 받는다
	typ, data := recv(t, fast)
	if typ != protocol.TypeUserLeft {
		t.Fatalf("user_left 기대: %s", data)
	}
	_ = data
}

func TestIdleShutdown(t *testing.T) {
	idleCh := make(chan string, 1)
	h := startHub(t, 50*time.Millisecond, func(id string) { idleCh <- id })

	c := join(t, h, user("u1"))
	recv(t, c)
	h.Unregister(c)

	select {
	case id := <-idleCh:
		if id != "board-1" {
			t.Fatalf("boardID = %s", id)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("유휴 종료가 호출되지 않음")
	}
	// 종료된 허브에 Register하면 false
	c2 := NewClient(nil, user("u2"))
	c2.hub = h
	// run goroutine이 done을 닫을 때까지 잠깐 대기 후 확인
	select {
	case <-h.done:
	case <-time.After(2 * time.Second):
		t.Fatal("허브 종료 대기 타임아웃")
	}
	if h.Register(c2) {
		t.Fatal("종료된 허브에 Register가 성공하면 안 됨")
	}
}

func TestManagerIdleRaceRetry(t *testing.T) {
	m := NewManager(30 * time.Millisecond)
	c1 := NewClient(nil, user("u1"))
	h := m.Register("b1", c1)
	recv(t, c1)
	h.Unregister(c1)
	time.Sleep(150 * time.Millisecond) // 유휴 종료 대기

	// 죽은 허브가 맵에서 제거됐고, 새 Register는 새 허브로 성공해야 한다
	c2 := NewClient(nil, user("u2"))
	h2 := m.Register("b1", c2)
	if h2 == h {
		t.Fatal("새 허브가 생성되어야 함")
	}
	if typ, _ := recv(t, c2); typ != protocol.TypeWelcome {
		t.Fatal("새 허브에서 welcome을 받아야 함")
	}
	m.Shutdown()
}
```

- [ ] **Step 3: 실패 확인**

Run: `go test -race ./internal/ws/`
Expected: FAIL — 패키지 미존재 컴파일 에러

- [ ] **Step 4: 구현**

`internal/ws/client.go`:

```go
package ws

import (
	"time"

	"github.com/gorilla/websocket"

	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

const (
	writeWait      = 10 * time.Second
	pongWait       = 60 * time.Second
	pingPeriod     = 30 * time.Second
	maxMessageSize = 4096
	sendBufferSize = 64
)

// Client는 WS 연결 하나. readPump/writePump 두 goroutine이 conn을 나눠 쓰고,
// 허브와는 send 채널(수신)·hub.Inbound(송신)로만 통신한다.
type Client struct {
	hub  *Hub
	conn *websocket.Conn
	user protocol.User
	send chan []byte
}

func NewClient(conn *websocket.Conn, user protocol.User) *Client {
	return &Client{conn: conn, user: user, send: make(chan []byte, sendBufferSize)}
}

// Run은 펌프를 시작하고 연결이 끝날 때까지 블록한다. Manager.Register 후에 호출한다.
func (c *Client) Run() {
	go c.writePump()
	c.readPump()
}

func (c *Client) readPump() {
	defer func() {
		c.hub.Unregister(c)
		_ = c.conn.Close()
	}()
	c.conn.SetReadLimit(maxMessageSize)
	_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		return c.conn.SetReadDeadline(time.Now().Add(pongWait))
	})
	for {
		_, data, err := c.conn.ReadMessage()
		if err != nil {
			return
		}
		c.hub.Inbound(c, data)
	}
}

func (c *Client) writePump() {
	ticker := time.NewTicker(pingPeriod)
	defer func() {
		ticker.Stop()
		_ = c.conn.Close()
	}()
	for {
		select {
		case msg, ok := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if !ok {
				_ = c.conn.WriteMessage(websocket.CloseMessage,
					websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""))
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}
```

`internal/ws/hub.go`:

```go
package ws

import (
	"encoding/json"
	"log"
	"sync"
	"time"

	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

// Hub는 보드 하나의 room. run goroutine이 clients/presence/conns를 단독 소유한다.
// 외부에서는 Register/Unregister/Inbound/Close로만 접근한다 — 뮤텍스 없음.
type Hub struct {
	BoardID string

	register   chan *Client
	unregister chan *Client
	inbound    chan inboundMsg
	closing    chan struct{} // Close() 신호 (외부 → run)
	done       chan struct{} // run 종료 표시 (run → 외부)
	closeOnce  sync.Once

	// run goroutine 소유
	clients  map[*Client]struct{}
	presence map[string]*protocol.PresenceEntry // userID → 최신 상태
	conns    map[string]int                     // userID → 연결 수 (멀티탭)

	idleTimeout time.Duration
	onIdle      func(boardID string)
}

type inboundMsg struct {
	from *Client
	data []byte
}

func newHub(boardID string, idleTimeout time.Duration, onIdle func(string)) *Hub {
	return &Hub{
		BoardID:     boardID,
		register:    make(chan *Client),
		unregister:  make(chan *Client),
		inbound:     make(chan inboundMsg, 256),
		closing:     make(chan struct{}),
		done:        make(chan struct{}),
		clients:     make(map[*Client]struct{}),
		presence:    make(map[string]*protocol.PresenceEntry),
		conns:       make(map[string]int),
		idleTimeout: idleTimeout,
		onIdle:      onIdle,
	}
}

// Register는 허브가 이미 종료됐으면 false를 돌려준다 (Manager가 재시도).
func (h *Hub) Register(c *Client) bool {
	select {
	case h.register <- c:
		return true
	case <-h.done:
		return false
	}
}

func (h *Hub) Unregister(c *Client) {
	select {
	case h.unregister <- c:
	case <-h.done:
	}
}

// Inbound는 가득 차면 드롭한다 — presence는 최신 상태만 의미가 있다.
func (h *Hub) Inbound(c *Client, data []byte) {
	select {
	case h.inbound <- inboundMsg{from: c, data: data}:
	default:
	}
}

func (h *Hub) Close() { h.closeOnce.Do(func() { close(h.closing) }) }

func (h *Hub) run() {
	defer close(h.done)
	idle := time.NewTimer(h.idleTimeout)
	defer idle.Stop()
	for {
		select {
		case c := <-h.register:
			if !idle.Stop() {
				select {
				case <-idle.C:
				default:
				}
			}
			h.addClient(c)
		case c := <-h.unregister:
			h.removeClient(c)
			if len(h.clients) == 0 {
				idle.Reset(h.idleTimeout)
			}
		case m := <-h.inbound:
			h.handleInbound(m)
		case <-idle.C:
			if len(h.clients) == 0 {
				if h.onIdle != nil {
					h.onIdle(h.BoardID)
				}
				return
			}
		case <-h.closing:
			for c := range h.clients {
				h.removeClient(c)
			}
			return
		}
	}
}

func (h *Hub) addClient(c *Client) {
	h.clients[c] = struct{}{}
	h.conns[c.user.ID]++
	if h.conns[c.user.ID] == 1 {
		h.presence[c.user.ID] = &protocol.PresenceEntry{User: c.user}
		h.broadcastExcept(c, mustMarshal(protocol.UserJoined{
			Type: protocol.TypeUserJoined, User: c.user,
		}))
	}
	h.sendOrKick(c, mustMarshal(h.welcomeFor(c)))
}

func (h *Hub) removeClient(c *Client) {
	if _, ok := h.clients[c]; !ok {
		return
	}
	delete(h.clients, c)
	close(c.send)
	h.conns[c.user.ID]--
	if h.conns[c.user.ID] == 0 {
		delete(h.conns, c.user.ID)
		delete(h.presence, c.user.ID)
		h.broadcast(mustMarshal(protocol.UserLeft{
			Type: protocol.TypeUserLeft, UserID: c.user.ID,
		}))
	}
}

func (h *Hub) welcomeFor(c *Client) protocol.Welcome {
	participants := make([]protocol.PresenceEntry, 0, len(h.presence))
	for id, p := range h.presence {
		if id == c.user.ID {
			continue
		}
		participants = append(participants, *p)
	}
	return protocol.Welcome{Type: protocol.TypeWelcome, Self: c.user, Participants: participants}
}

func (h *Hub) handleInbound(m inboundMsg) {
	var env protocol.Envelope
	if err := json.Unmarshal(m.data, &env); err != nil {
		return
	}
	p := h.presence[m.from.user.ID]
	if p == nil {
		return
	}
	switch env.Type {
	case protocol.TypeViewport:
		var in protocol.ViewportIn
		if json.Unmarshal(m.data, &in) != nil {
			return
		}
		p.Viewport = &protocol.ViewportState{Bounds: in.Bounds, Zoom: in.Zoom}
		h.broadcastExcept(m.from, mustMarshal(protocol.ViewportOut{
			Type: protocol.TypeViewport, UserID: m.from.user.ID,
			Bounds: in.Bounds, Zoom: in.Zoom,
		}))
	case protocol.TypeCursor:
		var in protocol.CursorIn
		if json.Unmarshal(m.data, &in) != nil {
			return
		}
		p.Cursor = &protocol.LatLng{Lat: in.Pos.Lat, Lng: in.Pos.Lng}
		h.broadcastExcept(m.from, mustMarshal(protocol.CursorOut{
			Type: protocol.TypeCursor, UserID: m.from.user.ID, Pos: in.Pos,
		}))
	}
}

func (h *Hub) broadcast(msg []byte) {
	for c := range h.clients {
		h.sendOrKick(c, msg)
	}
}

func (h *Hub) broadcastExcept(except *Client, msg []byte) {
	for c := range h.clients {
		if c != except {
			h.sendOrKick(c, msg)
		}
	}
}

// sendOrKick: 송신 버퍼가 가득 찬 클라이언트는 전체를 지연시키므로 제거한다.
func (h *Hub) sendOrKick(c *Client, msg []byte) {
	select {
	case c.send <- msg:
	default:
		h.removeClient(c)
	}
}

func mustMarshal(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		log.Printf("프로토콜 마샬 실패: %v", err)
		return []byte("{}")
	}
	return b
}
```

`internal/ws/manager.go`:

```go
package ws

import (
	"sync"
	"time"
)

// Manager는 보드ID → Hub 맵. 허브는 첫 접속에 만들어지고 유휴 시간이 지나면 제거된다.
type Manager struct {
	mu          sync.Mutex
	hubs        map[string]*Hub
	idleTimeout time.Duration
}

func NewManager(idleTimeout time.Duration) *Manager {
	return &Manager{hubs: make(map[string]*Hub), idleTimeout: idleTimeout}
}

func (m *Manager) get(boardID string) *Hub {
	m.mu.Lock()
	defer m.mu.Unlock()
	if h, ok := m.hubs[boardID]; ok {
		return h
	}
	h := newHub(boardID, m.idleTimeout, m.removeIdle)
	m.hubs[boardID] = h
	go h.run()
	return h
}

func (m *Manager) removeIdle(boardID string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.hubs, boardID)
}

// Register는 유휴 종료 직전의 허브를 잡는 레이스를 재시도로 흡수한다.
func (m *Manager) Register(boardID string, c *Client) *Hub {
	for {
		h := m.get(boardID)
		c.hub = h
		if h.Register(c) {
			return h
		}
		// 죽은 허브였다 — 맵에서 이미 제거됐거나 곧 제거된다. 재시도.
	}
}

// Shutdown은 모든 허브를 닫는다 (클라이언트 send가 닫히며 writePump가 Close 프레임 송신).
func (m *Manager) Shutdown() {
	m.mu.Lock()
	hubs := make([]*Hub, 0, len(m.hubs))
	for _, h := range m.hubs {
		hubs = append(hubs, h)
	}
	m.hubs = make(map[string]*Hub)
	m.mu.Unlock()
	for _, h := range hubs {
		h.Close()
		<-h.done
	}
}
```

주의: `Manager.Register`의 재시도가 성립하려면 유휴 종료 순서가 "맵 제거(onIdle) → run 리턴 → done 닫힘"이어야 한다. `run()`의 idle 분기와 `defer close(h.done)`가 그 순서를 보장한다.

- [ ] **Step 5: 통과 확인**

Run: `go test -race ./internal/ws/` 그리고 `pnpm --filter server test`
Expected: 전부 PASS. `-race` 통과가 핵심 합격 기준.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: 보드별 WebSocket 허브 구현 (presence 스냅샷·멀티탭·유휴 종료·느린 클라이언트 강퇴)"
```

---

### Task 3: WS 엔드포인트 — 서브프로토콜 인증 + 배선 + 통합 테스트

**Files:**
- Create: `apps/server/internal/httpapi/ws.go`, `apps/server/internal/httpapi/ws_test.go`
- Modify: `apps/server/internal/httpapi/server.go` (Server에 hubs·upgrader, WS 라우트), `apps/server/internal/httpapi/users_test.go` (newTestServer에 Manager 주입), `apps/server/internal/httpapi/server_test.go`, `apps/server/main.go` (Manager 생성·드레인)

**Interfaces:**
- Consumes: `ws.NewManager/Register/Shutdown`, `ws.NewClient`, `(*Client).Run` (Task 2), `toUser` (Task 1), `auth.HashToken`, `db.GetUserByTokenHash/GetBoard/UpsertBoardMember`
- Produces:
  - `GET /ws/boards/{boardID}` — 서브프로토콜 `pintogather.v1` + `pintogather-token.<token>` 요구. 토큰 없음/무효 401, 보드 없음 404, 성공 시 업그레이드 후 협상된 서브프로토콜 `pintogather.v1`
  - 접속 성공 시 `board_members` upsert (스펙: WS 참여가 멤버십의 진입점)
  - `httpapi.NewServer(cfg config.Config, q *db.Queries, hubs *ws.Manager) *Server` — **시그니처 변경**
  - 서버 종료 시 허브 드레인

- [ ] **Step 1: 실패하는 테스트 작성** — `internal/httpapi/ws_test.go`

```go
package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

func wsURL(ts *httptest.Server, boardID string) string {
	return "ws" + strings.TrimPrefix(ts.URL, "http") + "/ws/boards/" + boardID
}

func dialWS(t *testing.T, ts *httptest.Server, boardID, token string) *websocket.Conn {
	t.Helper()
	d := websocket.Dialer{
		Subprotocols: []string{"pintogather.v1", "pintogather-token." + token},
	}
	conn, resp, err := d.Dial(wsURL(ts, boardID), nil)
	if err != nil {
		code := 0
		if resp != nil {
			code = resp.StatusCode
		}
		t.Fatalf("다이얼 실패 (status=%d): %v", code, err)
	}
	if resp != nil {
		resp.Body.Close()
	}
	t.Cleanup(func() { _ = conn.Close() })
	if got := conn.Subprotocol(); got != "pintogather.v1" {
		t.Fatalf("협상된 서브프로토콜 = %q", got)
	}
	return conn
}

func dialExpectStatus(t *testing.T, ts *httptest.Server, boardID string, subprotocols []string, want int) {
	t.Helper()
	d := websocket.Dialer{Subprotocols: subprotocols}
	_, resp, err := d.Dial(wsURL(ts, boardID), nil)
	if err == nil {
		t.Fatal("다이얼이 실패해야 함")
	}
	if resp == nil || resp.StatusCode != want {
		code := 0
		if resp != nil {
			code = resp.StatusCode
		}
		t.Fatalf("status = %d, want %d", code, want)
	}
}

func readWS(t *testing.T, conn *websocket.Conn) (string, []byte) {
	t.Helper()
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	_, data, err := conn.ReadMessage()
	if err != nil {
		t.Fatalf("WS 읽기 실패: %v", err)
	}
	var env protocol.Envelope
	if err := json.Unmarshal(data, &env); err != nil {
		t.Fatalf("봉투 파싱 실패: %s", data)
	}
	return env.Type, data
}

func createBoard(t *testing.T, ts *httptest.Server, token, title string) string {
	t.Helper()
	res := postJSON(t, ts, "/api/boards", token, `{"title":"`+title+`"}`)
	defer res.Body.Close()
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("보드 생성 실패: %d", res.StatusCode)
	}
	var b protocol.Board
	_ = json.NewDecoder(res.Body).Decode(&b)
	return b.ID
}

func TestWSAuthAndNotFound(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "WS 인증 테스트")

	dialExpectStatus(t, ts, boardID, []string{"pintogather.v1"}, http.StatusUnauthorized)
	dialExpectStatus(t, ts, boardID,
		[]string{"pintogather.v1", "pintogather-token.wrong"}, http.StatusUnauthorized)
	dialExpectStatus(t, ts, "00000000-0000-0000-0000-000000000000",
		[]string{"pintogather.v1", "pintogather-token." + me.Token}, http.StatusNotFound)
	dialExpectStatus(t, ts, "not-a-uuid",
		[]string{"pintogather.v1", "pintogather-token." + me.Token}, http.StatusNotFound)
}

func TestWSPresenceEndToEnd(t *testing.T) {
	ts := newTestServer(t)
	alice := createUser(t, ts)
	bob := createUser(t, ts)
	boardID := createBoard(t, ts, alice.Token, "presence")

	aConn := dialWS(t, ts, boardID, alice.Token)
	typ, data := readWS(t, aConn)
	var w protocol.Welcome
	_ = json.Unmarshal(data, &w)
	if typ != protocol.TypeWelcome || w.Self.ID != alice.User.ID || len(w.Participants) != 0 {
		t.Fatalf("alice welcome 불일치: %s", data)
	}

	bConn := dialWS(t, ts, boardID, bob.Token)
	typ, data = readWS(t, aConn)
	if typ != protocol.TypeUserJoined {
		t.Fatalf("alice가 user_joined를 받아야 함: %s", data)
	}
	typ, data = readWS(t, bConn)
	_ = json.Unmarshal(data, &w)
	if typ != protocol.TypeWelcome || len(w.Participants) != 1 || w.Participants[0].User.ID != alice.User.ID {
		t.Fatalf("bob welcome에 alice가 있어야 함: %s", data)
	}

	// bob 뷰포트 → alice 수신
	vp, _ := json.Marshal(protocol.ViewportIn{
		Type:   protocol.TypeViewport,
		Bounds: protocol.Bounds{MinLat: 33, MinLng: 126, MaxLat: 34, MaxLng: 127},
		Zoom:   11,
	})
	if err := bConn.WriteMessage(websocket.TextMessage, vp); err != nil {
		t.Fatal(err)
	}
	typ, data = readWS(t, aConn)
	var out protocol.ViewportOut
	_ = json.Unmarshal(data, &out)
	if typ != protocol.TypeViewport || out.UserID != bob.User.ID || out.Zoom != 11 {
		t.Fatalf("뷰포트 릴레이 불일치: %s", data)
	}

	// bob 종료 → alice가 user_left 수신
	_ = bConn.Close()
	typ, data = readWS(t, aConn)
	var left protocol.UserLeft
	_ = json.Unmarshal(data, &left)
	if typ != protocol.TypeUserLeft || left.UserID != bob.User.ID {
		t.Fatalf("user_left 불일치: %s", data)
	}
}

func TestWSJoinUpsertsMembership(t *testing.T) {
	ts := newTestServer(t)
	alice := createUser(t, ts)
	bob := createUser(t, ts)
	boardID := createBoard(t, ts, alice.Token, "멤버십")

	conn := dialWS(t, ts, boardID, bob.Token)
	readWS(t, conn) // welcome 수신 = 접속 완료

	res := get(t, ts.URL+"/api/boards/"+boardID, alice.Token)
	defer res.Body.Close()
	var b protocol.Board
	_ = json.NewDecoder(res.Body).Decode(&b)
	found := false
	for _, m := range b.Members {
		if m.ID == bob.User.ID {
			found = true
		}
	}
	if !found {
		t.Fatalf("bob이 멤버여야 함: %+v", b.Members)
	}
}
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter server test`
Expected: FAIL — `/ws/boards/...` 라우트 미구현(다이얼 404·컴파일 에러 등)

- [ ] **Step 3: 구현**

`internal/httpapi/ws.go`:

```go
package httpapi

import (
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/jackc/pgx/v5"

	"github.com/Todari/pin-to-gather/apps/server/internal/auth"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
	"github.com/Todari/pin-to-gather/apps/server/internal/ws"
)

const (
	wsSubprotocol = "pintogather.v1"
	wsTokenPrefix = "pintogather-token."
)

// handleWS: 인증·보드 검증은 업그레이드 전에 HTTP로 처리한다.
// 토큰은 서브프로토콜로 받는다 — 쿼리스트링은 로그에 남으므로 금지 (스펙 확정).
func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	var token string
	for _, p := range websocket.Subprotocols(r) {
		if strings.HasPrefix(p, wsTokenPrefix) {
			token = strings.TrimPrefix(p, wsTokenPrefix)
		}
	}
	if token == "" {
		respond.Error(w, http.StatusUnauthorized, "인증이 필요합니다")
		return
	}
	u, err := s.q.GetUserByTokenHash(r.Context(), auth.HashToken(token))
	if errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusUnauthorized, "유효하지 않은 토큰입니다")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "인증 처리에 실패했습니다")
		return
	}

	boardID := chi.URLParam(r, "boardID")
	if _, err := uuid.Parse(boardID); err != nil {
		respond.Error(w, http.StatusNotFound, "보드를 찾을 수 없습니다")
		return
	}
	if _, err := s.q.GetBoard(r.Context(), boardID); errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "보드를 찾을 수 없습니다")
		return
	} else if err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 조회에 실패했습니다")
		return
	}
	if err := s.q.UpsertBoardMember(r.Context(), db.UpsertBoardMemberParams{
		BoardID: boardID, UserID: u.ID,
	}); err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 참여에 실패했습니다")
		return
	}

	conn, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return // Upgrade가 이미 에러 응답을 썼다
	}
	client := ws.NewClient(conn, toUser(u))
	s.hubs.Register(boardID, client)
	client.Run()
}
```

`internal/httpapi/server.go` 수정:

```go
type Server struct {
	cfg      config.Config
	q        *db.Queries
	hubs     *ws.Manager
	upgrader websocket.Upgrader
}

func NewServer(cfg config.Config, q *db.Queries, hubs *ws.Manager) *Server {
	return &Server{
		cfg:  cfg,
		q:    q,
		hubs: hubs,
		upgrader: websocket.Upgrader{
			Subprotocols: []string{wsSubprotocol},
			CheckOrigin: func(r *http.Request) bool {
				origin := r.Header.Get("Origin")
				return origin == "" || origin == cfg.CORSOrigin
			},
		},
	}
}
```

`Router()`에 라우트 추가 (`/api` Route 앞이든 뒤든 무관):

```go
	r.Get("/ws/boards/{boardID}", s.handleWS)
```

import에 `websocket`, `ws` 패키지 추가.

`main.go` 수정 — Manager 생성·주입·드레인:

```go
	hubs := ws.NewManager(60 * time.Second)
	srv := httpapi.NewServer(cfg, db.New(pool), hubs)
```

종료부의 `_ = httpSrv.Shutdown(shutdownCtx)` 다음 줄에:

```go
	hubs.Shutdown()
```

(import에 `"github.com/Todari/pin-to-gather/apps/server/internal/ws"` 추가.
http.Server의 graceful shutdown은 hijack된 WS 연결을 기다리지 않으므로 허브 드레인이 별도로 필요하다.)

기존 테스트 시그니처 갱신:
- `users_test.go`의 `newTestServer`: `httpapi.NewServer(config.Config{CORSOrigin: "http://localhost:3000"}, db.New(pool), ws.NewManager(time.Minute))`
- `server_test.go`의 `TestHealthz`: `httpapi.NewServer(config.Config{CORSOrigin: "http://localhost:3000"}, nil, ws.NewManager(time.Minute))`
(각 파일 import에 `time`, `ws` 추가)

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter server test` 그리고 `go vet ./...`
Expected: 전부 PASS (`-race` 포함), vet 클린

- [ ] **Step 5: 수동 스모크 (2클라이언트)**

```bash
# 터미널 1: go run .
# 터미널 2: 유저 2명·보드 1개 생성 후 wscat 또는 간단한 Go 스크립트로 두 연결을 열어
# 한쪽 viewport 전송 → 다른 쪽 수신 확인. (자동 통합 테스트가 이미 커버하므로 선택적)
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: WS 접속 엔드포인트와 서브프로토콜 인증 추가 (멤버십 upsert·허브 드레인)"
```

---

## 완료 기준 (Plan 2a)

- `pnpm --filter server test` 전부 PASS (`-race -p 1`, ws 단위 + WS 통합 포함, skip 없음)
- `pnpm build && pnpm lint` 그린, `pnpm --filter server check:protocol` 통과 (macOS는 CGO 플래그)
- 실서버 기동 후 WS 클라이언트 2개로 viewport 릴레이 육안 확인 가능

## 의도적 이연 (스펙 대비)

- 스펙의 "메시지 타입별 단순 rate limit"은 v1에서 `SetReadLimit(4KB)` + inbound 채널
  포화 시 드롭으로 갈음한다(뷰포트·커서는 최신 값만 의미 있으므로 드롭이 안전).
  클라이언트 측 스로틀(250ms/50ms)은 Plan 3의 useBoardSocket 몫이고, 타입별 서버
  레이트리밋은 남용이 실제 문제가 될 때 추가한다.

## 다음 계획 (Plan 2b)

Places 프록시(30일 캐시)·핀·즐겨찾기·검색 API + `SearchActivity`/`PinUpserted`/`FavoriteChanged`
프로토콜 확장 + Hub에 서버발 이벤트 브로드캐스트 진입점(`BroadcastEvent`) 추가.
인계 체크리스트는 Plan 1 문서 말미 참조 (트랜잭션 래핑, FK 인덱스, boards.updated_at 등).

---

## 실행 결과 및 Plan 2b 인계 (2026-07-30 실행 완료)

3개 태스크 전부 구현·리뷰 완료. 수정 라운드: 멀티탭 self-echo(유저 단위 제외), 킥 테스트
결정화, Manager stopped 플래그(종료-등록 경합), 최종 웨이브 4건(와이어 테스트 상수화,
v1 서브프로토콜 강제 400, welcome 선송신, 테스트 헬퍼 정리).

### Plan 2b 착수 체크리스트 (리뷰에서 도출)

- 서버발 이벤트(핀·검색 브로드캐스트)는 **별도 진입점**으로 — 공유 h.inbound는 드롭 정책이라
  내구성 연산에 부적합. Hub에 BroadcastEvent류 채널 추가.
- 유휴 타이머 재무장을 removeClient 쪽으로 중앙화 (inbound 킥 캐스케이드 경로가 현재
  잉여 Unregister에 의존).
- 요청 DTO({title} 등)의 protocol 편입 여부 결정.
- UpsertBoardMember+CreateBoard 트랜잭션 래핑 (Plan 1 인계 항목 유지).
- 새 메시지 타입(SearchActivity/PinUpserted/FavoriteChanged)마다 와이어 바이트 테스트.

### Plan 3 클라이언트 가이드 (프론트 구현 시 명심)

- welcome은 presence 리셋 스냅샷으로 취급 (재연결 시 전체 교체).
- 미지의 userId에 대한 user_left/viewport/cursor는 방어적으로 무시.
- WS 접속: 서브프로토콜 `["pintogather.v1", "pintogather-token.<token>"]` 둘 다 제시 필수
  (v1 미제시는 400, 토큰 미제시는 401).
