package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"testing/fstest"

	"eigenland/internal/collect"
	"eigenland/internal/db"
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
	if _, err := conn.Exec(`TRUNCATE zone, job, collection_area, setting, place, flood, admin_pin;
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
	handler := New(t.Context(), conn, collector, fstest.MapFS{"index.html": {Data: []byte("ui")}})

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
	near := place["near"].(map[string]any)
	stations := near["station"].([]any)
	first := stations[0].(map[string]any)
	if len(stations) != 3 || first["name"] != "Stop 1" || first["distance"] != 111.0 || first["perHour"] != 12.0 || near["school"] != nil {
		t.Fatal(near)
	}
	if flood := place["flood"].([]any); len(flood) != 1 || flood[0].(map[string]any)["kind"] != "legal" {
		t.Fatal(place["flood"])
	}

	// Without the PIN nobody can change the area. The first login sets the PIN.
	call("PUT", "/api/admin/area", `{"label":"München","districts":["DE212"]}`, 401)
	call("PUT", "/api/admin/values", `{}`, 401)
	if state := call("GET", "/api/login", "", 200); state["pinSet"] != false || state["loggedIn"] != false {
		t.Fatal(state)
	}
	call("POST", "/api/login", `{"pin":"12"}`, 400)
	call("POST", "/api/login", `{"pin":"8642"}`, 200)
	if state := call("GET", "/api/login", "", 200); state["pinSet"] != true || state["loggedIn"] != true {
		t.Fatal(state)
	}
	mine := cookie
	cookie = &http.Cookie{Name: cookieName, Value: "guess"}
	call("PUT", "/api/admin/values", `{}`, 401)
	call("POST", "/api/login", `{"pin":"1111"}`, 403)
	cookie = mine

	if n := len(call("GET", "/api/districts", "", 200)["features"].([]any)); n != 400 {
		t.Fatal(n)
	}
	call("GET", "/api/tiles/10/540/330", "", 200)
	call("GET", "/api/tiles/99/0/0", "", 400)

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

	for range 4 { // together with the wrong PIN above: 5 failures
		call("POST", "/api/login", `{"pin":"1111"}`, 403)
		call("GET", "/api/login", "", 200)
	}
	call("POST", "/api/login", `{"pin":"8642"}`, 429)
	call("POST", "/api/logout", "", 204)
	cookie = mine // an old cookie is worthless after the logout
	call("PUT", "/api/admin/values", `{}`, 401)

	w := httptest.NewRecorder()
	r := httptest.NewRequest("PUT", "/api/admin/area", strings.NewReader("{}"))
	r.Header.Set("Sec-Fetch-Site", "cross-site")
	handler.ServeHTTP(w, r)
	if w.Code != http.StatusForbidden {
		t.Fatal("another website could change data:", w.Code)
	}
}
