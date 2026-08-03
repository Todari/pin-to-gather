package httpapi

import (
	"net/http"

	"github.com/Todari/pin-to-gather/apps/server/internal/auth"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
	"github.com/Todari/pin-to-gather/apps/server/internal/identity"
	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

func toUser(u db.User) protocol.User {
	return protocol.User{ID: u.ID, Nickname: u.Nickname, Color: u.Color}
}

func (s *Server) handleCreateUser(w http.ResponseWriter, r *http.Request) {
	token, hash, err := auth.GenerateToken()
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "토큰 생성에 실패했습니다")
		return
	}
	nickname, color := identity.Random()

	u, err := s.q.CreateUser(r.Context(), db.CreateUserParams{
		Nickname: nickname, Color: color, TokenHash: hash,
	})
	if err != nil {
		respond.Error(w, http.StatusInternalServerError, "유저 생성에 실패했습니다")
		return
	}
	respond.JSON(w, http.StatusCreated, protocol.CreateUserResponse{User: toUser(u), Token: token})
}
