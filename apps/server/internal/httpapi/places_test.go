package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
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
// (CallCount 단언, 검색을 통한 캐시 시딩을 위해).
func newPlacesTestServer(t *testing.T) (*httptest.Server, *pgxpool.Pool, *fake.Server) {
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
	return ts, pool, fs
}

type placePayload struct {
	PlaceID  string `json:"placeId"`
	Name     string `json:"name"`
	Address  string `json:"address"`
	Location struct {
		Lat float64 `json:"lat"`
		Lng float64 `json:"lng"`
	} `json:"location"`
	Category    string `json:"category"`
	Description string `json:"description"`
	NaverURL    string `json:"naverUrl"`
}

// seedPlace는 fs에 장소를 등록하고 boardID에서 검색 API를 호출해 DB 캐시를 채운 뒤, 검색
// 결과에서 해당 장소의 payload(실제 계산된 PlaceID 포함)를 반환한다. 캐시 전용 정책에서는
// GET /api/places/{id}·POST pins가 외부를 호출하지 않으므로, 테스트도 먼저 검색으로 캐시를
// 만들어야 한다.
func seedPlace(t *testing.T, ts *httptest.Server, token, boardID string, fs *fake.Server, p places.Place) placePayload {
	t.Helper()
	fs.Add(p)

	res := get(t, ts.URL+"/api/boards/"+boardID+"/search?q="+url.QueryEscape(p.Name), token)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("장소 시딩(검색) status = %d, want 200", res.StatusCode)
	}
	defer res.Body.Close()
	var body struct {
		Items []placePayload `json:"items"`
	}
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	for _, item := range body.Items {
		if item.Name == p.Name {
			return item
		}
	}
	t.Fatalf("검색 결과에서 %q를 찾지 못함: %+v", p.Name, body.Items)
	return placePayload{}
}

func TestGetPlaceViaCacheAfterSearch(t *testing.T) {
	ts, _, fs := newPlacesTestServer(t)
	me := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "장소 캐시 테스트")

	seeded := seedPlace(t, ts, me.Token, boardID, fs, places.Place{
		Name:        "테스트 카페",
		Address:     "서울 강남구 테헤란로 1",
		Lat:         37.5,
		Lng:         127.0,
		Category:    "cafe",
		Description: "직접 로스팅하는 여행자 카페",
		NaverURL:    "https://map.naver.com/p/entry/place/123",
	})
	if fs.CallCount() != 1 {
		t.Fatalf("검색 호출 횟수 = %d, want 1", fs.CallCount())
	}

	// 캐시 조회: DB에서만 읽으므로 외부 호출 횟수가 늘지 않는다.
	res := get(t, ts.URL+"/api/places/"+seeded.PlaceID, me.Token)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("캐시 조회: status = %d, want 200", res.StatusCode)
	}
	var p placePayload
	if err := json.NewDecoder(res.Body).Decode(&p); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if p.PlaceID != seeded.PlaceID || p.Name != "테스트 카페" || p.Address != "서울 강남구 테헤란로 1" || p.Category != "cafe" {
		t.Fatalf("응답 불일치: %+v", p)
	}
	if p.Location.Lat != 37.5 || p.Location.Lng != 127.0 {
		t.Fatalf("좌표 불일치: %+v", p.Location)
	}
	if p.Description != "직접 로스팅하는 여행자 카페" || p.NaverURL != "https://map.naver.com/p/entry/place/123" {
		t.Fatalf("상세 정보 불일치: %+v", p)
	}
	if fs.CallCount() != 1 {
		t.Fatalf("캐시 조회 후 호출 횟수 = %d, want 1(검색에서만 증가)", fs.CallCount())
	}

	// 반복 조회해도 외부 호출은 늘지 않는다.
	res2 := get(t, ts.URL+"/api/places/"+seeded.PlaceID, me.Token)
	if res2.StatusCode != http.StatusOK {
		t.Fatalf("재조회: status = %d, want 200", res2.StatusCode)
	}
	res2.Body.Close()
	if fs.CallCount() != 1 {
		t.Fatalf("재조회 후 호출 횟수 = %d, want 1", fs.CallCount())
	}
}

func TestGetPlaceNotFound(t *testing.T) {
	ts, _, _ := newPlacesTestServer(t)
	me := createUser(t, ts)

	res := get(t, ts.URL+"/api/places/does-not-exist", me.Token)
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", res.StatusCode)
	}
	var body struct {
		Error string `json:"error"`
	}
	_ = json.NewDecoder(res.Body).Decode(&body)
	res.Body.Close()
	if body.Error != "장소를 찾을 수 없습니다. 먼저 검색해주세요" {
		t.Fatalf("에러 메시지 = %q", body.Error)
	}
}

func TestGetPlaceRequiresAuth(t *testing.T) {
	ts, _, _ := newPlacesTestServer(t)

	res := get(t, ts.URL+"/api/places/whatever", "")
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", res.StatusCode)
	}
}
