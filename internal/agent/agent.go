// Package agent connects the app to Claude Code on this computer. The app runs in
// Docker and cannot start programs outside, so a small helper (cmd/claude-helper)
// does it. They talk through a socket file, never through a network port.
package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"time"
)

// Request is one question. Claude has no access to files or commands.
type Request struct {
	System string          `json:"system"`
	Prompt string          `json:"prompt"`
	Model  string          `json:"model"`  // haiku or sonnet
	Schema json.RawMessage `json:"schema"` // the form of the answer, null = normal text
	Web    bool            `json:"web"`    // may search the web
	// Key is the API key that pays for this question. Empty = the login of the owner
	// of this computer. Anthropic allows that login only for the owner's own questions.
	Key string `json:"key"`
}

type Answer struct {
	Text  string          `json:"text"`
	Data  json.RawMessage `json:"data"`  // filled when the request has a schema
	Links []string        `json:"links"` // every address that the web search really found
}

// Client sends questions to the helper.
type Client struct{ http *http.Client }

func NewClient(socket string) *Client {
	return &Client{&http.Client{Transport: &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", socket)
		},
	}}}
}

// Ready tells if the helper is running.
func (c *Client) Ready(ctx context.Context) bool {
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://helper/health", nil) // req = request
	if err != nil {
		return false
	}
	res, err := c.http.Do(req) // res = response
	if err != nil {
		return false
	}
	res.Body.Close()
	return res.StatusCode == http.StatusOK
}

func (c *Client) Ask(ctx context.Context, in Request) (Answer, error) {
	var out Answer
	body, err := json.Marshal(in)
	if err != nil {
		return out, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://helper/ask", bytes.NewReader(body))
	if err != nil {
		return out, err
	}
	res, err := c.http.Do(req)
	if err != nil {
		return out, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		text, _ := io.ReadAll(io.LimitReader(res.Body, 1000))
		return out, fmt.Errorf("helper: %s", text)
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 4_000_000)).Decode(&out); err != nil {
		return out, errors.New("helper: the answer is not readable")
	}
	return out, nil
}
