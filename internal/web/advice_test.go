package web

import (
	"database/sql"
	"testing"

	"eigenland/internal/collect"
)

func TestSpread(t *testing.T) {
	spots := []spot{{10, 53.5, 90, 0}, {10.001, 53.5, 89, 0}, {10.05, 53.5, 80, 0}, {10.1, 53.5, 70, 0}} // 66 m, then about 3 km steps
	got := spread(spots, 500, 2)
	if len(got) != 2 || got[0].score != 90 || got[1].score != 80 {
		t.Fatal(got)
	}
}

func TestAdviceInput(t *testing.T) {
	for name, test := range map[string]struct {
		in adviceInput
		ok bool
	}{
		"whole area":   {adviceInput{Priorities: []string{"price", "station", "supermarket"}}, true},
		"no priority":  {adviceInput{}, false},
		"twice":        {adviceInput{Priorities: []string{"price", "price"}}, false},
		"two points":   {adviceInput{Priorities: []string{"price"}, Line: [][2]float64{{1, 1}, {2, 2}}}, false},
		"three points": {adviceInput{Priorities: []string{"price"}, Line: [][2]float64{{1, 1}, {2, 2}, {2, 1}}}, true},
	} {
		if got := test.in.problem(); (got == "") != test.ok {
			t.Errorf("%s: %q", name, got)
		}
	}
}

// testAdvice runs inside TestAPI, because it needs the database.
func testAdvice(t *testing.T, conn *sql.DB) {
	t.Helper()
	tx, err := conn.Exec(`DELETE FROM zone; DELETE FROM flood; DELETE FROM place;
		UPDATE collection_area SET geom = ST_Multi(ST_MakeEnvelope(10, 53.5, 10.4, 53.7, 4326));
		INSERT INTO zone (source, ext_id, state, name, value, kind, job_id, geom, scores)
		SELECT 'hamburg', n, 'Hamburg', n, v, 'house', 1, ST_Multi(ST_Expand(ST_SetSRID(ST_MakePoint(x, 53.55), 4326), 0.001)), jsonb_build_object('price', sp, 'station', st, 'supermarket', 50)
		FROM (VALUES ('cheap', 300, 10.02, 100, 10), ('train', 900, 10.08, 20, 100), ('water', 300, 10.14, 100, 100)) z(n, v, x, sp, st);
		INSERT INTO flood (source, kind, name, job_id, geom) VALUES ('flood-hamburg', 'legal', 'Elbe', 1, ST_MakeEnvelope(10.13, 53.5, 10.15, 53.6, 4326));
		INSERT INTO place (source, ext_id, kind, name, job_id, geom) VALUES
		('osm', 'a', 'kindergarten', 'Ahrensburg', 1, ST_SetSRID(ST_MakePoint(10.235, 53.675), 4326)),
		('osm', 'b', 'supermarket', 'Shop', 1, ST_SetSRID(ST_MakePoint(10.236, 53.675), 4326))`)
	if err != nil {
		t.Fatal(tx, err)
	}
	s := &Server{db: conn, collector: collect.New(conn, []collect.Source{{Key: "hamburg", Kind: "land", State: "Hamburg"}})} // s = server
	ask := func(in adviceInput, line any) (names []string, noPrice int) {
		t.Helper()
		out, err := s.advise(t.Context(), in, line, nil)
		if err != nil {
			t.Fatal(err)
		}
		for _, place := range out["places"].([]advicePlace) {
			var name string
			if err := conn.QueryRow(`SELECT $1::jsonb #>> '{zones,0,name}'`, string(place.Place)).Scan(&name); err != nil {
				t.Fatal(err)
			}
			names = append(names, name)
		}
		return names, len(out["noPrice"].([]advicePlace))
	}
	check := func(what string, got []string, want ...string) {
		t.Helper()
		if len(got) != len(want) {
			t.Fatalf("%s: %v", what, got)
		}
		for i := range want {
			if got[i] != want[i] {
				t.Fatalf("%s: %v", what, got)
			}
		}
	}
	got, noPrice := ask(adviceInput{Priorities: []string{"price", "station", "supermarket"}, AvoidFlood: true}, nil)
	check("price first", got, "cheap", "train")
	if noPrice != 1 {
		t.Fatal("Ahrensburg must be in the list without price")
	}
	got, _ = ask(adviceInput{Priorities: []string{"station", "price"}, AvoidFlood: true}, nil)
	check("transport first", got, "train", "cheap")
	got, _ = ask(adviceInput{Priorities: []string{"price", "station"}}, nil)
	check("with flood", got, "water", "cheap", "train")
	got, _ = ask(adviceInput{Priorities: []string{"station", "price"}, AvoidFlood: true, MaxValues: map[string]float64{"Hamburg": 500}}, nil)
	check("budget", got, "cheap")
	got, noPrice = ask(adviceInput{Priorities: []string{"price", "station"}}, `{"type":"Polygon","coordinates":[[[10.07,53.5],[10.09,53.5],[10.09,53.6],[10.07,53.6],[10.07,53.5]]]}`)
	check("drawn line", got, "train")
	if noPrice != 0 {
		t.Fatal("Ahrensburg is outside the line")
	}
	// A smaller zone lies on "cheap". A click there shows the smaller one, so "cheap" must not win.
	if _, err := conn.Exec(`INSERT INTO zone (source, ext_id, state, name, value, kind, job_id, geom, scores)
		VALUES ('hamburg', 'small', 'Hamburg', 'small', 800, 'house', 1, ST_Multi(ST_Expand(ST_SetSRID(ST_MakePoint(10.02, 53.55), 4326), 0.0005)), '{"price": 30, "station": 10}')`); err != nil {
		t.Fatal(err)
	}
	got, _ = ask(adviceInput{Priorities: []string{"price", "station"}, AvoidFlood: true}, nil)
	check("overlap", got, "train", "small")
	// Noise is a priority like the others.
	if _, err := conn.Exec(`UPDATE zone SET scores = scores || jsonb_build_object('noise', CASE ext_id WHEN 'small' THEN 100 ELSE 0 END)`); err != nil {
		t.Fatal(err)
	}
	got, _ = ask(adviceInput{Priorities: []string{"noise"}, AvoidFlood: true}, nil)
	check("quiet first", got, "small", "train")
	got, _ = ask(adviceInput{Priorities: []string{"price"}}, `{"type":"Polygon","coordinates":[[[1,1],[2,1],[2,2],[1,1]]]}`)
	check("far away", got)
}

func TestWeights(t *testing.T) {
	if got := weights([]string{"doctor", "price", "bus"}, true); got != `{"bus":1,"doctor":3,"price":2}` {
		t.Fatal(got)
	}
	if got := weights([]string{"doctor", "price", "bus"}, false); got != `{"bus":1,"doctor":3}` {
		t.Fatal(got)
	}
}
