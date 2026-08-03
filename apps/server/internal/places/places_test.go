package places_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Todari/pin-to-gather/apps/server/internal/places"
	"github.com/Todari/pin-to-gather/apps/server/internal/places/fake"
)

func externalID(t *testing.T, name, address string) string {
	t.Helper()
	sum := sha256.Sum256([]byte(name + "|" + address))
	return hex.EncodeToString(sum[:])
}

// rawServer는 지정된 본문을 그대로 돌려주는 최소 서버다 — 실제 네이버 응답 형태를
// 직접 재현해 파싱 규칙(태그 스트립·언이스케이프·roadAddress 폴백·좌표 스케일)을 검증한다.
func rawServer(t *testing.T, body string) *httptest.Server {
	t.Helper()
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(ts.Close)
	return ts
}

func TestSearchTextParsesTagStripAndCoordScale(t *testing.T) {
	body := `{"items":[{"title":"<b>카페</b>어쩌구","roadAddress":"서울 강남구 테헤란로 1","address":"서울 강남구 역삼동 1","mapx":"1270000000","mapy":"375000000","category":"음식점>카페","description":"직접 굽는 <b>빵</b> &amp; 커피","link":"https://map.naver.com/p/entry/place/123"}]}`
	ts := rawServer(t, body)

	c := places.New(ts.URL, "id", "secret")
	got, err := c.SearchText(context.Background(), "카페")
	if err != nil {
		t.Fatalf("SearchText 실패: %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("결과 개수 = %d, want 1", len(got))
	}
	p := got[0]
	if p.Name != "카페어쩌구" {
		t.Fatalf("title 태그 스트립 실패: Name = %q", p.Name)
	}
	if p.Address != "서울 강남구 테헤란로 1" {
		t.Fatalf("roadAddress 우선 실패: Address = %q", p.Address)
	}
	if p.Lng != 127.0 || p.Lat != 37.5 {
		t.Fatalf("좌표 스케일 불일치: lat=%v lng=%v", p.Lat, p.Lng)
	}
	if p.Category != "음식점>카페" {
		t.Fatalf("category 불일치: %q", p.Category)
	}
	if p.Description != "직접 굽는 빵 & 커피" {
		t.Fatalf("description 정규화 실패: %q", p.Description)
	}
	if p.NaverURL != "https://map.naver.com/p/entry/place/123" {
		t.Fatalf("link 파싱 실패: %q", p.NaverURL)
	}
	want := externalID(t, "카페어쩌구", "서울 강남구 테헤란로 1")
	if p.ExternalPlaceID != want {
		t.Fatalf("ExternalPlaceID = %q, want %q", p.ExternalPlaceID, want)
	}
}

func TestSearchTextRejectsUnsafeDetailURL(t *testing.T) {
	body := `{"items":[{"title":"안전 카페","roadAddress":"서울시 강남구","mapx":"1270000000","mapy":"375000000","category":"카페","link":"javascript:alert(1)"}]}`
	ts := rawServer(t, body)

	c := places.New(ts.URL, "id", "secret")
	got, err := c.SearchText(context.Background(), "안전 카페")
	if err != nil {
		t.Fatalf("SearchText 실패: %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("결과 개수 = %d, want 1", len(got))
	}
	if got[0].NaverURL != "" {
		t.Fatalf("안전하지 않은 URL이 남음: %q", got[0].NaverURL)
	}
}

func TestSearchTextUnescapesHTMLEntities(t *testing.T) {
	body := `{"items":[{"title":"<b>스타벅스</b> &amp; 이디야","roadAddress":"서울시 강남구","mapx":"1270000000","mapy":"375000000","category":"카페"}]}`
	ts := rawServer(t, body)

	c := places.New(ts.URL, "id", "secret")
	got, err := c.SearchText(context.Background(), "스타벅스")
	if err != nil {
		t.Fatalf("SearchText 실패: %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("결과 개수 = %d, want 1", len(got))
	}
	if want := "스타벅스 & 이디야"; got[0].Name != want {
		t.Fatalf("언이스케이프 실패: Name = %q, want %q", got[0].Name, want)
	}
}

func TestSearchTextRoadAddressFallback(t *testing.T) {
	body := `{"items":[{"title":"이디야 역삼점","roadAddress":"","address":"서울 강남구 역삼동","mapx":"1270200000","mapy":"375100000","category":"카페"}]}`
	ts := rawServer(t, body)

	c := places.New(ts.URL, "id", "secret")
	got, err := c.SearchText(context.Background(), "이디야")
	if err != nil {
		t.Fatalf("SearchText 실패: %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("결과 개수 = %d, want 1", len(got))
	}
	if want := "서울 강남구 역삼동"; got[0].Address != want {
		t.Fatalf("roadAddress 빈 값 폴백 실패: Address = %q, want %q", got[0].Address, want)
	}
}

func TestSearchTextHeadersAndQuery(t *testing.T) {
	fs := fake.NewServer()
	t.Cleanup(fs.Close)
	fs.Add(places.Place{
		Name:     "스타벅스 강남점",
		Address:  "서울 강남구 테헤란로 1",
		Lat:      37.5,
		Lng:      127.03,
		Category: "cafe",
	})

	c := places.New(fs.URL(), "test-client-id", "test-client-secret")
	results, err := c.SearchText(context.Background(), "강남점")
	if err != nil {
		t.Fatalf("SearchText 실패: %v", err)
	}
	if len(results) != 1 {
		t.Fatalf("결과 개수 = %d, want 1", len(results))
	}
	got := results[0]
	if got.Name != "스타벅스 강남점" || got.Address != "서울 강남구 테헤란로 1" || got.Category != "cafe" {
		t.Fatalf("파싱 결과 불일치: %+v", got)
	}
	if got.Lat != 37.5 || got.Lng != 127.03 {
		t.Fatalf("좌표 불일치: %+v", got)
	}

	req := fs.LastRequest()
	if req == nil {
		t.Fatal("요청이 기록되지 않음")
	}
	if req.Method != http.MethodGet || req.URL.Path != "/v1/search/local.json" {
		t.Fatalf("요청 라인 불일치: %s %s", req.Method, req.URL.Path)
	}
	if got := req.URL.Query().Get("query"); got != "강남점" {
		t.Fatalf("query 파라미터 = %q", got)
	}
	if got := req.URL.Query().Get("display"); got != "5" {
		t.Fatalf("display 파라미터 = %q, want 5", got)
	}
	if got := req.Header.Get("X-Naver-Client-Id"); got != "test-client-id" {
		t.Fatalf("X-Naver-Client-Id 헤더 = %q", got)
	}
	if got := req.Header.Get("X-Naver-Client-Secret"); got != "test-client-secret" {
		t.Fatalf("X-Naver-Client-Secret 헤더 = %q", got)
	}
	if fs.CallCount() != 1 {
		t.Fatalf("호출 횟수 = %d, want 1", fs.CallCount())
	}
}

func TestSearchTextNoMatch(t *testing.T) {
	fs := fake.NewServer()
	t.Cleanup(fs.Close)
	fs.Add(places.Place{Name: "스타벅스 강남점"})

	c := places.New(fs.URL(), "id", "secret")
	results, err := c.SearchText(context.Background(), "존재하지않는장소")
	if err != nil {
		t.Fatalf("SearchText 실패: %v", err)
	}
	if len(results) != 0 {
		t.Fatalf("결과 개수 = %d, want 0", len(results))
	}
}

func TestSearchTextUpstreamError(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	t.Cleanup(ts.Close)

	c := places.New(ts.URL, "id", "secret")
	if _, err := c.SearchText(context.Background(), "x"); err == nil {
		t.Fatal("upstream 5xx인데 에러가 없음")
	}
}
