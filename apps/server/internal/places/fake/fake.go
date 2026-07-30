// Package fake는 Google Places API(New)를 흉내 내는 httptest 기반 페이크 서버다.
// places 클라이언트 테스트와 httpapi 통합 테스트가 공용으로 쓴다.
package fake

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"

	"github.com/Todari/pin-to-gather/apps/server/internal/places"
)

// Server는 등록된 장소 맵으로 응답하고, 마지막 요청(헤더·바디)과 총 호출 횟수를 기록한다.
type Server struct {
	mu        sync.Mutex
	places    map[string]places.Place
	callCount int
	lastReq   *http.Request

	ts *httptest.Server
}

func NewServer() *Server {
	s := &Server{places: make(map[string]places.Place)}

	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/places:searchText", s.handleSearchText)
	mux.HandleFunc("GET /v1/places/{id}", s.handleDetails)
	s.ts = httptest.NewServer(mux)
	return s
}

// Add는 조회 가능한 장소를 등록한다(GooglePlaceID로 색인).
func (s *Server) Add(p places.Place) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.places[p.GooglePlaceID] = p
}

// CallCount는 SearchText·Details 요청을 합산한 총 호출 횟수다.
func (s *Server) CallCount() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.callCount
}

// LastRequest는 마지막으로 받은 요청의 복제본이다(Header 조회, Body 재독 가능).
func (s *Server) LastRequest() *http.Request {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.lastReq
}

func (s *Server) URL() string { return s.ts.URL }
func (s *Server) Close()      { s.ts.Close() }

// record는 요청 본문을 읽어 반환하고, 헤더·바디를 재독 가능한 형태로 복제해 기록한다.
func (s *Server) record(r *http.Request) []byte {
	body, _ := io.ReadAll(r.Body)
	clone := r.Clone(r.Context())
	clone.Body = io.NopCloser(bytes.NewReader(body))

	s.mu.Lock()
	s.callCount++
	s.lastReq = clone
	s.mu.Unlock()
	return body
}

func (s *Server) handleSearchText(w http.ResponseWriter, r *http.Request) {
	body := s.record(r)

	var reqBody struct {
		TextQuery string `json:"textQuery"`
	}
	_ = json.Unmarshal(body, &reqBody)

	s.mu.Lock()
	var matches []googlePlace
	for _, p := range s.places {
		if strings.Contains(p.Name, reqBody.TextQuery) {
			matches = append(matches, toGooglePlace(p))
		}
	}
	s.mu.Unlock()

	writeJSON(w, http.StatusOK, struct {
		Places []googlePlace `json:"places"`
	}{Places: matches})
}

func (s *Server) handleDetails(w http.ResponseWriter, r *http.Request) {
	s.record(r)

	id := r.PathValue("id")
	s.mu.Lock()
	p, ok := s.places[id]
	s.mu.Unlock()
	if !ok {
		writeJSON(w, http.StatusNotFound, googleError{
			Error: googleErrorBody{
				Code:    http.StatusNotFound,
				Message: "장소를 찾을 수 없습니다",
				Status:  "NOT_FOUND",
			},
		})
		return
	}
	writeJSON(w, http.StatusOK, toGooglePlace(p))
}

// googlePlace는 Google Places API(New) 응답 형태를 흉내 낸다.
type googlePlace struct {
	ID          string `json:"id"`
	DisplayName struct {
		Text string `json:"text"`
	} `json:"displayName"`
	FormattedAddress string `json:"formattedAddress"`
	Location         struct {
		Latitude  float64 `json:"latitude"`
		Longitude float64 `json:"longitude"`
	} `json:"location"`
	PrimaryType string `json:"primaryType"`
}

func toGooglePlace(p places.Place) googlePlace {
	gp := googlePlace{
		ID:               p.GooglePlaceID,
		FormattedAddress: p.Address,
		PrimaryType:      p.Category,
	}
	gp.DisplayName.Text = p.Name
	gp.Location.Latitude = p.Lat
	gp.Location.Longitude = p.Lng
	return gp
}

type googleErrorBody struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Status  string `json:"status"`
}

type googleError struct {
	Error googleErrorBody `json:"error"`
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
