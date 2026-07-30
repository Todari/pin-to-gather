package protocol_test

import (
	"encoding/json"
	"testing"
	"time"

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
		Type:   protocol.TypeViewport,
		Bounds: protocol.Bounds{MinLat: 1, MinLng: 2, MaxLat: 3, MaxLng: 4},
		Zoom:   12,
	})
	want := `{"type":"viewport","bounds":{"minLat":1,"minLng":2,"maxLat":3,"maxLng":4},"zoom":12}`
	if got != want {
		t.Fatalf("ViewportIn = %s, want %s", got, want)
	}

	got = marshal(t, protocol.CursorOut{
		Type: protocol.TypeCursor, UserID: "u1", Pos: protocol.LatLng{Lat: 37.5, Lng: 127.0},
	})
	want = `{"type":"cursor","userId":"u1","pos":{"lat":37.5,"lng":127}}`
	if got != want {
		t.Fatalf("CursorOut = %s, want %s", got, want)
	}
}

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
		Type:         protocol.TypeWelcome,
		Self:         protocol.User{ID: "u1", Nickname: "n", Color: "#FFFFFF"},
		Participants: []protocol.PresenceEntry{},
	})
	want := `{"type":"welcome","self":{"id":"u1","nickname":"n","color":"#FFFFFF"},"participants":[]}`
	if got != want {
		t.Fatalf("Welcome = %s, want %s", got, want)
	}
}
