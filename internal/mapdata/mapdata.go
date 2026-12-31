// Package mapdata writes the collected map data to one file and reads it on a new
// computer, so nobody has to wait hours for the collectors. The file is made for a
// public place like GitHub: users, notes, plots and companies are never inside.
package mapdata

import (
	"bufio"
	"compress/gzip"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/lib/pq"
)

// tables are the only tables in the file. The small ones come last: until then the
// app can still read them. rows = which rows.
var tables = []struct{ name, rows string }{
	// Land values of Schleswig-Holstein must never go into the public file: copying them needs a written permission.
	// ORDER BY: the same shape often comes several times; side by side the file is much smaller.
	{"zone", "WHERE state <> 'Schleswig-Holstein' ORDER BY geom"},
	{"place", "ORDER BY geom"},
	{"transport_line", ""},
	{"timetable", ""},
	{"flood", "ORDER BY geom"},
	{"noise", "ORDER BY geom"},
	{"cell", "ORDER BY geom"},
	{"job", "WHERE id IN (SELECT max(id) FROM job WHERE status = 'ok' GROUP BY source)"},
	// "values" = interest, building prices ... from Admin → General values. No personal numbers.
	{"setting", "WHERE key IN ('values', 'scored', 'collect-lines-again', 'job-area')"},
	{"collection_area", ""},
}

// Every line of the file is JSON. A table starts with a line like
// {"table":"zone","columns":["source",...]}, then every row is a list of texts.
type header struct {
	Table   string   `json:"table"`
	Columns []string `json:"columns"`
}

// Save writes the map data. It stops if a collector is running, because its data is not complete.
func Save(ctx context.Context, db *sql.DB, w io.Writer) error {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true}) // tx = transaction
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var running bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM job WHERE status = 'running')`).Scan(&running); err != nil {
		return err
	}
	if running {
		return errors.New("a collector is running. Wait until it is finished (make status), then try again")
	}
	zip, err := gzip.NewWriterLevel(w, gzip.BestCompression)
	if err != nil {
		return err
	}
	out := json.NewEncoder(zip)
	for _, table := range tables {
		if err := saveTable(ctx, tx, table.name, table.rows, out); err != nil {
			return fmt.Errorf("%s: %w", table.name, err)
		}
	}
	return zip.Close()
}

func saveTable(ctx context.Context, tx *sql.Tx, table, rowsWanted string, out *json.Encoder) error {
	var columns []string
	if err := tx.QueryRowContext(ctx, `
		SELECT array_agg(column_name::text ORDER BY ordinal_position) FROM information_schema.columns
		WHERE table_schema = 'public' AND table_name = $1`, table).Scan(pq.Array(&columns)); err != nil {
		return err
	}
	parts := make([]string, len(columns))
	for i, column := range columns {
		parts[i] = pq.QuoteIdentifier(column) + "::text"
		if column == "geom" { // 6 digits = 10 cm. It makes the file much smaller.
			parts[i] = "ST_QuantizeCoordinates(geom, 6)::text"
		}
	}
	rows, err := tx.QueryContext(ctx, "SELECT "+strings.Join(parts, ", ")+" FROM "+table+" "+rowsWanted)
	if err != nil {
		return err
	}
	defer rows.Close()
	if err := out.Encode(header{table, columns}); err != nil {
		return err
	}
	row, into := make([]*string, len(columns)), make([]any, len(columns))
	for i := range row {
		into[i] = &row[i]
	}
	for rows.Next() {
		if err := rows.Scan(into...); err != nil {
			return err
		}
		if err := out.Encode(row); err != nil {
			return err
		}
	}
	return rows.Err()
}

// Load fills a new, empty database from the files "map.gz.*" in dir. loaded is false
// if there are no files, or if the app already has data: it never replaces anything.
func Load(ctx context.Context, db *sql.DB, dir string) (loaded bool, err error) {
	names, err := filepath.Glob(filepath.Join(dir, "map.gz.*"))
	if err != nil || len(names) == 0 {
		return false, err
	}
	var used bool
	if err := db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM job) OR EXISTS (SELECT 1 FROM zone)`).Scan(&used); err != nil || used {
		return false, err
	}
	slices.Sort(names) // the parts of one file: map.gz.aa, map.gz.ab ...
	var parts []io.Reader
	for _, name := range names {
		file, err := os.Open(name)
		if err != nil {
			return false, err
		}
		defer file.Close()
		parts = append(parts, file)
	}
	zip, err := gzip.NewReader(bufio.NewReader(io.MultiReader(parts...)))
	if err != nil {
		return false, err
	}
	tx, err := db.BeginTx(ctx, nil) // tx = transaction: all or nothing
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	if err := loadTables(ctx, tx, json.NewDecoder(zip)); err != nil {
		return false, err
	}
	if _, err := tx.ExecContext(ctx, `SELECT setval(pg_get_serial_sequence('job', 'id'), (SELECT max(id) FROM job))`); err != nil {
		return false, err
	}
	return true, tx.Commit()
}

func loadTables(ctx context.Context, tx *sql.Tx, in *json.Decoder) error {
	var stmt *sql.Stmt // stmt = statement: writes the rows of the current table
	finish := func() error {
		if stmt == nil {
			return nil
		}
		if _, err := stmt.ExecContext(ctx); err != nil { // an empty Exec sends the last rows
			return err
		}
		return stmt.Close()
	}
	for {
		var line json.RawMessage
		if err := in.Decode(&line); errors.Is(err, io.EOF) {
			return finish()
		} else if err != nil {
			return fmt.Errorf("the file is damaged: %w", err)
		}
		if line[0] == '{' {
			var h header // h = header
			if err := json.Unmarshal(line, &h); err != nil {
				return err
			}
			if !slices.ContainsFunc(tables, func(table struct{ name, rows string }) bool { return table.name == h.Table }) {
				return fmt.Errorf("unknown table %q", h.Table)
			}
			if err := finish(); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `DELETE FROM `+h.Table); err != nil { // the first start already wrote some rows
				return err
			}
			next, err := tx.PrepareContext(ctx, pq.CopyIn(h.Table, h.Columns...))
			if err != nil {
				return err
			}
			stmt = next
			continue
		}
		var row []*string
		if err := json.Unmarshal(line, &row); err != nil {
			return err
		}
		if stmt == nil {
			return errors.New("the file starts without a table")
		}
		values := make([]any, len(row))
		for i, value := range row {
			if value != nil {
				values[i] = *value
			}
		}
		if _, err := stmt.ExecContext(ctx, values...); err != nil {
			return err
		}
	}
}
