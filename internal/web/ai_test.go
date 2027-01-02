package web

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func TestWish(t *testing.T) {
	all := []region{{Kind: "district", Name: "Harburg"}, {Kind: "part", Name: "Winsen (L.) - Moorweg", Town: "Stadt Winsen (Luhe)"}, {Kind: "part", Name: "Winsen", Town: "x"}, {Kind: "town", Name: "Stadt Winsen (Luhe)"}, {Kind: "town", Name: "Bremervörde. Stadt"}, {Kind: "town", Name: "Stadt Buchholz in der Nordheid"}, {Kind: "town", Name: "Seevetal"}, {Kind: "part", Name: "Harburg", Town: "Hamburg"}}
	stops := []region{{Kind: "around", Name: "Ahrensburg", Lng: 10.2, Lat: 53.67}, {Kind: "around", Name: "Lüneburg", Lng: 10.4, Lat: 53.25}}
	read := func(text, answer string) (wish, []region, []string, []string) {
		t.Helper()
		var form wishForm
		if err := json.Unmarshal([]byte(answer), &form); err != nil {
			t.Fatal(err)
		}
		return check(form, text, all, stops)
	}
	w, regions, unsure, left := read("۳۰۰ یورو، ۱۰ دقیقه تا ایستگاه، وینزن",
		`{"maxLandValue":300,"quiet":9,"avoidFlood":true,"near":[{"kind":"station","maxWalkMinutes":10},{"kind":"school","maxWalkMinutes":null},{"kind":"pool","maxWalkMinutes":1}],"region":"Wienzen","notSupported":["garden"," "]}`)
	if *w.MaxValue != 300 || w.Importance[4] != 3 || len(w.Near) != 2 || w.Near[1].Minutes != normalWalk || w.Region.Name != "Stadt Winsen (Luhe)" ||
		!slices.Equal(unsure, []string{"school", "region"}) || !slices.Equal(left, []string{"garden"}) || len(regions) != 2 {
		t.Fatalf("%+v %v %v %v", w, regions, unsure, left)
	}
	// Numbers that the user did not say are marked. Two places with the same name: the user can choose.
	w, regions, unsure, _ = read("Harburg, cheap, 45 min to Hauptbahnhof, up to 1.000 euro", `{"maxLandValue":1000,"minLandValue":200,"region":"Harburg","travelTo":"Hamburg Hauptbahnhof","maxTravelMinutes":45}`)
	if len(regions) != 2 || !slices.Equal(unsure, []string{"minValue"}) || w.Travel.Name != "Central station (Hamburg Hbf)" || w.Travel.Minutes != 45 {
		t.Fatalf("%+v %v %v", w, regions, unsure)
	}
	if w, _, _, _ = read("", `{"region":"Ahrensburg","travelTo":"Lüneburg"}`); w.Region.Kind != "around" || w.Travel.Name != "Lüneburg" {
		t.Fatalf("%+v", w)
	}
	if w, _, _, _ = read("", `{"region":"Bremervoerde"}`); w.Region.Name != "Bremervörde. Stadt" {
		t.Fatalf("%+v", w)
	}
	if w, _, _, _ = read("", `{"region":"Buchholz"}`); w.Region == nil {
		t.Fatal("Buchholz is not found")
	}
	// A town that is not in the text must be marked, also a stop as destination.
	if _, _, unsure, _ = read("نزدیک بوخهولتس، ۴۰ دقیقه", `{"region":"Seevetal","travelTo":"Ahrensburg","maxTravelMinutes":40}`); !slices.Equal(unsure, []string{"travel", "region"}) {
		t.Fatal(unsure)
	}
	if _, _, unsure, _ = read("in Bremervörde, 40 min to Ahrensburg", `{"region":"Bremervoerde","travelTo":"Ahrensburg","maxTravelMinutes":40}`); len(unsure) != 0 {
		t.Fatal(unsure)
	}
	if w, _, _, left = read("", `{"region":"München","travelTo":"Paris Nord"}`); w.Region != nil || w.Travel != nil || len(left) != 2 {
		t.Fatalf("unknown places must be told: %+v %v", w, left)
	}
}

func TestReallyFound(t *testing.T) {
	links := []string{"https://www.winsen.de/plots/", "https://a.example/p?id=1"}
	items := []webItem{{Title: "ok", URL: "https://winsen.de/plots"}, {Title: "made up", URL: "https://winsen.de/other"}, {Title: "other number", URL: "https://a.example/p?id=2"}, {Title: "bad", URL: "javascript:x"}}
	if good := reallyFound(items, links); len(good) != 1 || good[0].Title != "ok" {
		t.Fatal(good)
	}
}

// testAI checks who may use which AI, and the search with the filters of a wish.
func testAI(t *testing.T, conn *sql.DB, call func(method, path, body string, wantCode int) map[string]any, ollama *fakeOllama) {
	t.Helper()
	state := call("GET", "/api/ai", "", 200)
	if state["local"] != true || state["claude"] != false || state["helper"] != false || state["keyEnd"] != "" {
		t.Fatal(state)
	}
	ollama.answer = `{"maxLandValue":500,"avoidFlood":false,"near":[{"kind":"station","maxWalkMinutes":5}],"region":"Hamburg","transport":2,"notSupported":["a lake"]}`
	got := call("POST", "/api/ai/wish", `{"text":"up to 500 euro, 5 minutes to the station, Hamburg, a lake","ai":"local"}`, 200)
	if len(got["unsure"].([]any)) != 0 || got["left"].([]any)[0] != "a lake" || got["wish"].(map[string]any)["region"].(map[string]any)["kind"] != "district" {
		t.Fatal(got)
	}
	ollama.answer = `no json`
	call("POST", "/api/ai/wish", `{"text":"x","ai":"local"}`, 502)
	call("POST", "/api/ai/wish", `{"text":"x","ai":"claude"}`, 502) // the helper does not run
	call("POST", "/api/ai/wish", `{"text":"","ai":"local"}`, 400)
	call("POST", "/api/ai/wish", `{"text":"x","ai":"other"}`, 400)
	call("POST", "/api/ai/web", `{"places":[],"language":"en"}`, 400)

	find := func(part string, want int) map[string]any {
		t.Helper()
		out := call("POST", "/api/find", fmt.Sprintf(`{"priorities":["price","station","noise"],"wish":{"maxValue":null,"minValue":null,"importance":[0,0,0,0,0],"avoidFlood":false,"near":[],"travel":null,"region":null%s}}`, part), 200)
		if n := len(out["places"].([]any)); n != want {
			t.Fatalf("%s: %d places, want %d", part, n, want)
		}
		return out
	}
	if _, err := conn.Exec(`UPDATE zone SET scores = '{"price": 50, "station": 50}' WHERE kind = 'house'`); err != nil {
		t.Fatal(err)
	}
	// There is one zone for houses: 435 €, in Hamburg, its middle is at 10.15, 53.575.
	find(``, 1)
	find(`,"maxValue":435,"minValue":435`, 1)
	find(`,"maxValue":434`, 0)
	find(`,"region":{"kind":"district","name":"Hamburg","town":"","lng":0,"lat":0}`, 1)
	find(`,"region":{"kind":"district","name":"Stade","town":"","lng":0,"lat":0}`, 0)
	find(`,"region":{"kind":"around","name":"x","town":"","lng":10.15,"lat":53.6}`, 1)
	find(`,"region":{"kind":"town","name":"Winsen","town":"","lng":0,"lat":0}`, 0)
	find(`,"near":[{"kind":"station","minutes":60}]`, 1) // "Stop 1" is 2.9 km away
	find(`,"near":[{"kind":"station","minutes":40}]`, 0)
	find(`,"near":[{"kind":"station","minutes":60},{"kind":"kindergarten","minutes":60}]`, 0)
	if out := find(`,"importance":[1,3,0,0,0]`, 1); fmt.Sprint(out["priorities"]) != "[station bus price]" {
		t.Fatal(out["priorities"])
	}
	call("POST", "/api/find", `{"priorities":["price","station","noise"],"wish":{"importance":[9,0,0,0,0]}}`, 400)
	call("POST", "/api/find", `{"priorities":["price","station","noise"],"wish":{"near":[{"kind":"pool","minutes":5}]}}`, 400)
}

type fakeOllama struct {
	*httptest.Server
	answer string
}

func newOllama(t *testing.T) *fakeOllama {
	f := &fakeOllama{}
	f.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/tags") {
			_, _ = w.Write([]byte(`{"models":[{"name":"small"}]}`))
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"message": message{"assistant", f.answer}})
	}))
	t.Cleanup(f.Close)
	return f
}

// testKey checks that every user has an own key, and that only this key pays for the questions.
func testKey(t *testing.T, call func(method, path, body string, wantCode int) map[string]any, api *fakeClaude) {
	t.Helper()
	call("POST", "/api/ai/wish", `{"text":"x","ai":"claude"}`, 403) // no key: the login of the admin stays closed
	call("POST", "/api/ai/web", `{"places":["Winsen"],"language":"en"}`, 403)
	call("POST", "/api/ask", `{"messages":[{"role":"user","content":"Hi"}]}`, 403)
	if api.calls != 0 {
		t.Fatal("a question without a key left the app")
	}
	for _, bad := range []string{"", "hello", "sk-ant-admin01-aaaaaaaaaaaaaaaaaaaaaaaa", "sk-ant-oat01-aaaaaaaaaaaaaaaaaaaaaaaa", "sk-ant-api03-wrongwrongwrongwrongwrong"} {
		call("PUT", "/api/ai/key", `{"key":"`+bad+`"}`, 400)
	}
	if state := call("GET", "/api/ai", "", 200); state["claude"] != false || state["keyEnd"] != "" || state["helper"] != nil {
		t.Fatal(state)
	}
	call("PUT", "/api/ai/key", `{"key":" `+goodTestKey+` "}`, 204)
	if state := call("GET", "/api/ai", "", 200); state["claude"] != true || state["keyEnd"] != "WXYZ" {
		t.Fatal(state)
	}
	for _, path := range []string{"/api/ai", "/api/login"} {
		if strings.Contains(fmt.Sprint(call("GET", path, "", 200)), "sk-ant") {
			t.Fatal(path, "shows the key")
		}
	}
	if call("GET", "/api/book", "", 200)["ai"] != true {
		t.Fatal("the book must be open for questions")
	}
	api.answer = `{"maxLandValue":500,"region":"Hamburg"}`
	if got := call("POST", "/api/ai/wish", `{"text":"up to 500, Hamburg","ai":"claude"}`, 200); got["wish"].(map[string]any)["maxValue"] != 500.0 {
		t.Fatal(got)
	}
	api.answer = `{"items":[{"title":"A","url":"https://a.example/1","place":"W","summary":"s","date":null},{"title":"B","url":"https://made.up","place":"W","summary":"s","date":null}]}`
	if got := call("POST", "/api/ai/web", `{"places":["Winsen"],"language":"en"}`, 200); len(got["items"].([]any)) != 1 {
		t.Fatal(got)
	}
	api.answer = "Hello"
	if got := call("POST", "/api/ask", `{"messages":[{"role":"user","content":"Hi"}]}`, 200); got["answer"] != "Hello" {
		t.Fatal(got)
	}
	call("DELETE", "/api/ai/key", "", 204)
	call("POST", "/api/ai/wish", `{"text":"x","ai":"claude"}`, 403)
	call("PUT", "/api/ai/key", `{"key":"`+goodTestKey+`"}`, 204)
}

const goodTestKey = "sk-ant-api03-abcdefghijklmnopqrstuvWXYZ"

type fakeClaude struct {
	*httptest.Server
	answer string
	calls  int
}

func newClaude(t *testing.T) *fakeClaude {
	f := &fakeClaude{}
	f.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.calls++
		if r.Header.Get("x-api-key") != goodTestKey {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"stop_reason": "end_turn", "content": []any{
			map[string]any{"type": "web_search_tool_result", "content": []any{map[string]string{"url": "https://a.example/1"}}},
			map[string]string{"type": "text", "text": f.answer}}})
	}))
	t.Cleanup(f.Close)
	return f
}
