package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/Todari/pin-to-gather/apps/server/internal/config"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi"
	"github.com/Todari/pin-to-gather/apps/server/internal/places"
	"github.com/Todari/pin-to-gather/apps/server/internal/testdb"
	"github.com/Todari/pin-to-gather/apps/server/internal/ws"
	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

func TestSearchPlaces(t *testing.T) {
	ts, pool, fs := newPlacesTestServer(t)
	me := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "검색 테스트")

	fs.Add(places.Place{
		Name:        "카페 온도",
		Address:     "서울 강남구 1",
		Lat:         37.1,
		Lng:         127.1,
		Category:    "cafe",
		Description: "여행 중 쉬어가기 좋은 카페",
		NaverURL:    "https://map.naver.com/p/entry/place/456",
	})
	fs.Add(places.Place{
		Name:     "카페 온도 2호점",
		Address:  "서울 강남구 2",
		Lat:      37.2,
		Lng:      127.2,
		Category: "cafe",
	})
	fs.Add(places.Place{
		Name:     "전혀 다른 이름",
		Address:  "서울 강남구 3",
		Lat:      37.3,
		Lng:      127.3,
		Category: "restaurant",
	})

	res := get(t, ts.URL+"/api/boards/"+boardID+"/search?q="+url.QueryEscape("카페 온도"), me.Token)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", res.StatusCode)
	}
	var body struct {
		Items []placePayload `json:"items"`
	}
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if len(body.Items) != 2 {
		t.Fatalf("items 개수 = %d, want 2: %+v", len(body.Items), body.Items)
	}
	if body.Items[0].Description != "여행 중 쉬어가기 좋은 카페" ||
		body.Items[0].NaverURL != "https://map.naver.com/p/entry/place/456" {
		t.Fatalf("상세 정보 응답 불일치: %+v", body.Items[0])
	}

	var placeCount int
	if err := pool.QueryRow(context.Background(),
		`SELECT count(*) FROM places WHERE name IN ($1, $2)`,
		"카페 온도", "카페 온도 2호점").Scan(&placeCount); err != nil {
		t.Fatal(err)
	}
	if placeCount != 2 {
		t.Fatalf("캐시된 장소 수 = %d, want 2", placeCount)
	}
	var description, naverURL string
	if err := pool.QueryRow(context.Background(),
		`SELECT description, naver_url FROM places WHERE name = $1`,
		"카페 온도").Scan(&description, &naverURL); err != nil {
		t.Fatal(err)
	}
	if description != "여행 중 쉬어가기 좋은 카페" ||
		naverURL != "https://map.naver.com/p/entry/place/456" {
		t.Fatalf("캐시된 상세 정보 불일치: description=%q naver_url=%q", description, naverURL)
	}

	var logCount int
	var loggedQuery string
	if err := pool.QueryRow(context.Background(),
		`SELECT count(*), max(query) FROM search_logs WHERE board_id = $1 AND user_id = $2`,
		boardID, me.User.ID).Scan(&logCount, &loggedQuery); err != nil {
		t.Fatal(err)
	}
	if logCount != 1 {
		t.Fatalf("검색 로그 행 수 = %d, want 1", logCount)
	}
	if loggedQuery != "카페 온도" {
		t.Fatalf("검색 로그 query = %q", loggedQuery)
	}
}

func TestSearchBroadcastsActivity(t *testing.T) {
	ts, _, fs := newPlacesTestServer(t)
	searcher := createUser(t, ts)
	bob := createUser(t, ts)
	boardID := createBoard(t, ts, searcher.Token, "검색 방송")

	fs.Add(places.Place{
		Name:     "이천 쌀국수",
		Address:  "경기 이천시",
		Lat:      37.0,
		Lng:      127.0,
		Category: "restaurant",
	})

	conn := dialWS(t, ts, boardID, bob.Token)
	readWS(t, conn) // welcome 수신 = 접속 완료

	res := get(t, ts.URL+"/api/boards/"+boardID+"/search?q="+url.QueryEscape("이천"), searcher.Token)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", res.StatusCode)
	}
	res.Body.Close()

	typ, data := readWS(t, conn)
	if typ != protocol.TypeSearchActivity {
		t.Fatalf("search_activity를 받아야 함: %s", data)
	}
	var sa protocol.SearchActivity
	if err := json.Unmarshal(data, &sa); err != nil {
		t.Fatal(err)
	}
	if sa.UserID != searcher.User.ID || sa.Query != "이천" {
		t.Fatalf("search_activity 불일치: %+v", sa)
	}
}

func TestSearchRequiresQuery(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "빈 검색어")

	// 공백만 있는 값은 trim 후 빈 문자열이어야 한다.
	res := get(t, ts.URL+"/api/boards/"+boardID+"/search?q="+url.QueryEscape("   "), me.Token)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", res.StatusCode)
	}
	var body struct {
		Error string `json:"error"`
	}
	_ = json.NewDecoder(res.Body).Decode(&body)
	res.Body.Close()
	if body.Error != "검색어를 입력해주세요" {
		t.Fatalf("에러 메시지 = %q", body.Error)
	}
}

func TestSearchBoardNotFound(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)

	if res := get(t, ts.URL+"/api/boards/00000000-0000-0000-0000-000000000000/search?q=x", me.Token); res.StatusCode != http.StatusNotFound {
		t.Fatalf("없는 보드: status = %d, want 404", res.StatusCode)
	}
	if res := get(t, ts.URL+"/api/boards/not-a-uuid/search?q=x", me.Token); res.StatusCode != http.StatusNotFound {
		t.Fatalf("잘못된 uuid: status = %d, want 404", res.StatusCode)
	}
}

func TestSearchRequiresAuth(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "무인증")

	res := get(t, ts.URL+"/api/boards/"+boardID+"/search?q=x", "")
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", res.StatusCode)
	}
}

func TestSearchNoKeyReturns503(t *testing.T) {
	pool := testdb.New(t)
	cfg := config.Config{CORSOrigin: "http://localhost:3000"} // NaverClientID 비움
	pl := places.New(cfg.PlacesBaseURL, cfg.NaverClientID, cfg.NaverClientSecret)
	srv := httpapi.NewServer(cfg, pool, ws.NewManager(time.Minute), pl)
	ts := httptest.NewServer(srv.Router())
	defer ts.Close()

	me := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "무키")

	res := get(t, ts.URL+"/api/boards/"+boardID+"/search?q=x", me.Token)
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

func TestSearchUpstreamErrorReturns502(t *testing.T) {
	failing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer failing.Close()

	pool := testdb.New(t)
	cfg := config.Config{
		CORSOrigin:        "http://localhost:3000",
		NaverClientID:     "test-client-id",
		NaverClientSecret: "test-client-secret",
		PlacesBaseURL:     failing.URL,
	}
	pl := places.New(cfg.PlacesBaseURL, cfg.NaverClientID, cfg.NaverClientSecret)
	srv := httpapi.NewServer(cfg, pool, ws.NewManager(time.Minute), pl)
	ts := httptest.NewServer(srv.Router())
	defer ts.Close()

	me := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "업스트림 오류")

	res := get(t, ts.URL+"/api/boards/"+boardID+"/search?q=x", me.Token)
	if res.StatusCode != http.StatusBadGateway {
		t.Fatalf("status = %d, want 502", res.StatusCode)
	}
	var body struct {
		Error string `json:"error"`
	}
	_ = json.NewDecoder(res.Body).Decode(&body)
	res.Body.Close()
	if body.Error != "장소 검색에 실패했습니다" {
		t.Fatalf("에러 메시지 = %q", body.Error)
	}
}
