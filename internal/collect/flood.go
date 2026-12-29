package collect

import (
	"archive/zip"
	"context"
	"database/sql"
	"fmt"
)

// flood is one official flood shape.
type flood struct {
	kind, name string
	feature    Feature
	rings      bool // shapefile: all rings are in one list, holes are not marked
}

// Kinds of flood shapes, the most serious first:
// legal = official flood area (Überschwemmungsgebiet), building is mostly forbidden
// planned = will become an official flood area (vorläufig gesichert)
// risk = area with a flood risk, also in rare extreme cases (Risikogebiet)

func (c *Collector) collectFlood(ctx context.Context, src Source, jobID int64) (string, error) {
	var found []flood
	for _, layer := range src.Layers {
		var err error
		if src.Key == "flood-niedersachsen" {
			err = c.floodZip(ctx, layer, &found)
		} else {
			err = c.floodWFS(ctx, layer, &found)
		}
		if err != nil {
			return "", fmt.Errorf("%s: %w", layer.Name, err)
		}
	}
	return "", c.replace(ctx, src, func(tx *sql.Tx) error {
		for _, f := range found { // f = flood shape
			wkt, srid, err := f.feature.WKT()
			if err != nil {
				return fmt.Errorf("%s: %w", f.name, err)
			}
			shape := `ST_MakeValid(ST_GeomFromText($5, $6::int))`
			if f.rings { // BuildArea finds out itself which ring is a hole
				shape = `ST_BuildArea(ST_Node(ST_Boundary(ST_GeomFromText($5, $6::int))))`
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
		}
		return nil
	})
}

func (c *Collector) floodWFS(ctx context.Context, layer Layer, found *[]flood) error {
	// These lists are short (less than 100 objects), so we ask for everything at once.
	page, err := c.client.features(ctx, Source{URL: layer.URL}, layer.Name, 0, Box{400_000, 5_900_000, 650_000, 6_050_000})
	if err != nil {
		return err
	}
	if len(page.Features) == 0 || len(page.Features) >= pageSize {
		return fmt.Errorf("%d objects: this does not look right", len(page.Features))
	}
	for _, feature := range page.Features {
		if len(feature.Polygons) > 0 {
			*found = append(*found, flood{kind: layer.Kind, name: feature.first("name"), feature: feature})
		}
	}
	return nil
}

func (c *Collector) floodZip(ctx context.Context, layer Layer, found *[]flood) error {
	file, err := c.client.openRemote(ctx, layer.URL)
	if err != nil {
		return err
	}
	archive, err := zip.NewReader(file, file.size)
	if err != nil {
		return err
	}
	return readShapes(archive, "", func(r shapeRecord) error { // r = record
		if len(r.Rings) > 0 {
			*found = append(*found, flood{kind: layer.Kind, name: r.Fields["uesg_gn"], rings: true,
				feature: Feature{Polygons: []Polygon{r.Rings}}})
		}
		return nil
	})
}
