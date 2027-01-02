package collect

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"eigenland/internal/db"
)

// Same structure as the real service of Niedersachsen (checked 29 Dec 2026).
const niedersachsen = `<?xml version="1.0"?>
<wfs:FeatureCollection xmlns:wfs="w" xmlns:gml="g" xmlns:boris="b" xmlns:adv="a" numberMatched="unknown" numberReturned="1">
<wfs:boundedBy><gml:Envelope><gml:lowerCorner>1 2</gml:lowerCorner></gml:Envelope></wfs:boundedBy>
<wfs:member><boris:BR_BodenrichtwertZonal gml:id="DENIBR0126B00007">
 <adv:position><gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>52.3185 10.5156 52.3183 10.5156 52.3183 10.5190 52.3185 10.5156</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></adv:position>
 <boris:gemeinde><boris:X><boris:schluessel>03101000</boris:schluessel><boris:bezeichnung>Braunschweig, Stadt</boris:bezeichnung></boris:X></boris:gemeinde>
 <boris:bodenrichtwertNummer>00100007</boris:bodenrichtwertNummer>
 <boris:bodenrichtwert>280.0</boris:bodenrichtwert>
 <boris:stichtag>2026-01-01</boris:stichtag>
 <boris:bodenrichtwertArt>1</boris:bodenrichtwertArt>
 <boris:nutzung><boris:BR_Nutzung><boris:art>W</boris:art><boris:ergaenzung>MFH</boris:ergaenzung></boris:BR_Nutzung></boris:nutzung>
 <boris:bodenrichtwertzoneName>Wenden</boris:bodenrichtwertzoneName>
</boris:BR_BodenrichtwertZonal></wfs:member></wfs:FeatureCollection>`

func TestNiedersachsenFormat(t *testing.T) {
	page, err := Parse([]byte(niedersachsen))
	if err != nil || len(page.Features) != 1 {
		t.Fatal(err, len(page.Features))
	}
	zone, ok := page.Features[0].ToZone()
	if !ok || zone.Value != 280 || zone.Name != "Wenden" || zone.Municipality != "Braunschweig, Stadt" ||
		zone.Kind != "flat" || zone.ID != "DENIBR0126B00007" || zone.RefDate.Format("2006-01-02") != "2026-01-01" {
		t.Fatalf("%v %+v", ok, zone)
	}
	wkt, srid, err := page.Features[0].WKT()
	if err != nil || srid != 4326 || !strings.HasPrefix(wkt, "MULTIPOLYGON(((10.51560000 52.31850000,") {
		t.Fatal(wkt, srid, err)
	}
}

// One real record of Hamburg (29 Dec 2026), only the shape is shortened.
const hamburg = `<?xml version='1.0' encoding='UTF-8'?>
<wfs:FeatureCollection xmlns:wfs="w" xmlns:gml="g" numberMatched="unknown" numberReturned="0">
<wfs:member><app:lgv_brw_zoniert_alle xmlns:app="a" gml:id="APP_LGV_BRW_ZONIERT_ALLE_9302180">
 <app:jahrgang>2026</app:jahrgang><app:richtwertnummer>01137998</app:richtwertnummer>
 <app:richtwert_euro>513.76</app:richtwert_euro><app:richtwert_dm>1004.83</app:richtwert_dm>
 <app:nutzung>M</app:nutzung><app:nutzung_ergaenzung>EFH</app:nutzung_ergaenzung>
 <app:nutzung_kombiniert>EFH Ein- und Zweifamilienhäuser</app:nutzung_kombiniert>
 <app:grdstk_flaeche>700</app:grdstk_flaeche><app:stadtteil>Rahlstedt</app:stadtteil><app:gemeinde>Hamburg</app:gemeinde>
 <app:normrichtwert>470.00</app:normrichtwert><app:bezirk>Wandsbek</app:bezirk>
 <app:geom_zone><gml:Polygon srsName="urn:ogc:def:crs:EPSG::25832"><gml:exterior><gml:LinearRing>
  <gml:posList>575270.826 5940061.530 575264.271 5940053.594 575261.142 5940070.000 575270.826 5940061.530</gml:posList>
 </gml:LinearRing></gml:exterior></gml:Polygon></app:geom_zone>
 <app:geom_brw_grdstk><gml:Point><gml:pos>575250.000 5940070.000</gml:pos></gml:Point></app:geom_brw_grdstk>
</app:lgv_brw_zoniert_alle></wfs:member></wfs:FeatureCollection>`

func TestHamburgFormat(t *testing.T) {
	page, err := Parse([]byte(hamburg))
	if err != nil || len(page.Features) != 1 {
		t.Fatal(err, len(page.Features))
	}
	zone, ok := page.Features[0].ToZone()
	if !ok || zone.Value != 513.76 || zone.Name != "Rahlstedt" || zone.Municipality != "Hamburg" ||
		zone.Kind != "house" || zone.Use != "EFH Ein- und Zweifamilienhäuser" ||
		zone.PlotSize == nil || *zone.PlotSize != 700 ||
		zone.RefDate == nil || zone.RefDate.Format("2006-01-02") != "2026-01-01" {
		t.Fatalf("%v %+v", ok, zone)
	}
	if _, srid, err := page.Features[0].WKT(); err != nil || srid != 25832 {
		t.Fatal(srid, err)
	}
	if startOfYear("2020") != nil {
		t.Error("before 2022 the official date was not 1 January")
	}
}

func TestHoleAndMetres(t *testing.T) {
	ring := func(x, y, size int) string {
		return fmt.Sprintf("%d %d %d %d %d %d %d %d", x, y, x+size, y, x+size, y+size, x, y)
	}
	body := `<FeatureCollection><member><Z id="1"><g><Surface><patches><PolygonPatch>
	<exterior><Ring><curveMember><Curve><segments><LineStringSegment><posList>565000 5935000 565100 5935000</posList></LineStringSegment>
	<LineStringSegment><posList>565100 5935000 565100 5935100 565000 5935000</posList></LineStringSegment></segments></Curve></curveMember></Ring></exterior>
	<interior><LinearRing><posList>` + ring(565050, 5935010, 10) + `</posList></LinearRing></interior>
	</PolygonPatch></patches></Surface></g><richtwert_euro>1.234,50</richtwert_euro></Z></member></FeatureCollection>`
	page, err := Parse([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	f := page.Features[0]
	if len(f.Polygons) != 1 || len(f.Polygons[0]) != 2 || len(f.Polygons[0][0]) != 4 {
		t.Fatalf("%v", f.Polygons)
	}
	if _, srid, err := f.WKT(); srid != 25832 || err != nil {
		t.Fatal(srid, err)
	}
	if zone, ok := f.ToZone(); !ok || zone.Value != 1234.5 {
		t.Fatalf("%v %+v", ok, zone)
	}
}

func TestNoValueIsNotGuessed(t *testing.T) {
	f := Feature{ID: "1", Fields: []Field{{"richtwertnummer", "4711"}, {"stadtteil", "Rahlstedt"}}}
	if zone, ok := f.ToZone(); ok {
		t.Fatalf("a number was taken as the land value: %+v", zone)
	}
}

func TestServiceError(t *testing.T) {
	_, err := Parse([]byte(`<ows:ExceptionReport xmlns:ows="o"><ows:Exception><ows:ExceptionText>bad type</ows:ExceptionText></ows:Exception></ows:ExceptionReport>`))
	if err == nil || !strings.Contains(err.Error(), "bad type") {
		t.Fatal(err)
	}
}

func TestKind(t *testing.T) {
	for use, want := range map[string]string{
		"EFH Ein- und Zweifamilienhäuser": "house", "W EFH": "house", "W": "house", "WA": "house",
		"W MFH": "flat", "MFH Mehrfamilienhäuser": "flat", "GH Geschäftshäuser": "other", "LW A": "other", "": "other",
		"M": "house", "MD": "house", "MI": "house", "M ASB": "other", "MK": "other", "M GH": "other",
	} {
		if got := kindOf(use); got != want {
			t.Errorf("%q: got %s, want %s", use, got, want)
		}
	}
}

// fakeService answers like a WFS with a grid of 60 x 60 zones over Hamburg.
// It returns at most COUNT objects, so the collector has to split the area.
func fakeService(t *testing.T, requests *int) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*requests++
		q := r.URL.Query() // q = query
		if q.Get("REQUEST") == "GetCapabilities" {
			fmt.Fprint(w, `<WFS_Capabilities><FeatureTypeList>
				<FeatureType><Name>app:lgv_brw_lagetypisch_2008</Name></FeatureType>
				<FeatureType><Name>app:lgv_brw_zonen_2025</Name></FeatureType>
				<FeatureType><Name>app:lgv_brw_zonen_2026</Name></FeatureType></FeatureTypeList></WFS_Capabilities>`)
			return
		}
		if q.Get("TYPENAMES") != "app:lgv_brw_zonen_2026" {
			t.Errorf("wrong list was read: %s", q.Get("TYPENAMES"))
		}
		var box Box
		var count int
		fmt.Sscanf(q.Get("BBOX"), "%f,%f,%f,%f", &box.MinX, &box.MinY, &box.MaxX, &box.MaxY)
		fmt.Sscan(q.Get("COUNT"), &count)
		fmt.Fprint(w, `<FeatureCollection numberMatched="unknown">`)
		for i := 0; i < 3600 && count > 0; i++ {
			x, y := 545000+float64(i%60)*700, 5915000+float64(i/60)*700
			if x > box.MaxX || x+700 < box.MinX || y > box.MaxY || y+700 < box.MinY {
				continue
			}
			count--
			fmt.Fprintf(w, `<member><Z id="Z%d"><g><Polygon><exterior><LinearRing><posList>%.0f %.0f %.0f %.0f %.0f %.0f %.0f %.0f %.0f %.0f</posList></LinearRing></exterior></Polygon></g>
				<richtwert_euro>%d</richtwert_euro><stichtag>01.01.2026</stichtag><nutzungsart>EFH</nutzungsart><stadtteil>Test %d</stadtteil></Z></member>`,
				i, x, y, x+700, y, x+700, y+700, x, y+700, x, y, 200+i%60*10, i)
		}
		fmt.Fprint(w, `</FeatureCollection>`)
	}))
}

// yearService has one list with all years, like Hamburg. The newest year is last year.
func yearService(t *testing.T) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query() // q = query
		if q.Get("BBOX") != "" {
			t.Error("BBOX and FILTER are not allowed together")
		}
		fmt.Fprint(w, `<FeatureCollection numberMatched="unknown">`)
		for back := 1; back <= 3; back++ {
			year := time.Now().Year() - back
			if strings.Contains(q.Get("FILTER"), fmt.Sprintf("<ValueReference>jahrgang</ValueReference><Literal>%d</Literal>", year)) {
				fmt.Fprintf(w, `<member><Z id="Y%d"><g><Polygon><exterior><LinearRing><posList>565000 5935000 565700 5935000 565700 5935700 565000 5935000</posList></LinearRing></exterior></Polygon></g>
					<jahrgang>%d</jahrgang><richtwert_euro>500</richtwert_euro></Z></member>`, year, year)
			}
		}
		fmt.Fprint(w, `</FeatureCollection>`)
	}))
}

func TestOnlyNewestYear(t *testing.T) {
	conn := testDB(t)
	service := yearService(t)
	defer service.Close()
	c := New(conn, []Source{{Key: "hamburg", Kind: "land", State: "Hamburg", URL: service.URL, Type: "Z", YearField: "jahrgang"}})
	c.client.Pause = time.Millisecond
	c.Start(context.Background(), "hamburg")
	c.Wait()
	var ids string
	if err := conn.QueryRow(`SELECT coalesce(string_agg(ext_id, ','), '') FROM zone`).Scan(&ids); err != nil {
		t.Fatal(err)
	}
	if want := fmt.Sprintf("Y%d", time.Now().Year()-1); ids != want {
		t.Fatalf("saved %q, want %q", ids, want)
	}
}

// Needs a PostGIS database: TEST_DATABASE_URL=... go test ./...
func testDB(t *testing.T) *sql.DB {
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
	t.Cleanup(func() { conn.Close() })
	if _, err := conn.Exec(`TRUNCATE people, zone, job, collection_area, place, flood, noise, transport_line, timetable, cell;
		INSERT INTO collection_area SELECT 1, name, geom, with_margin(geom) FROM district WHERE id = 'DE600'`); err != nil {
		t.Fatal(err)
	}
	return conn
}

func TestCollect(t *testing.T) {
	conn := testDB(t)
	requests := 0
	service := fakeService(t, &requests)
	defer service.Close()
	c := New(conn, []Source{{Key: "hamburg", Kind: "land", State: "Hamburg", URL: service.URL}})
	c.client.Pause = time.Millisecond

	// An old zone that the service no longer has must disappear.
	if _, err := conn.Exec(`INSERT INTO zone (source, ext_id, state, value, kind, job_id, geom)
		SELECT 'hamburg', 'old', 'Hamburg', 1, 'house', 0, geom FROM collection_area`); err != nil {
		t.Fatal(err)
	}
	if err := c.StartDue(context.Background()); err != nil {
		t.Fatal(err)
	}
	c.Wait()

	var status, message string
	var saved, expected, old int
	if err := conn.QueryRow(`SELECT status, message, zones FROM job`).Scan(&status, &message, &saved); err != nil {
		t.Fatal(err)
	}
	if status != "ok" {
		t.Fatal(status, message)
	}
	// Count the grid cells inside Hamburg with PostGIS itself and compare.
	if err := conn.QueryRow(`
		SELECT count(*) FROM generate_series(0, 3599) i, collection_area a
		WHERE ST_Intersects(a.collect_geom, ST_Transform(ST_MakeEnvelope(545000+(i%60)*700, 5915000+(i/60)*700,
		      545700+(i%60)*700, 5915700+(i/60)*700, 25832), 4326))`).Scan(&expected); err != nil {
		t.Fatal(err)
	}
	_ = conn.QueryRow(`SELECT count(*) FROM zone WHERE ext_id = 'old'`).Scan(&old)
	if old != 0 || expected < 1000 || saved < expected-2 || saved > expected+2 {
		t.Fatalf("saved %d zones, expected %d, old %d", saved, expected, old)
	}
	t.Logf("%d zones with %d requests", saved, requests)

	// Nothing is due directly after a good run.
	before := requests
	_ = c.StartDue(context.Background())
	c.Wait()
	if requests != before {
		t.Error("collected again without a reason")
	}

	// A new area in another state does not change Hamburg, so it is not collected again.
	// A smaller area and then the old one again: the part in between is missing now.
	change := func(sql string) (again bool) {
		if _, err := conn.Exec(`UPDATE collection_area SET updated_at = now(), ` + sql); err != nil {
			t.Fatal(err)
		}
		before := requests
		if err := c.StartDue(context.Background()); err != nil {
			t.Fatal(err)
		}
		c.Wait()
		return requests != before
	}
	if change(`collect_geom = ST_Multi(ST_Union(collect_geom, (SELECT with_margin(geom) FROM district WHERE name = 'Rotenburg (Wümme)')))`) {
		t.Error("Hamburg was collected again for a new area in Niedersachsen")
	}
	if _, err := conn.Exec(`UPDATE job SET area = ST_Intersection(area, ST_MakeEnvelope(9.9, 53.5, 10, 53.6, 4326))`); err != nil {
		t.Fatal(err)
	}
	if !change(`label = label`) {
		t.Error("the missing part of Hamburg was not collected")
	}
	_ = conn.QueryRow(`SELECT zones FROM job ORDER BY id DESC LIMIT 1`).Scan(&saved)

	// A broken service keeps the old data and shows the reason.
	service.Close()
	c.Start(context.Background(), "hamburg")
	c.Wait()
	var left int
	_ = conn.QueryRow(`SELECT status, zones FROM job ORDER BY id DESC LIMIT 1`).Scan(&status, &left)
	if status != "failed" || left != saved {
		t.Errorf("after a failure: %s with %d zones", status, left)
	}
}
