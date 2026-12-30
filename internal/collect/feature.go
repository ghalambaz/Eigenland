package collect

import (
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"sort"
	"strconv"
	"strings"
)

// Point is one corner of a zone: X = longitude or east, Y = latitude or north.
type Point struct{ X, Y float64 }

// Polygon has the outer line first. All other rings are holes.
type Polygon [][]Point

// Feature is one object of a map service, before we know what its fields mean.
type Feature struct {
	ID       string
	Fields   []Field
	Polygons []Polygon
}

// Field keeps the full path, because names like "bezeichnung" appear in
// several places, for example gemeinde/.../bezeichnung.
type Field struct{ Path, Value string }

// Page is one answer of a map service.
type Page struct {
	Features []Feature
	Matched  int // how many objects exist for this request; -1 = not told
}

// Parse reads GML (XML) or GeoJSON. Services do not always send the format
// we asked for, so we look at the first character.
func Parse(body []byte) (Page, error) {
	text := strings.TrimLeft(string(body), "\ufeff \r\n\t")
	if strings.HasPrefix(text, "{") {
		return parseGeoJSON([]byte(text))
	}
	return parseGML(strings.NewReader(text))
}

func parseGeoJSON(body []byte) (Page, error) {
	var doc struct {
		Type          string `json:"type"`
		NumberMatched *int   `json:"numberMatched"`
		Features      []struct {
			ID         any            `json:"id"`
			Properties map[string]any `json:"properties"`
			Geometry   struct {
				Type        string          `json:"type"`
				Coordinates json.RawMessage `json:"coordinates"`
			} `json:"geometry"`
		} `json:"features"`
	}
	if err := json.Unmarshal(body, &doc); err != nil {
		return Page{}, err
	}
	if doc.Type != "FeatureCollection" {
		return Page{}, fmt.Errorf("answer is not a list of features (type %q)", doc.Type)
	}
	page := Page{Matched: -1}
	if doc.NumberMatched != nil {
		page.Matched = *doc.NumberMatched
	}
	for _, item := range doc.Features {
		feature := Feature{}
		if item.ID != nil {
			feature.ID = fmt.Sprint(item.ID)
		}
		for key, value := range item.Properties {
			if value == nil {
				continue
			}
			if number, ok := value.(float64); ok {
				value = strconv.FormatFloat(number, 'f', -1, 64)
			}
			feature.Fields = append(feature.Fields, Field{key, fmt.Sprint(value)})
		}
		// A Go map has no fixed order, so sort for stable results.
		sort.Slice(feature.Fields, func(i, j int) bool { return feature.Fields[i].Path < feature.Fields[j].Path })

		var raw [][][][]float64
		switch item.Geometry.Type {
		case "Polygon":
			var one [][][]float64
			if json.Unmarshal(item.Geometry.Coordinates, &one) == nil {
				raw = append(raw, one)
			}
		case "MultiPolygon":
			_ = json.Unmarshal(item.Geometry.Coordinates, &raw)
		}
		for _, rawPolygon := range raw {
			var polygon Polygon
			for _, rawRing := range rawPolygon {
				var ring []Point
				for _, c := range rawRing { // c = coordinate
					if len(c) >= 2 {
						ring = append(ring, Point{c[0], c[1]})
					}
				}
				polygon = append(polygon, ring)
			}
			feature.Polygons = append(feature.Polygons, polygon)
		}
		page.Features = append(page.Features, feature)
	}
	return page, nil
}

func parseGML(reader io.Reader) (Page, error) {
	dec := xml.NewDecoder(reader) // dec = decoder
	page := Page{Matched: -1}
	first := true
	inMember := false
	for {
		token, err := dec.Token()
		if errors.Is(err, io.EOF) {
			if first {
				return page, errors.New("empty answer")
			}
			return page, nil
		}
		if err != nil {
			return page, fmt.Errorf("answer is not valid XML: %w", err)
		}
		switch el := token.(type) { // el = element
		case xml.StartElement:
			if first {
				first = false
				if strings.Contains(el.Name.Local, "Exception") {
					return page, fmt.Errorf("service error: %s", allText(dec))
				}
				if el.Name.Local != "FeatureCollection" {
					return page, fmt.Errorf("unexpected answer <%s>", el.Name.Local)
				}
				for _, a := range el.Attr { // a = attribute
					if n, err := strconv.Atoi(a.Value); err == nil && a.Name.Local == "numberMatched" {
						page.Matched = n
					}
				}
				continue
			}
			switch {
			case inMember:
				feature, err := readFeature(dec, el)
				if err != nil {
					return page, err
				}
				page.Features = append(page.Features, feature)
			case el.Name.Local == "member" || el.Name.Local == "featureMember" || el.Name.Local == "featureMembers":
				inMember = true
			}
		case xml.EndElement:
			if strings.HasPrefix(el.Name.Local, "member") || strings.HasPrefix(el.Name.Local, "featureMember") {
				inMember = false
			}
		}
	}
}

// readFeature reads one object until its closing tag.
func readFeature(dec *xml.Decoder, start xml.StartElement) (Feature, error) {
	feature := Feature{}
	for _, a := range start.Attr {
		if a.Name.Local == "id" || a.Name.Local == "fid" {
			feature.ID = a.Value
		}
	}
	var path []string
	var text strings.Builder
	var polygon Polygon
	var ring []Point
	dim := 2 // dim = dimension: 2 or 3 numbers per point

	for {
		token, err := dec.Token()
		if err != nil {
			return feature, fmt.Errorf("answer ends in the middle of an object: %w", err)
		}
		switch el := token.(type) {
		case xml.StartElement:
			path = append(path, el.Name.Local)
			text.Reset()
			switch el.Name.Local {
			case "Polygon", "PolygonPatch":
				polygon, dim = nil, 2
			case "exterior", "interior", "outerBoundaryIs", "innerBoundaryIs":
				ring = nil
			}
			for _, a := range el.Attr {
				if a.Name.Local == "srsDimension" && a.Value == "3" {
					dim = 3
				}
			}
		case xml.CharData:
			text.Write(el)
		case xml.EndElement:
			if len(path) == 0 {
				return feature, nil // closing tag of the object itself
			}
			value := strings.TrimSpace(text.String())
			text.Reset()
			switch el.Name.Local {
			case "posList", "pos":
				ring = appendPoints(ring, strings.Fields(value), dim)
				if len(path) > 1 && path[len(path)-2] == "Point" { // a single point, for example an address
					feature.Fields = append(feature.Fields, Field{strings.Join(path, "/"), value})
				}
			case "coordinates": // old GML 2: "x,y x,y"
				ring = appendPoints(ring, strings.Fields(strings.ReplaceAll(value, ",", " ")), 2)
			case "exterior", "interior", "outerBoundaryIs", "innerBoundaryIs":
				if len(ring) >= 4 {
					polygon = append(polygon, ring)
				}
			case "Polygon", "PolygonPatch":
				if len(polygon) > 0 {
					feature.Polygons = append(feature.Polygons, polygon)
				}
			default:
				if value != "" {
					feature.Fields = append(feature.Fields, Field{strings.Join(path, "/"), value})
				}
			}
			path = path[:len(path)-1]
		}
	}
}

func appendPoints(ring []Point, numbers []string, dim int) []Point {
	for i := 0; i+1 < len(numbers); i += dim {
		x, errX := strconv.ParseFloat(numbers[i], 64)
		y, errY := strconv.ParseFloat(numbers[i+1], 64)
		if errX != nil || errY != nil {
			continue
		}
		p := Point{x, y} // p = point
		if len(ring) > 0 && ring[len(ring)-1] == p {
			continue // curves repeat the point where two parts meet
		}
		ring = append(ring, p)
	}
	return ring
}

func allText(dec *xml.Decoder) string {
	var parts []string
	for {
		token, err := dec.Token()
		if err != nil {
			break
		}
		if data, ok := token.(xml.CharData); ok {
			if t := strings.TrimSpace(string(data)); t != "" { // t = text
				parts = append(parts, t)
			}
		}
	}
	return strings.Join(parts, " ")
}

// WKT writes the shape as text that PostGIS understands, and the number of
// its coordinate system. German services mix two systems and two orders
// (north-east or east-north). The ranges do not overlap inside Germany,
// so the numbers themselves tell us which one it is.
func (f Feature) WKT() (wkt string, srid int, err error) { // srid = spatial reference id
	if len(f.Polygons) == 0 || len(f.Polygons[0]) == 0 || len(f.Polygons[0][0]) == 0 {
		return "", 0, errors.New("no polygon")
	}
	sample := f.Polygons[0][0][0]
	swap, minus := false, 0.0
	low, high := min(sample.X, sample.Y), max(sample.X, sample.Y)
	switch {
	case low >= 5 && low <= 16 && high >= 47 && high <= 56:
		srid, swap = 4326, sample.X > sample.Y // degrees
	case low >= 200_000 && low <= 1_000_000 && high >= 5_200_000 && high <= 6_200_000:
		srid, swap = 25832, sample.X > sample.Y // metres, UTM zone 32
	case low >= 5_200_000 && low <= 6_200_000 && high >= 32_200_000 && high <= 33_000_000:
		srid, swap, minus = 25832, sample.Y > sample.X, 32_000_000 // same, with "32" in front
	default:
		return "", 0, fmt.Errorf("unknown coordinates %v", sample)
	}
	var b strings.Builder // b = builder
	b.WriteString("MULTIPOLYGON(")
	for i, polygon := range f.Polygons {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteByte('(')
		for j, ring := range polygon {
			if j > 0 {
				b.WriteByte(',')
			}
			b.WriteByte('(')
			if ring[0] != ring[len(ring)-1] {
				ring = append(ring, ring[0])
			}
			for k, p := range ring {
				if swap {
					p.X, p.Y = p.Y, p.X
				}
				if k > 0 {
					b.WriteByte(',')
				}
				fmt.Fprintf(&b, "%.8f %.8f", p.X-minus, p.Y)
			}
			b.WriteByte(')')
		}
		b.WriteByte(')')
	}
	b.WriteByte(')')
	return b.String(), srid, nil
}
