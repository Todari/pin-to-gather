package httpapi_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/Todari/pin-to-gather/apps/server/internal/config"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi"
	"github.com/Todari/pin-to-gather/apps/server/internal/testdb"
	"github.com/Todari/pin-to-gather/apps/server/internal/ws"
)

func get(t *testing.T, url, token string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, url, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestRequireUser(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)

	// /api/me는 미들웨어 검증용 최소 보호 라우트
	if res := get(t, ts.URL+"/api/me", ""); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("토큰 없음: status = %d, want 401", res.StatusCode)
	}
	if res := get(t, ts.URL+"/api/me", "wrong-token"); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("잘못된 토큰: status = %d, want 401", res.StatusCode)
	}
	if res := get(t, ts.URL+"/api/me", me.Token); res.StatusCode != http.StatusOK {
		t.Fatalf("올바른 토큰: status = %d, want 200", res.StatusCode)
	}
}

func TestRequireUserDBError(t *testing.T) {
	pool := testdb.New(t)
	pool.Close()
	srv := httpapi.NewServer(config.Config{CORSOrigin: "http://localhost:3000"}, db.New(pool), ws.NewManager(time.Minute))
	ts := httptest.NewServer(srv.Router())
	defer ts.Close()

	if res := get(t, ts.URL+"/api/me", "any-token"); res.StatusCode != http.StatusInternalServerError {
		t.Fatalf("DB 장애: status = %d, want 500", res.StatusCode)
	}
}
