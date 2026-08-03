// Package fake는 네이버 지역검색 API를 흉내 내는 httptest 기반 페이크 서버다.
// places 클라이언트 테스트와 httpapi 통합 테스트가 공용으로 쓴다.
package fake

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"

	"github.com/Todari/pin-to-gather/apps/server/internal/places"
)

// Server는 등록된 장소 목록에서 이름이 검색어를 포함하는 항목으로 응답하고, 마지막
// 요청(헤더·쿼리)과 총 호출 횟수를 기록한다.
type Server struct {
	mu        sync.Mutex
	places    []places.Place
	callCount int
	lastReq   *http.Request

	ts *httptest.Server
}

func NewServer() *Server {
	s := &Server{}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/search/local.json", s.handleSearch)
	s.ts = httptest.NewServer(mux)
	return s
}

// Add는 검색으로 조회 가능한 장소를 등록한다. ExternalPlaceID는 실제 클라이언트가
// 응답(title/roadAddress)에서 재계산하므로 여기서는 쓰이지 않는다.
func (s *Server) Add(p places.Place) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.places = append(s.places, p)
}

// CallCount는 SearchText 요청 총 호출 횟수다.
func (s *Server) CallCount() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.callCount
}

// LastRequest는 마지막으로 받은 요청의 복제본이다(Header·쿼리 조회 가능).
func (s *Server) LastRequest() *http.Request {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.lastReq
}

func (s *Server) URL() string { return s.ts.URL }
func (s *Server) Close()      { s.ts.Close() }

// record는 요청 본문을 읽어 재독 가능한 형태로 복제하고 헤더·쿼리를 기록한다.
func (s *Server) record(r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	clone := r.Clone(r.Context())
	clone.Body = io.NopCloser(bytes.NewReader(body))

	s.mu.Lock()
	s.callCount++
	s.lastReq = clone
	s.mu.Unlock()
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	s.record(r)

	query := r.URL.Query().Get("query")
	s.mu.Lock()
	var items []naverItem
	for _, p := range s.places {
		if strings.Contains(p.Name, query) {
			items = append(items, toNaverItem(p))
		}
	}
	s.mu.Unlock()

	writeJSON(w, http.StatusOK, struct {
		Items []naverItem `json:"items"`
	}{Items: items})
}

// naverItem은 네이버 지역검색 API 응답 아이템 형태를 흉내 낸다.
type naverItem struct {
	Title       string `json:"title"`
	Address     string `json:"address"`
	RoadAddress string `json:"roadAddress"`
	Mapx        string `json:"mapx"`
	Mapy        string `json:"mapy"`
	Category    string `json:"category"`
	Description string `json:"description"`
	Link        string `json:"link"`
}

// toNaverItem은 Place를 네이버 응답 형태로 역변환한다. title은 실제 API의 검색어
// 강조 표시를 흉내 내 <b></b>로 감싸고(클라이언트의 태그 스트립 검증용), 좌표는
// mapx/mapy 문자열(1e7 스케일 정수)로 되돌린다.
func toNaverItem(p places.Place) naverItem {
	return naverItem{
		Title:       "<b>" + p.Name + "</b>",
		Address:     p.Address,
		RoadAddress: p.Address,
		Mapx:        fmt.Sprintf("%.0f", p.Lng*1e7),
		Mapy:        fmt.Sprintf("%.0f", p.Lat*1e7),
		Category:    p.Category,
		Description: p.Description,
		Link:        p.NaverURL,
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
