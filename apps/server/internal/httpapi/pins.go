package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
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
	evaluationRows, err := q.ListPinEvaluations(ctx, pin.ID)
	if err != nil {
		return protocol.Pin{}, err
	}
	evaluations := make([]protocol.PinEvaluation, 0, len(evaluationRows))
	for _, row := range evaluationRows {
		evaluations = append(evaluations, toPinEvaluation(
			row.UserID, row.Nickname, row.Color, row.Reaction, row.Note, row.UpdatedAt,
		))
	}
	var savedBy *protocol.User
	if pin.PinnedBy != nil {
		user, err := q.GetUserByID(ctx, *pin.PinnedBy)
		if err != nil {
			return protocol.Pin{}, err
		}
		value := toUser(user)
		savedBy = &value
	}
	out := protocol.Pin{
		ID:                pin.ID,
		BoardID:           pin.BoardID,
		Place:             toPlace(place),
		State:             string(pin.State),
		Bucket:            pin.Bucket,
		PlanningCategory:  pin.PlanningCategory,
		PlanningUpdatedBy: pin.PlanningUpdatedBy,
		PlanningUpdatedAt: pin.PlanningUpdatedAt,
		VisitOrder:        pin.VisitOrder,
		ScheduledDate:     protocolDate(pin.ScheduledDate),
		CompletedAt:       pin.CompletedAt,
		Evaluations:       evaluations,
		FirstViewedBy:     pin.FirstViewedBy,
		PinnedBy:          pin.PinnedBy,
		SavedBy:           savedBy,
		PinnedAt:          pin.PinnedAt,
		FavoriteCount:     count,
		CreatedAt:         pin.CreatedAt,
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
	evaluationRows, err := s.q.ListBoardPinEvaluations(r.Context(), boardID)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 평가 조회에 실패했습니다")
		return
	}
	evaluationsByPin := make(map[int64][]protocol.PinEvaluation)
	for _, row := range evaluationRows {
		evaluationsByPin[row.PinID] = append(evaluationsByPin[row.PinID], toPinEvaluation(
			row.UserID, row.Nickname, row.Color, row.Reaction, row.Note, row.UpdatedAt,
		))
	}
	saverRows, err := s.q.ListBoardPinSavers(r.Context(), boardID)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "핀 저장자 조회에 실패했습니다")
		return
	}
	saversByPin := make(map[int64]*protocol.User, len(saverRows))
	for _, row := range saverRows {
		value := protocol.User{ID: row.UserID, Nickname: row.Nickname, Color: row.Color}
		saversByPin[row.PinID] = &value
	}

	items := make([]protocol.Pin, 0, len(rows))
	for _, row := range rows {
		favoritedByMe := row.FavoritedByMe
		items = append(items, protocol.Pin{
			ID:                row.ID,
			BoardID:           row.BoardID,
			Bucket:            row.Bucket,
			PlanningCategory:  row.PlanningCategory,
			PlanningUpdatedBy: row.PlanningUpdatedBy,
			PlanningUpdatedAt: row.PlanningUpdatedAt,
			VisitOrder:        row.VisitOrder,
			ScheduledDate:     protocolDate(row.ScheduledDate),
			CompletedAt:       row.CompletedAt,
			Evaluations:       append([]protocol.PinEvaluation{}, evaluationsByPin[row.ID]...),
			Place: protocol.Place{
				PlaceID:     row.ExternalPlaceID,
				Name:        row.Name,
				Address:     row.Address,
				Location:    protocol.LatLng{Lat: row.Lat, Lng: row.Lng},
				Category:    row.Category,
				Description: row.Description,
				NaverURL:    row.NaverUrl,
			},
			State:         string(row.State),
			FirstViewedBy: row.FirstViewedBy,
			PinnedBy:      row.PinnedBy,
			SavedBy:       saversByPin[row.ID],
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

func toPinEvaluation(
	userID, nickname, color, reaction, note string,
	updatedAt time.Time,
) protocol.PinEvaluation {
	return protocol.PinEvaluation{
		User:      protocol.User{ID: userID, Nickname: nickname, Color: color},
		Reaction:  reaction,
		Note:      note,
		UpdatedAt: updatedAt,
	}
}

// handleUpsertPin: 장소 확보는 DB 캐시 조회만으로 tx 밖에서 끝내고(외부 HTTP 의존 없음),
// place.ID가 확보된 뒤에만 UpsertTracePin을 짧은 tx로 커밋한다. 캐시에 없는 장소는 먼저
// 검색(handleSearch)해야 한다 — 404로 안내한다. 이미 pinned인 장소를 다시 방문해도
// (멱등 POST) UpsertTracePin의 자기 대입 트릭 덕에 pinned가 유지된다.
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
	if strings.TrimSpace(body.PlaceID) == "" {
		respond.Error(w, http.StatusBadRequest, "placeId가 필요합니다")
		return
	}

	me := userFrom(r.Context())

	place, err := s.getCachedPlace(r.Context(), s.q, body.PlaceID)
	if errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "장소를 찾을 수 없습니다. 먼저 검색해주세요")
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

var validPinBuckets = map[string]struct{}{
	"inbox": {}, "candidate": {}, "selected": {}, "later": {}, "excluded": {},
}

var validPlanningCategories = map[string]struct{}{
	"food": {}, "cafe": {}, "drink": {}, "activity": {}, "stay": {}, "other": {},
}

var validEvaluationReactions = map[string]struct{}{
	"want": {}, "okay": {}, "pass": {},
}

func (s *Server) getMutablePinnedPin(w http.ResponseWriter, r *http.Request, errMsg string) (db.Pin, bool) {
	pinID, ok := parsePinID(w, r)
	if !ok {
		return db.Pin{}, false
	}
	pin, err := s.q.GetPin(r.Context(), pinID)
	if errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "핀을 찾을 수 없습니다")
		return db.Pin{}, false
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, errMsg)
		return db.Pin{}, false
	}
	if !s.requirePinBoardMembership(w, r, pin, errMsg) {
		return db.Pin{}, false
	}
	if pin.State != db.PinStatePinned {
		respond.Error(w, http.StatusConflict, "보드에 담은 장소만 분류하고 평가할 수 있습니다")
		return db.Pin{}, false
	}
	return pin, true
}

func (s *Server) handleSetPinPlanning(w http.ResponseWriter, r *http.Request) {
	var body protocol.SetPinPlanningRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respond.Error(w, http.StatusBadRequest, "잘못된 요청 본문입니다")
		return
	}
	if body.Bucket == nil && body.Category == nil && body.VisitOrder == nil &&
		body.ScheduledDate == nil && body.Completed == nil {
		respond.Error(w, http.StatusBadRequest, "변경할 장소 분류가 필요합니다")
		return
	}
	if body.Bucket != nil {
		if _, ok := validPinBuckets[*body.Bucket]; !ok {
			respond.Error(w, http.StatusBadRequest, "올바른 장소 그룹을 선택해주세요")
			return
		}
	}
	if body.Category != nil {
		if _, ok := validPlanningCategories[*body.Category]; !ok {
			respond.Error(w, http.StatusBadRequest, "올바른 방문 카테고리를 선택해주세요")
			return
		}
	}
	if body.VisitOrder != nil && (*body.VisitOrder < 1 || *body.VisitOrder > 100) {
		respond.Error(w, http.StatusBadRequest, "방문 순서는 1부터 100 사이여야 합니다")
		return
	}
	var requestedDate *time.Time
	if body.ScheduledDate != nil {
		var err error
		requestedDate, err = parseTripDate(*body.ScheduledDate)
		if err != nil {
			respond.Error(w, http.StatusBadRequest, "장소 날짜는 YYYY-MM-DD 형식이어야 합니다")
			return
		}
	}

	pin, ok := s.getMutablePinnedPin(w, r, "장소 분류 변경에 실패했습니다")
	if !ok {
		return
	}
	bucket := pin.Bucket
	if body.Bucket != nil {
		bucket = *body.Bucket
	}
	category := pin.PlanningCategory
	if body.Category != nil {
		category = *body.Category
	}
	visitOrder := pin.VisitOrder
	setVisitOrder := body.VisitOrder != nil
	if body.VisitOrder != nil {
		visitOrder = *body.VisitOrder
	}
	scheduledDate := pin.ScheduledDate
	setScheduledDate := body.ScheduledDate != nil
	scheduleChanged := false
	if body.ScheduledDate != nil {
		scheduledDate = requestedDate
		scheduleChanged = !sameTripDate(pin.ScheduledDate, scheduledDate)
	}
	completed := body.Completed != nil && *body.Completed
	setCompleted := body.Completed != nil

	if bucket != "selected" {
		if body.VisitOrder != nil {
			respond.Error(w, http.StatusBadRequest, "갈 곳으로 정한 장소만 방문 순서를 바꿀 수 있습니다")
			return
		}
		if scheduledDate != nil && body.ScheduledDate != nil {
			respond.Error(w, http.StatusBadRequest, "갈 곳으로 정한 장소만 날짜에 넣을 수 있습니다")
			return
		}
		if completed {
			respond.Error(w, http.StatusBadRequest, "날짜에 넣은 갈 곳만 방문 완료할 수 있습니다")
			return
		}
		// selected가 아닌 그룹으로 명시적으로 옮길 때는 이전 응답/캐시 상태와 무관하게
		// 방문 날짜·순서·완료 상태를 항상 비운다.
		if body.Bucket != nil {
			visitOrder = 0
			setVisitOrder = true
			scheduledDate = nil
			setScheduledDate = true
			completed = false
			setCompleted = true
		}
	} else {
		if scheduledDate != nil {
			board, err := s.q.GetBoard(r.Context(), pin.BoardID)
			if err != nil {
				respond.Error(w, http.StatusInternalServerError, "여행 날짜 조회에 실패했습니다")
				return
			}
			if board.StartDate == nil || board.EndDate == nil {
				respond.Error(w, http.StatusConflict, "먼저 여행 시작일과 종료일을 정해주세요")
				return
			}
			if scheduledDate.Before(*board.StartDate) || scheduledDate.After(*board.EndDate) {
				respond.Error(w, http.StatusBadRequest, "여행 기간 안의 날짜를 선택해주세요")
				return
			}
		}
		if completed && scheduledDate == nil {
			respond.Error(w, http.StatusBadRequest, "날짜에 넣은 장소만 방문 완료할 수 있습니다")
			return
		}
		if scheduleChanged && body.Completed == nil {
			completed = false
			setCompleted = true
		}
	}
	if bucket == "selected" && (visitOrder == 0 || (scheduleChanged && body.VisitOrder == nil)) {
		nextOrder, err := s.q.GetNextVisitOrder(r.Context(), db.GetNextVisitOrderParams{
			BoardID: pin.BoardID, ScheduledDate: scheduledDate,
		})
		if err != nil {
			respond.Error(w, http.StatusInternalServerError, "방문 순서 변경에 실패했습니다")
			return
		}
		visitOrder = nextOrder
		setVisitOrder = true
	}
	me := userFrom(r.Context())
	updated, err := s.q.SetPinPlanning(r.Context(), db.SetPinPlanningParams{
		SetBucket:           body.Bucket != nil,
		Bucket:              bucket,
		SetPlanningCategory: body.Category != nil,
		PlanningCategory:    category,
		SetVisitOrder:       setVisitOrder,
		VisitOrder:          visitOrder,
		SetScheduledDate:    setScheduledDate,
		ScheduledDate:       scheduledDate,
		SetCompleted:        setCompleted,
		Completed:           completed,
		PlanningUpdatedBy:   me.ID,
		ID:                  pin.ID,
	})
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 분류 변경에 실패했습니다")
		return
	}
	out, err := s.buildPin(r.Context(), s.q, updated, &me.ID)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 분류 변경에 실패했습니다")
		return
	}
	s.broadcastPinUpserted(pin.BoardID, out)
	respond.JSON(w, http.StatusOK, out)
}

func sameTripDate(a, b *time.Time) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return a.Format(tripDateLayout) == b.Format(tripDateLayout)
}

func (s *Server) handleUpsertPinEvaluation(w http.ResponseWriter, r *http.Request) {
	var body protocol.UpsertPinEvaluationRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respond.Error(w, http.StatusBadRequest, "잘못된 요청 본문입니다")
		return
	}
	if _, ok := validEvaluationReactions[body.Reaction]; !ok {
		respond.Error(w, http.StatusBadRequest, "올바른 평가를 선택해주세요")
		return
	}
	note := strings.TrimSpace(body.Note)
	if utf8.RuneCountInString(note) > 200 {
		respond.Error(w, http.StatusBadRequest, "평가 메모는 200자 이내로 작성해주세요")
		return
	}

	pin, ok := s.getMutablePinnedPin(w, r, "장소 평가 저장에 실패했습니다")
	if !ok {
		return
	}
	me := userFrom(r.Context())
	if _, err := s.q.UpsertPinEvaluation(r.Context(), db.UpsertPinEvaluationParams{
		PinID: pin.ID, UserID: me.ID, Reaction: body.Reaction, Note: note,
	}); err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 평가 저장에 실패했습니다")
		return
	}
	out, err := s.buildPin(r.Context(), s.q, pin, &me.ID)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 평가 저장에 실패했습니다")
		return
	}
	s.broadcastPinUpserted(pin.BoardID, out)
	respond.JSON(w, http.StatusOK, out)
}
func (s *Server) handleDeletePinEvaluation(w http.ResponseWriter, r *http.Request) {
	pin, ok := s.getMutablePinnedPin(w, r, "장소 평가 삭제에 실패했습니다")
	if !ok {
		return
	}
	me := userFrom(r.Context())
	if err := s.q.DeletePinEvaluation(r.Context(), db.DeletePinEvaluationParams{
		PinID: pin.ID, UserID: me.ID,
	}); err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 평가 삭제에 실패했습니다")
		return
	}
	out, err := s.buildPin(r.Context(), s.q, pin, &me.ID)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 평가 삭제에 실패했습니다")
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
