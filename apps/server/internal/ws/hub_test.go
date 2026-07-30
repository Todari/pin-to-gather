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
			t.Fatal("클라이언트가 이미 제거됨 (send 채널 닫힘)")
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

	// self-echo 방지: 같은 유저(u2)의 tabA가 보낸 뷰포트는 다른 유저(c1)에게는 가고
	// 같은 유저의 다른 탭(tabB)에는 가면 안 된다. broadcastExcept가 연결이 아닌
	// 유저 단위로 제외해야 하는 이유.
	vp, _ := json.Marshal(protocol.ViewportIn{
		Type:   protocol.TypeViewport,
		Bounds: protocol.Bounds{MinLat: 33, MinLng: 126, MaxLat: 34, MaxLng: 127},
		Zoom:   10,
	})
	h.Inbound(tabA, vp)
	vpTyp, vpData := recv(t, c1)
	if vpTyp != protocol.TypeViewport {
		t.Fatalf("c1이 뷰포트 릴레이를 받아야 함: %s", vpData)
	}
	recvNothing(t, tabB) // 같은 유저의 다른 탭은 자기 자신의 뷰포트를 받으면 안 됨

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
	// slow는 킥될 때까지 읽지 않는다 — 읽으면 허브의 논블로킹 송신이 매번 성공해
	// 버퍼가 차지 않는다. 킥은 fast가 받는 user_left로 관찰한다(허브가 send를
	// 닫은 뒤에 브로드캐스트하므로 순서가 보장된다).
	if typ, data := recv(t, fast); typ != protocol.TypeUserLeft {
		t.Fatalf("user_left 기대: %s", data)
	}
	// 킥됐으므로 남은 버퍼를 소진하면 closed가 나온다.
	for {
		if _, ok := <-slow.send; !ok {
			break
		}
	}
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

func TestRegisterAfterShutdownRejected(t *testing.T) {
	m := NewManager(time.Minute)
	m.Shutdown()
	c := NewClient(nil, user("u1"))
	if m.Register("b1", c) != nil {
		t.Fatal("Shutdown 이후 Register는 nil이어야 함")
	}
}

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
