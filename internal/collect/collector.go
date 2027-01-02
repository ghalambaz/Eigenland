// Package collect downloads official data for the collection area.
package collect

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/lib/pq"
)

// Collector runs one job per source. Different sources run in parallel;
// the same source never runs twice at the same time.
type Collector struct {
	db      *sql.DB
	client  Client
	sources []Source
	refresh time.Duration

	mu      sync.Mutex      // mu = mutex, protects the two maps
	running map[string]bool // source key -> a job is running
	again   map[string]bool // source key -> area changed, start again after this job
	wg      sync.WaitGroup  // wg = wait group
}

func New(db *sql.DB, sources []Source) *Collector {
	return &Collector{
		db:      db,
		sources: sources,
		client:  Client{HTTP: &http.Client{Timeout: 3 * time.Minute}, Pause: 500 * time.Millisecond},
		refresh: 30 * 24 * time.Hour, // land values change once a year; once a month is enough
		running: map[string]bool{},
		again:   map[string]bool{},
	}
}

func (c *Collector) Sources() []Source { return c.sources }

// Wait blocks until all running jobs are finished.
func (c *Collector) Wait() { c.wg.Wait() }

// Run starts all jobs that are due, now and then every hour.
func (c *Collector) Run(ctx context.Context) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		if err := c.StartDue(ctx); err != nil {
			log.Printf("collector: %v", err)
		}
		if err := c.missingScores(ctx); err != nil {
			log.Printf("area score: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// StartDue starts a source if its state is inside the area and its data is
// missing, old, or was collected for another area. A source for only one state
// stays as it is when the area only grew in another state: Hamburg needs more
// than one hour, and new villages in Niedersachsen do not change it.
func (c *Collector) StartDue(ctx context.Context) error {
	for _, src := range c.sources {
		var due bool
		states := append([]string{}, src.States...)
		if src.State != "" {
			states = []string{src.State}
		}
		err := c.db.QueryRowContext(ctx, `
			SELECT EXISTS (
				SELECT 1 FROM district d, collection_area a
				WHERE (d.state = ANY($1) OR cardinality($1::text[]) = 0) AND ST_Intersects(d.geom, a.geom)
				  AND ST_Area(ST_Intersection(d.geom, a.geom)::geography) > 10000
			) AND NOT EXISTS (
				SELECT 1 FROM job j, collection_area a
				WHERE j.source = $2
				  AND (j.status = 'ok' AND j.started_at > now() - make_interval(secs => $3) AND j.started_at > $5
				       AND (j.started_at > a.updated_at
				            OR $4 <> '' AND ST_Area(ST_Difference(part_in($4), j.area)::geography) < 10000)
				       OR j.status = 'failed' AND j.started_at > now() - interval '6 hours'
				          AND j.message <> 'app was stopped' AND j.started_at > a.updated_at)
			)`, pq.Array(states), src.Key, c.refresh.Seconds(), src.State, src.Since).Scan(&due)
		if err != nil {
			return err
		}
		if due {
			c.Start(ctx, src.Key)
		}
	}
	return nil
}

// Start runs one source in the background. It returns false for an unknown key.
func (c *Collector) Start(ctx context.Context, key string) bool {
	for _, src := range c.sources {
		if src.Key != key {
			continue
		}
		c.mu.Lock()
		defer c.mu.Unlock()
		if c.running[key] {
			c.again[key] = true
			return true
		}
		c.running[key] = true
		c.wg.Add(1)
		go c.loop(ctx, src)
		return true
	}
	return false
}

func (c *Collector) loop(ctx context.Context, src Source) {
	defer c.wg.Done()
	for {
		c.job(ctx, src)
		c.mu.Lock()
		if !c.again[src.Key] || ctx.Err() != nil {
			delete(c.running, src.Key)
			delete(c.again, src.Key)
			last := len(c.running) == 0
			c.mu.Unlock()
			if last && ctx.Err() == nil {
				if err := c.updateScores(ctx); err != nil {
					log.Printf("area score: %v", err)
				}
			}
			return
		}
		delete(c.again, src.Key)
		c.mu.Unlock()
	}
}

func (c *Collector) job(ctx context.Context, src Source) {
	var id int64
	if err := c.db.QueryRowContext(ctx,
		`INSERT INTO job (source, status, area) VALUES ($1, 'running', part_in(nullif($2, ''))) RETURNING id`, src.Key, src.State).Scan(&id); err != nil {
		log.Printf("%s: %v", src.Key, err)
		return
	}
	log.Printf("%s: collecting", src.Key)
	collect := c.collect
	switch src.Kind {
	case "transport":
		collect = c.collectTransport
	case "places":
		collect = c.collectPlaces
	case "lockers":
		collect = c.collectLockers
	case "flood":
		collect = c.collectFlood
	case "noise":
		collect = c.collectNoise
	case "people":
		collect = c.collectPeople
	}
	message, err := collect(ctx, src, id)
	status := "ok"
	if err != nil {
		status, message = "failed", err.Error()
	}
	// Use a new context: also save the result when the app is stopping.
	saveCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	var zones int
	if err := c.db.QueryRowContext(saveCtx, `
		UPDATE job SET status = $2, message = $3, finished_at = now(),
		       zones = (SELECT count(*) FROM `+src.table()+` WHERE source = $4)
		WHERE id = $1 RETURNING zones`, id, status, message, src.Key).Scan(&zones); err != nil {
		log.Printf("%s: save result: %v", src.Key, err)
	}
	log.Printf("%s: %s, %d saved %s", src.Key, status, zones, message)
}

// boxIn returns the rectangle around the part of the area that lies in a state.
func (c *Collector) boxIn(ctx context.Context, state string) (box Box, inside bool, err error) {
	var minX, minY, maxX, maxY sql.NullFloat64
	err = c.db.QueryRowContext(ctx, `
		SELECT ST_XMin(b), ST_YMin(b), ST_XMax(b), ST_YMax(b) FROM (
			SELECT ST_Expand(ST_Extent(ST_Transform(ST_Intersection(d.geom, a.geom), 25832)), 2500) b
			FROM district d, collection_area a
			WHERE d.state = $1 AND ST_Intersects(d.geom, a.geom)) x`, state).Scan(&minX, &minY, &maxX, &maxY)
	return Box{minX.Float64, minY.Float64, maxX.Float64, maxY.Float64}, minX.Valid, err
}

const minBox = 250.0 // metres; do not split smaller than this

func (c *Collector) collect(ctx context.Context, src Source, jobID int64) (string, error) {
	box, inside, err := c.boxIn(ctx, src.State)
	if err != nil {
		return "", err
	}
	if !inside {
		// The area no longer touches this state, so its zones are not needed.
		_, err := c.db.ExecContext(ctx, `DELETE FROM zone WHERE source = $1`, src.Key)
		return "outside the collection area", err
	}

	typeNames, _, err := c.client.findTypes(ctx, src)
	if err != nil {
		return "", err
	}
	// The new year is published in spring, so in January the newest data is
	// from last year. Try this year first, then go back.
	years := []int{0}
	if src.YearField != "" {
		years = nil
		for back := 0; back < 5; back++ {
			years = append(years, time.Now().Year()-back)
		}
	}
	// Use the first list and year that really contain zones with a value.
	seenFields := ""
	for _, typeName := range typeNames {
		for _, year := range years {
			page, err := c.client.features(ctx, src, typeName, year, box)
			if err != nil {
				return "", fmt.Errorf("%s: %w", typeName, err)
			}
			usable := false
			for _, feature := range page.Features {
				_, ok := feature.ToZone()
				usable = usable || ok && len(feature.Polygons) > 0
			}
			if usable {
				return c.collectType(ctx, src, typeName, year, box, jobID)
			}
			if seenFields == "" && len(page.Features) > 0 {
				var names []string
				for _, field := range page.Features[0].Fields {
					names = append(names, field.Path)
				}
				seenFields = fmt.Sprintf("; fields of %s: %s", typeName, strings.Join(names, ", "))
			}
		}
	}
	return "", fmt.Errorf("no zones with a land value in: %s%s", strings.Join(typeNames, ", "), seenFields)
}

func (c *Collector) collectType(ctx context.Context, src Source, typeName string, year int, start Box, jobID int64) (string, error) {
	boxes := []Box{start}
	skipped := map[string]bool{}
	for len(boxes) > 0 {
		box := boxes[len(boxes)-1]
		boxes = boxes[:len(boxes)-1]

		var needed bool
		if err := c.db.QueryRowContext(ctx, `
			SELECT EXISTS (SELECT 1 FROM collection_area a, district d
				WHERE d.state = $5
				  AND ST_DWithin(d.geom, ST_Transform(ST_MakeEnvelope($1,$2,$3,$4,25832),4326), 0.04)
				  AND ST_Intersects(a.collect_geom, ST_Transform(ST_MakeEnvelope($1,$2,$3,$4,25832),4326)))`,
			box.MinX, box.MinY, box.MaxX, box.MaxY, src.State).Scan(&needed); err != nil {
			return "", err
		}
		if !needed {
			continue
		}
		page, err := c.client.features(ctx, src, typeName, year, box)
		if err != nil {
			return "", err
		}
		// Is the answer complete? If not, ask again for four smaller boxes.
		complete := len(page.Features) < pageSize && page.Matched <= len(page.Features)
		if !complete {
			if box.MaxX-box.MinX < minBox && box.MaxY-box.MinY < minBox {
				return "", errors.New("too many zones in one small place")
			}
			boxes = append(boxes, box.split()...)
			continue
		}
		if err := c.save(ctx, src, page.Features, jobID, skipped); err != nil {
			return "", err
		}
	}
	// Only now, after a complete run, remove what the source no longer has.
	if _, err := c.db.ExecContext(ctx, `DELETE FROM zone WHERE source = $1 AND job_id <> $2`, src.Key, jobID); err != nil {
		return "", err
	}
	if len(skipped) > 0 {
		return fmt.Sprintf("%d objects without value or shape were skipped", len(skipped)), nil
	}
	return "", nil
}

func (c *Collector) save(ctx context.Context, src Source, features []Feature, jobID int64, skipped map[string]bool) error {
	tx, err := c.db.BeginTx(ctx, nil) // tx = transaction
	if err != nil {
		return err
	}
	defer tx.Rollback()
	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO zone (source, ext_id, state, name, municipality, value, kind, use_text, plot_size, ref_date, job_id, geom)
		SELECT $1, $2, $3, nullif($4,''), nullif($5,''), $6, $7, nullif($8,''), $9, $10, $11, g.geom
		FROM (SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(
		          ST_Transform(ST_GeomFromText($12, $13::int), 4326)), 3)) geom) g, collection_area a
		WHERE NOT ST_IsEmpty(g.geom) AND ST_Intersects(g.geom, a.collect_geom)
		ON CONFLICT (source, ext_id) DO UPDATE SET
			name = excluded.name, municipality = excluded.municipality, value = excluded.value,
			kind = excluded.kind, use_text = excluded.use_text, plot_size = excluded.plot_size,
			ref_date = excluded.ref_date, job_id = excluded.job_id, geom = excluded.geom`) // stmt = statement
	if err != nil {
		return err
	}
	defer stmt.Close()
	for i, feature := range features {
		zone, ok := feature.ToZone()
		wkt, srid, err := feature.WKT()
		if !ok || err != nil {
			id := feature.ID
			if id == "" {
				id = fmt.Sprint("no id ", i)
			}
			skipped[id] = true
			continue
		}
		if _, err := stmt.ExecContext(ctx, src.Key, zone.ID, src.State, zone.Name, zone.Municipality,
			zone.Value, zone.Kind, zone.Use, zone.PlotSize, zone.RefDate, jobID, wkt, srid); err != nil {
			return fmt.Errorf("save zone %s: %w", zone.ID, err)
		}
	}
	return tx.Commit()
}
