package httpapi

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

// handleSearch: 보드 검증 → 검색어 검증 → 네이버 지역검색 → 결과 캐시(UpsertPlace) →
// search_logs 기록 → search_activity 발행 순으로 처리한다. 발행은 로그 insert 성공 후에만 한다.
func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	boardID := chi.URLParam(r, "boardID")
	if _, err := uuid.Parse(boardID); err != nil {
		respond.Error(w, http.StatusNotFound, "보드를 찾을 수 없습니다")
		return
	}
	if _, err := s.q.GetBoard(r.Context(), boardID); errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "보드를 찾을 수 없습니다")
		return
	} else if err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 조회에 실패했습니다")
		return
	}

	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if query == "" {
		respond.Error(w, http.StatusBadRequest, "검색어를 입력해주세요")
		return
	}

	if s.places == nil || s.cfg.NaverClientID == "" {
		respond.Error(w, http.StatusServiceUnavailable, "장소 검색을 사용할 수 없습니다")
		return
	}

	found, err := s.places.SearchText(r.Context(), query)
	if err != nil {
		respond.Error(w, http.StatusBadGateway, "장소 검색에 실패했습니다")
		return
	}

	items := make([]protocol.Place, 0, len(found))
	for _, p := range found {
		saved, err := s.q.UpsertPlace(r.Context(), db.UpsertPlaceParams{
			ExternalPlaceID: p.ExternalPlaceID,
			Name:            p.Name,
			Address:         p.Address,
			Lat:             p.Lat,
			Lng:             p.Lng,
			Category:        p.Category,
			Description:     p.Description,
			NaverUrl:        p.NaverURL,
		})
		if err != nil {
			respond.Error(w, http.StatusInternalServerError, "장소 저장에 실패했습니다")
			return
		}
		items = append(items, toPlace(saved))
	}

	me := userFrom(r.Context())
	if err := s.q.InsertSearchLog(r.Context(), db.InsertSearchLogParams{
		BoardID: boardID,
		UserID:  me.ID,
		Query:   query,
	}); err != nil {
		respond.Error(w, http.StatusInternalServerError, "검색 기록 저장에 실패했습니다")
		return
	}

	s.hubs.Broadcast(boardID, mustJSON(protocol.SearchActivity{
		Type:   protocol.TypeSearchActivity,
		UserID: me.ID,
		Query:  query,
		At:     time.Now().UTC(),
	}))

	respond.JSON(w, http.StatusOK, struct {
		Items []protocol.Place `json:"items"`
	}{Items: items})
}
