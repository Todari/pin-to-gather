package httpapi

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/gorilla/websocket"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Todari/pin-to-gather/apps/server/internal/config"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi/respond"
	"github.com/Todari/pin-to-gather/apps/server/internal/places"
	"github.com/Todari/pin-to-gather/apps/server/internal/ws"
)

type Server struct {
	cfg      config.Config
	pool     *pgxpool.Pool
	q        *db.Queries
	hubs     *ws.Manager
	places   *places.Client
	upgrader websocket.Upgrader
}

// NewServer는 pool이 nil이어도 동작한다(TestHealthz 등 DB 미사용 테스트용) — 이 경우 q는 nil로 남는다.
// pool 자체도 보관해 Task 5의 트랜잭션에서 재사용한다. pl(Places 클라이언트)이 nil이거나
// cfg.NaverClientID가 비어 있으면 검색 핸들러는 503을 반환한다(장소 조회 자체는 DB 캐시
// 전용이라 이 조건과 무관하다).
func NewServer(cfg config.Config, pool *pgxpool.Pool, hubs *ws.Manager, pl *places.Client) *Server {
	s := &Server{
		cfg:    cfg,
		pool:   pool,
		hubs:   hubs,
		places: pl,
		upgrader: websocket.Upgrader{
			Subprotocols: []string{wsSubprotocol},
			CheckOrigin: func(r *http.Request) bool {
				origin := r.Header.Get("Origin")
				return origin == "" || origin == cfg.CORSOrigin
			},
		},
	}
	if pool != nil {
		s.q = db.New(pool)
	}
	return s
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{s.cfg.CORSOrigin},
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Authorization", "Content-Type"},
		AllowCredentials: false,
	}))

	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})

	r.Route("/api", func(r chi.Router) {
		r.Post("/users", s.handleCreateUser)

		r.Group(func(r chi.Router) {
			r.Use(s.requireUser)
			r.Get("/me", func(w http.ResponseWriter, req *http.Request) {
				respond.JSON(w, http.StatusOK, toUser(userFrom(req.Context())))
			})
			r.Post("/boards", s.handleCreateBoard)
			r.Get("/boards/{boardID}", s.handleGetBoard)
			r.Patch("/boards/{boardID}/schedule", s.handleSetBoardSchedule)
			r.Get("/boards/{boardID}/search", s.handleSearch)
			r.Get("/boards/{boardID}/pins", s.handleListPins)
			r.Post("/boards/{boardID}/pins", s.handleUpsertPin)
			r.Patch("/pins/{pinID}", s.handleSetPinState)
			r.Patch("/pins/{pinID}/planning", s.handleSetPinPlanning)
			r.Put("/pins/{pinID}/evaluation", s.handleUpsertPinEvaluation)
			r.Delete("/pins/{pinID}/evaluation", s.handleDeletePinEvaluation)
			r.Put("/pins/{pinID}/favorite", s.handleAddFavorite)
			r.Delete("/pins/{pinID}/favorite", s.handleRemoveFavorite)
			r.Get("/places/{placeID}", s.handleGetPlace)
		})
	})

	r.Get("/ws/boards/{boardID}", s.handleWS)

	return r
}
