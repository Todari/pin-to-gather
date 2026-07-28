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
