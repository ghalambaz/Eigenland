package collect

import (
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
)

const userAgent = "Eigenland/0.1 (private land finder)"

// Source is one place on the internet where we get data. Most services are
// WFS: an HTTP API where you ask for all map objects inside a rectangle.
//
// To add land values of a state: add one Source here. The core does not change.
type Source struct {
	Key         string    `json:"key"`
	Kind        string    `json:"kind"`   // land, transport, places, lockers, flood, noise or people
	State       string    `json:"state"`  // empty = more than one state, see States
	States      []string  `json:"states"` // where it has data; empty = all of Germany
	Title       string    `json:"title"`
	Attribution string    `json:"attribution"` // the licence says we must show this
	URL         string    `json:"-"`
	Type        string    `json:"-"` // name of the list to read; empty = find it, see findTypes
	Layers      []Layer   `json:"-"` // for flood the lists of shapes, for people the files with numbers
	Since       time.Time `json:"-"` // a run before this moment misses something new, so it does not count
	YearField   string    `json:"-"` // a field with a number. Set it if one list holds all years: we then ask only for the newest year
}

// Layer is one list of flood shapes.
type Layer struct {
	Kind, URL, Name string
	AreaField       string // only for a list made of 1 m squares: the field with the size in m², see floodSquares
	Note            string // what the shapes mean, if the list has no names
}

// In says if the source has data for a state.
func (s Source) In(state string) bool {
	return s.State == state || s.State == "" && (len(s.States) == 0 || slices.Contains(s.States, state))
}

// table is the database table of this kind of data.
func (s Source) table() string {
	switch s.Kind {
	case "transport", "places", "lockers":
		return "place"
	case "flood":
		return "flood"
	case "noise":
		return "noise"
	case "people":
		return "people"
	}
	return "zone"
}

const (
	hamburgFlood  = "https://geodienste.hamburg.de/HH_WFS_HWRM_2_Zyklus"
	holsteinWater = "https://umweltgeodienste.schleswig-holstein.de/WFS_UWAT"
	censusFiles   = "https://www.destatis.de/static/DE/zensus/gitterdaten/"
	borderService = "https://sgx.geodatenzentrum.de/wfs_vg250" // borders of all towns and districts, BKG
)

var Sources = []Source{
	{
		Key: "hamburg", Kind: "land", State: "Hamburg", Title: "Land values Hamburg (BORIS.HH)",
		Attribution: "Freie und Hansestadt Hamburg, Landesbetrieb Geoinformation und Vermessung, dl-de/by-2-0",
		URL:         "https://geodienste.hamburg.de/HH_WFS_Bodenrichtwerte",
		// Checked 29 Dec 2026: "alle" (= all) holds every year since 2010, more
		// than 4 million objects. The lists with a year in the name, for example
		// lgv_brw_zonen_2026, have no land value inside.
		Type:      "app:lgv_brw_zoniert_alle",
		YearField: "jahrgang",
	},
	{
		Key: "niedersachsen", Kind: "land", State: "Niedersachsen", Title: "Land values Niedersachsen (BORIS.NI)",
		Attribution: "Landesamt für Geoinformation und Landesvermessung Niedersachsen (LGLN), © GDI-NI, dl-de/by-2-0",
		URL:         "https://opendata.lgln.niedersachsen.de/doorman/noauth/boris_wfs",
		Type:        "boris:BR_BodenrichtwertZonal",
	},
	// Schleswig-Holstein is missing on purpose. Its service says: copying the land
	// values needs a written OK of the local Gutachterausschuss (checked 29 Dec 2026).
	{
		Key: "hvv", Kind: "transport", States: []string{"Hamburg", "Schleswig-Holstein", "Niedersachsen"},
		Title:       "Public transport (hvv timetable)",
		Attribution: "Hamburger Verkehrsverbund GmbH, dl-de/by-2-0",
		URL:         "https://suche.transparenz.hamburg.de/api/3/action/package_search",
	},
	{
		Key: "osm", Kind: "places", Title: "Shops, restaurants, doctors, schools, culture, gas stations (OpenStreetMap)",
		Since:       time.Date(2027, 1, 2, 0, 0, 0, 0, time.UTC), // restaurants, doctors and more are new
		Attribution: "© OpenStreetMap contributors (ODbL), files from Geofabrik",
		URL:         geofabrik,
	},
	{
		Key: "lockers", Kind: "lockers", Title: "Parcel lockers (OpenStreetMap)",
		Attribution: "© OpenStreetMap contributors (ODbL), asked with Overpass",
		URL:         "https://overpass-api.de/api/interpreter",
	},
	{
		Key: "flood-hamburg", Kind: "flood", State: "Hamburg", Title: "Flood risk Hamburg",
		Attribution: "Freie und Hansestadt Hamburg, BUKEA, dl-de/by-2-0",
		Layers: []Layer{
			{Kind: "legal", URL: "https://geodienste.hamburg.de/HH_WFS_UESG", Name: "de.hh.up:ueberschwemmungsgebiete"},
			{Kind: "risk", URL: hamburgFlood, Name: "de.hh.up:risikogebiete_flusshw_2hwrm_2019"},
			{Kind: "risk", URL: hamburgFlood, Name: "de.hh.up:risikogebiete_kuestenhw_2hwrm_2019"},
		},
	},
	{
		Key: "flood-niedersachsen", Kind: "flood", State: "Niedersachsen", Title: "Flood risk Niedersachsen",
		Attribution: "Niedersächsischer Landesbetrieb für Wasserwirtschaft, Küsten- und Naturschutz (NLWKN), dl-de/by-2-0",
		Layers: []Layer{
			{Kind: "legal", URL: "https://www.umweltkarten-niedersachsen.de/Download_OE/HWSchutz/Nds_UESG_VO.zip", Name: "Nds_UESG_VO.zip"},
			{Kind: "planned", URL: "https://www.umweltkarten-niedersachsen.de/Download_OE/HWSchutz/Nds_vzs_UESG.zip", Name: "Nds_vzs_UESG.zip"},
		},
	},
	{
		// Checked 30 Dec 2026: "Keine Einschränkungen" (no limits) and no fees. There is no list with planned areas.
		Key: "flood-schleswig-holstein", Kind: "flood", State: "Schleswig-Holstein", Title: "Flood risk Schleswig-Holstein",
		Attribution: "Umweltdaten, Land Schleswig-Holstein (MEKUN)",
		Layers: []Layer{
			{Kind: "legal", URL: holsteinWater, Name: "app:ueberschwemm"},
			{Kind: "risk", URL: holsteinWater, Name: "app:potentiell_signifikantes_risikogebie", AreaField: "shape_area",
				Note: "storm surge that comes once in 200 years, if there were no dikes"},
		},
	},
	// Noise maps 2022, both for all of Germany. They only know main roads (more than 3 million
	// vehicles per year) and main railway lines (more than 30,000 trains per year).
	{
		Key: "noise-road", Kind: "noise", Title: "Road noise (noise maps 2022)",
		Attribution: "Umweltbundesamt, dl-de/by-2-0",
		URL:         "https://datahub.uba.de/server/rest/services/INSPIRE/end_2022_mroad/MapServer/1/query",
	},
	{
		Key: "noise-rail", Kind: "noise", Title: "Railway noise (noise maps 2022)",
		Attribution: "© Eisenbahn-Bundesamt (www.eba.bund.de), dl-de/by-2-0",
		URL:         "https://geoinformation.eisenbahn-bundesamt.de/wfs/eba/services/wfs",
		Type:        "app:Isophonenbaender",
		YearField:   "isophonenart_id", // not a year: the kind of noise, see ldenMainLines
	},
	// Who lives where, see people.go. The licences were checked on 2 Jan 2027.
	{
		Key: "census", Kind: "people", Title: "Age of the people (census 2022)",
		Attribution: "Statistische Ämter des Bundes und der Länder, Zensus 2022, dl-de/by-2-0",
		Layers: []Layer{
			{URL: censusFiles + "Durchschnittsalter_in_Gitterzellen.zip", Name: "average age"},
			{URL: censusFiles + "Anteil_unter_18-jaehrige_in_Gitterzellen.zip", Name: "under 18"},
			{URL: censusFiles + "Anteil_ab_65-jaehrige_in_Gitterzellen.zip", Name: "65 and older"},
		},
	},
	{
		Key: "income-hamburg", Kind: "people", State: "Hamburg", Title: "Income in Hamburg (neighborhoods)",
		Attribution: "Statistisches Amt für Hamburg und Schleswig-Holstein, Hamburger Stadtteil-Profile, dl-de/by-2-0",
		URL:         "https://geodienste.hamburg.de/wfs_regionalstatistische_daten_stadtteile",
		Type:        "de.hh.up:regionalstatistische_daten_stadtteile",
		Layers:      []Layer{{URL: "https://www.statistik-nord.de/fileadmin/Dokumente/Stadtteilprofile2026.xlsx"}},
	},
	{
		Key: "income-schleswig-holstein", Kind: "people", State: "Schleswig-Holstein", Title: "Income in Schleswig-Holstein (towns)",
		Attribution: "© Statistisches Amt für Hamburg und Schleswig-Holstein, Hamburg 2026; borders © BKG 2027 dl-de/by-2-0",
		URL:         borderService, Type: "vg250:vg250_gem",
		Layers: []Layer{{URL: "https://www.statistik-nord.de/fileadmin/Dokumente/Lohn-_und_Einkommensteuerstatistik_in_Schleswig-Holstein_2022_nach_Gemeinden.xlsx"}},
	},
	{
		// The state has a free file only for whole districts.
		Key: "income-niedersachsen", Kind: "people", State: "Niedersachsen", Title: "Income in Niedersachsen (districts)",
		Attribution: "© Landesamt für Statistik Niedersachsen, Hannover 2026 (L IV 3 - j / 2019); borders © BKG 2027 dl-de/by-2-0",
		URL:         borderService, Type: "vg250:vg250_krs",
		Layers: []Layer{{URL: "https://www.statistik.niedersachsen.de/download/226002"}},
	},
}

// Box is a rectangle in metres (EPSG:25832).
type Box struct{ MinX, MinY, MaxX, MaxY float64 }

func (b Box) split() []Box {
	midX, midY := (b.MinX+b.MaxX)/2, (b.MinY+b.MaxY)/2
	return []Box{
		{b.MinX, b.MinY, midX, midY}, {midX, b.MinY, b.MaxX, midY},
		{b.MinX, midY, midX, b.MaxY}, {midX, midY, b.MaxX, b.MaxY},
	}
}

// Client talks to the services: one request at a time, with a short pause.
type Client struct {
	HTTP  *http.Client
	Pause time.Duration
}

func (c Client) get(ctx context.Context, base string, query url.Values) ([]byte, error) {
	var last error
	for try := 1; try <= 3; try++ {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(c.Pause * time.Duration(try*try)):
		}
		body, retry, err := c.once(ctx, base+"?"+query.Encode())
		if err == nil {
			return body, nil
		}
		last = err
		if !retry {
			break
		}
	}
	return nil, last
}

func (c Client) once(ctx context.Context, address string) (body []byte, retry bool, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil) // req = request
	if err != nil {
		return nil, false, err
	}
	req.Header.Set("User-Agent", userAgent)
	res, err := c.HTTP.Do(req) // res = response
	if err != nil {
		return nil, true, err
	}
	defer res.Body.Close()
	const limit = 200 << 20 // 200 MB
	body, err = io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil {
		return nil, true, err
	}
	if len(body) > limit {
		return nil, false, errors.New("answer is larger than 200 MB")
	}
	if res.StatusCode != http.StatusOK {
		return nil, res.StatusCode >= 500 || res.StatusCode == 429, fmt.Errorf("service answered %s", res.Status)
	}
	return body, false, nil
}

// pageSize is how many objects we ask for in one request.
const pageSize = 1000

// features asks for the objects in a box. year is only used if the source has a YearField.
func (c Client) features(ctx context.Context, src Source, typeName string, year int, box Box) (Page, error) {
	if src.YearField == "" {
		return c.filter(ctx, src.URL, typeName, box)
	}
	return c.filter(ctx, src.URL, typeName, box, [2]string{src.YearField, fmt.Sprint(year)})
}

// filter asks for the objects in a box where all given fields have the given value.
func (c Client) filter(ctx context.Context, address, typeName string, box Box, equal ...[2]string) (Page, error) {
	return c.page(ctx, address, objects(typeName, box, equal...))
}

func (c Client) page(ctx context.Context, address string, query url.Values) (Page, error) {
	body, err := c.get(ctx, address, query)
	if err != nil {
		return Page{}, err
	}
	return Parse(body)
}

// objects builds the question for filter. A field name with ">" at its end means "larger than".
func objects(typeName string, box Box, rules ...[2]string) url.Values {
	query := url.Values{
		"SERVICE":   {"WFS"},
		"VERSION":   {"2.0.0"},
		"REQUEST":   {"GetFeature"},
		"TYPENAMES": {typeName},
		"COUNT":     {fmt.Sprint(pageSize)},
		"SRSNAME":   {"urn:ogc:def:crs:EPSG::25832"},
	}
	if len(rules) == 0 {
		query.Set("BBOX", fmt.Sprintf("%.1f,%.1f,%.1f,%.1f,urn:ogc:def:crs:EPSG::25832",
			box.MinX, box.MinY, box.MaxX, box.MaxY))
	} else {
		// WFS does not allow BBOX and FILTER together, so the box goes into the filter.
		var b strings.Builder // b = builder
		b.WriteString(`<Filter xmlns="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2"><And>`)
		for _, rule := range rules {
			compare := "PropertyIsEqualTo"
			field, larger := strings.CutSuffix(rule[0], ">")
			if larger {
				compare = "PropertyIsGreaterThan"
			}
			b.WriteString(`<` + compare + `><ValueReference>` + field + `</ValueReference><Literal>`)
			_ = xml.EscapeText(&b, []byte(rule[1]))
			b.WriteString(`</Literal></` + compare + `>`)
		}
		fmt.Fprintf(&b, `<BBOX><gml:Envelope srsName="urn:ogc:def:crs:EPSG::25832"><gml:lowerCorner>%.1f %.1f</gml:lowerCorner>`+
			`<gml:upperCorner>%.1f %.1f</gml:upperCorner></gml:Envelope></BBOX></And></Filter>`, box.MinX, box.MinY, box.MaxX, box.MaxY)
		query.Set("FILTER", b.String())
	}
	return query
}

var (
	landValueType = regexp.MustCompile(`(?i)brw|bodenrichtwert`)
	oldType       = regexp.MustCompile(`(?i)lagetyp|uek|verfahren|umrechnung`)
	yearInName    = regexp.MustCompile(`(19|20)\d{2}`)
)

// findTypes reads the list of contents of a service and returns the land value
// lists, best first: zones before others, then the newest year.
func (c Client) findTypes(ctx context.Context, src Source) (best, all []string, err error) {
	if src.Type != "" {
		return []string{src.Type}, nil, nil
	}
	body, err := c.get(ctx, src.URL, url.Values{"SERVICE": {"WFS"}, "REQUEST": {"GetCapabilities"}})
	if err != nil {
		return nil, nil, fmt.Errorf("read list of contents: %w", err)
	}
	dec := xml.NewDecoder(bytes.NewReader(body)) // dec = decoder
	inType := false
	for {
		token, err := dec.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, nil, fmt.Errorf("list of contents is not valid XML: %w", err)
		}
		switch el := token.(type) { // el = element
		case xml.StartElement:
			if el.Name.Local == "FeatureType" {
				inType = true
			} else if inType && el.Name.Local == "Name" {
				var name string
				if err := dec.DecodeElement(&name, &el); err != nil {
					return nil, nil, err
				}
				all = append(all, strings.TrimSpace(name))
			}
		case xml.EndElement:
			if el.Name.Local == "FeatureType" {
				inType = false
			}
		}
	}
	for _, name := range all {
		if landValueType.MatchString(name) && !oldType.MatchString(name) {
			best = append(best, name)
		}
	}
	rank := func(name string) string { // a higher text is better
		zonal := "0"
		if strings.Contains(strings.ToLower(name), "zon") {
			zonal = "1"
		}
		year := yearInName.FindString(name)
		if year == "" {
			year = "9999" // no year in the name = usually the current list
		}
		return zonal + year
	}
	sort.SliceStable(best, func(i, j int) bool { return rank(best[i]) > rank(best[j]) })
	if len(best) == 0 {
		return nil, all, fmt.Errorf("no land value list found; the service offers: %s", strings.Join(all, ", "))
	}
	return best, all, nil
}
