package web

import (
	"bytes"
	"compress/gzip"
	"database/sql"
	"encoding/gob"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"testing/fstest"

	"eigenland/internal/agent"
	"eigenland/internal/book"
	"eigenland/internal/collect"
	"eigenland/internal/db"
	"eigenland/internal/directory"
	"eigenland/internal/travel"
)

// Needs a PostGIS database: TEST_DATABASE_URL=... go test -p 1 ./...
func TestAPI(t *testing.T) {
	address := os.Getenv("TEST_DATABASE_URL")
	if address == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	if u, err := url.Parse(address); err != nil || !strings.Contains(u.Path, "test") {
		t.Fatal("the test deletes data: the database name must contain \"test\"")
	}
	conn, err := db.Open(t.Context(), address)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if _, err := conn.Exec(`TRUNCATE zone, job, collection_area, setting, place, flood, noise, transport_line, timetable, cell, book_file, app_user, company, note, plot, plot_vote, search_page;
		INSERT INTO collection_area SELECT 1, name, geom, with_margin(geom) FROM district WHERE id = 'DE600';
		INSERT INTO zone (source, ext_id, state, name, value, kind, job_id, geom) VALUES
		('hamburg', 'big', 'Hamburg', 'Big', 900, 'flat', 1, ST_Multi(ST_MakeEnvelope(10.1, 53.5, 10.2, 53.65, 4326))),
		('hamburg', 'house', 'Hamburg', 'House', 435, 'house', 1, ST_Multi(ST_MakeEnvelope(10.1, 53.5, 10.2, 53.65, 4326)));
		INSERT INTO place (source, ext_id, kind, name, modes, lines, per_hour, job_id, geom)
		SELECT 'hvv', i::text, 'station', 'Stop ' || i, 'U-Bahn', 'U1', 12, 1, ST_SetSRID(ST_MakePoint(10.15, 53.6 + i * 0.001), 4326) FROM generate_series(1, 5) i;
		INSERT INTO place (source, ext_id, kind, name, job_id, geom) VALUES ('osm', 'far', 'school', 'Far', 1, ST_SetSRID(ST_MakePoint(10.15, 53.7), 4326));
		INSERT INTO flood (source, kind, name, job_id, geom) VALUES ('flood-hamburg', 'legal', 'Alster', 1, ST_MakeEnvelope(10.14, 53.59, 10.16, 53.61, 4326))`); err != nil {
		t.Fatal(err)
	}
	collector := collect.New(conn, nil) // no sources: the test never uses the internet
	text, err := book.Load()
	if err != nil {
		t.Fatal(err)
	}
	companies, err := directory.Load()
	if err != nil {
		t.Fatal(err)
	}
	ollama, socket := newOllama(t), t.TempDir()+"/none"
	handler := New(t.Context(), conn, collector, fstest.MapFS{"index.html": {Data: []byte("ui")}}, text, companies, Assistant{}, LocalModel{URL: ollama.URL, Model: "small"}, agent.NewClient(socket))

	var cookie *http.Cookie
	call := func(method, path, body string, wantCode int) map[string]any {
		t.Helper()
		w := httptest.NewRecorder()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		if cookie != nil {
			r.AddCookie(cookie)
		}
		handler.ServeHTTP(w, r)
		for _, c := range w.Result().Cookies() {
			cookie = c
		}
		if w.Code != wantCode {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body)
		}
		var out map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &out)
		return out
	}

	state := call("GET", "/api/state", "", 200)
	if state["area"].(map[string]any)["label"] != "Hamburg" {
		t.Fatal(state)
	}
	place := call("GET", "/api/at?lng=10.15&lat=53.6", "", 200)
	zones := place["zones"].([]any)
	if place["inside"] != true || len(zones) != 2 || zones[0].(map[string]any)["value"] != 435.0 {
		t.Fatal("the house value must come first", place)
	}
	if place := call("GET", "/api/at?lng=11.57&lat=48.14", "", 200); place["inside"] != false ||
		place["district"].(map[string]any)["state"] != "Bayern" {
		t.Fatal(place)
	}
	if place := call("GET", "/api/at?lng=10.15&lat=53.6&near=5", "", 200); len(place["near"].(map[string]any)["station"].([]any)) != 5 {
		t.Fatal(place["near"])
	}
	call("GET", "/api/lines/11/1081/660", "", 200)
	call("GET", "/api/lines/20/1/1", "", 400)
	// 5 minutes on foot are 308 m: "Stop 1" (111 m) and "Stop 2" (223 m), but not "Stop 3" (334 m).
	around := call("GET", "/api/around?lng=10.15&lat=53.6&minutes=5", "", 200)
	reach := around["places"].(map[string]any)["station"].([]any)
	lines := around["lines"].([]any)
	if len(reach) != 2 || reach[1].(map[string]any)["walk"] != 4.0 || len(lines) != 1 || lines[0].(map[string]any)["line"] != "U1" || lines[0].(map[string]any)["stop"] != "Stop 1" {
		t.Fatal(around)
	}
	call("GET", "/api/around?lng=10.15&lat=53.6&minutes=31", "", 400)
	search := func(q string) (list []map[string]any) {
		t.Helper()
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", "/api/search?q="+url.QueryEscape(q), nil))
		if err := json.Unmarshal(w.Body.Bytes(), &list); err != nil || w.Code != 200 {
			t.Fatal(q, w.Code, w.Body)
		}
		return list
	}
	if list := search("hous"); len(list) != 1 || list[0]["kind"] != "area" || list[0]["near"] != "Hamburg" {
		t.Fatal(list)
	}
	if list := search("top"); len(list) == 0 || list[0]["kind"] != "station" {
		t.Fatal(list)
	}
	for _, q := range []string{"h", "%%", "_top", `\\`} {
		if list := search(q); len(list) != 0 {
			t.Fatal(q, list)
		}
	}
	call("POST", "/api/travel", `{"from":{"lng":10,"lat":53.5},"targets":[{"lng":10.1,"lat":53.5}]}`, 401)
	near := place["near"].(map[string]any)
	stations := near["station"].([]any)
	first := stations[0].(map[string]any)
	if len(stations) != 3 || first["name"] != "Stop 1" || first["distance"] != 111.0 || first["walk"] != 2.0 || first["perHour"] != 12.0 || near["school"] != nil {
		t.Fatal(near)
	}
	if flood := place["flood"].([]any); len(flood) != 1 || flood[0].(map[string]any)["kind"] != "legal" {
		t.Fatal(place["flood"])
	}

	// Without a login nobody can change something. The first user is the admin.
	call("PUT", "/api/admin/area", `{"label":"München","districts":["DE212"]}`, 401)
	call("PUT", "/api/settings", `{}`, 401)
	call("POST", "/api/users", `{"name":"Mohammad","password":"abc"}`, 400)
	call("POST", "/api/users", `{"name":"Mohammad","password":"abcdefg"}`, 400)
	call("POST", "/api/users", `{"name":"<b>","password":"abcd"}`, 400)
	call("POST", "/api/users", `{"name":" Mohammad ","password":"ab-c1"}`, 200)
	admin := cookie
	call("PUT", "/api/settings", `[1]`, 400)
	call("PUT", "/api/settings", `{"houseSize":140}`, 204)
	call("POST", "/api/users", `{"name":"mohammad","password":"other"}`, 409)
	call("POST", "/api/users", `{"name":"علی رضا","password":"رمزمن"}`, 200)
	friend := call("GET", "/api/login", "", 200)
	me := friend["me"].(map[string]any)
	if len(friend["users"].([]any)) != 2 || me["name"] != "علی رضا" || me["admin"] != false || me["settings"] != nil {
		t.Fatal(friend)
	}
	if text, _ := json.Marshal(friend["users"]); strings.Contains(string(text), "houseSize") {
		t.Fatal("a user can see the settings of another user")
	}
	call("PUT", "/api/admin/values", `{}`, 403)
	call("PUT", "/api/admin/book", "x", 403)
	call("DELETE", "/api/admin/book", "", 403)
	call("POST", "/api/login", `{"name":"Mohammad","password":"wrong"}`, 403)
	call("POST", "/api/login", `{"name":"nobody","password":"wrong"}`, 403)
	back := call("POST", "/api/login", `{"name":"Mohammad","password":"ab-c1"}`, 200)
	if back["me"].(map[string]any)["settings"].(map[string]any)["houseSize"] != 140.0 {
		t.Fatal(back)
	}
	cookie = admin
	testShared(t, conn, call, &cookie)
	cookie = admin
	testPlots(t, conn, handler, call, admin)
	testAI(t, conn, call, ollama)
	cookie = admin

	testTravel(t, conn, call)
	testBookZip(t, conn, handler, call, admin)
	if n := len(call("GET", "/api/districts", "", 200)["features"].([]any)); n != 400 {
		t.Fatal(n)
	}
	call("GET", "/api/tiles/10/540/330", "", 200)
	call("GET", "/api/tiles/99/0/0", "", 400)
	// The browser may keep the map data only when the address has the version.
	for path, want := range map[string]string{"/api/districts": "no-cache", "/api/districts?v=1": "private, max-age=2592000, immutable", "/api/tiles/99/0/0?v=1": "no-store"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if got := w.Header().Get("Cache-Control"); got != want {
			t.Fatalf("%s: Cache-Control %q", path, got)
		}
	}

	// Add Stade (as a district), then a drawn line: Hamburg and its zones stay.
	stade := "/api/at?lng=9.35&lat=53.55"
	if call("GET", stade, "", 200)["inside"] != false {
		t.Fatal("Stade must be outside at the start")
	}
	call("PUT", "/api/admin/area", `{"label":"Hamburg + Stade","districts":["DE939"],"add":true}`, 200)
	call("PUT", "/api/admin/area", `{"label":"Hamburg + more","line":[[12.2,51.2],[12.6,51.2],[12.6,51.5],[12.2,51.5]],"add":true}`, 200)
	for _, path := range []string{stade, "/api/at?lng=12.4&lat=51.35", "/api/at?lng=10.15&lat=53.6"} {
		if call("GET", path, "", 200)["inside"] != true {
			t.Fatal("must be inside after adding:", path)
		}
	}
	if zones := call("GET", "/api/at?lng=10.15&lat=53.6", "", 200)["zones"].([]any); len(zones) != 2 {
		t.Fatal("adding an area must keep the old zones", zones)
	}

	// Move to Munich: old zones go away, and the missing source is shown.
	state = call("PUT", "/api/admin/area", `{"label":"München","districts":["DE212"]}`, 200)
	if missing := state["missingStates"].([]any); len(missing) != 1 || missing[0] != "Bayern" {
		t.Fatal(missing)
	}
	if zones := call("GET", "/api/at?lng=10.15&lat=53.6", "", 200)["zones"].([]any); len(zones) != 0 {
		t.Fatal(zones)
	}
	call("PUT", "/api/admin/area", `{"label":"Leipzig","line":[[12.2,51.2],[12.6,51.2],[12.6,51.5],[12.2,51.5]]}`, 200)
	call("PUT", "/api/admin/area", `{"label":"Paris","line":[[2,48],[3,48],[3,49]]}`, 400)
	call("PUT", "/api/admin/area", `{"label":"none"}`, 400)
	call("PUT", "/api/admin/values", `{"interest":4,"repayment":0}`, 400)
	state = call("PUT", "/api/admin/values", `{"interest":4,"repayment":2,"buildingAttached":3000,"buildingSeparate":3500,
		"landMarketFactor":1.3,"maxPaymentPercent":35,"heatPump":23000,"solar":14300,"workshop":20000,
		"oldInterest":3.6,"governmentLoan":100000,"governmentInterest":2.7,"freeMonths":15}`, 200)
	if state["values"].(map[string]any)["heatPump"] != 23000.0 || state["values"].(map[string]any)["freeMonths"] != 15.0 {
		t.Fatal(state["values"])
	}

	for range 5 {
		call("POST", "/api/login", `{"name":"Mohammad","password":"wrong"}`, 403)
	}
	call("POST", "/api/login", `{"name":"Mohammad","password":"ab-c1"}`, 429)
	call("POST", "/api/login", `{"name":"علی رضا","password":"رمزمن"}`, 200)                       // the lock is only for one user
	if _, err := conn.Exec(`UPDATE app_user SET hash = NULL WHERE name = 'علی رضا'`); err != nil { // make reset-password
		t.Fatal(err)
	}
	call("POST", "/api/login", `{"name":"علی رضا","password":"new1"}`, 200)
	call("POST", "/api/login", `{"name":"علی رضا","password":"new2"}`, 403)
	cookie = admin
	call("POST", "/api/advice", `{"weights":[0,0,0,0]}`, 400)
	if got := call("POST", "/api/advice", `{"weights":[35,35,20,10],"line":[],"maxValues":{},"avoidFlood":true}`, 200); got["places"] == nil {
		t.Fatal(got)
	}
	call("POST", "/api/logout", "", 204)
	cookie = admin // an old cookie is worthless after the logout
	call("PUT", "/api/admin/values", `{}`, 401)

	w := httptest.NewRecorder()
	r := httptest.NewRequest("PUT", "/api/admin/area", strings.NewReader("{}"))
	r.Header.Set("Sec-Fetch-Site", "cross-site")
	handler.ServeHTTP(w, r)
	if w.Code != http.StatusForbidden {
		t.Fatal("another website could change data:", w.Code)
	}
	call("POST", "/api/advice", `{"weights":[1,1,1,1]}`, 401)
	testAdvice(t, conn)
}

// Companies, notes and admin rights. At the start the cookie belongs to the admin.
func testShared(t *testing.T, conn *sql.DB, call func(method, path, body string, wantCode int) map[string]any, cookie **http.Cookie) {
	t.Helper()
	admin := *cookie
	login := func(name, password string) *http.Cookie {
		call("POST", "/api/login", `{"name":"`+name+`","password":"`+password+`"}`, 200)
		return *cookie
	}
	friend := login("علی رضا", "رمزمن")
	// list reads a list as text, because call returns only objects.
	list := func(path string) string {
		var text string
		query := map[string]string{"company": "SELECT coalesce(string_agg(name || status, ','), '') FROM company", "note": "SELECT coalesce(string_agg(title, ','), '') FROM note"}[path]
		if err := conn.QueryRow(query).Scan(&text); err != nil {
			t.Fatal(err)
		}
		return text
	}
	good := `{"name":"Haus AG","kind":"prefab","area":"","price":3100,"included":"","status":"Contacted","link":"https://example.com","note":""}`
	call("POST", "/api/companies", strings.Replace(good, "https://example.com", "javascript:alert(1)", 1), 400)
	call("POST", "/api/companies", strings.Replace(good, "prefab", "pirate", 1), 400)
	if got := call("GET", "/api/directory", "", 200); len(got["companies"].([]any)) < 100 || len(got["works"].([]any)) < 15 {
		t.Fatal("bad directory")
	}
	call("POST", "/api/companies", good, 204)
	if got := call("GET", "/api/book", "", 200); got["ai"] != false || len(got["book"].(map[string]any)["parts"].([]any)) != 12 {
		t.Fatal("bad book")
	}
	call("POST", "/api/ask", `{"messages":[{"role":"user","content":"Hi"}]}`, 503) // no key
	call("POST", "/api/notes", `{"title":" ","body":"","published":true}`, 400)
	call("POST", "/api/notes", `{"title":"Secret draft","body":"x","published":false}`, 204)
	var companyID, noteID string
	if err := conn.QueryRow(`SELECT (SELECT id FROM company), (SELECT id FROM note)`).Scan(&companyID, &noteID); err != nil {
		t.Fatal(err)
	}

	// A third user is not the owner and not an admin.
	call("POST", "/api/users", `{"name":"Third","password":"1234"}`, 200)
	call("PUT", "/api/companies/"+companyID, good, 404)
	call("DELETE", "/api/companies/"+companyID, "", 404)
	call("PUT", "/api/notes/"+noteID, `{"title":"hacked","body":"","published":true}`, 404)
	call("PUT", "/api/admin/users", `{"name":"Third","admin":true}`, 403)
	// The switch is on, but without an API key the login of the admin stays closed for others.
	call("PUT", "/api/admin/ai", `{"friends":true}`, 403)
	call("POST", "/api/ai/wish", `{"text":"x","ai":"claude"}`, 403)
	call("POST", "/api/ai/web", `{"places":["Winsen"],"language":"en"}`, 403)
	if state := call("GET", "/api/ai", "", 200); state["local"] != true || state["claude"] != false || state["key"] != nil {
		t.Fatal(state)
	}

	*cookie = admin
	call("PUT", "/api/companies/"+companyID, strings.Replace(good, "Contacted", "Chosen", 1), 204) // the admin may
	call("DELETE", "/api/notes/"+noteID, "", 404)                                                  // but a draft is private
	if list("company") != "Haus AGChosen" || list("note") != "Secret draft" {
		t.Fatal(list("company"), list("note"))
	}
	*cookie = friend
	call("PUT", "/api/notes/"+noteID, `{"title":"Public","body":"## Hi","published":true}`, 204)
	*cookie = admin
	call("PUT", "/api/notes/"+noteID, `{"title":"hacked","body":"","published":true}`, 404) // only the author writes
	call("DELETE", "/api/notes/"+noteID, "", 204)

	call("PUT", "/api/admin/users", `{"name":"Mohammad","admin":false}`, 409) // the last admin
	call("PUT", "/api/admin/users", `{"name":"Third","admin":true}`, 200)
	call("PUT", "/api/admin/users", `{"name":"Mohammad","admin":false}`, 200)
	call("PUT", "/api/admin/values", `{}`, 403)
	if _, err := conn.Exec(`UPDATE app_user SET admin = (name = 'Mohammad'); DELETE FROM app_user WHERE name = 'Third'`); err != nil {
		t.Fatal(err)
	}
}

func testPlots(t *testing.T, conn *sql.DB, handler http.Handler, call func(method, path, body string, wantCode int) map[string]any, admin *http.Cookie) {
	t.Helper()
	call("POST", "/api/plots", `{"address":"A","price":0,"size":600,"link":"","note":"","lng":null,"lat":null}`, 400)
	call("POST", "/api/plots", `{"address":"A","price":1,"size":600,"link":"javascript:x","note":"","lng":null,"lat":null}`, 400)
	call("POST", "/api/plots", `{"address":"No place","price":200000,"size":500,"link":"","note":"","lng":null,"lat":null}`, 204)
	call("POST", "/api/plots", `{"address":"Weg 1","price":300000,"size":600,"link":"https://example.com","note":"","lng":10.15,"lat":53.6}`, 204)
	var id string
	if err := conn.QueryRow(`SELECT id FROM plot WHERE address = 'Weg 1'`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	call("PUT", "/api/plots/"+id+"/vote", `{"vote":"perhaps"}`, 400)
	call("PUT", "/api/plots/999999/vote", `{"vote":"yes"}`, 404)
	call("PUT", "/api/plots/"+id+"/vote", `{"vote":"yes"}`, 204)
	call("PUT", "/api/plots/"+id+"/vote", `{"vote":"maybe"}`, 204)
	w, r := httptest.NewRecorder(), httptest.NewRequest("GET", "/api/plots", nil)
	r.AddCookie(admin)
	handler.ServeHTTP(w, r)
	var plots []map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &plots); err != nil || len(plots) != 2 {
		t.Fatal(err, w.Body)
	}
	p, empty := plots[0], plots[1] // p = plot, newest first
	score := p["score"].(map[string]any)
	// Station at 111 m with 12 departures per hour: 60 + 40 points. A school is no supermarket: 0.
	if p["landValue"] != 435.0 || p["state"] != "Hamburg" || p["votes"].(map[string]any)["Mohammad"] != "maybe" ||
		p["flood"].([]any)[0] != "legal" || score["transport"] != 100.0 || score["shops"] != 0.0 || score["culture"] != 0.0 {
		t.Fatal(p)
	}
	if empty["landValue"] != nil || empty["lng"] != nil || empty["score"].(map[string]any)["transport"] != nil {
		t.Fatal(empty)
	}
	if p["status"] != "found" || p["nextStep"] != "" || p["nextDate"] != nil {
		t.Fatal(p)
	}
	call("PUT", "/api/plots/"+id+"/step", `{"status":"sold","nextStep":"","nextDate":null}`, 400)
	call("PUT", "/api/plots/"+id+"/step", `{"status":"called","nextStep":"","nextDate":"31.01.2027"}`, 400)
	call("PUT", "/api/plots/999999/step", `{"status":"called","nextStep":"","nextDate":null}`, 404)
	call("PUT", "/api/plots/"+id+"/step", `{"status":"called","nextStep":" Visit ","nextDate":"2027-01-31"}`, 204)
	// A change of the plot must not lose its status.
	call("PUT", "/api/plots/"+id, `{"address":"Weg 2","price":300000,"size":600,"link":"","note":"","lng":10.15,"lat":53.6}`, 204)
	w = httptest.NewRecorder()
	handler.ServeHTTP(w, r)
	if err := json.Unmarshal(w.Body.Bytes(), &plots); err != nil || plots[0]["address"] != "Weg 2" || plots[0]["status"] != "called" || plots[0]["nextStep"] != "Visit" || plots[0]["nextDate"] != "2027-01-31" {
		t.Fatal(err, w.Body)
	}
	call("DELETE", "/api/plots/"+id, "", 204)
	testSearches(t, handler, call, admin)
}

func testSearches(t *testing.T, handler http.Handler, call func(method, path, body string, wantCode int) map[string]any, admin *http.Cookie) {
	t.Helper()
	list := func() (pages []map[string]any) {
		t.Helper()
		w, r := httptest.NewRecorder(), httptest.NewRequest("GET", "/api/searches", nil)
		r.AddCookie(admin)
		handler.ServeHTTP(w, r)
		if err := json.Unmarshal(w.Body.Bytes(), &pages); err != nil || w.Code != 200 {
			t.Fatal(err, w.Code, w.Body)
		}
		return pages
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest("GET", "/api/searches", nil))
	if w.Code != 401 || len(list()) != 0 {
		t.Fatal("the list needs a login and starts empty", w.Code)
	}
	call("POST", "/api/searches", `{"name":"","url":"https://example.com"}`, 400)
	call("POST", "/api/searches", `{"name":"Bad","url":"javascript:x"}`, 400)
	call("POST", "/api/searches", `{"name":"My search","url":"https://example.com/a"}`, 204)
	call("POST", "/api/searches", `{"name":"Again","url":"https://example.com/a"}`, 409)
	call("PUT", "/api/searches/check", `{"url":"https://example.com/a","offers":-1,"note":""}`, 400)
	call("PUT", "/api/searches/check", `{"url":"https://example.com/a","offers":3,"note":" two in Winsen "}`, 204)
	call("PUT", "/api/searches/check", `{"url":"https://town.example","offers":0,"note":""}`, 204)
	pages := list()
	own, town := pages[0], pages[1]
	if len(pages) != 2 || own["name"] != "My search" || own["offers"] != 3.0 || own["note"] != "two in Winsen" || own["checkedAt"] == nil || own["checkedBy"] == nil || own["mine"] != true {
		t.Fatal(pages)
	}
	if town["name"] != "" || town["mine"] != false {
		t.Fatal(town)
	}
	call("DELETE", fmt.Sprintf("/api/searches/%v", town["id"]), "", 404) // a page of the app stays
	call("DELETE", fmt.Sprintf("/api/searches/%v", own["id"]), "", 204)
}

func testTravel(t *testing.T, conn *sql.DB, call func(method, path, body string, wantCode int) map[string]any) {
	t.Helper()
	question := `{"from":{"lng":10,"lat":53.5},"targets":[{"lng":10.1,"lat":53.5},{"lng":10.001,"lat":53.5}]}`
	// Without a timetable there is only the distance.
	out := call("POST", "/api/travel", question, 200)
	if far := out["answers"].([]any)[0].(map[string]any); out["day"] != "" || far["trip"] != nil || far["walk"].(float64) < 100 {
		t.Fatal(out)
	}
	var packed bytes.Buffer
	zipped := gzip.NewWriter(&packed)
	if err := gob.NewEncoder(zipped).Encode(travel.Timetable{Day: "2027-01-20", Stops: []travel.Stop{{Name: "A", Lng: 10, Lat: 53.5}, {Name: "B", Lng: 10.1, Lat: 53.5}},
		Lines: []travel.Line{{Name: "S1", Mode: "S-Bahn"}}, Trips: []int32{0}, Hops: []travel.Hop{{From: 0, To: 1, Dep: 480, Arr: 492}}}); err != nil {
		t.Fatal(err)
	}
	zipped.Close()
	if _, err := conn.Exec(`INSERT INTO timetable VALUES ('hvv', 5, $1)`, packed.Bytes()); err != nil {
		t.Fatal(err)
	}
	for range 2 { // the second time from memory
		out = call("POST", "/api/travel", question, 200)
		answers := out["answers"].([]any)
		trip := answers[0].(map[string]any)["trip"].(map[string]any)
		if out["day"] != "2027-01-20" || trip["minutes"] != 12.0 || trip["depart"] != "08:00" || out["ways"] != nil || answers[1].(map[string]any)["trip"] != nil {
			t.Fatal(out)
		}
	}
	if one := call("POST", "/api/travel", `{"from":{"lng":10,"lat":53.5},"targets":[{"lng":10.1,"lat":53.5}]}`, 200); len(one["ways"].([]any)) != 1 {
		t.Fatal(one)
	}
	call("POST", "/api/travel", `{"from":{"lng":10,"lat":53.5},"targets":[]}`, 400)
	call("POST", "/api/road", `{"mode":"plane","from":{"lng":10,"lat":53.5},"targets":[{"lng":10.1,"lat":53.5}]}`, 400)
	call("POST", "/api/travel", `{"from":{"lng":0,"lat":0},"targets":[{"lng":10.1,"lat":53.5}]}`, 400)
}

func testBookZip(t *testing.T, conn *sql.DB, handler http.Handler, call func(method, path, body string, wantCode int) map[string]any, admin *http.Cookie) {
	t.Helper()
	download := func() []byte {
		t.Helper()
		w, r := httptest.NewRecorder(), httptest.NewRequest("GET", "/api/book/zip", nil)
		r.AddCookie(admin)
		handler.ServeHTTP(w, r)
		if w.Code != 200 || w.Header().Get("Content-Type") != "application/zip" {
			t.Fatal(w.Code, w.Body)
		}
		return w.Body.Bytes()
	}
	files, err := book.Unzip(download())
	if err != nil {
		t.Fatal(err)
	}
	if call("GET", "/api/book", "", 200)["changedAt"] != nil {
		t.Fatal("the original book has no change date")
	}
	files["checked.txt"] = "2027-01-15"
	files["words.txt"] += "Testwort | test word | آزمایش\n"
	body, err := files.Zip()
	if err != nil {
		t.Fatal(err)
	}
	if out := call("PUT", "/api/admin/book", string(body), 200); out["chapters"].(float64) < 40 || len(out["warnings"].([]any)) != 0 {
		t.Fatal(out)
	}
	changed := func() {
		t.Helper()
		out := call("GET", "/api/book", "", 200)
		if text, _ := json.Marshal(out); out["changedAt"] == nil || out["book"].(map[string]any)["checked"] != "2027-01-15" || !strings.Contains(string(text), "Testwort") {
			t.Fatal(out["changedAt"], out["book"].(map[string]any)["checked"])
		}
	}
	changed()
	// A bad file changes nothing.
	call("PUT", "/api/admin/book", "hello", 400)
	files["02-land.md"] = "nothing"
	body, _ = files.Zip()
	if out := call("PUT", "/api/admin/book", string(body), 400); !strings.HasPrefix(out["error"].(string), "02-land.md: ") {
		t.Fatal(out)
	}
	changed()
	if again, err := book.Unzip(download()); err != nil || again["checked.txt"] != "2027-01-15" {
		t.Fatal(err)
	}
	// A new start of the app reads the changed book from the database.
	s := &Server{db: conn} // s = server
	s.loadBook(t.Context())
	if b, at := s.library.get(); b == nil || b.Checked != "2027-01-15" || at == nil || !strings.Contains(s.library.ask(), "Testwort") {
		t.Fatal("the changed book is lost after a restart")
	}
	call("DELETE", "/api/admin/book", "", 204)
	if out := call("GET", "/api/book", "", 200); out["changedAt"] != nil || out["book"].(map[string]any)["checked"] == "2027-01-15" {
		t.Fatal("the original book must be back")
	}
}
