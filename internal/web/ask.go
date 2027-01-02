package web

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"unicode/utf8"

	"eigenland/internal/book"
)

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
	answer, err := s.askClaude(r.Context(), u, question{rules: s.library.ask(), messages: in.Messages})
	if err != nil {
		aiFail(w, r, err)
		return
	}
	send(w, http.StatusOK, map[string]string{"answer": answer.Text})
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
