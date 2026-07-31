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
				PlaceID: "gp1", Name: "카페", Address: "서울",
				Location: protocol.LatLng{Lat: 37.5, Lng: 127}, Category: "cafe",
				Description: "여행자 카페", NaverURL: "https://map.naver.com/p/entry/place/123",
			},
			State: "trace", Bucket: "inbox", PlanningCategory: "other",
			Evaluations:   []protocol.PinEvaluation{},
			FirstViewedBy: "u1", FavoriteCount: 0, CreatedAt: at,
		},
	})
	want := `{"type":"pin_upserted","pin":{"id":7,"boardId":"b1","place":{"placeId":"gp1","name":"카페","address":"서울","location":{"lat":37.5,"lng":127},"category":"cafe","description":"여행자 카페","naverUrl":"https://map.naver.com/p/entry/place/123"},"state":"trace","bucket":"inbox","planningCategory":"other","visitOrder":0,"evaluations":[],"firstViewedBy":"u1","favoriteCount":0,"createdAt":"2026-07-30T00:00:00Z"}}`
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

func TestBoardUpdatedWireFormat(t *testing.T) {
	start, end := "2026-08-03", "2026-08-05"
	at := time.Date(2026, 7, 31, 0, 0, 0, 0, time.UTC)
	got := marshal(t, protocol.BoardUpdated{
		Type: protocol.TypeBoardUpdated,
		Board: protocol.Board{
			ID: "b1", Title: "부산", StartDate: &start, EndDate: &end,
			CreatedAt: at, UpdatedAt: at, Members: []protocol.BoardMember{},
		},
	})
	want := `{"type":"board_updated","board":{"id":"b1","title":"부산","startDate":"2026-08-03","endDate":"2026-08-05","createdAt":"2026-07-31T00:00:00Z","updatedAt":"2026-07-31T00:00:00Z","members":[]}}`
	if got != want {
		t.Fatalf("BoardUpdated = %s, want %s", got, want)
	}
}
