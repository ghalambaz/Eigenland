package collect

import (
	"archive/zip"
	"context"
	"database/sql"
	"fmt"
	"strconv"
)

// flood is one official flood shape.
type flood struct {
	kind, name string
	feature    Feature
	rings      bool // shapefile: all rings are in one list, holes are not marked
	squares    bool // the line follows squares of 1 m, so it has far too many corners
}

// Kinds of flood shapes, the most serious first:
// legal = official flood area (Überschwemmungsgebiet), building is mostly forbidden
// planned = will become an official flood area (vorläufig gesichert)
// risk = area with a flood risk, also in rare extreme cases (Risikogebiet)

func (c *Collector) collectFlood(ctx context.Context, src Source, jobID int64) (string, error) {
	// All lists are saved in one transaction: if one fails, the old data stays.
	tx, err := c.db.BeginTx(ctx, nil) // tx = transaction
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	save := func(f flood) error { return saveFlood(ctx, tx, src, f, jobID) } // f = flood shape
	for _, layer := range src.Layers {
		read := c.floodWFS
		if src.Key == "flood-niedersachsen" {
			read = c.floodZip
		} else if layer.AreaField != "" {
			read = c.floodSquares
		}
		if err := read(ctx, src, layer, save); err != nil {
			return "", fmt.Errorf("%s: %w", layer.Name, err)
		}
	}
	// The old shapes go at the end. At the start, this would block the admin who changes the area.
	if _, err := tx.ExecContext(ctx, `DELETE FROM flood WHERE source = $1 AND job_id <> $2`, src.Key, jobID); err != nil {
		return "", err
	}
	return "", tx.Commit()
}

func saveFlood(ctx context.Context, tx *sql.Tx, src Source, f flood, jobID int64) error {
	wkt, srid, err := f.feature.WKT()
	if err != nil {
		return fmt.Errorf("%s: %w", f.name, err)
	}
	shape := `ST_MakeValid(ST_GeomFromText($5, $6::int))`
	switch {
	case f.rings: // BuildArea finds out itself which ring is a hole
		shape = `ST_BuildArea(ST_Node(ST_Boundary(ST_GeomFromText($5, $6::int))))`
	case f.squares: // 2 m is exact enough and makes the shape 30 times smaller
		shape = `ST_MakeValid(ST_Simplify(ST_GeomFromText($5, $6::int), 2))`
	}
	// Small pieces make the question "is this point inside?" fast.
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO flood (source, kind, name, job_id, geom)
		SELECT $1, $2, nullif($3,''), $4, piece FROM (
			SELECT ST_Subdivide(ST_CollectionExtract(ST_Transform(`+shape+`, 4326), 3), 200) piece) p, collection_area a
		WHERE ST_Intersects(piece, a.collect_geom)`,
		src.Key, f.kind, f.name, jobID, wkt, srid); err != nil {
		return fmt.Errorf("save %s: %w", f.name, err)
	}
	return nil
}

func (c *Collector) floodWFS(ctx context.Context, _ Source, layer Layer, save func(flood) error) error {
	// These lists are short (less than 100 objects), so we ask for everything at once.
	page, err := c.client.features(ctx, Source{URL: layer.URL}, layer.Name, 0, Box{400_000, 5_900_000, 650_000, 6_110_000})
	if err != nil {
		return err
	}
	if len(page.Features) == 0 || len(page.Features) >= pageSize {
		return fmt.Errorf("%d objects: this does not look right", len(page.Features))
	}
	for _, feature := range page.Features {
		if len(feature.Polygons) == 0 {
			continue
		}
		name := feature.first("name", "fluss") // fluss = river
		if name == "" {
			name = layer.Note
		}
		if err := save(flood{kind: layer.Kind, name: name, feature: feature}); err != nil {
			return err
		}
	}
	return nil
}

// floodSquares reads a list that was made from a picture with squares of 1 m. It has
// thousands of single squares, and some shapes have a million corners. So we leave out
// the very small ones (up to 2,000 m²) and ask for only a few at a time.
func (c *Collector) floodSquares(ctx context.Context, src Source, layer Layer, save func(flood) error) error {
	box, inside, err := c.boxIn(ctx, src.State)
	if err != nil || !inside {
		return err
	}
	const step = 25
	query := objects(layer.Name, box, [2]string{layer.AreaField + ">", "2000"})
	query.Set("COUNT", strconv.Itoa(step))
	// Without an order the service gives some shapes twice and others never
	// (30 Dec 2026: only 246 of 271 were different).
	query.Set("SORTBY", "app:objectid")
	seen := map[string]bool{}
	for start := 0; ; start += step {
		query.Set("STARTINDEX", strconv.Itoa(start))
		page, err := c.client.page(ctx, layer.URL, query)
		if err != nil {
			return err
		}
		for _, feature := range page.Features {
			if seen[feature.ID] {
				continue
			}
			seen[feature.ID] = true
			if len(feature.Polygons) == 0 {
				continue
			}
			if err := save(flood{kind: layer.Kind, name: layer.Note, feature: feature, squares: true}); err != nil {
				return err
			}
		}
		if len(page.Features) < step {
			break
		}
	}
	// Is it complete? The service can also tell how many shapes there are.
	query.Del("COUNT")
	query.Del("STARTINDEX")
	query.Del("SORTBY")
	query.Set("RESULTTYPE", "hits")
	page, err := c.client.page(ctx, layer.URL, query)
	if err != nil {
		return err
	}
	if page.Matched != len(seen) {
		return fmt.Errorf("only %d of %d shapes arrived", len(seen), page.Matched)
	}
	return nil
}

func (c *Collector) floodZip(ctx context.Context, _ Source, layer Layer, save func(flood) error) error {
	file, err := c.client.openRemote(ctx, layer.URL)
	if err != nil {
		return err
	}
	archive, err := zip.NewReader(file, file.size)
	if err != nil {
		return err
	}
	return readShapes(archive, "", func(r shapeRecord) error { // r = record
		if len(r.Rings) == 0 {
			return nil
		}
		return save(flood{kind: layer.Kind, name: r.Fields["uesg_gn"], rings: true,
			feature: Feature{Polygons: []Polygon{r.Rings}}})
	})
}
