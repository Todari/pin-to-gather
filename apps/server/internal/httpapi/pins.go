package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
	"github.com/Todari/pin-to-gather/apps/server/internal/places"
	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

// mustJSON은 protocol 메시지 마샬 실패를 로그로만 남기고 빈 객체로 대체한다(구조체 고정 필드라
// 사실상 발생하지 않음) — ws/hub.go의 mustMarshal과 동일한 방침을 httpapi 발행 경로에도 맞춘다.
func mustJSON(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		log.Printf("프로토콜 마샬 실패: %v", err)
		return []byte("{}")
	}
	return b
}

// parsePinID는 pinID 파라미터를 파싱한다. 실패 시 404로 응답하고 ok=false를 돌려준다
// (핀 ID는 내부 식별자라 형식 오류와 존재하지 않음을 클라이언트에 구분해 알릴 이유가 없다).
func parsePinID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "pinID"), 10, 64)
	if err != nil {
		respond.Error(w, http.StatusNotFound, "핀을 찾을 수 없습니다")
		return 0, false
	}
	return id, true
}

// requirePinBoardMembership은 pin이 속한 보드의 멤버인지 검사한다. 비멤버는 핀이 없는 것과
// 동일하게 404 "핀을 찾을 수 없습니다"로 응답한다 — 보드 UUID를 모르는 사용자에게 순회로
// 핀 존재 여부가 드러나지 않도록 하는 정보은닉 선택(403이 아님). 실패 시 errMsg로 500 응답.
func (s *Server) requirePinBoardMembership(w http.ResponseWriter, r *http.Request, pin db.Pin, errMsg string) bool {
	me := userFrom(r.Context())
	member, err := s.q.IsBoardMember(r.Context(), db.IsBoardMemberParams{BoardID: pin.BoardID, UserID: me.ID})
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, errMsg)
		return false
	}
	if !member {
		respond.Error(w, http.StatusNotFound, "핀을 찾을 수 없습니다")
		return false
	}
	return true
}

// buildPin은 db.Pin 하나를 응답/발행용 protocol.Pin으로 조립한다. viewerID가 nil이 아니면
// 요청자 기준 FavoritedByMe를 채우고, nil이면 생략한다(브로드캐스트는 요청자 개념이 없음).
func (s *Server) buildPin(ctx context.Context, q *db.Queries, pin db.Pin, viewerID *string) (protocol.Pin, error) {
	place, err := q.GetPlaceByID(ctx, pin.PlaceID)
	if err != nil {
		return protocol.Pin{}, err
	}
	count, err := q.CountFavorites(ctx, pin.ID)
	if err != nil {
		return protocol.Pin{}, err
	}
	out := protocol.Pin{
		ID:            pin.ID,
		BoardID:       pin.BoardID,
		Place:         toPlace(place),
		State:         string(pin.State),
		FirstViewedBy: pin.FirstViewedBy,
		PinnedBy:      pin.PinnedBy,
		PinnedAt:      pin.PinnedAt,
		FavoriteCount: count,
		CreatedAt:     pin.CreatedAt,
	}
	if viewerID != nil {
		fav, err := q.IsFavoritedBy(ctx, db.IsFavoritedByParams{PinID: pin.ID, UserID: *viewerID})
		if err != nil {
			return protocol.Pin{}, err
		}
		out.FavoritedByMe = &fav
	}
	return out, nil
}

func (s *Server) handleListPins(w http.ResponseWriter, r *http.Request) {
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

	me := userFrom(r.Context())
	rows, err := s.q.ListBoardPins(r.Context(), db.ListBoardPinsParams{BoardID: boardID, UserID: me.ID})
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 조회에 실패했습니다")
		return
	}

	items := make([]protocol.Pin, 0, len(rows))
	for _, row := range rows {
		favoritedByMe := row.FavoritedByMe
		items = append(items, protocol.Pin{
			ID:      row.ID,
			BoardID: row.BoardID,
			Place: protocol.Place{
				GooglePlaceID: row.GooglePlaceID,
				Name:          row.Name,
				Address:       row.Address,
				Location:      protocol.LatLng{Lat: row.Lat, Lng: row.Lng},
				Category:      row.Category,
			},
			State:         string(row.State),
			FirstViewedBy: row.FirstViewedBy,
			PinnedBy:      row.PinnedBy,
			PinnedAt:      row.PinnedAt,
			FavoriteCount: row.FavoriteCount,
			FavoritedByMe: &favoritedByMe,
			CreatedAt:     row.CreatedAt,
		})
	}
	respond.JSON(w, http.StatusOK, struct {
		Items []protocol.Pin `json:"items"`
	}{Items: items})
}

// handleUpsertPin: 장소 확보(캐시/Google 조회, 외부 HTTP 포함)는 tx 밖에서 끝내고, place.ID가
// 확보된 뒤에만 UpsertTracePin을 짧은 tx로 커밋한다. 외부 호출을 tx 안에 두면 커넥션을 쥔 채
// Google 응답을 기다리게 되어 풀 고갈 벡터가 되므로 분리한다. 이미 pinned인 장소를 다시
// 방문해도(멱등 POST) UpsertTracePin의 자기 대입 트릭 덕에 pinned가 유지된다.
func (s *Server) handleUpsertPin(w http.ResponseWriter, r *http.Request) {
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

	var body protocol.UpsertPinRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respond.Error(w, http.StatusBadRequest, "잘못된 요청 본문입니다")
		return
	}
	if strings.TrimSpace(body.GooglePlaceID) == "" {
		respond.Error(w, http.StatusBadRequest, "googlePlaceId가 필요합니다")
		return
	}

	if s.places == nil || s.cfg.GooglePlacesAPIKey == "" {
		respond.Error(w, http.StatusServiceUnavailable, "장소 검색을 사용할 수 없습니다")
		return
	}

	me := userFrom(r.Context())

	place, err := s.ensurePlace(r.Context(), s.q, body.GooglePlaceID)
	if errors.Is(err, places.ErrNotFound) {
		respond.Error(w, http.StatusNotFound, "장소를 찾을 수 없습니다")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 조회에 실패했습니다")
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 생성에 실패했습니다")
		return
	}
	defer tx.Rollback(r.Context())
	q := s.q.WithTx(tx)

	pin, err := q.UpsertTracePin(r.Context(), db.UpsertTracePinParams{
		BoardID: boardID, PlaceID: place.ID, FirstViewedBy: me.ID,
	})
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 생성에 실패했습니다")
		return
	}

	if err := tx.Commit(r.Context()); err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 생성에 실패했습니다")
		return
	}

	// 커밋 후 비-tx 커넥션(s.q)으로 조립한다 — 방금 이 요청이 커밋한 데이터라 자기-읽기
	// 정합성은 유지된다.
	out, err := s.buildPin(r.Context(), s.q, pin, &me.ID)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 생성에 실패했습니다")
		return
	}

	s.broadcastPinUpserted(pin.BoardID, out)
	respond.JSON(w, http.StatusCreated, out)
}

func (s *Server) handleSetPinState(w http.ResponseWriter, r *http.Request) {
	pinID, ok := parsePinID(w, r)
	if !ok {
		return
	}

	var body protocol.SetPinStateRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respond.Error(w, http.StatusBadRequest, "잘못된 요청 본문입니다")
		return
	}
	if body.State != string(db.PinStateTrace) && body.State != string(db.PinStatePinned) {
		respond.Error(w, http.StatusBadRequest, "state는 trace 또는 pinned여야 합니다")
		return
	}

	me := userFrom(r.Context())

	existing, err := s.q.GetPin(r.Context(), pinID)
	if errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "핀을 찾을 수 없습니다")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 상태 변경에 실패했습니다")
		return
	}
	if !s.requirePinBoardMembership(w, r, existing, "핀 상태 변경에 실패했습니다") {
		return
	}

	pin, err := s.q.SetPinState(r.Context(), db.SetPinStateParams{
		ID: pinID, State: db.PinState(body.State), PinnedBy: me.ID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "핀을 찾을 수 없습니다")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 상태 변경에 실패했습니다")
		return
	}

	out, err := s.buildPin(r.Context(), s.q, pin, &me.ID)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 상태 변경에 실패했습니다")
		return
	}

	s.broadcastPinUpserted(pin.BoardID, out)
	respond.JSON(w, http.StatusOK, out)
}

// broadcastPinUpserted는 응답용 out을 그대로 재사용하되 FavoritedByMe(요청자 상대적 필드)만
// 제거해 발행한다 — buildPin을 다시 호출하지 않아 place/favorite 조회가 중복되지 않는다.
func (s *Server) broadcastPinUpserted(boardID string, out protocol.Pin) {
	broadcastPin := out
	broadcastPin.FavoritedByMe = nil
	s.hubs.Broadcast(boardID, mustJSON(protocol.PinUpserted{Type: protocol.TypePinUpserted, Pin: broadcastPin}))
}

func (s *Server) handleAddFavorite(w http.ResponseWriter, r *http.Request) {
	s.toggleFavorite(w, r, true)
}

func (s *Server) handleRemoveFavorite(w http.ResponseWriter, r *http.Request) {
	s.toggleFavorite(w, r, false)
}

func (s *Server) toggleFavorite(w http.ResponseWriter, r *http.Request, favorited bool) {
	pinID, ok := parsePinID(w, r)
	if !ok {
		return
	}
	me := userFrom(r.Context())

	pin, err := s.q.GetPin(r.Context(), pinID)
	if errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "핀을 찾을 수 없습니다")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 조회에 실패했습니다")
		return
	}
	if !s.requirePinBoardMembership(w, r, pin, "즐겨찾기 처리에 실패했습니다") {
		return
	}

	if favorited {
		err = s.q.AddFavorite(r.Context(), db.AddFavoriteParams{PinID: pinID, UserID: me.ID})
	} else {
		err = s.q.RemoveFavorite(r.Context(), db.RemoveFavoriteParams{PinID: pinID, UserID: me.ID})
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "즐겨찾기 처리에 실패했습니다")
		return
	}

	count, err := s.q.CountFavorites(r.Context(), pinID)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "즐겨찾기 처리에 실패했습니다")
		return
	}

	s.hubs.Broadcast(pin.BoardID, mustJSON(protocol.FavoriteChanged{
		Type: protocol.TypeFavoriteChanged, PinID: pinID, UserID: me.ID,
		Favorited: favorited, FavoriteCount: count,
	}))
	w.WriteHeader(http.StatusNoContent)
}
