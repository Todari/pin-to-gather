package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

func toPlace(p db.Place) protocol.Place {
	return protocol.Place{
		PlaceID:     p.ExternalPlaceID,
		Name:        p.Name,
		Address:     p.Address,
		Location:    protocol.LatLng{Lat: p.Lat, Lng: p.Lng},
		Category:    p.Category,
		Description: p.Description,
		NaverURL:    p.NaverUrl,
	}
}

// handleGetPlace: DB 캐시 전용으로 조회한다(외부 호출 없음, TTL 없음) — 캐시는 검색
// API(handleSearch)가 채운다. 캐시에 없으면 404.
func (s *Server) handleGetPlace(w http.ResponseWriter, r *http.Request) {
	placeID := chi.URLParam(r, "placeID")

	place, err := s.getCachedPlace(r.Context(), s.q, placeID)
	if errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "장소를 찾을 수 없습니다. 먼저 검색해주세요")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 조회에 실패했습니다")
		return
	}
	respond.JSON(w, http.StatusOK, toPlace(place))
}

// getCachedPlace는 DB 캐시에서만 장소를 조회한다(외부 HTTP 호출 없음). q를 인자로 받아
// pins.go의 핀 생성 경로에서도 같은 로직을 재사용한다. 캐시 미스는 pgx.ErrNoRows를 그대로
// 반환하므로, 호출부가 404 메시지를 결정한다.
func (s *Server) getCachedPlace(ctx context.Context, q *db.Queries, placeID string) (db.Place, error) {
	return q.GetPlaceByExternalID(ctx, placeID)
}
