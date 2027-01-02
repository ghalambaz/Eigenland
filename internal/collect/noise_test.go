package collect

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestNoiseLevel(t *testing.T) {
	for text, want := range map[string]int{"Lden5559": 55, "LdenGreaterThan75": 75, "55": 55, "": 0, "loud": 0, "7": 0} {
		if got := noiseLevel(text); got != want {
			t.Errorf("%q: %d, want %d", text, got, want)
		}
	}
}

func gmlSquare(x, y, size float64) string {
	return fmt.Sprintf(`<Polygon><exterior><LinearRing><posList>%v %v %v %v %v %v %v %v %v %v</posList></LinearRing></exterior></Polygon>`,
		x, y, x+size, y, x+size, y+size, x, y+size, x, y)
}

// A road at 565000 (level 65) and a railway at 565500 (level 70) in Hamburg.
func TestNoise(t *testing.T) {
	conn := testDB(t)
	broken := false
	road := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query() // q = query
		count := 2
		if broken {
			count = 3
		}
		if q.Get("returnCountOnly") == "true" {
			fmt.Fprintf(w, `{"count":%d}`, count)
			return
		}
		shape := `{"type":"Feature","id":%d,"geometry":{"type":"Polygon","coordinates":[[[%d,5935000],[%d,5935000],[%d,5935400],[%d,5935400],[%d,5935000]]]},"properties":{"category":"%s"}}`
		body := `{"type":"FeatureCollection","features":[`
		switch q.Get("resultOffset") { // the second page is the last one
		case "0":
			body += fmt.Sprintf(shape, 1, 565000, 565400, 565400, 565000, 565000, "Lden6569")
		case "1":
			body += fmt.Sprintf(shape, 2, 564900, 565450, 565450, 564900, 564900, "Lden5559")
		}
		fmt.Fprint(w, body+`]}`)
	}))
	defer road.Close()
	asked := ""
	rail := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = r.URL.Query().Get("FILTER")
		fmt.Fprint(w, `<FeatureCollection numberMatched="1"><member><Isophonenbaender id="r1"><hh_measure>70</hh_measure><geometrie>`+
			gmlSquare(565500, 5935000, 400)+`</geometrie></Isophonenbaender></member></FeatureCollection>`)
	}))
	defer rail.Close()
	c := New(conn, []Source{{Key: "noise-road", Kind: "noise", URL: road.URL},
		{Key: "noise-rail", Kind: "noise", URL: rail.URL, Type: "app:Isophonenbaender", YearField: "isophonenart_id"}})
	c.client.Pause = time.Millisecond

	points := func(x float64) (score *int) {
		t.Helper()
		if err := conn.QueryRow(`SELECT (area_scores(ST_Transform(ST_SetSRID(ST_MakePoint($1, 5935200), 25832), 4326)) ->> 'noise')::int`, x).Scan(&score); err != nil {
			t.Fatal(err)
		}
		return score
	}
	c.Start(context.Background(), "noise-road")
	c.Wait()
	if points(565200) != nil {
		t.Fatal("without the railway map there must be no points")
	}
	for range 2 { // the second run must replace, not add
		c.Start(context.Background(), "noise-rail")
		c.Start(context.Background(), "noise-road")
		c.Wait()
	}
	if !strings.Contains(asked, "<ValueReference>isophonenart_id</ValueReference><Literal>1</Literal>") {
		t.Fatal(asked)
	}
	for x, want := range map[float64]int{565200: 15, 564950: 60, 565700: 0, 566500: 100} {
		if got := points(x); got == nil || *got != want {
			t.Errorf("points at %v: %v, want %d", x, got, want)
		}
	}
	shapes := func() (n int) { // n = number of shapes
		_ = conn.QueryRow(`SELECT count(*) FROM noise`).Scan(&n)
		return n
	}
	before := shapes()
	if before != 3 {
		t.Fatal("shapes:", before)
	}
	// Not all shapes arrived: the job fails and the old data stays.
	broken = true
	c.Start(context.Background(), "noise-road")
	c.Wait()
	var status, message string
	_ = conn.QueryRow(`SELECT status, message FROM job ORDER BY id DESC LIMIT 1`).Scan(&status, &message)
	if status != "failed" || message != "only 2 of 3 shapes arrived" || shapes() != before {
		t.Fatal(status, message, shapes())
	}
}

func TestRisk(t *testing.T) {
	for text, want := range map[string]string{"< 1,0": "high", "2,0 bis 3,0": "high", "3,0 bis 4,0": "check", "10,0 bis 15,0": "low", "über 40,0": "low", "nicht bekannt": "check"} {
		if got := depthRisk(text); got != want {
			t.Errorf("depth %q: %s, want %s", text, got, want)
		}
	}
	for text, want := range map[string]string{"Grundwasserböden": "high", "Stauwasserböden": "high", "Moore": "high", "Sickerwasserböden": "check"} {
		if got := soilRisk(text, ""); got != want {
			t.Errorf("soil %q: %s, want %s", text, got, want)
		}
	}
}

func TestContains(t *testing.T) {
	f := Feature{Polygons: []Polygon{{{{0, 0}, {10, 0}, {10, 10}, {0, 10}, {0, 0}}, {{4, 4}, {6, 4}, {6, 6}, {4, 6}}}}} // f = feature with a hole
	if !f.contains(2, 2) || f.contains(5, 5) || f.contains(11, 5) {
		t.Fatal(f.contains(2, 2), f.contains(5, 5), f.contains(11, 5))
	}
}

func TestLookup(t *testing.T) {
	conn := testDB(t)
	// One zone in Sasel, 100 m around the point 573859 / 5946010.
	if _, err := conn.Exec(`INSERT INTO zone (source, ext_id, state, value, kind, use_text, ref_date, job_id, geom)
		SELECT 'hamburg', 'a', 'Hamburg', 677.59, 'house', 'EFH Ein- und Zweifamilienhäuser', '2026-01-01', 1,
		       ST_Multi(ST_Transform(ST_MakeEnvelope(573759, 5945910, 573959, 5946110, 25832), 4326))`); err != nil {
		t.Fatal(err)
	}
	requests, down := 0, false
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if down {
			http.Error(w, "no", http.StatusBadRequest)
			return
		}
		q := r.URL.Query() // q = query
		here := gmlSquare(573759, 5945910, 200)
		body := ""
		value := func(year int, price float64, house string, size int) {
			body += fmt.Sprintf(`<member><v id="v%d%s"><jahrgang>%d</jahrgang><richtwert_euro>%v</richtwert_euro><nutzung_ergaenzung>EFH</nutzung_ergaenzung><strassenname>Weg</strassenname><hausnummer>%s</hausnummer><grdstk_flaeche>%d</grdstk_flaeche><geom_zone>%s</geom_zone><geom><Point><pos>573870 5946015</pos></Point></geom></v></member>`, year, house, year, price, house, size, here)
		}
		switch q.Get("TYPENAMES") {
		case "app:hh_hh_festgestellt":
			body = `<member><p id="1"><geltendes_planrecht>BSSasel</geltendes_planrecht><planrecht>https://example.com/a.pdf</planrecht><feststellungsdatum>1955-01-14</feststellungsdatum><geom>` + here + `</geom></p></member>` +
				`<member><p id="2"><geltendes_planrecht>Sasel9</geltendes_planrecht><planrecht>javascript:alert(1)</planrecht><feststellungsdatum>2001-01-14</feststellungsdatum><geom>` + here + `</geom></p></member>` +
				`<member><p id="3"><geltendes_planrecht>Next door</geltendes_planrecht><geom>` + gmlSquare(573959, 5945910, 200) + `</geom></p></member>`
		case "de.hh.up:grundwasserflurabstand_min":
			body = `<member><w id="1"><klasse_in_m_unter_gok>2,0 bis 3,0</klasse_in_m_unter_gok><stand_bearbeitung>01.12.2021</stand_bearbeitung><geom>` + here + `</geom></w></member>`
		case valuesType:
			value(2026, 677.59, "15", 900)
			if !strings.Contains(q.Get("FILTER"), "jahrgang") {
				value(2010, 299.03, "15", 900)
				value(2022, 966.51, "15", 900)
				value(2022, 1.5, "17", 900) // another address
				value(2011, 400, "15", 600) // another plot size
			}
		}
		fmt.Fprint(w, `<FeatureCollection>`+body+`</FeatureCollection>`)
	}))
	defer service.Close()
	l := NewLookup(conn) // l = lookup
	l.client.Pause = 0
	l.plansURL, l.waterURL, l.valuesURL = service.URL, service.URL, service.URL
	var lng, lat float64
	if err := conn.QueryRow(`SELECT ST_X(p), ST_Y(p) FROM ST_Transform(ST_SetSRID(ST_MakePoint(573859, 5946010), 25832), 4326) p`).Scan(&lng, &lat); err != nil {
		t.Fatal(err)
	}
	read := func(ask func(context.Context, float64, float64) (any, error), lng, lat float64) string {
		t.Helper()
		answer, err := ask(t.Context(), lng, lat)
		if err != nil {
			t.Fatal(err)
		}
		text, _ := json.Marshal(answer)
		return string(text)
	}
	want := func(got string, parts ...string) {
		t.Helper()
		for _, part := range parts {
			if !strings.Contains(got, part) {
				t.Fatalf("%q is missing in %s", part, got)
			}
		}
	}

	down = true
	want(read(l.Ground, lng, lat), `"plans":{"status":"failed"`, `"water":{"status":"failed"`)
	want(read(l.History, lng, lat), `"status":"failed"`)
	down = false
	ground := read(l.Ground, lng, lat)
	want(ground, `"items":[{"name":"Sasel9","date":"2001-01-14","pdf":""`, `{"name":"BSSasel","date":"1955-01-14","pdf":"https://example.com/a.pdf"`, `"value":"2,0 bis 3,0","risk":"high"`)
	if strings.Contains(ground, "Next door") {
		t.Fatal("the plan next door is not for this place")
	}
	want(read(l.History, lng, lat), `"street":"Weg","plotSize":900,"years":[{"year":2010,"value":299.03},{"year":2022,"value":966.51},{"year":2026,"value":677.59}]`)
	before := requests
	read(l.Ground, lng, lat)
	read(l.History, lng, lat)
	if requests != before {
		t.Fatal("the second answer must come from memory")
	}

	// Niedersachsen has the groundwater level as plain text, but no open list of plans or old prices.
	level := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "BK50 - Auswertung: Grundwasserstufe\r\n\r\n# 1\r\nFL_NR\t:468774\r\nGWS\t:3\r\n")
	}))
	defer level.Close()
	l.levelURL = level.URL
	want(read(l.Ground, 10.0, 53.35), `"state":"Niedersachsen"`, `"plans":{"status":"nosource"`, `"kind":"level","value":"3","risk":"high"`)
	want(read(l.History, 10.0, 53.35), `"status":"nosource"`)

	soil := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `<FeatureCollection><member><b id="1"><Text_BT>Pseudogley</Text_BT><Ebene1>Stauwasserböden</Ebene1><Shape>`+gmlSquare(500000, 5900000, 150000)+`</Shape></b></member></FeatureCollection>`)
	}))
	defer soil.Close()
	l.soilURL = soil.URL
	want(read(l.Ground, 10.24, 53.675), `"state":"Schleswig-Holstein"`, `"kind":"soil","value":"Pseudogley (Stauwasserböden)","risk":"high"`)
}
