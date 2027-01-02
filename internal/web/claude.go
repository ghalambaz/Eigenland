package web

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"eigenland/internal/agent"
)

// Assistant is the connection to the Claude API. Every user brings an own API key
// (see key.go), so there is no key here.
type Assistant struct {
	URL   string
	Model string // for the book and the web search
}

// smallModel is enough to fill in a form, and it is cheap.
const smallModel = "claude-haiku-5-5"

// question is the same for both ways to Claude: with an API key, or with the login of the admin.
type question struct {
	rules    string
	messages []message
	small    bool            // the small model is enough
	schema   json.RawMessage // the form of the answer, null = normal text
	web      bool            // may search the web
}

// userError is a text that the user may see. The details are already in the log.
type userError string

func (e userError) Error() string { return string(e) }

const (
	errKey    = userError("your API key does not work any more, please add a new one: Settings, part \"AI\"")
	errCredit = userError("your account at Anthropic has no credit, or the limit of the month is reached")
)

// strict changes a form to the rules of the API: every object needs "additionalProperties": false,
// and limits for numbers and lists are not allowed. Our own code checks these limits again.
func strict(schema json.RawMessage) (any, error) {
	var form any
	if err := json.Unmarshal(schema, &form); err != nil {
		return nil, err
	}
	var change func(part any)
	change = func(part any) {
		object, ok := part.(map[string]any)
		if !ok {
			return
		}
		for _, name := range []string{"minimum", "maximum", "maxItems"} {
			delete(object, name)
		}
		if fields, ok := object["properties"].(map[string]any); ok {
			object["additionalProperties"] = false
			for _, field := range fields {
				change(field)
			}
		}
		change(object["items"])
	}
	change(form)
	return form, nil
}

type block struct {
	Type    string          `json:"type"`
	Text    string          `json:"text"`
	Content json.RawMessage `json:"content"` // the pages that a web search found
}

// ask sends one question to the Messages API. The key of the user pays for it.
func (a Assistant) ask(ctx context.Context, key string, q question) (agent.Answer, error) {
	answer := agent.Answer{Links: []string{}}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Minute)
	defer cancel()
	messages := []any{}
	for _, m := range q.messages { // m = message
		messages = append(messages, m)
	}
	body := map[string]any{
		"model": a.Model, "max_tokens": 8000,
		// cache_control: the API remembers the book for some minutes, so the
		// next questions cost much less.
		"system": []any{map[string]any{"type": "text", "text": q.rules, "cache_control": map[string]string{"type": "ephemeral"}}},
	}
	output := map[string]any{}
	if q.small {
		body["model"], output["effort"] = smallModel, "low"
	}
	if len(q.schema) > 0 {
		form, err := strict(q.schema)
		if err != nil {
			return answer, err
		}
		output["format"] = map[string]any{"type": "json_schema", "schema": form}
	}
	if len(output) > 0 {
		body["output_config"] = output
	}
	if q.web {
		// direct = every found page comes back to us, so reallyFound can compare the addresses.
		body["tools"] = []any{map[string]any{"type": "web_search_20260318", "name": "web_search", "max_uses": 4, "allowed_callers": []string{"direct"}}}
	}
	// The API can pause a long web search. Then we send its answer back, and it continues.
	for range 4 {
		body["messages"] = messages
		text, err := a.call(ctx, key, http.MethodPost, "/v1/messages", body)
		if err != nil {
			return answer, err
		}
		var out struct {
			Content json.RawMessage `json:"content"`
			Stop    string          `json:"stop_reason"`
		}
		var blocks []block
		if err = json.Unmarshal(text, &out); err == nil {
			err = json.Unmarshal(out.Content, &blocks)
		}
		if err != nil {
			log.Printf("AI: %v", err)
			return answer, userError("the AI answer is not readable")
		}
		var all strings.Builder
		last := ""
		for _, b := range blocks { // b = block
			switch b.Type {
			case "text":
				all.WriteString(b.Text)
				last = b.Text
			case "web_search_tool_result":
				var pages []struct{ URL string } // an error is not a list, then there are no pages
				if json.Unmarshal(b.Content, &pages) == nil {
					for _, page := range pages {
						answer.Links = append(answer.Links, page.URL)
					}
				}
			}
		}
		if out.Stop == "pause_turn" {
			messages = append(messages, map[string]any{"role": "assistant", "content": out.Content})
			continue
		}
		if len(q.schema) > 0 {
			if out.Stop != "end_turn" {
				log.Printf("AI: no form, stop reason %q", out.Stop)
				return answer, userError("the AI gave no good answer, please try again")
			}
			answer.Data = json.RawMessage(last) // text before a web search is not the form
			return answer, nil
		}
		answer.Text = all.String()
		if strings.TrimSpace(answer.Text) == "" {
			log.Printf("AI: empty answer, stop reason %q", out.Stop)
			return answer, userError("the AI gave no answer, please ask in other words")
		}
		if out.Stop == "max_tokens" {
			answer.Text += "\n\n(The answer was too long and stops here.)"
		}
		return answer, nil
	}
	return answer, errors.New("AI: paused too often")
}

// works asks for the list of models. This is free and shows if the key is good.
func (a Assistant) works(ctx context.Context, key string) error {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	_, err := a.call(ctx, key, http.MethodGet, "/v1/models?limit=1", nil)
	return err
}

// call sends one request. The errors are written for the user, the details go to the log.
func (a Assistant) call(ctx context.Context, key, method, path string, in any) ([]byte, error) {
	var body io.Reader
	if in != nil {
		text, err := json.Marshal(in)
		if err != nil {
			return nil, err
		}
		body = bytes.NewReader(text)
	}
	req, err := http.NewRequestWithContext(ctx, method, a.URL+path, body) // req = request
	if err != nil {
		return nil, err
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("x-api-key", key)
	req.Header.Set("anthropic-version", "2023-06-01")
	res, err := http.DefaultClient.Do(req) // res = response
	if err != nil {
		log.Printf("AI: %v", err)
		return nil, userError("the AI service does not answer, please try again")
	}
	defer res.Body.Close()
	text, err := io.ReadAll(io.LimitReader(res.Body, 8_000_000))
	if err != nil {
		log.Printf("AI: %v", err)
		return nil, userError("the AI service stopped in the middle, please try again")
	}
	if res.StatusCode == http.StatusOK {
		return text, nil
	}
	log.Printf("AI: status %d: %.500s", res.StatusCode, text)
	switch res.StatusCode {
	case http.StatusUnauthorized, http.StatusForbidden:
		return nil, errKey
	case http.StatusPaymentRequired:
		return nil, errCredit
	case http.StatusTooManyRequests, 529: // 529 = overloaded
		return nil, userError("the AI service is busy or your limit is reached, please try again in a minute")
	case http.StatusBadRequest:
		// No credit comes as a normal "bad request", only the text tells it.
		if bytes.Contains(text, []byte("credit balance")) {
			return nil, errCredit
		}
	}
	return nil, userError("the AI service had an error, see: make logs")
}
