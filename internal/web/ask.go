package web

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"eigenland/internal/agent"
	"eigenland/internal/book"
)

// Assistant is the connection to the Claude API. Without a key only the admin can
// ask, with Claude Code on this computer (see ai.go).
type Assistant struct {
	URL   string
	Key   string
	Model string
}

const askRules = `You are the assistant of "Eigenland", an app that helps people in Germany to find land and build a house.
Answer from the book below. Rules:
- Answer in the language of the question (English, Farsi or German). Keep important German terms and explain them.
- Use simple words and short sentences (language level B1). Give a small example with numbers when it helps.
- After a fact from the book, name its chapter like this: [[chapter-id]]. Use only ids that exist in the book.
- If the book does not have the answer, say so clearly first. Then you may give general knowledge, marked as "not from the book".
- Never invent numbers, laws or sources. The book was checked on %s. Say it when a rule can have changed.
- Suggest only legal ways to save tax. For a final decision about tax, law or a loan, name who to ask.
- Marks you may use: "## " heading, "- " list, "1. " steps, "**bold**", and tables with lines like "| a | b |" without a line of dashes.

<book>
%s
</book>`

type message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// ask sends the question and the last messages of this talk to the AI. Name,
// salary, savings and plots of the user are not sent.
func (s *Server) ask(w http.ResponseWriter, r *http.Request, u *user) {
	if !s.canAsk(r.Context(), u) {
		fail(w, http.StatusServiceUnavailable, "no AI is connected", nil)
		return
	}
	var in struct {
		Messages []message `json:"messages"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 200_000)).Decode(&in); err != nil {
		fail(w, http.StatusBadRequest, "the question is not readable", nil)
		return
	}
	if err := checkMessages(in.Messages); err != nil {
		fail(w, http.StatusBadRequest, err.Error(), nil)
		return
	}
	// The admin asks with the login on this computer if the helper runs, everybody else with the key.
	if u.Admin && s.helper.Ready(r.Context()) {
		free, err := wait(r.Context(), s.claudeSlots)
		if err == nil {
			defer free()
			var got agent.Answer
			if got, err = s.helper.Ask(r.Context(), agent.Request{System: s.library.ask(), Prompt: talk(in.Messages), Model: "sonnet"}); err == nil {
				send(w, http.StatusOK, map[string]string{"answer": got.Text})
				return
			}
		}
		aiFail(w, r, err)
		return
	}
	answer, err := s.assistant.answer(r.Context(), s.library.ask(), in.Messages)
	if err != nil {
		fail(w, http.StatusBadGateway, err.Error(), nil)
		return
	}
	send(w, http.StatusOK, map[string]string{"answer": answer})
}

// talk writes the messages as one text, because Claude Code takes one question.
func talk(messages []message) string {
	if len(messages) == 1 {
		return messages[0].Content
	}
	var b strings.Builder // b = builder
	b.WriteString("This is our talk so far. Answer only the last question.\n")
	for _, m := range messages { // m = message
		name := "Question"
		if m.Role == "assistant" {
			name = "Your answer"
		}
		fmt.Fprintf(&b, "\n%s:\n%s\n", name, m.Content)
	}
	return b.String()
}

func checkMessages(messages []message) error {
	if len(messages) == 0 || len(messages) > 21 || len(messages)%2 == 0 {
		return errors.New("please start a new talk")
	}
	for i, m := range messages { // m = message
		want, limit := "user", 2000
		if i%2 == 1 {
			want, limit = "assistant", 20_000
		}
		if m.Role != want || strings.TrimSpace(m.Content) == "" {
			return errors.New("please write a question")
		}
		if utf8.RuneCountInString(m.Content) > limit {
			return fmt.Errorf("the text is too long (more than %d letters)", limit)
		}
	}
	return nil
}

func askText(b *book.Book) string {
	return fmt.Sprintf(askRules, b.Checked, b.English())
}

// answer calls the Messages API. The errors are written for the user, the
// details go to the log.
func (a Assistant) answer(ctx context.Context, rules string, messages []message) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	body, err := json.Marshal(map[string]any{
		"model": a.Model, "max_tokens": 8000, "messages": messages,
		// cache_control: the API remembers the book for some minutes, so the
		// next questions cost much less.
		"system": []any{map[string]any{"type": "text", "text": rules, "cache_control": map[string]string{"type": "ephemeral"}}},
	})
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.URL+"/v1/messages", bytes.NewReader(body)) // req = request
	if err != nil {
		return "", err
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("x-api-key", a.Key)
	req.Header.Set("anthropic-version", "2023-06-01")
	res, err := http.DefaultClient.Do(req) // res = response
	if err != nil {
		log.Printf("AI: %v", err)
		return "", errors.New("the AI service does not answer, please try again")
	}
	defer res.Body.Close()
	text, err := io.ReadAll(io.LimitReader(res.Body, 2_000_000))
	if err != nil {
		log.Printf("AI: %v", err)
		return "", errors.New("the AI service stopped in the middle, please try again")
	}
	if res.StatusCode != http.StatusOK {
		log.Printf("AI: status %d: %.500s", res.StatusCode, text)
		switch res.StatusCode {
		case http.StatusUnauthorized, http.StatusForbidden:
			return "", errors.New("the AI key is not valid, please check the file .env")
		case http.StatusTooManyRequests, 529: // 529 = overloaded
			return "", errors.New("the AI service is busy, please try again in a minute")
		}
		return "", errors.New("the AI service had an error, see: make logs")
	}
	var out struct {
		Content []struct{ Type, Text string }
		Stop    string `json:"stop_reason"`
	}
	if err := json.Unmarshal(text, &out); err != nil {
		log.Printf("AI: %v", err)
		return "", errors.New("the AI answer is not readable")
	}
	var answer strings.Builder
	for _, block := range out.Content {
		if block.Type == "text" {
			answer.WriteString(block.Text)
		}
	}
	if strings.TrimSpace(answer.String()) == "" {
		log.Printf("AI: empty answer, stop reason %q", out.Stop)
		return "", errors.New("the AI gave no answer, please ask in other words")
	}
	if out.Stop == "max_tokens" {
		answer.WriteString("\n\n(The answer was too long and stops here.)")
	}
	return answer.String(), nil
}
