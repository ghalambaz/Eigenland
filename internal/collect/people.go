package collect

import (
	"archive/zip"
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"strings"
)

// People data is only information for the user. It does not count in the area score.

// collectPeople saves who lives where: the census in squares of 1 km, or the average
// income of neighborhoods, towns or districts. Layers are the files with the numbers,
// URL is the map service with the borders.
func (c *Collector) collectPeople(ctx context.Context, src Source, jobID int64) (string, error) {
	if src.Key == "census" {
		return "", c.collectCensus(ctx, src, jobID)
	}
	return c.collectIncome(ctx, src, jobID)
}

// kilometre is one km² of the census. Its key is the middle in metres (EPSG:3035).
type kilometre struct{ x, y int }

func (c *Collector) collectCensus(ctx context.Context, src Source, jobID int64) error {
	var box Box
	if err := c.db.QueryRowContext(ctx, `
		SELECT ST_XMin(b), ST_YMin(b), ST_XMax(b), ST_YMax(b)
		FROM (SELECT ST_Expand(ST_Extent(ST_Transform(collect_geom, 3035)), 1000) b FROM collection_area WHERE id = 1) x`).
		Scan(&box.MinX, &box.MinY, &box.MaxX, &box.MaxY); err != nil {
		return err
	}
	found := map[kilometre]*[3]*float64{} // average age, % under 18, % 65 and older
	for i, layer := range src.Layers {
		body, err := c.client.get(ctx, layer.URL, nil)
		if err != nil {
			return err
		}
		count := 0
		if err := readCensus(body, func(at kilometre, value float64) {
			if !box.contains(Point{X: float64(at.x), Y: float64(at.y)}) {
				return
			}
			if found[at] == nil {
				found[at] = new([3]*float64)
			}
			found[at][i] = &value
			count++
		}); err != nil {
			return fmt.Errorf("%s: %w", layer.Name, err)
		}
		if count == 0 {
			return fmt.Errorf("%s: no square inside the area", layer.Name)
		}
	}
	return c.replace(ctx, src, func(tx *sql.Tx) error {
		for at, v := range found { // v = values
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO people (source, level, year, age, under18, over65, job_id, geom)
				SELECT $1, 'square', 2022, $2, $3, $4, $5, g.geom
				FROM (SELECT ST_Transform(ST_MakeEnvelope($6::int - 500, $7::int - 500, $6::int + 500, $7::int + 500, 3035), 4326) geom) g, collection_area a
				WHERE ST_Intersects(g.geom, a.collect_geom)`, src.Key, v[0], v[1], v[2], jobID, at.x, at.y); err != nil {
				return err
			}
		}
		return nil
	})
}

// readCensus reads the file with the squares of 1 km. A line looks like this:
// CRS3035RES1000mN2689000E4337000;4337500;2689500;36,75;
func readCensus(body []byte, each func(kilometre, float64)) error {
	archive, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		return err
	}
	for _, file := range archive.File {
		if !strings.HasSuffix(file.Name, "1km-Gitter.csv") {
			continue
		}
		reader, err := file.Open()
		if err != nil {
			return err
		}
		defer reader.Close()
		lines := bufio.NewScanner(reader)
		lines.Scan()
		if !strings.Contains(lines.Text(), ";x_mp_1km;y_mp_1km;") {
			return fmt.Errorf("unknown columns: %s", lines.Text())
		}
		for lines.Scan() {
			part := strings.Split(lines.Text(), ";")
			if len(part) < 4 {
				return fmt.Errorf("unknown line: %s", lines.Text())
			}
			if part[3] == "–" { // the description of the file: "exactly zero or changed to zero"
				part[3] = "0"
			}
			x, errX := strconv.Atoi(part[1])
			y, errY := strconv.Atoi(part[2])
			value, err := strconv.ParseFloat(strings.Replace(part[3], ",", ".", 1), 64)
			if err := errors.Join(errX, errY, err); err != nil {
				return err
			}
			each(kilometre{x, y}, value)
		}
		return lines.Err()
	}
	return errors.New("no file with squares of 1 km")
}

// income is one row of an income table: € per taxpayer and year.
type income struct{ average, median *float64 }

// The two sources of Hamburg write these names in different ways.
var hamburgNames = map[string]string{
	"Neuland/Gut Moor": "Neuland und Gut Moor", "Steinwerder/Kl. Grasbrook": "Kleiner Grasbrook und Steinwerder",
	"Moorburg/Altenwerder": "Moorburg und Altenwerder", "Waltershof/Finkenwerder": "Waltershof und Finkenwerder",
}

func (c *Collector) collectIncome(ctx context.Context, src Source, jobID int64) (string, error) {
	box, inside, err := c.boxIn(ctx, src.State)
	if err != nil {
		return "", err
	}
	if !inside {
		_, err := c.db.ExecContext(ctx, `DELETE FROM people WHERE source = $1`, src.Key)
		return "outside the collection area", err
	}
	body, err := c.client.get(ctx, src.Layers[0].URL, nil)
	if err != nil {
		return "", err
	}
	rows, err := readSheets(body)
	if err != nil {
		return "", err
	}
	var level string
	var year int
	var table map[string]income
	var rules [][2]string
	switch src.State {
	case "Hamburg":
		level, rules = "neighborhood", [][2]string{{"jahr", ""}}
		year, table, err = hamburgIncome(rows)
	case "Schleswig-Holstein":
		level, rules = "town", [][2]string{{"lkz", "SH"}, {"gf", "4"}} // gf 4 = land, without the sea
		year, table, err = holsteinIncome(rows)
	default:
		level, rules = "district", [][2]string{{"lkz", "NI"}, {"gf", "4"}}
		year, table, err = niedersachsenIncome(rows)
	}
	if err != nil {
		return "", fmt.Errorf("income table: %w", err)
	}
	page, err := c.borders(ctx, src, box, rules, year)
	if err != nil {
		return "", err
	}
	missing, saved := 0, 0
	err = c.replace(ctx, src, func(tx *sql.Tx) error {
		for _, feature := range page.Features {
			name, key := feature.first("gen"), feature.first("ags")
			if level == "neighborhood" {
				name = feature.first("stadtteil")
				if key = hamburgNames[name]; key == "" {
					key = name
				}
			}
			row, ok := table[key]
			if !ok {
				missing++
				continue
			}
			wkt, srid, err := feature.WKT()
			if err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO people (source, level, name, year, income, median, job_id, geom)
				SELECT $1, $2, $3, $4, $5, $6, $7, g.geom
				FROM (SELECT ST_Transform(ST_MakeValid(ST_GeomFromText($8, $9::int)), 4326) geom) g, collection_area a
				WHERE ST_Intersects(g.geom, a.collect_geom)`, src.Key, level, name, year, row.average, row.median, jobID, wkt, srid); err != nil {
				return fmt.Errorf("save %s: %w", name, err)
			}
			saved++
		}
		if saved == 0 {
			return errors.New("no name of the map is in the income table")
		}
		return nil
	})
	if err != nil || missing == 0 {
		return "", err
	}
	return fmt.Sprintf("%d areas have no income in the table", missing), nil
}

// borders asks the map service for all shapes in a box. The neighborhoods of Hamburg
// come once for each year: take the newest one.
func (c *Collector) borders(ctx context.Context, src Source, box Box, rules [][2]string, year int) (Page, error) {
	years := []int{0}
	if rules[0][0] == "jahr" {
		years = nil
		for y := year + 5; y >= year; y-- { // the income is some years older than the other numbers
			years = append(years, y)
		}
	}
	for _, y := range years {
		if y > 0 {
			rules[0][1] = strconv.Itoa(y)
		}
		page, err := c.client.filter(ctx, src.URL, src.Type, box, rules...)
		if err != nil {
			return page, err
		}
		if len(page.Features) >= pageSize || page.Matched > len(page.Features) {
			return page, errors.New("too many borders in one answer")
		}
		if len(page.Features) > 0 {
			return page, nil
		}
	}
	return Page{}, errors.New("the map service has no borders")
}

var yearText = regexp.MustCompile(`20\d{2}`)

// hamburgIncome: the column "Einkommen je Steuerpflichtigen in Euro (2022)", the name is in A.
func hamburgIncome(rows []map[string]string) (int, map[string]income, error) {
	column, year, table := "", 0, map[string]income{}
	for _, row := range rows {
		if column == "" {
			for name, text := range row {
				if plain := strings.ReplaceAll(text, "-", ""); strings.Contains(plain, "Einkommen je Steuerpflichtigen") {
					column = name
					year, _ = strconv.Atoi(yearText.FindString(text))
				}
			}
			continue
		}
		// Some names come twice, for example Bergedorf: first the neighborhood, at the end the borough.
		if _, twice := table[row["A"]]; row["A"] != "" && !twice {
			if value := euros(row[column]); value != nil {
				table[row["A"]] = income{average: value}
			}
		}
	}
	return checked(year, table)
}

// holsteinIncome: A = number of the town, I = average, J = median. The title has the year.
func holsteinIncome(rows []map[string]string) (int, map[string]income, error) {
	year, table, known := 0, map[string]income{}, false
	for _, row := range rows {
		if year == 0 && strings.Contains(row["B"], "nach Kreisen und Gemeinden") {
			year, _ = strconv.Atoi(yearText.FindString(row["B"]))
		}
		known = known || strings.HasPrefix(row["J"], "Median")
		if value := euros(row["I"]); len(row["A"]) == 8 && value != nil {
			table[row["A"]] = income{average: value, median: euros(row["J"])}
		}
	}
	if !known {
		return 0, nil, errors.New("the column with the median is missing")
	}
	return checked(year, table)
}

// niedersachsenIncome: only districts. The rows "a)" have the taxpayers with a positive income.
func niedersachsenIncome(rows []map[string]string) (int, map[string]income, error) {
	column, year, table := "", 0, map[string]income{}
	for _, row := range rows {
		for name, text := range row {
			words := strings.Join(strings.Fields(text), " ")
			if strings.Contains(words, "Lohn- und Einkommensteuerpflichtige") && strings.Contains(words, "in regionaler") {
				column = "" // the title of the right table; its columns come next
				year, _ = strconv.Atoi(yearText.FindString(words))
			} else if year > 0 && words == "Gesamtbetrag der Einkünfte je steuer- pflichtige Person" {
				column = name
			}
		}
		if key := row["A"]; column != "" && len(key) == 4 && key[0] == '3' {
			for _, text := range row {
				if value := euros(row[column]); strings.TrimSpace(text) == "a)" && value != nil {
					table["0"+key] = income{average: value}
				}
			}
		}
	}
	return checked(year, table)
}

func checked(year int, table map[string]income) (int, map[string]income, error) {
	if year == 0 || len(table) == 0 {
		return 0, nil, errors.New("the year or the income column was not found, the file has a new form")
	}
	return year, table, nil
}

// euros reads a cell. nil = no number: the source hides the value of very small places.
func euros(text string) *float64 {
	value, err := strconv.ParseFloat(strings.TrimSpace(text), 64)
	if err != nil || value <= 0 {
		return nil
	}
	return &value
}

var (
	sheetFile  = regexp.MustCompile(`^xl/worksheets/sheet\d+\.xml$`)
	columnName = regexp.MustCompile(`^[A-Z]+`)
)

// readSheets reads the cells of all sheets in an Excel file (xlsx = a zip with XML files).
// A row is a map: column "A", "B" ... to text.
func readSheets(body []byte) ([]map[string]string, error) {
	archive, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		return nil, err
	}
	// A text can have parts with different fonts: <si><r><t>Ein</t></r><r><t>kommen</t></r></si>.
	type richText struct {
		T string `xml:"t"`
		R []struct {
			T string `xml:"t"`
		} `xml:"r"`
	}
	join := func(t richText) string {
		for _, r := range t.R { // r = run, a part with its own font
			t.T += r.T
		}
		return t.T
	}
	var shared struct {
		SI []richText `xml:"si"` // si = shared item
	}
	read := func(file *zip.File, into any) error {
		reader, err := file.Open()
		if err != nil {
			return err
		}
		defer reader.Close()
		text, err := io.ReadAll(io.LimitReader(reader, 100<<20))
		if err != nil {
			return err
		}
		return xml.Unmarshal(text, into)
	}
	for _, file := range archive.File {
		if file.Name == "xl/sharedStrings.xml" {
			if err := read(file, &shared); err != nil {
				return nil, err
			}
		}
	}
	var rows []map[string]string
	for _, file := range archive.File {
		if !sheetFile.MatchString(file.Name) {
			continue
		}
		var sheet struct {
			Rows []struct {
				Cells []struct {
					Ref    string   `xml:"r,attr"` // "B12"
					Type   string   `xml:"t,attr"`
					Value  string   `xml:"v"`
					Inline richText `xml:"is"`
				} `xml:"c"`
			} `xml:"sheetData>row"`
		}
		if err := read(file, &sheet); err != nil {
			return nil, err
		}
		for _, r := range sheet.Rows { // r = row
			row := map[string]string{}
			for _, cell := range r.Cells {
				text := cell.Value
				switch cell.Type {
				case "s":
					i, err := strconv.Atoi(text)
					if err != nil || i < 0 || i >= len(shared.SI) {
						return nil, errors.New("the Excel file is broken")
					}
					text = join(shared.SI[i])
				case "inlineStr":
					text = join(cell.Inline)
				}
				if text != "" {
					row[columnName.FindString(cell.Ref)] = text
				}
			}
			rows = append(rows, row)
		}
	}
	return rows, nil
}
