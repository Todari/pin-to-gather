package httpapi

import (
	"net/http"

	"github.com/Todari/pin-to-gather/apps/server/internal/auth"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
	"github.com/Todari/pin-to-gather/apps/server/internal/identity"
)

type userDTO struct {
	ID       string `json:"id"`
	Nickname string `json:"nickname"`
	Color    string `json:"color"`
}

func toUserDTO(u db.User) userDTO {
	return userDTO{ID: u.ID, Nickname: u.Nickname, Color: u.Color}
}

type createUserResponse struct {
	User  userDTO `json:"user"`
	Token string  `json:"token"`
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
	respond.JSON(w, http.StatusCreated, createUserResponse{User: toUserDTO(u), Token: token})
}
