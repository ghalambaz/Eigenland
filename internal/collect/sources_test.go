package collect

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func zipOf(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	var out bytes.Buffer
	w := zip.NewWriter(&out) // w = writer
	for name, body := range files {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		f.Write(body)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

// shapefile builds the two files of a shapefile. A row is {fclass or name, second column}.
func shapefile(columns []string, rows [][]string, shapes [][]byte) (shp, dbf []byte) {
	shp = make([]byte, 100)
	for i, shape := range shapes {
		shp = binary.BigEndian.AppendUint32(shp, uint32(i+1))
		shp = binary.BigEndian.AppendUint32(shp, uint32(len(shape)/2))
		shp = append(shp, shape...)
	}
	const width = 40
	dbf = make([]byte, 32)
	binary.LittleEndian.PutUint32(dbf[4:], uint32(len(rows)))
	binary.LittleEndian.PutUint16(dbf[8:], uint16(33+32*len(columns)))
	binary.LittleEndian.PutUint16(dbf[10:], uint16(1+width*len(columns)))
	for _, name := range columns {
		column := make([]byte, 32)
		copy(column, name)
		column[11], column[16] = 'C', width
		dbf = append(dbf, column...)
	}
	dbf = append(dbf, '\r')
	for _, row := range rows {
		dbf = append(dbf, ' ')
		for _, value := range row {
			dbf = append(dbf, value+strings.Repeat(" ", width-len(value))...)
		}
	}
	return shp, dbf
}

func pointShape(x, y float64) []byte {
	b, _ := binary.Append(binary.LittleEndian.AppendUint32(nil, 1), binary.LittleEndian, []float64{x, y})
	return b
}

func areaShape(rings ...[]float64) []byte {
	box := []float64{rings[0][0], rings[0][1], rings[0][0], rings[0][1]}
	var starts []uint32
	var numbers []float64
	for _, ring := range rings {
		starts = append(starts, uint32(len(numbers)/2))
		numbers = append(numbers, ring...)
		for i := 0; i < len(ring); i += 2 {
			box[0], box[1] = min(box[0], ring[i]), min(box[1], ring[i+1])
			box[2], box[3] = max(box[2], ring[i]), max(box[3], ring[i+1])
		}
	}
	b := binary.LittleEndian.AppendUint32(nil, 5)
	b, _ = binary.Append(b, binary.LittleEndian, box)
	b = binary.LittleEndian.AppendUint32(b, uint32(len(rings)))
	b = binary.LittleEndian.AppendUint32(b, uint32(len(numbers)/2))
	b, _ = binary.Append(b, binary.LittleEndian, starts)
	b, _ = binary.Append(b, binary.LittleEndian, numbers)
	return b
}

func square(x, y, size float64) []float64 {
	return []float64{x, y, x, y + size, x + size, y + size, x + size, y, x, y}
}

func serveFile(body []byte) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "file.zip", time.Time{}, bytes.NewReader(body)) // understands Range
	}))
}

func TestPlaces(t *testing.T) {
	conn := testDB(t)
	columns := []string{"osm_id", "fclass", "name"}
	shp, dbf := shapefile(columns, [][]string{{"1", "supermarket", "Edeka Müller"}, {"2", "bench", ""}, {"3", "cinema", "Kino"}, {"4", "school", "Munich"}, {"5", "dentist", "Dr. Zahn"}, {"6", "marketplace", "Isemarkt"}},
		[][]byte{pointShape(10.0, 53.55), pointShape(10.0, 53.55), pointShape(10.01, 53.56), pointShape(11.5, 48.1), pointShape(10.0, 53.55), pointShape(10.0, 53.55)})
	shpA, dbfA := shapefile(columns, [][]string{{"9", "school", "Big school"}}, [][]byte{areaShape(square(10.0, 53.5, 0.01))})
	shpT, dbfT := shapefile(columns, [][]string{{"7", "fuel", "Shell"}, {"8", "parking", "P"}}, [][]byte{pointShape(10.02, 53.55), pointShape(10.02, 53.55)})
	service := serveFile(zipOf(t, map[string][]byte{"gis_osm_traffic_free_1.shp": shpT, "gis_osm_traffic_free_1.dbf": dbfT,
		"gis_osm_traffic_a_free_1.shp": make([]byte, 100), "gis_osm_traffic_a_free_1.dbf": dbfT, "gis_osm_pois_free_1.shp": shp, "gis_osm_pois_free_1.dbf": dbf,
		"gis_osm_pois_a_free_1.shp": shpA, "gis_osm_pois_a_free_1.dbf": dbfA, "gis_osm_roads_free_1.shp": bytes.Repeat([]byte("x"), 3<<20)}))
	defer service.Close()
	src := Source{Key: "osm", Kind: "places", URL: service.URL}
	c := New(conn, []Source{src})
	c.client.Pause = time.Millisecond
	for range 2 { // the second run must replace, not add
		c.Start(context.Background(), "osm")
		c.Wait()
	}
	var status, message, saved string
	if err := conn.QueryRow(`SELECT status, message FROM job ORDER BY id DESC LIMIT 1`).Scan(&status, &message); err != nil || status != "ok" {
		t.Fatal(err, status, message)
	}
	_ = conn.QueryRow(`SELECT string_agg(kind || ':' || name || ':' || round(ST_X(geom)::numeric, 3), ',' ORDER BY kind) FROM place`).Scan(&saved)
	if saved != "culture:Kino:10.010,doctor:Dr. Zahn:10.000,fuel:Shell:10.020,school:Big school:10.005,shopping:Isemarkt:10.000,supermarket:Edeka Müller:10.000" {
		t.Fatal(saved)
	}
	// A good run is enough, but not if the source has learned something new after it.
	jobs := func() (n int) { // n = number
		if err := c.StartDue(t.Context()); err != nil {
			t.Fatal(err)
		}
		c.Wait()
		_ = conn.QueryRow(`SELECT count(*) FROM job`).Scan(&n)
		return n
	}
	before := jobs()
	// The clock of the database, because the start of a job comes from there.
	if err := conn.QueryRow(`SELECT clock_timestamp()`).Scan(&c.sources[0].Since); err != nil {
		t.Fatal(err)
	}
	if after := jobs(); after != before+1 || jobs() != after {
		t.Fatal("an old run must count as not complete, once", before, after)
	}
	// A broken service keeps the old data.
	service.Close()
	c.Start(context.Background(), "osm")
	c.Wait()
	var left int
	_ = conn.QueryRow(`SELECT status, zones FROM job ORDER BY id DESC LIMIT 1`).Scan(&status, &left)
	if status != "failed" || left != 6 {
		t.Fatal(status, left)
	}
}

func TestFloodZip(t *testing.T) {
	conn := testDB(t)
	// Metres with "32" in front, like the real file. One area with a hole, and a second part.
	shp, dbf := shapefile([]string{"UESG_GN"}, [][]string{{"Alster"}},
		[][]byte{areaShape(square(32565000, 5935000, 1000), square(32565400, 5935400, 200), square(32567000, 5935000, 500))})
	service := serveFile(zipOf(t, map[string][]byte{"NDS_X.shp": shp, "NDS_X.dbf": dbf, "NDS_X.shp.xml": []byte("x")}))
	defer service.Close()
	c := New(conn, []Source{{Key: "flood-niedersachsen", Kind: "flood", State: "Hamburg", Layers: []Layer{{Kind: "legal", URL: service.URL, Name: "x"}}}})
	c.client.Pause = time.Millisecond
	if err := c.StartDue(context.Background()); err != nil {
		t.Fatal(err)
	}
	c.Wait()
	var status, message string
	if err := conn.QueryRow(`SELECT status, message FROM job`).Scan(&status, &message); err != nil || status != "ok" {
		t.Fatal(err, status, message)
	}
	inside := func(x, y float64) (yes bool) {
		if err := conn.QueryRow(`SELECT EXISTS (SELECT 1 FROM flood WHERE name = 'Alster' AND ST_Intersects(geom,
			ST_Transform(ST_SetSRID(ST_MakePoint($1, $2), 25832), 4326)))`, x, y).Scan(&yes); err != nil {
			t.Fatal(err)
		}
		return yes
	}
	if !inside(565100, 5935100) || inside(565500, 5935500) || !inside(567100, 5935100) || inside(566500, 5935100) {
		t.Fatal("wrong shape: area, hole, second part, outside:", inside(565100, 5935100), inside(565500, 5935500), inside(567100, 5935100), inside(566500, 5935100))
	}
}

// Schleswig-Holstein has one short list and one list of 1 m squares, read in small pages.
func TestFloodSquares(t *testing.T) {
	conn := testDB(t)
	if _, err := conn.Exec(`UPDATE collection_area SET (geom, collect_geom) = (SELECT geom, with_margin(geom) FROM district WHERE name = 'Stormarn')`); err != nil {
		t.Fatal(err)
	}
	const shapes = 60
	missing := 0 // how many shapes the service "forgets"
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query() // q = query
		item := func(id string, x, y, size float64, more string) {
			fmt.Fprintf(w, `<member><F id="%s">%s<geom><Polygon><exterior><LinearRing><posList>%.1f %.1f %.1f %.1f %.1f %.1f %.1f %.1f %.1f %.1f</posList></LinearRing></exterior></Polygon></geom></F></member>`,
				id, more, x, y, x+size, y, x+size, y+size, x, y+size, x, y)
		}
		if q.Get("RESULTTYPE") == "hits" {
			fmt.Fprintf(w, `<FeatureCollection numberMatched="%d"></FeatureCollection>`, shapes)
			return
		}
		fmt.Fprint(w, `<FeatureCollection numberMatched="unknown">`)
		if q.Get("TYPENAMES") == "rivers" {
			item("R1", 585000, 5950000, 300, "<fluss>Bille</fluss>")
		} else {
			if !strings.Contains(q.Get("FILTER"), "<PropertyIsGreaterThan><ValueReference>size</ValueReference><Literal>2000</Literal></PropertyIsGreaterThan>") {
				t.Error("the small squares must stay out:", q.Get("FILTER"))
			}
			var start, count int
			fmt.Sscan(q.Get("STARTINDEX"), &start)
			fmt.Sscan(q.Get("COUNT"), &count)
			for i := start; i < min(start+count, shapes-missing); i++ {
				n := i // n = number of the shape in this place of the list
				if q.Get("SORTBY") == "" && start > 0 && i == start {
					n = 0 // like the real service: without an order a shape comes twice
				}
				item(fmt.Sprint("S", n), 586000+float64(n)*100, 5950000, 80, "")
			}
		}
		fmt.Fprint(w, `</FeatureCollection>`)
	}))
	defer service.Close()
	c := New(conn, []Source{{Key: "flood-schleswig-holstein", Kind: "flood", State: "Schleswig-Holstein", Layers: []Layer{
		{Kind: "legal", URL: service.URL, Name: "rivers"}, {Kind: "risk", URL: service.URL, Name: "sea", AreaField: "size", Note: "no dikes"}}}})
	c.client.Pause = time.Millisecond
	check := func(want string) {
		t.Helper()
		c.Start(context.Background(), "flood-schleswig-holstein")
		c.Wait()
		var status, message, saved string
		if err := conn.QueryRow(`SELECT status, message, (SELECT string_agg(x, ',') FROM (SELECT kind || ':' || name || ':' || count(*) AS x FROM flood GROUP BY kind, name ORDER BY 1) y)
			FROM job ORDER BY id DESC LIMIT 1`).Scan(&status, &message, &saved); err != nil {
			t.Fatal(err)
		}
		if saved != "legal:Bille:1,risk:no dikes:60" || status != want {
			t.Fatal(status, message, saved)
		}
	}
	check("ok")
	check("ok") // the second run must replace, not add
	missing = 7 // not complete: keep the old data
	check("failed")
}

func TestTimetable(t *testing.T) {
	now := time.Date(2026, 12, 29, 0, 0, 0, 0, time.UTC) // a Tuesday
	trips, times := "route_id,service_id,trip_id,shape_id\n", "trip_id,stop_id,stop_sequence,pickup_type,drop_off_type,stop_headsign,arrival_time,departure_time\n"
	add := func(id, route, service, hour string) {
		trips += fmt.Sprintf("%s,%s,%s,%s\n", route, service, id, "way-"+route)
		times += fmt.Sprintf("%s,\"de:02000:1::A\",0,0,0,\"\",%s:00:00,%s:00:00\n%s,\"de:02000:2::A\",1,0,0,\"\",%s:05:00,%s:05:00\n", id, hour, hour, id, hour, hour)
	}
	for i := range 14 {
		add(fmt.Sprint("a", i), "r1", "week", fmt.Sprint(6+i))
		add(fmt.Sprint("b", i), "r2", "week", fmt.Sprint(6+i))
	}
	add("night", "r1", "week", "23")
	add("sunday", "r1", "sun", "12")
	body := zipOf(t, map[string][]byte{
		"routes.txt":   []byte("\"route_id\",\"route_short_name\",\"route_type\",\"route_color\"\r\nr1,\"U1\",1,\"0072BC\"\r\nr2,\"26\",3,\"FFFFFF\"\r\n"),
		"calendar.txt": []byte("service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nweek,1,1,1,1,1,0,0,20261222,20271211\nsun,0,0,0,0,0,0,1,20261222,20271211\n"),
		// The 30th is removed, so the next good day is the 31st.
		"calendar_dates.txt": []byte("service_id,date,exception_type\nweek,20261230,2\n"),
		"trips.txt":          []byte(trips),
		"stops.txt":          []byte("stop_id,stop_name,stop_lat,stop_lon\nde:02000:1::A,Start,53.5,10.0\nde:02000:1::B,Start,53.6,10.0\nde:02000:2::A,End,53.7,10.0\n"),
		"stop_times.txt":     []byte(times),
		"transfers.txt": []byte("from_stop_id,to_stop_id,transfer_type,min_transfer_time,from_route_id,to_route_id,from_trip_id,to_trip_id\n" +
			"de:02000:1::A,de:02000:1::B,2,90,,,,\nde:02000:1::A,de:02000:2::A,2,60,r1,,,\n"),
		"shapes.txt": []byte("shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nway-r1,53.7,10.0,2\nway-r1,53.5,10.0,1\nway-r2,53.5,10.0,1\nway-r2,53.6,10.1,2\nway-r2,53.7,10.0,3\nother,1,1,1\n"),
	})
	archive, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		t.Fatal(err)
	}
	stops, all, day, err := readTimetable(archive, now)
	if err != nil || len(stops) != 1 || day.Format("2006-01-02") != "2026-12-31" {
		t.Fatal(err, day, stops) // "End" has no departures
	}
	s := stops[0] // s = stop
	if s.name != "Start" || s.kind != "station" || *s.perHour != 2 || s.lines != "26, U1" || s.modes != "Bus, U-Bahn" || s.point.Y < 53.549 || s.point.Y > 53.551 {
		t.Fatalf("%+v %v", s, *s.perHour)
	}
	// Rides from 7:00 to 11:59: 5 hours, 2 lines. The night ride is not needed.
	if h := all.table.Hops; len(h) != 10 || h[0].Dep != 7*60 || h[0].Arr != 7*60+5 || h[9].Dep != 11*60 || all.table.Day != "2026-12-31" { // h = hops
		t.Fatalf("%d %+v", len(h), h)
	}
	// A -> B is in the file (90 seconds = 2 minutes), B -> A is our careful guess.
	if w := fmt.Sprint(all.table.Walks); w != "[{0 1 2} {1 0 4}]" {
		t.Fatal(w)
	}
	paths, err := all.readPaths(archive)
	if err != nil || len(paths) != 2 || paths[0].name != "U1" || paths[0].color != "#0072bc" || paths[1].color != "" ||
		lineWKT(paths[0].parts) != "MULTILINESTRING((10.000000 53.500000,10.000000 53.700000))" || len(paths[1].parts[0]) != 3 {
		t.Fatal(err, paths)
	}

	// Save it, and read it again like the web server does.
	conn := testDB(t)
	c := New(conn, nil)
	if err := c.saveLines(t.Context(), Source{Key: "hvv"}, 7, &all.table, paths); err != nil {
		t.Fatal(err)
	}
	table, job, err := LoadTimetable(t.Context(), conn, 0)
	if err != nil || job != 7 || len(table.Hops) != 10 || table.Stops[0].Name != "Start" {
		t.Fatal(err, job, table)
	}
	if table, job, err := LoadTimetable(t.Context(), conn, 7); err != nil || job != 7 || table != nil {
		t.Fatal("the newest timetable must not be read again", err, job)
	}
	var lines string
	if err := conn.QueryRow(`SELECT string_agg(name || mode || coalesce(color, '-'), ',' ORDER BY name) FROM transport_line`).Scan(&lines); err != nil || lines != "26Bus-,U1U-Bahn#0072bc" {
		t.Fatal(err, lines)
	}
}

// The scores must be there after the last collector, and follow the rules.
func TestScores(t *testing.T) {
	conn := testDB(t)
	if _, err := conn.Exec(`
		INSERT INTO zone (source, ext_id, state, value, kind, job_id, geom)
		SELECT 'hamburg', 'z' || i, 'Hamburg', 100 * i, 'house', 1,
		       ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(10 + i * 0.03, 53.55), 4326)::geography, 20)::geometry) FROM generate_series(1, 5) i;
		INSERT INTO place (source, ext_id, kind, per_hour, job_id, geom) VALUES ('hvv', 'a', 'station', 6, 1, ST_SetSRID(ST_MakePoint(10.03, 53.55), 4326))`); err != nil {
		t.Fatal(err)
	}
	columns := []string{"osm_id", "fclass", "name"}
	shp, dbf := shapefile(columns, [][]string{{"1", "supermarket", "A"}, {"2", "library", "B"}, {"3", "museum", "C"}},
		[][]byte{pointShape(10.03, 53.55), pointShape(10.03, 53.555), pointShape(10.031, 53.55)})
	service := serveFile(zipOf(t, map[string][]byte{"traffic_free_1.shp": make([]byte, 100), "traffic_free_1.dbf": dbf, "traffic_a_free_1.shp": make([]byte, 100), "traffic_a_free_1.dbf": dbf, "pois_free_1.shp": shp, "pois_free_1.dbf": dbf, "pois_a_free_1.shp": make([]byte, 100), "pois_a_free_1.dbf": dbf}))
	defer service.Close()
	c := New(conn, []Source{{Key: "osm", Kind: "places", URL: service.URL}})
	c.client.Pause = time.Millisecond
	c.Start(context.Background(), "osm")
	c.Wait()
	var got string
	if err := conn.QueryRow(`SELECT string_agg(concat_ws('/', scores ->> 'price', scores ->> 'station', scores ->> 'bus', scores ->> 'supermarket', scores ->> 'culture', scores ->> 'noise', scores ->> 'locker'), ' ' ORDER BY ext_id) FROM zone WHERE ext_id IN ('z1', 'z5')`).Scan(&got); err != nil {
		t.Fatal(err)
	}
	// z1: cheapest, station and supermarket next door, two culture places. z5 is 8 km away.
	// Noise and parcel lockers have no data, so they are missing.
	if got != "100/100/0/100/20 0/0/0/0/0" {
		t.Fatal(got)
	}
	// Most of the city has no land value for houses, so the map needs squares:
	// one near the station with good points, but none far away from everything.
	var near, far int
	if err := conn.QueryRow(`SELECT count(*) FILTER (WHERE ST_Intersects(geom, ST_SetSRID(ST_MakePoint(10.03, 53.55), 4326)) AND (scores ->> 'supermarket')::int = 100 AND (scores ->> 'station')::int > 50),
		count(*) FILTER (WHERE ST_DistanceSphere(ST_Centroid(geom), ST_SetSRID(ST_MakePoint(10.03, 53.5525), 4326)) > 1500) FROM cell`).Scan(&near, &far); err != nil || near != 1 || far != 0 {
		t.Fatal(err, near, far)
	}
}
