package httpapi

import (
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
	"github.com/Todari/pin-to-gather/apps/server/internal/places"
	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

const placeCacheTTL = 30 * 24 * time.Hour

func toPlace(p db.Place) protocol.Place {
	return protocol.Place{
		GooglePlaceID: p.GooglePlaceID,
		Name:          p.Name,
		Address:       p.Address,
		Location:      protocol.LatLng{Lat: p.Lat, Lng: p.Lng},
		Category:      p.Category,
	}
}

// handleGetPlace: fetched_at이 30일 이내면 DB 캐시를, 아니면 Google Places를 조회해
// upsert 후 반환한다. GooglePlacesAPIKey 미설정(또는 클라이언트 미주입) 시 503.
func (s *Server) handleGetPlace(w http.ResponseWriter, r *http.Request) {
	if s.places == nil || s.cfg.GooglePlacesAPIKey == "" {
		respond.Error(w, http.StatusServiceUnavailable, "장소 검색을 사용할 수 없습니다")
		return
	}

	googlePlaceID := chi.URLParam(r, "googlePlaceID")

	cached, err := s.q.GetPlaceByGoogleID(r.Context(), googlePlaceID)
	if err == nil && time.Since(cached.FetchedAt) <= placeCacheTTL {
		respond.JSON(w, http.StatusOK, toPlace(cached))
		return
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusInternalServerError, "장소 조회에 실패했습니다")
		return
	}

	fetched, err := s.places.Details(r.Context(), googlePlaceID)
	if errors.Is(err, places.ErrNotFound) {
		respond.Error(w, http.StatusNotFound, "장소를 찾을 수 없습니다")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 조회에 실패했습니다")
		return
	}

	saved, err := s.q.UpsertPlace(r.Context(), db.UpsertPlaceParams{
		GooglePlaceID: fetched.GooglePlaceID,
		Name:          fetched.Name,
		Address:       fetched.Address,
		Lat:           fetched.Lat,
		Lng:           fetched.Lng,
		Category:      fetched.Category,
	})
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 저장에 실패했습니다")
		return
	}
	respond.JSON(w, http.StatusOK, toPlace(saved))
}
