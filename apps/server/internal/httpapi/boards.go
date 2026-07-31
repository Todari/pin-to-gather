package httpapi

import (
	"context"
	"encoding/json"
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

const tripDateLayout = "2006-01-02"

func (s *Server) handleCreateBoard(w http.ResponseWriter, r *http.Request) {
	var body protocol.CreateBoardRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respond.Error(w, http.StatusBadRequest, "잘못된 요청 본문입니다")
		return
	}
	title := strings.TrimSpace(body.Title)
	if title == "" || len([]rune(title)) > 100 {
		respond.Error(w, http.StatusBadRequest, "제목은 1~100자여야 합니다")
		return
	}

	me := userFrom(r.Context())

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 생성에 실패했습니다")
		return
	}
	defer tx.Rollback(r.Context())
	q := s.q.WithTx(tx)

	board, err := q.CreateBoard(r.Context(), title)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 생성에 실패했습니다")
		return
	}
	if err := q.UpsertBoardMember(r.Context(), db.UpsertBoardMemberParams{
		BoardID: board.ID, UserID: me.ID,
	}); err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 생성에 실패했습니다")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 생성에 실패했습니다")
		return
	}
	s.writeBoard(w, r, http.StatusCreated, board)
}

func (s *Server) handleGetBoard(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "boardID")
	if _, err := uuid.Parse(id); err != nil {
		respond.Error(w, http.StatusNotFound, "보드를 찾을 수 없습니다")
		return
	}
	board, err := s.q.GetBoard(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "보드를 찾을 수 없습니다")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 조회에 실패했습니다")
		return
	}
	s.writeBoard(w, r, http.StatusOK, board)
}

func parseTripDate(value string) (*time.Time, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, nil
	}
	parsed, err := time.Parse(tripDateLayout, value)
	if err != nil {
		return nil, err
	}
	return &parsed, nil
}

func protocolDate(value *time.Time) *string {
	if value == nil {
		return nil
	}
	formatted := value.Format(tripDateLayout)
	return &formatted
}

func (s *Server) buildBoard(ctx context.Context, q *db.Queries, board db.Board) (protocol.Board, error) {
	rows, err := q.ListBoardMembers(ctx, board.ID)
	if err != nil {
		return protocol.Board{}, err
	}
	members := make([]protocol.BoardMember, 0, len(rows))
	for _, m := range rows {
		members = append(members, protocol.BoardMember{
			ID: m.ID, Nickname: m.Nickname, Color: m.Color,
			JoinedAt: m.JoinedAt, LastSeenAt: m.LastSeenAt,
		})
	}
	return protocol.Board{
		ID: board.ID, Title: board.Title,
		StartDate: protocolDate(board.StartDate), EndDate: protocolDate(board.EndDate),
		CreatedAt: board.CreatedAt, UpdatedAt: board.UpdatedAt,
		Members: members,
	}, nil
}

func (s *Server) writeBoard(w http.ResponseWriter, r *http.Request, status int, board db.Board) {
	out, err := s.buildBoard(r.Context(), s.q, board)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "참여자 조회에 실패했습니다")
		return
	}
	respond.JSON(w, status, out)
}

func (s *Server) handleSetBoardSchedule(w http.ResponseWriter, r *http.Request) {
	boardID := chi.URLParam(r, "boardID")
	if _, err := uuid.Parse(boardID); err != nil {
		respond.Error(w, http.StatusNotFound, "보드를 찾을 수 없습니다")
		return
	}

	var body protocol.UpdateBoardScheduleRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respond.Error(w, http.StatusBadRequest, "잘못된 요청 본문입니다")
		return
	}
	startDate, startErr := parseTripDate(body.StartDate)
	endDate, endErr := parseTripDate(body.EndDate)
	if startErr != nil || endErr != nil || (startDate == nil) != (endDate == nil) {
		respond.Error(w, http.StatusBadRequest, "여행 시작일과 종료일을 함께 입력해주세요")
		return
	}
	if startDate != nil {
		days := int(endDate.Sub(*startDate).Hours() / 24)
		if days < 0 || days > 30 {
			respond.Error(w, http.StatusBadRequest, "여행 기간은 시작일부터 31일 이내여야 합니다")
			return
		}
	}

	if _, err := s.q.GetBoard(r.Context(), boardID); errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusNotFound, "보드를 찾을 수 없습니다")
		return
	} else if err != nil {
		respond.Error(w, http.StatusInternalServerError, "여행 일정 조회에 실패했습니다")
		return
	}
	me := userFrom(r.Context())
	member, err := s.q.IsBoardMember(r.Context(), db.IsBoardMemberParams{BoardID: boardID, UserID: me.ID})
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "여행 일정 변경에 실패했습니다")
		return
	}
	if !member {
		respond.Error(w, http.StatusForbidden, "보드에 참여한 뒤 여행 일정을 바꿀 수 있습니다")
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "여행 일정 변경에 실패했습니다")
		return
	}
	defer tx.Rollback(r.Context())
	q := s.q.WithTx(tx)
	board, err := q.UpdateBoardSchedule(r.Context(), db.UpdateBoardScheduleParams{
		ID: boardID, StartDate: startDate, EndDate: endDate,
	})
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "여행 일정 변경에 실패했습니다")
		return
	}
	if err := q.ClearPinSchedulesOutsideRange(r.Context(), db.ClearPinSchedulesOutsideRangeParams{
		BoardID: boardID, StartDate: startDate, EndDate: endDate,
	}); err != nil {
		respond.Error(w, http.StatusInternalServerError, "장소 일정 정리에 실패했습니다")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		respond.Error(w, http.StatusInternalServerError, "여행 일정 변경에 실패했습니다")
		return
	}

	out, err := s.buildBoard(r.Context(), s.q, board)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "여행 일정 변경에 실패했습니다")
		return
	}
	s.hubs.Broadcast(boardID, mustJSON(protocol.BoardUpdated{Type: protocol.TypeBoardUpdated, Board: out}))
	respond.JSON(w, http.StatusOK, out)
}
