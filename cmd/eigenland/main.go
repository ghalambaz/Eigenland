// Command eigenland starts the land finder: API, collectors and UI in one program.
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"eigenland/internal/collect"
	"eigenland/internal/db"
	"eigenland/internal/web"
)

func env(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	// ctx = context: it ends when you press Ctrl+C or Docker stops the app.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	conn, err := db.Open(ctx, env("DATABASE_URL", "postgres://eigenland:eigenland@localhost:5432/eigenland?sslmode=disable"))
	if err != nil {
		return err
	}
	defer conn.Close()

	collector := collect.New(conn, collect.Sources)
	go collector.Run(ctx)

	server := &http.Server{
		Addr:              env("LISTEN", "127.0.0.1:8080"),
		Handler:           web.New(ctx, conn, collector, os.DirFS(env("UI_DIR", "web/dist"))),
		ReadHeaderTimeout: 10 * time.Second,
	}
	go func() {
		<-ctx.Done()
		stopCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = server.Shutdown(stopCtx)
	}()
	log.Printf("Eigenland listens on %s", server.Addr)
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	collector.Wait() // let running jobs save their result
	return nil
}
