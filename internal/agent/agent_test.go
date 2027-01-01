package agent

import (
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A small script plays Claude Code: it writes down what it got and answers like the real program.
func TestHelper(t *testing.T) {
	dir, err := os.MkdirTemp("", "ai") // short: the address of a socket may have only 108 letters
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	program := filepath.Join(dir, "claude")
	script := `#!/bin/sh
printf '%s\n' "$@" > ` + dir + `/args; env > ` + dir + `/env; cat > ` + dir + `/prompt
echo '{"type":"system"}'
echo '{"type":"user","message":{"content":[{"type":"tool_result","content":"Links: [{\"title\":\"A\",\"url\":\"https://a.example/x\"}]"}]}}'
grep -q broken ` + dir + `/prompt && echo '{"type":"result","is_error":true,"result":"not logged in"}' && exit 1
echo '{"type":"result","is_error":false,"result":"hello","structured_output":{"n":1}}'
`
	if err := os.WriteFile(program, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("unix", filepath.Join(dir, "s"))
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: Handler(program)}
	go server.Serve(listener)
	defer server.Close()
	t.Setenv("ANTHROPIC_API_KEY", "secret-of-the-owner")
	t.Setenv("OTHER_SECRET", "secret-of-the-owner")
	client := NewClient(filepath.Join(dir, "s"))
	if !client.Ready(t.Context()) || NewClient(filepath.Join(dir, "no")).Ready(t.Context()) {
		t.Fatal("ready is wrong")
	}
	file := func(name string) string {
		text, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		return string(text)
	}
	got, err := client.Ask(t.Context(), Request{System: "rules", Prompt: "question --tools Bash", Model: "haiku", Schema: []byte(`{"type":"object"}`), Web: true})
	if err != nil || got.Text != "hello" || string(got.Data) != `{"n":1}` || len(got.Links) != 1 || got.Links[0] != "https://a.example/x" {
		t.Fatal(got, err)
	}
	args := file("args")
	if !strings.Contains(args, "--tools\nWebSearch\n") || !strings.Contains(args, "--restricted") || strings.Contains(args, "Bash") || strings.Contains(args, "--bare") {
		t.Fatal("wrong rights:", args)
	}
	if strings.Contains(file("env"), "secret-of-the-owner") || file("prompt") != "question --tools Bash" {
		t.Fatal("a secret went to the program")
	}
	// With a key the login of the owner is never used.
	if _, err := client.Ask(t.Context(), Request{System: "rules", Prompt: "x", Model: "sonnet", Key: "friend-key"}); err != nil {
		t.Fatal(err)
	}
	if args := file("args"); !strings.Contains(args, "--bare") || !strings.Contains(args, "--tools\n\n") || strings.Contains(args, "friend-key") || !strings.Contains(file("env"), "ANTHROPIC_API_KEY=friend-key") {
		t.Fatal(args)
	}
	if _, err := client.Ask(t.Context(), Request{System: "rules", Prompt: "broken", Model: "sonnet"}); err == nil || !strings.Contains(err.Error(), "not logged in") {
		t.Fatal(err)
	}
	if _, err := client.Ask(t.Context(), Request{System: "rules", Prompt: "x", Model: "other"}); err == nil {
		t.Fatal("an unknown model must be an error")
	}
}
