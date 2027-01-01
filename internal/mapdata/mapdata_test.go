package mapdata

import (
	"bytes"
	"compress/gzip"
	"database/sql"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"eigenland/internal/db"
)

// Needs a PostGIS database: TEST_DATABASE_URL=... go test ./...
func TestSaveAndLoad(t *testing.T) {
	address := os.Getenv("TEST_DATABASE_URL")
	if !strings.Contains(address, "test") {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := t.Context()
	conn, err := db.Open(ctx, address)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	run := func(query string) {
		t.Helper()
		if _, err := conn.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	empty := `TRUNCATE zone, job, collection_area, place, flood, noise, transport_line, timetable, cell, app_user, note, company, plot, plot_vote, search_page RESTART IDENTITY;
		DELETE FROM setting WHERE key NOT IN ('collect-lines-again', 'job-area')`
	run(empty)
	t.Cleanup(func() { _, _ = conn.Exec(empty) })
	run(`INSERT INTO collection_area SELECT 1, 'My area', geom, with_margin(geom) FROM district WHERE id = 'DE600';
		INSERT INTO job (id, source, status, area) VALUES (7, 'hamburg', 'ok', part_in('Hamburg')), (8, 'osm', 'failed', NULL);
		INSERT INTO zone (source, ext_id, state, name, value, kind, plot_size, ref_date, job_id, geom) VALUES
			('hamburg', 'a', 'Hamburg', E'Tab\there "quoted" \\ ü', 700.5, 'house', NULL, '2026-01-01', 7, ST_Multi(ST_MakeEnvelope(10.123456789, 53.59, 10.18, 53.62, 4326)));
		INSERT INTO place (source, ext_id, kind, job_id, geom) VALUES ('osm', 'p', 'school', 7, ST_SetSRID(ST_MakePoint(10, 53.5), 4326));
		INSERT INTO timetable VALUES ('hvv', 7, '\x00ff5c0a');
		INSERT INTO setting VALUES ('values', '{"interest": 4.1}');
		INSERT INTO app_user (name, salt, hash, settings) VALUES ('Secret user', '\x01', '\x02', '{"savings": 123456}');
		INSERT INTO note (title, body, published, created_by) VALUES ('Secret note', '', true, 1);
		INSERT INTO company (name, kind, area, included, status, link, note, created_by) VALUES ('Secret company', '', '', '', '', '', '', 1);
		INSERT INTO plot (address, price, size, link, note, created_by) VALUES ('Secret street', 1, 1, '', '', 1)`)
	state := func() (text string) {
		t.Helper()
		if err := conn.QueryRow(`SELECT concat_ws('|', (SELECT label || round(ST_Area(collect_geom::geography)) FROM collection_area),
			(SELECT string_agg(id || source || status || (area IS NOT NULL), ',' ORDER BY id) FROM job WHERE status = 'ok'),
			(SELECT string_agg(name || value || coalesce(plot_size::text, 'none') || ref_date || ST_AsText(geom, 5), ',') FROM zone),
			(SELECT string_agg(ext_id || ST_AsText(geom, 5), ',') FROM place), (SELECT string_agg(encode(data, 'hex'), ',') FROM timetable),
			(SELECT string_agg(key || value, ',' ORDER BY key) FROM setting))`).Scan(&text); err != nil {
			t.Fatal(err)
		}
		return text
	}
	before := state()

	var file bytes.Buffer
	if err := Save(ctx, conn, &file); err != nil {
		t.Fatal(err)
	}
	zip, err := gzip.NewReader(bytes.NewReader(file.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	text, err := io.ReadAll(zip)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(text, []byte("Secret")) || bytes.Contains(text, []byte("123456}")) {
		t.Fatal("private data of the users is in the file")
	}

	// Two parts, like the ones that "make save-map" makes.
	dir, half := t.TempDir(), file.Len()/2
	for name, part := range map[string][]byte{"map.gz.aa": file.Bytes()[:half], "map.gz.ab": file.Bytes()[half:]} {
		if err := os.WriteFile(filepath.Join(dir, name), part, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	load := func(dir string, want bool) {
		t.Helper()
		if loaded, err := Load(ctx, conn, dir); err != nil || loaded != want {
			t.Fatal(loaded, err)
		}
	}
	load(dir, false) // the app has data: nothing is replaced
	run(empty)
	conn.Close()
	if conn, err = db.Open(ctx, address); err != nil { // a new computer: the first start writes Hamburg as the area
		t.Fatal(err)
	}
	load(t.TempDir(), false) // no files
	load(dir, true)
	if after := state(); after != before {
		t.Fatalf("\n%s\n%s", before, after)
	}
	var id int
	if err := conn.QueryRow(`INSERT INTO job (source, status) VALUES ('x', 'running') RETURNING id`).Scan(&id); err != nil || id != 8 {
		t.Fatal(id, err)
	}
	if err := Save(ctx, conn, io.Discard); err == nil {
		t.Fatal("saved while a collector is running")
	}

	// A damaged file changes nothing.
	run(empty)
	if err := os.WriteFile(filepath.Join(dir, "map.gz.ab"), file.Bytes()[half:half+20], 0o644); err != nil {
		t.Fatal(err)
	}
	if loaded, err := Load(ctx, conn, dir); err == nil || loaded {
		t.Fatal("a damaged file was loaded")
	}
	var zones sql.NullInt64
	if err := conn.QueryRow(`SELECT count(*) FROM zone`).Scan(&zones); err != nil || zones.Int64 != 0 {
		t.Fatal(zones, err)
	}
}
