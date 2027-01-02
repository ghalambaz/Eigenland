package collect

import (
	"context"
	"log"
	"time"
)

// missingScores calculates the area score if land values have none, for example after
// "make load-map" or a new version. A running collector does it at its end.
func (c *Collector) missingScores(ctx context.Context) error {
	c.mu.Lock()
	busy := len(c.running) > 0
	c.mu.Unlock()
	var missing bool
	err := c.db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM zone WHERE kind = 'house' AND scores IS NULL)`).Scan(&missing)
	if err != nil || busy || !missing {
		return err
	}
	return c.updateScores(ctx)
}

// updateScores calculates the parts of the area score for every land value for
// houses. It runs when the last collector is finished, because it needs all data.
func (c *Collector) updateScores(ctx context.Context) error {
	start := time.Now()
	tx, err := c.db.BeginTx(ctx, nil) // tx = transaction
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// The slow part writes into its own table, so nobody has to wait for it.
	if _, err := tx.ExecContext(ctx, `
		CREATE TEMP TABLE new_score ON COMMIT DROP AS
		SELECT z.source, z.ext_id, area_scores(ST_PointOnSurface(z.geom)) || jsonb_build_object('price',
		       -- cheapest 5% = 100, most expensive 5% = 0
		       CASE WHEN p.high > p.low THEN round(100 * greatest(0, least(1, (p.high - z.value::float8) / (p.high - p.low))))::int END) AS scores
		FROM zone z
		CROSS JOIN (SELECT percentile_cont(0.05) WITHIN GROUP (ORDER BY value::float8) AS low,
		                   percentile_cont(0.95) WITHIN GROUP (ORDER BY value::float8) AS high FROM zone WHERE kind = 'house') p
		WHERE z.kind = 'house'`); err != nil {
		return err
	}
	// Places without a land value for houses: squares of 300 m, but only where a stop, a shop
	// or a school is near. Nobody looks for a house in the middle of a forest. Hamburg needs
	// them too: its official shapes are narrow plots and cover less than 10% of the city.
	if _, err := tx.ExecContext(ctx, `
		CREATE TEMP TABLE new_cell ON COMMIT DROP AS
		SELECT g.state, area_scores(m) AS scores, g.geom FROM (
			SELECT x.state, ST_Transform((ST_SquareGrid(300, x.part)).geom, 4326) AS geom FROM (
				SELECT d.state, ST_Transform((ST_Dump(ST_CollectionExtract(ST_Intersection(d.geom, a.geom), 3))).geom, 25832) AS part
				FROM district d, collection_area a WHERE ST_Intersects(d.geom, a.geom)) x) g
		CROSS JOIN LATERAL ST_Centroid(g.geom) m
		WHERE EXISTS (SELECT 1 FROM district d WHERE d.state = g.state AND ST_Intersects(d.geom, m))
		  AND EXISTS (SELECT 1 FROM collection_area a WHERE ST_Intersects(a.geom, m))
		  AND EXISTS (SELECT 1 FROM place p WHERE p.geom && ST_Expand(m, 0.009, 0.0054) AND ST_DistanceSphere(p.geom, m) < 600)
		  AND NOT EXISTS (SELECT 1 FROM zone z WHERE z.kind = 'house' AND ST_Intersects(z.geom, m))`); err != nil {
		return err
	}
	// Without this lock a collector and this update could wait for each other forever.
	if _, err := tx.ExecContext(ctx, `LOCK TABLE zone IN SHARE ROW EXCLUSIVE MODE`); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE zone z SET scores = n.scores
		FROM new_score n WHERE z.source = n.source AND z.ext_id = n.ext_id AND z.scores IS DISTINCT FROM n.scores`) // res = result
	if err != nil {
		return err
	}
	// Two districts can share a square on their border.
	if _, err := tx.ExecContext(ctx, `
		DELETE FROM cell;
		INSERT INTO cell (state, scores, geom)
		SELECT DISTINCT ON (ST_SnapToGrid(ST_Centroid(geom), 0.0001)) * FROM new_cell`); err != nil {
		return err
	}
	// The map loads its colors again when this time changes.
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO setting (key, value) VALUES ('scored', to_jsonb(clock_timestamp()))
		ON CONFLICT (key) DO UPDATE SET value = excluded.value`); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	changed, _ := res.RowsAffected()
	log.Printf("area score: %d zones changed in %s", changed, time.Since(start).Round(time.Second))
	return nil
}
