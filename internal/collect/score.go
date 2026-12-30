package collect

import (
	"context"
	"log"
	"time"
)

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
		SELECT z.source, z.ext_id, s.transport, s.shops, s.culture, s.noise,
		       -- cheapest 5% = 100, most expensive 5% = 0
		       CASE WHEN p.high > p.low THEN round(100 * greatest(0, least(1, (p.high - z.value::float8) / (p.high - p.low))))::int END AS price
		FROM zone z
		CROSS JOIN (SELECT percentile_cont(0.05) WITHIN GROUP (ORDER BY value::float8) AS low,
		                   percentile_cont(0.95) WITHIN GROUP (ORDER BY value::float8) AS high FROM zone WHERE kind = 'house') p
		CROSS JOIN LATERAL area_score(ST_PointOnSurface(z.geom)) s
		WHERE z.kind = 'house'`); err != nil {
		return err
	}
	// Without this lock a collector and this update could wait for each other forever.
	if _, err := tx.ExecContext(ctx, `LOCK TABLE zone IN SHARE ROW EXCLUSIVE MODE`); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE zone z SET s_price = n.price, s_transport = n.transport, s_shops = n.shops, s_culture = n.culture, s_noise = n.noise
		FROM new_score n WHERE z.source = n.source AND z.ext_id = n.ext_id
		AND (z.s_price, z.s_transport, z.s_shops, z.s_culture, z.s_noise) IS DISTINCT FROM (n.price, n.transport, n.shops, n.culture, n.noise)`) // res = result
	if err != nil {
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
