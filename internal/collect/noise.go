package collect

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"
)

// collectNoise saves the official noise maps (Lärmkarten 2022) of roads or railways.
// A shape has a level: 55 means 55-59 dB(A), the average of day, evening and night (Lden).
func (c *Collector) collectNoise(ctx context.Context, src Source, jobID int64) (string, error) {
	var box Box
	if err := c.db.QueryRowContext(ctx, `
		SELECT ST_XMin(b), ST_YMin(b), ST_XMax(b), ST_YMax(b)
		FROM (SELECT ST_Extent(ST_Transform(collect_geom, 25832)) b FROM collection_area WHERE id = 1) x`).
		Scan(&box.MinX, &box.MinY, &box.MaxX, &box.MaxY); err != nil {
		return "", err
	}
	// Save every page directly, because all shapes together need a lot of memory.
	save := func(features []Feature) error {
		for _, feature := range features {
			if err := c.saveNoise(ctx, src, feature, jobID); err != nil {
				return err
			}
		}
		return nil
	}
	read := c.readRoadNoise
	if src.Key == "noise-rail" {
		read = c.readRailNoise
	}
	if err := read(ctx, src, box, save); err != nil {
		// Remove the half of this run. The data of the last good run is still there.
		_, _ = c.db.ExecContext(context.WithoutCancel(ctx), `DELETE FROM noise WHERE job_id = $1`, jobID)
		return "", err
	}
	_, err := c.db.ExecContext(ctx, `DELETE FROM noise WHERE source = $1 AND job_id <> $2`, src.Key, jobID)
	return "", err
}

// readRoadNoise reads an ArcGIS service. It has few shapes, but very big ones.
func (c *Collector) readRoadNoise(ctx context.Context, src Source, box Box, save func([]Feature) error) error {
	query := url.Values{
		"where": {"1=1"}, "outFields": {"OBJECTID,category"}, "orderByFields": {"OBJECTID"},
		"geometry":     {fmt.Sprintf("%.0f,%.0f,%.0f,%.0f", box.MinX, box.MinY, box.MaxX, box.MaxY)},
		"geometryType": {"esriGeometryEnvelope"}, "inSR": {"25832"}, "outSR": {"25832"},
		"maxAllowableOffset": {"5"}, "geometryPrecision": {"0"}, // 5 m is exact enough and makes the answer much smaller
		"resultRecordCount": {"20"}, "f": {"geojson"},
	}
	total := 0
	for {
		query.Set("resultOffset", strconv.Itoa(total))
		body, err := c.client.get(ctx, src.URL, query)
		if err != nil {
			return err
		}
		page, err := Parse(body)
		if err != nil {
			return err
		}
		if len(page.Features) == 0 {
			break
		}
		if err := save(page.Features); err != nil {
			return err
		}
		total += len(page.Features)
	}
	// Is it complete? The service can also tell how many shapes there are.
	query.Set("returnCountOnly", "true")
	query.Set("f", "json")
	for _, name := range []string{"resultOffset", "resultRecordCount", "orderByFields"} {
		query.Del(name)
	}
	body, err := c.client.get(ctx, src.URL, query)
	if err != nil {
		return err
	}
	var answer struct {
		Count *int `json:"count"`
	}
	if err := json.Unmarshal(body, &answer); err != nil || answer.Count == nil {
		return fmt.Errorf("the service did not tell the number of shapes")
	}
	if *answer.Count != total {
		return fmt.Errorf("only %d of %d shapes arrived", total, *answer.Count)
	}
	return nil
}

// readRailNoise reads a WFS with many small shapes. As with the land values, a
// box with too many objects is cut into four.
func (c *Collector) readRailNoise(ctx context.Context, src Source, box Box, save func([]Feature) error) error {
	seen := map[string]bool{} // a shape on the line between two boxes comes twice
	boxes := []Box{box}
	for len(boxes) > 0 {
		box := boxes[len(boxes)-1]
		boxes = boxes[:len(boxes)-1]
		var needed bool
		if err := c.db.QueryRowContext(ctx, `
			SELECT ST_Intersects(collect_geom, ST_Transform(ST_MakeEnvelope($1, $2, $3, $4, 25832), 4326)) FROM collection_area WHERE id = 1`,
			box.MinX, box.MinY, box.MaxX, box.MaxY).Scan(&needed); err != nil {
			return err
		}
		if !needed {
			continue
		}
		page, err := c.client.features(ctx, src, src.Type, ldenMainLines, box)
		if err != nil {
			return err
		}
		if len(page.Features) >= pageSize || page.Matched > len(page.Features) {
			if box.MaxX-box.MinX < minBox && box.MaxY-box.MinY < minBox {
				return fmt.Errorf("too many shapes in one small place")
			}
			boxes = append(boxes, box.split()...)
			continue
		}
		var fresh []Feature
		for _, feature := range page.Features {
			if feature.ID == "" || !seen[feature.ID] {
				seen[feature.ID] = true
				fresh = append(fresh, feature)
			}
		}
		if err := save(fresh); err != nil {
			return err
		}
	}
	return nil
}

// ldenMainLines is the number of the list we want: Lden, main railway lines.
// The same service also has the lists for the night and for big cities.
const ldenMainLines = 1

// noiseLevel reads "Lden5559", "LdenGreaterThan75" and "55". 0 = not known.
func noiseLevel(text string) int {
	at := strings.IndexAny(text, "0123456789")
	if at < 0 || at+2 > len(text) {
		return 0
	}
	level, err := strconv.Atoi(text[at : at+2])
	if err != nil || level < 40 || level > 90 {
		return 0
	}
	return level
}

func (c *Collector) saveNoise(ctx context.Context, src Source, feature Feature, jobID int64) error {
	text := feature.first("category", "hh_measure")
	level := noiseLevel(text)
	if level == 0 {
		return fmt.Errorf("unknown noise level %q", text)
	}
	if level < 55 || len(feature.Polygons) == 0 {
		return nil // the maps start at 55 dB(A)
	}
	wkt, srid, err := feature.WKT()
	if err != nil {
		return err
	}
	_, err = c.db.ExecContext(ctx, `
		INSERT INTO noise (source, kind, level, job_id, geom)
		SELECT $1, $2, $3, $4, piece FROM (
			SELECT ST_Subdivide(ST_CollectionExtract(ST_Transform(ST_MakeValid(ST_GeomFromText($5, $6::int)), 4326), 3), 200) piece) p, collection_area a
		WHERE ST_Intersects(piece, a.collect_geom)`,
		src.Key, strings.TrimPrefix(src.Key, "noise-"), level, jobID, wkt, srid)
	return err
}
