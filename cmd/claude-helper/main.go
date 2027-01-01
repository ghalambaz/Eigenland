// Command claude-helper runs on the computer itself, next to Docker. It lets the app
// ask Claude Code, with the login of the person who started it. See internal/agent.
package main

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"eigenland/internal/agent"
)

func main() {
	if len(os.Args) != 3 {
		log.Fatal("use: claude-helper SOCKET CLAUDE-PROGRAM")
	}
	socket := os.Args[1]
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM) // ctx = context
	defer stop()
	// Only this user can open the folder, so nobody else can ask.
	if err := os.MkdirAll(filepath.Dir(socket), 0o700); err != nil {
		log.Fatal(err)
	}
	if err := os.Chmod(filepath.Dir(socket), 0o700); err != nil {
		log.Fatal(err)
	}
	if err := os.Remove(socket); err != nil && !errors.Is(err, os.ErrNotExist) {
		log.Fatal(err)
	}
	listener, err := net.Listen("unix", socket)
	if err != nil {
		log.Fatal(err)
	}
	if err := os.Chmod(socket, 0o600); err != nil {
		log.Fatal(err)
	}
	server := &http.Server{Handler: agent.Handler(os.Args[2]), ReadHeaderTimeout: 10 * time.Second}
	go func() { <-ctx.Done(); _ = server.Close() }()
	log.Printf("ready: %s", socket)
	if err := server.Serve(listener); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
