package httpapi

import (
	"context"
	"net/http"
	"strings"

	"github.com/Todari/pin-to-gather/apps/server/internal/auth"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
)

type ctxKey int

const userCtxKey ctxKey = iota

func (s *Server) requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		const prefix = "Bearer "
		header := r.Header.Get("Authorization")
		if !strings.HasPrefix(header, prefix) {
			respond.Error(w, http.StatusUnauthorized, "인증이 필요합니다")
			return
		}
		u, err := s.q.GetUserByTokenHash(r.Context(), auth.HashToken(strings.TrimPrefix(header, prefix)))
		if err != nil {
			respond.Error(w, http.StatusUnauthorized, "유효하지 않은 토큰입니다")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userCtxKey, u)))
	})
}

func userFrom(ctx context.Context) db.User {
	u, _ := ctx.Value(userCtxKey).(db.User)
	return u
}
