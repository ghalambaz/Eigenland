package agent

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

var models = []string{"haiku", "sonnet"}

// Handler answers the app. It starts at most two Claude programs at the same time.
func Handler(program string) http.Handler {
	slots := make(chan struct{}, 2)
	mux := http.NewServeMux() // mux = multiplexer, the router
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	mux.HandleFunc("POST /ask", func(w http.ResponseWriter, r *http.Request) {
		var in Request
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2_000_000)).Decode(&in); err != nil || in.Prompt == "" || in.System == "" || !slices.Contains(models, in.Model) {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		case <-r.Context().Done():
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Minute)
		defer cancel()
		start := time.Now()
		out, err := run(ctx, program, in)
		// Never write the question into the log.
		log.Printf("%s web=%v ownKey=%v %s error=%v", in.Model, in.Web, in.Key != "", time.Since(start).Round(time.Second), err)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(out)
	})
	return mux
}

// arguments gives Claude only what the question needs: no files, no commands, no
// settings, no connected services and no saved sessions of the owner.
func arguments(in Request, systemFile string) []string {
	tools := ""
	if in.Web {
		tools = "WebSearch"
	}
	args := []string{"-p", "--model", in.Model, "--tools", tools, "--restricted", "--strict-mcp-config", "--setting-sources", "",
		"--no-session-persistence", "--output-format", "stream-json", "--verbose", "--system-prompt-file", systemFile}
	if in.Web {
		args = append(args, "--allowedTools", "WebSearch")
	}
	if len(in.Schema) > 0 && string(in.Schema) != "null" {
		args = append(args, "--json-schema", string(in.Schema))
	}
	if in.Key != "" {
		args = append(args, "--bare") // bare = never uses the login of the owner
	}
	return args
}

// environment is a short list, so no secret of the owner goes to the program by accident.
func environment(key string) []string {
	var list []string
	for _, name := range []string{"HOME", "PATH", "USER", "LANG", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME", "DBUS_SESSION_BUS_ADDRESS"} {
		if value, ok := os.LookupEnv(name); ok {
			list = append(list, name+"="+value)
		}
	}
	if key != "" {
		list = append(list, "ANTHROPIC_API_KEY="+key)
	}
	return list
}

func run(ctx context.Context, program string, in Request) (Answer, error) {
	dir, err := os.MkdirTemp("", "eigenland-ai-") // an empty folder: nothing to read there
	if err != nil {
		return Answer{}, err
	}
	defer os.RemoveAll(dir)
	// The book is too long for a program argument, so the rules go through a file.
	system := filepath.Join(dir, "system.txt")
	if err := os.WriteFile(system, []byte(in.System), 0o600); err != nil {
		return Answer{}, err
	}
	cmd := exec.CommandContext(ctx, program, arguments(in, system)...) // cmd = command
	cmd.Dir, cmd.Env, cmd.Stdin = dir, environment(in.Key), strings.NewReader(in.Prompt)
	cmd.WaitDelay = 5 * time.Second
	var out, problem bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &problem
	runErr := cmd.Run()
	answer, err := read(&out)
	if err != nil {
		if ctx.Err() != nil {
			return Answer{}, errors.New("timeout")
		}
		return Answer{}, fmt.Errorf("%w (%v) %.300s", err, runErr, problem.String())
	}
	return answer, nil
}

var address = regexp.MustCompile(`https?://[^\s"'<>\\\]})]+`)

// read takes the answer and the found links from the lines of Claude Code.
func read(out io.Reader) (Answer, error) {
	answer, done := Answer{Links: []string{}}, false
	lines := bufio.NewScanner(out)
	lines.Buffer(nil, 20_000_000)
	for lines.Scan() {
		var line struct {
			Type    string          `json:"type"`
			Result  string          `json:"result"`
			IsError bool            `json:"is_error"`
			Data    json.RawMessage `json:"structured_output"`
			Message struct {
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		}
		if json.Unmarshal(lines.Bytes(), &line) != nil {
			continue
		}
		switch line.Type {
		case "user": // the results of the web search
			for _, link := range address.FindAllString(string(line.Message.Content), -1) {
				if !slices.Contains(answer.Links, link) {
					answer.Links = append(answer.Links, link)
				}
			}
		case "result":
			if line.IsError {
				return answer, fmt.Errorf("claude: %.300s", line.Result)
			}
			answer.Text, answer.Data, done = line.Result, line.Data, true
		}
	}
	if err := lines.Err(); err != nil {
		return answer, err
	}
	if !done {
		return answer, errors.New("claude gave no answer")
	}
	return answer, nil
}
