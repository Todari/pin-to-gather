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
	dialExpectStatus(t, ts, boardID,
		[]string{"pintogather-token." + me.Token}, http.StatusBadRequest)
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

func TestBoardScheduleBroadcast(t *testing.T) {
	ts := newTestServer(t)
	owner := createUser(t, ts)
	watcher := createUser(t, ts)
	boardID := createBoard(t, ts, owner.Token, "일정 방송")

	conn := dialWS(t, ts, boardID, watcher.Token)
	readWS(t, conn) // welcome

	res := patchJSON(
		t,
		ts,
		"/api/boards/"+boardID+"/schedule",
		owner.Token,
		`{"startDate":"2026-08-03","endDate":"2026-08-05"}`,
	)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("일정 변경 status = %d, want 200", res.StatusCode)
	}
	res.Body.Close()

	typ, data := readWS(t, conn)
	if typ != protocol.TypeBoardUpdated {
		t.Fatalf("board_updated를 받아야 함: %s", data)
	}
	var updated protocol.BoardUpdated
	if err := json.Unmarshal(data, &updated); err != nil {
		t.Fatal(err)
	}
	if updated.Board.StartDate == nil || *updated.Board.StartDate != "2026-08-03" ||
		updated.Board.EndDate == nil || *updated.Board.EndDate != "2026-08-05" {
		t.Fatalf("board_updated 일정 불일치: %+v", updated.Board)
	}
}
