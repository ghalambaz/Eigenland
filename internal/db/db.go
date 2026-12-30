// Package db opens the database and creates the tables.
package db

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
	"time"

	_ "github.com/lib/pq"

	"eigenland/internal/geo"
)

//go:embed schema.sql
var schema string

// Open connects to PostgreSQL and creates the tables.
func Open(ctx context.Context, url string) (*sql.DB, error) {
	conn, err := Connect(ctx, url)
	if err != nil {
		return nil, err
	}
	return conn, prepare(ctx, conn)
}

// Connect only connects. The database container needs some seconds after
// "docker compose up", so we try for one minute.
func Connect(ctx context.Context, url string) (*sql.DB, error) {
	conn, err := sql.Open("postgres", url)
	if err != nil {
		return nil, err
	}
	for try := 0; try < 30; try++ {
		if err = conn.PingContext(ctx); err == nil {
			return conn, nil
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
	return nil, fmt.Errorf("database does not answer: %w", err)
}

func prepare(ctx context.Context, conn *sql.DB) error {
	if _, err := conn.ExecContext(ctx, schema); err != nil {
		return fmt.Errorf("create tables: %w", err)
	}
	// Load the district borders once.
	_, err := conn.ExecContext(ctx, `
		INSERT INTO district (id, name, state, geom)
		SELECT f->'properties'->>'id', f->'properties'->>'name', f->'properties'->>'state',
		       ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(f->>'geometry'), 4326)), 3))
		FROM jsonb_array_elements($1::jsonb->'features') f
		ON CONFLICT (id) DO NOTHING`, string(geo.DistrictsJSON))
	if err != nil {
		return fmt.Errorf("load districts: %w", err)
	}
	// First start: collect Hamburg. The admin can change this in the app.
	_, err = conn.ExecContext(ctx, `
		INSERT INTO collection_area (id, label, geom, collect_geom)
		SELECT 1, name, geom, with_margin(geom) FROM district WHERE id = 'DE600'
		ON CONFLICT (id) DO NOTHING`)
	if err != nil {
		return fmt.Errorf("set first area: %w", err)
	}
	// A job that was running when the app stopped will never finish.
	_, err = conn.ExecContext(ctx, `
		UPDATE job SET status = 'failed', message = 'app was stopped', finished_at = now()
		WHERE status = 'running'`)
	return err
}
