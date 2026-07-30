package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/Todari/pin-to-gather/apps/server/internal/config"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi"
	"github.com/Todari/pin-to-gather/apps/server/internal/places"
	"github.com/Todari/pin-to-gather/apps/server/internal/places/fake"
	"github.com/Todari/pin-to-gather/apps/server/internal/testdb"
	"github.com/Todari/pin-to-gather/apps/server/internal/ws"
)

type userPayload struct {
	User struct {
		ID       string `json:"id"`
		Nickname string `json:"nickname"`
		Color    string `json:"color"`
	} `json:"user"`
	Token string `json:"token"`
}

func newTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	pool := testdb.New(t)
	fs := fake.NewServer()
	t.Cleanup(fs.Close)
	cfg := config.Config{
		CORSOrigin:        "http://localhost:3000",
		NaverClientID:     "test-naver-client-id",
		NaverClientSecret: "test-naver-client-secret",
		PlacesBaseURL:     fs.URL(),
	}
	pl := places.New(cfg.PlacesBaseURL, cfg.NaverClientID, cfg.NaverClientSecret)
	srv := httpapi.NewServer(cfg, pool, ws.NewManager(time.Minute), pl)
	ts := httptest.NewServer(srv.Router())
	t.Cleanup(ts.Close)
	return ts
}

func createUser(t *testing.T, ts *httptest.Server) userPayload {
	t.Helper()
	res, err := http.Post(ts.URL+"/api/users", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("status = %d, want 201", res.StatusCode)
	}
	var p userPayload
	if err := json.NewDecoder(res.Body).Decode(&p); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestCreateUser(t *testing.T) {
	ts := newTestServer(t)
	p := createUser(t, ts)

	if p.User.ID == "" || p.User.Nickname == "" || p.User.Color == "" {
		t.Fatalf("유저 필드 누락: %+v", p.User)
	}
	if p.Token == "" {
		t.Fatal("토큰 누락")
	}
}
