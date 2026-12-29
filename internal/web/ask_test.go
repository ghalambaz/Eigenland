package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"eigenland/internal/book"
)

func TestAnswer(t *testing.T) {
	b, err := book.Load() // b = book
	if err != nil {
		t.Fatal(err)
	}
	status, reply := 200, `{"content":[{"type":"thinking","thinking":"x"},{"type":"text","text":"See [[kfw]]."}],"stop_reason":"end_turn"}`
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Model    string
			System   []struct{ Text string }
			Messages []message
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			t.Error(err)
		}
		if r.URL.Path != "/v1/messages" || r.Header.Get("x-api-key") != "key" || in.Model != "m" ||
			!strings.Contains(in.System[0].Text, "Effizienzhaus 40") || in.Messages[0].Content != "What is KfW?" {
			t.Errorf("bad request: %s %+v", r.URL, in.Messages)
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(reply))
	}))
	defer api.Close()
	ai := Assistant{URL: api.URL, Key: "key", Model: "m"}
	question := []message{{"user", "What is KfW?"}}
	if got, err := ai.answer(t.Context(), askText(b), question); err != nil || got != "See [[kfw]]." {
		t.Fatal(got, err)
	}
	status, reply = 401, `{}`
	if _, err := ai.answer(t.Context(), askText(b), question); err == nil || !strings.Contains(err.Error(), "key is not valid") {
		t.Fatal(err)
	}
	status, reply = 200, `{"content":[],"stop_reason":"refusal"}`
	if _, err := ai.answer(t.Context(), askText(b), question); err == nil {
		t.Fatal("an empty answer must be an error")
	}
}

func TestCheckMessages(t *testing.T) {
	q, a := message{"user", "Q"}, message{"assistant", "A"} // q = question, a = answer
	for name, test := range map[string]struct {
		messages []message
		ok       bool
	}{
		"one question":   {[]message{q}, true},
		"second":         {[]message{q, a, q}, true},
		"empty":          {nil, false},
		"ends with AI":   {[]message{q, a}, false},
		"wrong order":    {[]message{a, q, a}, false},
		"empty question": {[]message{{"user", " "}}, false},
		"too long":       {[]message{{"user", strings.Repeat("ق", 2001)}}, false},
	} {
		if err := checkMessages(test.messages); (err == nil) != test.ok {
			t.Errorf("%s: %v", name, err)
		}
	}
}
