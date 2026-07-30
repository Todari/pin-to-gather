package httpapi_test

import (
	"context"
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
	"github.com/jackc/pgx/v5/pgxpool"
)

// newPlacesTestServer는 newTestServer와 달리 페이크 서버와 풀을 테스트에 노출한다
// (CallCount 단언, fetched_at 조작을 위해).
func newPlacesTestServer(t *testing.T) (*httptest.Server, *pgxpool.Pool, *fake.Server) {
	t.Helper()
	pool := testdb.New(t)
	fs := fake.NewServer()
	t.Cleanup(fs.Close)

	cfg := config.Config{
		CORSOrigin:         "http://localhost:3000",
		GooglePlacesAPIKey: "test-google-places-key",
		PlacesBaseURL:      fs.URL(),
	}
	pl := places.New(cfg.PlacesBaseURL, cfg.GooglePlacesAPIKey)
	srv := httpapi.NewServer(cfg, pool, ws.NewManager(time.Minute), pl)
	ts := httptest.NewServer(srv.Router())
	t.Cleanup(ts.Close)
	return ts, pool, fs
}

type placePayload struct {
	GooglePlaceID string `json:"googlePlaceId"`
	Name          string `json:"name"`
	Address       string `json:"address"`
	Location      struct {
		Lat float64 `json:"lat"`
		Lng float64 `json:"lng"`
	} `json:"location"`
	Category string `json:"category"`
}

func TestGetPlaceCacheMissThenHitThenExpiry(t *testing.T) {
	ts, pool, fs := newPlacesTestServer(t)
	me := createUser(t, ts)

	fs.Add(places.Place{
		GooglePlaceID: "ChIJ-test-1",
		Name:          "테스트 카페",
		Address:       "서울 강남구 테헤란로 1",
		Lat:           37.5,
		Lng:           127.0,
		Category:      "cafe",
	})

	// 캐시 미스: Google 조회 후 DB에 저장돼야 한다.
	res := get(t, ts.URL+"/api/places/ChIJ-test-1", me.Token)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("캐시 미스: status = %d, want 200", res.StatusCode)
	}
	var p placePayload
	if err := json.NewDecoder(res.Body).Decode(&p); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if p.GooglePlaceID != "ChIJ-test-1" || p.Name != "테스트 카페" || p.Address != "서울 강남구 테헤란로 1" || p.Category != "cafe" {
		t.Fatalf("응답 불일치: %+v", p)
	}
	if p.Location.Lat != 37.5 || p.Location.Lng != 127.0 {
		t.Fatalf("좌표 불일치: %+v", p.Location)
	}
	if fs.CallCount() != 1 {
		t.Fatalf("캐시 미스 호출 횟수 = %d, want 1", fs.CallCount())
	}

	// 캐시 히트: Google을 다시 호출하지 않는다.
	res2 := get(t, ts.URL+"/api/places/ChIJ-test-1", me.Token)
	if res2.StatusCode != http.StatusOK {
		t.Fatalf("캐시 히트: status = %d, want 200", res2.StatusCode)
	}
	res2.Body.Close()
	if fs.CallCount() != 1 {
		t.Fatalf("캐시 히트인데 호출 횟수 = %d, want 1", fs.CallCount())
	}

	// 30일 경과: fetched_at을 과거로 조작하면 재조회해야 한다.
	if _, err := pool.Exec(context.Background(),
		`UPDATE places SET fetched_at = now() - interval '31 days' WHERE google_place_id = $1`,
		"ChIJ-test-1"); err != nil {
		t.Fatalf("fetched_at 조작 실패: %v", err)
	}
	res3 := get(t, ts.URL+"/api/places/ChIJ-test-1", me.Token)
	if res3.StatusCode != http.StatusOK {
		t.Fatalf("만료 후 재조회: status = %d, want 200", res3.StatusCode)
	}
	res3.Body.Close()
	if fs.CallCount() != 2 {
		t.Fatalf("만료 후 호출 횟수 = %d, want 2", fs.CallCount())
	}
}

func TestGetPlaceNotFound(t *testing.T) {
	ts, _, _ := newPlacesTestServer(t)
	me := createUser(t, ts)

	res := get(t, ts.URL+"/api/places/does-not-exist", me.Token)
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", res.StatusCode)
	}
}

func TestGetPlaceRequiresAuth(t *testing.T) {
	ts, _, _ := newPlacesTestServer(t)

	res := get(t, ts.URL+"/api/places/whatever", "")
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", res.StatusCode)
	}
}

func TestGetPlaceNoKeyReturns503(t *testing.T) {
	pool := testdb.New(t)
	cfg := config.Config{CORSOrigin: "http://localhost:3000"} // GooglePlacesAPIKey 비움
	pl := places.New(cfg.PlacesBaseURL, cfg.GooglePlacesAPIKey)
	srv := httpapi.NewServer(cfg, pool, ws.NewManager(time.Minute), pl)
	ts := httptest.NewServer(srv.Router())
	defer ts.Close()

	me := createUser(t, ts)
	res := get(t, ts.URL+"/api/places/whatever", me.Token)
	if res.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503", res.StatusCode)
	}
	var body struct {
		Error string `json:"error"`
	}
	_ = json.NewDecoder(res.Body).Decode(&body)
	res.Body.Close()
	if body.Error != "장소 검색을 사용할 수 없습니다" {
		t.Fatalf("에러 메시지 = %q", body.Error)
	}
}
