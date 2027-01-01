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

	"eigenland/internal/agent"
	"eigenland/internal/book"
	"eigenland/internal/collect"
	"eigenland/internal/db"
	"eigenland/internal/directory"
	"eigenland/internal/mapdata"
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

	address := env("DATABASE_URL", "postgres://eigenland:eigenland@localhost:5432/eigenland?sslmode=disable")
	if len(os.Args) == 2 && os.Args[1] == "save-map" { // "make save-map" uses this while the app is running
		conn, err := db.Connect(ctx, address)
		if err != nil {
			return err
		}
		defer conn.Close()
		return mapdata.Save(ctx, conn, os.Stdout)
	}

	conn, err := db.Open(ctx, address)
	if err != nil {
		return err
	}
	defer conn.Close()

	text, err := book.Load()
	if err != nil {
		return err
	}
	companies, err := directory.Load()
	if err != nil {
		return err
	}
	ai := web.Assistant{ // ai = artificial intelligence, for "Ask AI"
		URL: "https://api.anthropic.com", Key: os.Getenv("ANTHROPIC_API_KEY"), Model: env("AI_MODEL", "claude-sonnet-5-6"),
	}

	local := web.LocalModel{URL: os.Getenv("OLLAMA_URL"), Model: env("LOCAL_MODEL", "qwen3.5:4b")}
	helper := agent.NewClient(env("CLAUDE_SOCKET", "run/claude.sock"))

	collector := collect.New(conn, collect.Sources)
	go func() {
		// A new computer starts with the map data from the folder "data". The collectors wait for it.
		start := time.Now()
		if loaded, err := mapdata.Load(ctx, conn, env("DATA_DIR", "data")); err != nil {
			log.Printf("saved map data: %v", err)
		} else if loaded {
			log.Printf("saved map data loaded in %s", time.Since(start).Round(time.Second))
		}
		collector.Run(ctx)
	}()

	server := &http.Server{
		Addr:              env("LISTEN", "127.0.0.1:9090"),
		Handler:           web.New(ctx, conn, collector, os.DirFS(env("UI_DIR", "web/dist")), text, companies, ai, local, helper),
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
