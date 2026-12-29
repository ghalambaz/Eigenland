package collect

import (
	"archive/zip"
	"bufio"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"strings"
	"time"
)

// remoteFile reads parts of a file on a web server. A zip has its list of
// contents at the end, so we can open single files inside a big zip and
// download only a few MB instead of the whole file.
type remoteFile struct {
	ctx    context.Context
	client Client
	url    string
	size   int64
	blocks map[int64][]byte // block number -> bytes
	order  []int64          // block numbers, oldest first
}

const blockSize = 1 << 20 // 1 MB

func (c Client) openRemote(ctx context.Context, url string) (*remoteFile, error) {
	f := &remoteFile{ctx: ctx, client: c, url: url, blocks: map[int64][]byte{}} // f = file
	_, size, err := f.fetch(0, 0)
	if err != nil {
		return nil, err
	}
	f.size = size
	return f, nil
}

// fetch asks for the bytes from..to and returns them with the size of the whole file.
func (f *remoteFile) fetch(from, to int64) (body []byte, size int64, err error) {
	for try := 1; try <= 3; try++ {
		select {
		case <-f.ctx.Done():
			return nil, 0, f.ctx.Err()
		case <-time.After(f.client.Pause / 2 * time.Duration(try*try)):
		}
		if body, size, err = f.once(from, to); err == nil {
			return body, size, nil
		}
	}
	return nil, 0, err
}

func (f *remoteFile) once(from, to int64) ([]byte, int64, error) {
	req, err := http.NewRequestWithContext(f.ctx, http.MethodGet, f.url, nil) // req = request
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", from, to))
	res, err := f.client.HTTP.Do(req) // res = response
	if err != nil {
		return nil, 0, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusPartialContent {
		return nil, 0, fmt.Errorf("server answered %s for a part of the file", res.Status)
	}
	var a, b, size int64 // a, b = first and last byte
	if _, err := fmt.Sscanf(res.Header.Get("Content-Range"), "bytes %d-%d/%d", &a, &b, &size); err != nil {
		return nil, 0, fmt.Errorf("server did not tell the file size: %w", err)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, blockSize+1))
	if err == nil && int64(len(body)) != b-a+1 {
		err = io.ErrUnexpectedEOF
	}
	return body, size, err
}

// ReadAt makes remoteFile usable for the zip package.
func (f *remoteFile) ReadAt(into []byte, at int64) (int, error) {
	n := 0 // n = number of bytes read
	for n < len(into) {
		if at >= f.size {
			return n, io.EOF
		}
		number := at / blockSize
		block, ok := f.blocks[number]
		if !ok {
			var err error
			from := number * blockSize
			if block, _, err = f.fetch(from, min(from+blockSize, f.size)-1); err != nil {
				return n, err
			}
			f.blocks[number] = block
			f.order = append(f.order, number)
			if len(f.order) > 8 { // keep only a few blocks in memory
				delete(f.blocks, f.order[0])
				f.order = f.order[1:]
			}
		}
		copied := copy(into[n:], block[at%blockSize:])
		n += copied
		at += int64(copied)
	}
	return n, nil
}

// shapeRecord is one object of a shapefile.
type shapeRecord struct {
	Fields map[string]string
	Center Point     // the point itself, or the middle of the box around it
	Rings  [][]Point // only for areas
}

// readShapes reads the shapefile whose name ends with suffix, for example
// "pois_free_1". A shapefile is two files: .shp (shapes) and .dbf (table).
func readShapes(archive *zip.Reader, suffix string, each func(shapeRecord) error) error {
	open := func(ending string) (io.ReadCloser, error) {
		for _, file := range archive.File {
			if strings.HasSuffix(strings.ToLower(file.Name), strings.ToLower(suffix)+ending) {
				return file.Open()
			}
		}
		return nil, fmt.Errorf("no file *%s%s in the zip", suffix, ending)
	}
	shpFile, err := open(".shp")
	if err != nil {
		return err
	}
	defer shpFile.Close()
	dbfFile, err := open(".dbf")
	if err != nil {
		return err
	}
	defer dbfFile.Close()
	table, err := newTable(bufio.NewReaderSize(dbfFile, 1<<16))
	if err != nil {
		return err
	}

	shp := bufio.NewReaderSize(shpFile, 1<<16)
	if _, err := io.CopyN(io.Discard, shp, 100); err != nil { // file header
		return fmt.Errorf("shapefile header: %w", err)
	}
	head := make([]byte, 8)
	for {
		if _, err := io.ReadFull(shp, head); errors.Is(err, io.EOF) {
			return nil
		} else if err != nil {
			return fmt.Errorf("shapefile: %w", err)
		}
		size := int64(binary.BigEndian.Uint32(head[4:])) * 2
		if size < 4 || size > 200<<20 {
			return fmt.Errorf("shapefile: object with %d bytes", size)
		}
		body := make([]byte, size)
		if _, err := io.ReadFull(shp, body); err != nil {
			return fmt.Errorf("shapefile: %w", err)
		}
		record, err := parseShape(body)
		if err != nil {
			return err
		}
		if record.Fields, err = table.next(); err != nil {
			return fmt.Errorf("shapefile table: %w", err)
		}
		if err := each(record); err != nil {
			return err
		}
	}
}

func parseShape(body []byte) (shapeRecord, error) {
	number := func(at int) float64 { return math.Float64frombits(binary.LittleEndian.Uint64(body[at:])) }
	bad := errors.New("shapefile: object is too short")
	switch kind := binary.LittleEndian.Uint32(body); kind {
	case 0: // object without a shape
		return shapeRecord{}, nil
	case 1: // point
		if len(body) < 20 {
			return shapeRecord{}, bad
		}
		return shapeRecord{Center: Point{number(4), number(12)}}, nil
	case 5: // area: box, number of rings, number of points, start of each ring, points
		if len(body) < 44 {
			return shapeRecord{}, bad
		}
		record := shapeRecord{Center: Point{(number(4) + number(20)) / 2, (number(12) + number(28)) / 2}}
		rings, points := int(binary.LittleEndian.Uint32(body[36:])), int(binary.LittleEndian.Uint32(body[40:]))
		if rings < 0 || points < 0 || rings > len(body) || points > len(body) || 44+4*rings+16*points > len(body) {
			return shapeRecord{}, bad
		}
		start := func(i int) int {
			if i == rings {
				return points
			}
			return int(binary.LittleEndian.Uint32(body[44+4*i:]))
		}
		for i := range rings {
			if start(i) > start(i+1) || start(i+1) > points {
				return shapeRecord{}, bad
			}
			ring := make([]Point, 0, start(i+1)-start(i))
			for j := start(i); j < start(i+1); j++ {
				at := 44 + 4*rings + 16*j
				ring = append(ring, Point{number(at), number(at + 8)})
			}
			if len(ring) >= 4 {
				record.Rings = append(record.Rings, ring)
			}
		}
		return record, nil
	default:
		return shapeRecord{}, fmt.Errorf("shapefile: shape type %d is not supported", kind)
	}
}

// table reads a .dbf file: a very old table format with columns of fixed width.
type table struct {
	reader  io.Reader
	names   []string
	widths  []int
	rowSize int
}

func newTable(reader io.Reader) (*table, error) {
	head := make([]byte, 32)
	if _, err := io.ReadFull(reader, head); err != nil {
		return nil, fmt.Errorf("table header: %w", err)
	}
	headSize := int(binary.LittleEndian.Uint16(head[8:]))
	t := &table{reader: reader, rowSize: int(binary.LittleEndian.Uint16(head[10:]))} // t = table
	if headSize < 33 {
		return nil, errors.New("table header is too short")
	}
	columns := make([]byte, headSize-32)
	if _, err := io.ReadFull(reader, columns); err != nil {
		return nil, fmt.Errorf("table header: %w", err)
	}
	total := 1
	for at := 0; at+32 <= len(columns) && columns[at] != '\r'; at += 32 {
		name, _, _ := strings.Cut(string(columns[at:at+11]), "\x00")
		t.names = append(t.names, strings.ToLower(name))
		t.widths = append(t.widths, int(columns[at+16]))
		total += int(columns[at+16])
	}
	if total > t.rowSize {
		return nil, errors.New("table columns do not fit into a row")
	}
	return t, nil
}

func (t *table) next() (map[string]string, error) {
	row := make([]byte, t.rowSize)
	if _, err := io.ReadFull(t.reader, row); err != nil {
		return nil, err
	}
	fields, at := make(map[string]string, len(t.names)), 1
	for i, name := range t.names {
		fields[name] = strings.TrimSpace(strings.ToValidUTF8(string(row[at:at+t.widths[i]]), ""))
		at += t.widths[i]
	}
	return fields, nil
}
