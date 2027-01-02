package web

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"eigenland/internal/agent"
	"eigenland/internal/book"
)

// A small server plays the Claude API.
func TestClaude(t *testing.T) {
	b, err := book.Load() // b = book
	if err != nil {
		t.Fatal(err)
	}
	status, replies := 200, []string{}
	var bodies []map[string]any
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in map[string]any
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			t.Error(err)
		}
		bodies = append(bodies, in)
		if r.URL.Path != "/v1/messages" || r.Header.Get("x-api-key") != "key" {
			t.Errorf("bad request: %s", r.URL)
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(replies[0]))
		replies = replies[1:]
	}))
	defer api.Close()
	ai := Assistant{URL: api.URL, Model: "m"}
	try := func(q question, code int, answers ...string) (agent.Answer, error) {
		status, replies, bodies = code, answers, nil
		return ai.ask(t.Context(), "key", q)
	}
	ask := question{rules: askText(b), messages: []message{{"user", "What is KfW?"}}}
	got, err := try(ask, 200, `{"content":[{"type":"thinking","thinking":"x"},{"type":"text","text":"See [[kfw]]."}],"stop_reason":"end_turn"}`)
	if sent := fmt.Sprint(bodies[0]); err != nil || got.Text != "See [[kfw]]." || bodies[0]["model"] != "m" || !strings.Contains(sent, "Effizienzhaus 40") || !strings.Contains(sent, "What is KfW?") {
		t.Fatal(got, err)
	}
	for want, test := range map[error]struct {
		code  int
		reply string
	}{
		errKey:    {401, `{}`},
		errCredit: {400, `{"error":{"message":"Your credit balance is too low"}}`},
	} {
		if _, err := try(ask, test.code, test.reply); err != want {
			t.Fatal(err, want)
		}
	}
	if _, err := try(ask, 200, `{"content":[],"stop_reason":"refusal"}`); err == nil {
		t.Fatal("an empty answer must be an error")
	}

	// A form for the small model, without the limits that the API does not accept.
	form := question{rules: "r", messages: []message{{"user", "x"}}, small: true, schema: wishSchema}
	got, err = try(form, 200, `{"content":[{"type":"text","text":"{\"cheap\":2}"}],"stop_reason":"end_turn"}`)
	sent, _ := json.Marshal(bodies[0])
	if err != nil || string(got.Data) != `{"cheap":2}` || bodies[0]["model"] != smallModel || strings.Contains(string(sent), "minimum") || strings.Count(string(sent), `"additionalProperties":false`) != 2 {
		t.Fatal(got, err, string(sent))
	}
	if _, err = try(form, 200, `{"content":[{"type":"text","text":"{"}],"stop_reason":"max_tokens"}`); err == nil {
		t.Fatal("half a form must be an error")
	}

	// A web search that pauses: the first answer goes back, and the pages of both parts count.
	got, err = try(question{rules: "r", messages: []message{{"user", "x"}}, schema: webSchema, web: true}, 200,
		`{"content":[{"type":"text","text":"I search."},{"type":"web_search_tool_result","content":[{"type":"web_search_result","url":"https://a.example/1","encrypted_content":"e1"}]}],"stop_reason":"pause_turn"}`,
		`{"content":[{"type":"web_search_tool_result","content":{"type":"web_search_tool_result_error"}},{"type":"web_search_tool_result","content":[{"url":"https://a.example/2"}]},{"type":"text","text":"Done:"},{"type":"text","text":"{\"items\":[]}"}],"stop_reason":"end_turn"}`)
	if err != nil || fmt.Sprint(got.Links) != "[https://a.example/1 https://a.example/2]" || string(got.Data) != `{"items":[]}` || len(bodies) != 2 {
		t.Fatal(got, err)
	}
	if back := bodies[1]["messages"].([]any); len(back) != 2 || !strings.Contains(fmt.Sprint(back[1]), "encrypted_content:e1") {
		t.Fatal(back)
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
