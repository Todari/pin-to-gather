package httpapi_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/Todari/pin-to-gather/apps/server/internal/config"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi"
	"github.com/Todari/pin-to-gather/apps/server/internal/ws"
)

func TestHealthz(t *testing.T) {
	srv := httpapi.NewServer(config.Config{CORSOrigin: "http://localhost:3000"}, nil, ws.NewManager(time.Minute), nil)
	ts := httptest.NewServer(srv.Router())
	defer ts.Close()

	res, err := http.Get(ts.URL + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", res.StatusCode)
	}
}
