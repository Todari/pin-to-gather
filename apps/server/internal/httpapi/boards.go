package httpapi

import (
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
)

type memberDTO struct {
	ID         string    `json:"id"`
	Nickname   string    `json:"nickname"`
	Color      string    `json:"color"`
	JoinedAt   time.Time `json:"joinedAt"`
	LastSeenAt time.Time `json:"lastSeenAt"`
}

type boardDTO struct {
	ID        string      `json:"id"`
	Title     string      `json:"title"`
	CreatedAt time.Time   `json:"createdAt"`
	UpdatedAt time.Time   `json:"updatedAt"`
	Members   []memberDTO `json:"members"`
}

func (s *Server) handleCreateBoard(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Title string `json:"title"`
	}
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
	board, err := s.q.CreateBoard(r.Context(), title)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 생성에 실패했습니다")
		return
	}
	if err := s.q.UpsertBoardMember(r.Context(), db.UpsertBoardMemberParams{
		BoardID: board.ID, UserID: me.ID,
	}); err != nil {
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

func (s *Server) writeBoard(w http.ResponseWriter, r *http.Request, status int, board db.Board) {
	rows, err := s.q.ListBoardMembers(r.Context(), board.ID)
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "참여자 조회에 실패했습니다")
		return
	}
	members := make([]memberDTO, 0, len(rows))
	for _, m := range rows {
		members = append(members, memberDTO{
			ID: m.ID, Nickname: m.Nickname, Color: m.Color,
			JoinedAt: m.JoinedAt, LastSeenAt: m.LastSeenAt,
		})
	}
	respond.JSON(w, status, boardDTO{
		ID: board.ID, Title: board.Title,
		CreatedAt: board.CreatedAt, UpdatedAt: board.UpdatedAt,
		Members: members,
	})
}
