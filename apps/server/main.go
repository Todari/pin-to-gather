package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/joho/godotenv/autoload"

	"github.com/Todari/pin-to-gather/apps/server/internal/config"
	"github.com/Todari/pin-to-gather/apps/server/internal/db"
	"github.com/Todari/pin-to-gather/apps/server/internal/httpapi"
	"github.com/Todari/pin-to-gather/apps/server/internal/places"
	"github.com/Todari/pin-to-gather/apps/server/internal/ws"
)

func main() {
	cfg := config.Load()

	ctx := context.Background()
	if err := db.Migrate(ctx, cfg.DatabaseURL); err != nil {
		log.Fatalf("마이그레이션 실패: %v", err)
	}
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("db 연결 실패: %v", err)
	}
	defer pool.Close()

	hubs := ws.NewManager(60 * time.Second)
	pl := places.New(cfg.PlacesBaseURL, cfg.NaverClientID, cfg.NaverClientSecret)
	srv := httpapi.NewServer(cfg, pool, hubs, pl)

	httpSrv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv.Router(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("서버 시작: :%s", cfg.Port)
		if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("서버 오류: %v", err)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutdownCtx)
	hubs.Shutdown()
	log.Println("서버 종료")
}
