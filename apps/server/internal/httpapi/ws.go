package httpapi

import (
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/jackc/pgx/v5"

	"github.com/Todari/pin-to-gather/apps/server/internal/auth"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
	"github.com/Todari/pin-to-gather/apps/server/internal/ws"
)

const (
	wsSubprotocol = "pintogather.v1"
	wsTokenPrefix = "pintogather-token."
)

// handleWS: 인증·보드 검증은 업그레이드 전에 HTTP로 처리한다.
// 토큰은 서브프로토콜로 받는다 — 쿼리스트링은 로그에 남으므로 금지 (스펙 확정).
func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	var token string
	for _, p := range websocket.Subprotocols(r) {
		if strings.HasPrefix(p, wsTokenPrefix) {
			token = strings.TrimPrefix(p, wsTokenPrefix)
		}
	}
	if !slices.Contains(websocket.Subprotocols(r), wsSubprotocol) {
		respond.Error(w, http.StatusBadRequest, "지원하지 않는 프로토콜 버전입니다")
		return
	}
	if token == "" {
		respond.Error(w, http.StatusUnauthorized, "인증이 필요합니다")
		return
	}
	u, err := s.q.GetUserByTokenHash(r.Context(), auth.HashToken(token))
	if errors.Is(err, pgx.ErrNoRows) {
		respond.Error(w, http.StatusUnauthorized, "유효하지 않은 토큰입니다")
		return
	}
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "인증 처리에 실패했습니다")
		return
	}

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
	if err := s.q.UpsertBoardMember(r.Context(), db.UpsertBoardMemberParams{
		BoardID: boardID, UserID: u.ID,
	}); err != nil {
		respond.Error(w, http.StatusInternalServerError, "보드 참여에 실패했습니다")
		return
	}

	conn, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return // Upgrade가 이미 에러 응답을 썼다
	}
	client := ws.NewClient(conn, toUser(u))
	if s.hubs.Register(boardID, client) == nil {
		_ = conn.Close() // 서버 종료 중 — 등록 거부
		return
	}
	client.Run()
}
