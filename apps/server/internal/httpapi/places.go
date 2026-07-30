package httpapi

import (
	"context"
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

	place, err := s.ensurePlace(r.Context(), s.q, googlePlaceID)
	if errors.Is(err, places.ErrNotFound) {
		respond.Error(w, http.StatusNotFound, "장소를 찾을 수 없습니다")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 조회에 실패했습니다")
		return
	}
	respond.JSON(w, http.StatusOK, toPlace(place))
}

// ensurePlace는 fetched_at이 30일 이내인 캐시가 있으면 그대로, 아니면 Google Places를
// 조회해 upsert한 뒤 반환한다. q를 인자로 받아 pins.go의 핀 생성 트랜잭션에서도(WithTx로
// 바인딩된 Queries를 넘겨) 같은 로직을 재사용할 수 있게 한다.
func (s *Server) ensurePlace(ctx context.Context, q *db.Queries, googlePlaceID string) (db.Place, error) {
	cached, err := q.GetPlaceByGoogleID(ctx, googlePlaceID)
	if err == nil && time.Since(cached.FetchedAt) <= placeCacheTTL {
		return cached, nil
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return db.Place{}, err
	}

	fetched, err := s.places.Details(ctx, googlePlaceID)
	if err != nil {
		return db.Place{}, err
	}

	return q.UpsertPlace(ctx, db.UpsertPlaceParams{
		GooglePlaceID: fetched.GooglePlaceID,
		Name:          fetched.Name,
		Address:       fetched.Address,
		Lat:           fetched.Lat,
		Lng:           fetched.Lng,
		Category:      fetched.Category,
	})
}
