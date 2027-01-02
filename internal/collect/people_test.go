package collect

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// excel makes a small xlsx file. Column A has a text with two fonts, like the real files.
func excel(t *testing.T, rows ...map[string]string) []byte {
	var shared, sheet strings.Builder
	n := 0 // n = number of texts
	for i, row := range rows {
		fmt.Fprintf(&sheet, `<row r="%d">`, i+1)
		for column, text := range row {
			half := len(text) / 2
			fmt.Fprintf(&shared, `<si><r><t>%s</t></r><r><t>%s</t></r></si>`, text[:half], text[half:])
			fmt.Fprintf(&sheet, `<c r="%s%d" t="s"><v>%d</v></c>`, column, i+1, n)
			n++
		}
		sheet.WriteString(`</row>`)
	}
	return zipOf(t, map[string][]byte{
		"xl/sharedStrings.xml":     []byte(`<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` + shared.String() + `</sst>`),
		"xl/worksheets/sheet1.xml": []byte(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` + sheet.String() + `</sheetData></worksheet>`),
	})
}

func TestIncomeTables(t *testing.T) {
	read := func(rows ...map[string]string) []map[string]string {
		got, err := readSheets(excel(t, rows...))
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	// Bergedorf comes twice: the neighborhood first, then the borough.
	year, table, err := hamburgIncome(read(map[string]string{"A": "Stadtgebiet"}, map[string]string{"B": "Einkommen je Steuer-pflichtigen in Euro (2022)"},
		map[string]string{"A": "Bergedorf", "B": "47861"}, map[string]string{"A": "Secret", "B": "."}, map[string]string{"A": "Bergedorf", "B": "44849"}))
	if err != nil || year != 2022 || len(table) != 1 || *table["Bergedorf"].average != 47861 || table["Bergedorf"].median != nil {
		t.Fatal(year, table, err)
	}
	title := map[string]string{"B": "Einkommen in Schleswig-Holstein 2022 nach Kreisen und Gemeinden"}
	town := map[string]string{"A": "01062001", "I": "58807", "J": "37529"}
	year, table, err = holsteinIncome(read(title, map[string]string{"J": "Median4"}, town, map[string]string{"A": "01062", "I": "1", "J": "1"}))
	if err != nil || year != 2022 || len(table) != 1 || *table["01062001"].average != 58807 || *table["01062001"].median != 37529 {
		t.Fatal(year, table, err)
	}
	if _, _, err := holsteinIncome(read(title, town)); err == nil {
		t.Fatal("a file without the median column has a new form")
	}
	year, table, err = niedersachsenIncome(read(map[string]string{"B": "9. Lohn- und Einkommensteuerpflichtige1) 2019 in regionaler Gliederung"},
		map[string]string{"M": "Gesamtbetrag\nder Einkünfte\nje steuer-\npflichtige\nPerson"},
		map[string]string{"A": "3353", "B": "Harburg", "C": "a)", "M": "50429"}, map[string]string{"A": "3353", "C": "b)", "M": "-19040"}))
	if err != nil || year != 2019 || len(table) != 1 || *table["03353"].average != 50429 {
		t.Fatal(year, table, err)
	}
	if _, _, err := niedersachsenIncome(read(town)); err == nil {
		t.Fatal("a wrong file must be an error")
	}
}

func TestPeople(t *testing.T) {
	conn := testDB(t)
	// The square with the middle 10.0, 53.55 in the grid of the census.
	var x, y int
	if err := conn.QueryRow(`SELECT (floor(ST_X(g) / 1000) * 1000 + 500)::int, (floor(ST_Y(g) / 1000) * 1000 + 500)::int
		FROM ST_Transform(ST_SetSRID(ST_MakePoint(10, 53.55), 4326), 3035) g`).Scan(&x, &y); err != nil {
		t.Fatal(err)
	}
	census := func(value string) []byte {
		return zipOf(t, map[string][]byte{"Zensus_1km-Gitter.csv": []byte(fmt.Sprintf(
			"GITTER_ID_1km;x_mp_1km;y_mp_1km;Wert;werterlaeuternde_Zeichen\nA;%d;%d;%s;\nB;4337500;2689500;36,75;\n", x, y, value)),
			"Zensus_100m-Gitter.csv": []byte("wrong file")})
	}
	files := map[string][]byte{"/age": census("41,5"), "/young": census("–"), "/old": census("20,25"),
		"/income": excel(t, map[string]string{"B": "Einkommen je Steuer-pflichtigen in Euro (2022)"}, map[string]string{"A": "Neuland und Gut Moor", "B": "41215"})}
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/borders" {
			_, _ = w.Write(files[r.URL.Path])
			return
		}
		features := ""
		if strings.Contains(r.URL.Query().Get("FILTER"), "<Literal>2025</Literal>") { // no data for 2026 and 2027 yet
			shape := `"geometry":{"type":"Polygon","coordinates":[[[9.9,53.5],[10.1,53.5],[10.1,53.6],[9.9,53.6],[9.9,53.5]]]}`
			features = `{"type":"Feature","properties":{"stadtteil":"Neuland/Gut Moor"},` + shape + `},{"type":"Feature","properties":{"stadtteil":"Unknown"},` + shape + `}`
		}
		_, _ = w.Write([]byte(`{"type":"FeatureCollection","features":[` + features + `]}`))
	}))
	defer service.Close()
	c := New(conn, []Source{
		{Key: "census", Kind: "people", Layers: []Layer{{URL: service.URL + "/age"}, {URL: service.URL + "/young"}, {URL: service.URL + "/old"}}},
		{Key: "income-hamburg", Kind: "people", State: "Hamburg", URL: service.URL + "/borders", Type: "x", Layers: []Layer{{URL: service.URL + "/income"}}}})
	c.client.Pause = time.Millisecond
	run := func() (jobs, saved string) {
		for _, key := range []string{"census", "income-hamburg"} {
			c.Start(t.Context(), key)
			c.Wait()
		}
		if err := conn.QueryRow(`SELECT string_agg(concat_ws(':', status, message), ' | ' ORDER BY id) FROM (SELECT * FROM job ORDER BY id DESC LIMIT 2) j`).Scan(&jobs); err != nil {
			t.Fatal(err)
		}
		if err := conn.QueryRow(`SELECT string_agg(concat_ws(':', level, name, year, age, under18, over65, income), ' | ' ORDER BY level) FROM people
			WHERE ST_Intersects(geom, ST_SetSRID(ST_MakePoint(10, 53.55), 4326))`).Scan(&saved); err != nil {
			t.Fatal(err)
		}
		return jobs, saved
	}
	const want = "neighborhood:Neuland/Gut Moor:2022:41215 | square:2022:41.5:0:20.25"
	for range 2 { // the second run must replace, not add
		if jobs, saved := run(); jobs != "ok: | ok:1 areas have no income in the table" || saved != want {
			t.Fatal(jobs, saved)
		}
	}
	// Broken files keep the old data.
	files["/old"], files["/income"] = []byte("<html>"), []byte("<html>")
	if jobs, saved := run(); strings.Count(jobs, "failed") != 2 || saved != want {
		t.Fatal(jobs, saved)
	}
}
