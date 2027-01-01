package web

import (
	"context"
	"io"
	"log"
	"net/http"
	"sync"
	"time"

	"eigenland/internal/book"
)

// library holds the book that all users read and the AI answers from.
type library struct {
	mu      sync.RWMutex // mu = mutex; many can read at the same time
	book    *book.Book
	askText string     // rules and the whole book for the AI
	changed *time.Time // null = the book inside the program
}

func (l *library) set(b *book.Book, changed *time.Time) {
	text := askText(b)
	l.mu.Lock()
	defer l.mu.Unlock()
	l.book, l.askText, l.changed = b, text, changed
}

func (l *library) get() (*book.Book, *time.Time) {
	l.mu.RLock()
	defer l.mu.RUnlock()
	return l.book, l.changed
}

func (l *library) ask() string {
	l.mu.RLock()
	defer l.mu.RUnlock()
	return l.askText
}

// savedBook reads the changed book from the database. nil = there is none.
func (s *Server) savedBook(ctx context.Context) (book.Files, *time.Time, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT name, text, saved_at FROM book_file`)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	files := book.Files{}
	var saved time.Time
	for rows.Next() {
		var name, text string
		if err := rows.Scan(&name, &text, &saved); err != nil {
			return nil, nil, err
		}
		files[name] = text
	}
	if err := rows.Err(); err != nil || len(files) == 0 {
		return nil, nil, err
	}
	return files, &saved, nil
}

// loadBook takes the changed book at the start. If it is not readable, the
// book inside the program stays.
func (s *Server) loadBook(ctx context.Context) {
	files, saved, err := s.savedBook(ctx)
	if err != nil {
		log.Printf("read the changed book: %v", err)
	}
	if files == nil {
		return
	}
	b, _, err := book.Read(files) // b = book
	if err != nil {
		log.Printf("the changed book is not readable, the original is used: %v", err)
		return
	}
	s.library.set(b, saved)
}

func (s *Server) readBook(w http.ResponseWriter, r *http.Request, u *user) {
	b, changed := s.library.get()
	send(w, http.StatusOK, map[string]any{"book": b, "ai": s.canAsk(r.Context(), u), "changedAt": changed})
}

// bookZip sends the text files of the current book.
func (s *Server) bookZip(w http.ResponseWriter, r *http.Request, _ *user) {
	files, _, err := s.savedBook(r.Context())
	if err == nil && files == nil {
		files, err = book.BuiltIn()
	}
	var body []byte
	if err == nil {
		body, err = files.Zip()
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not make the zip file", err)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="eigenland-book-`+time.Now().Format("2006-01-02")+`.zip"`)
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

// saveBook replaces the book with an uploaded zip. The old book stays if there is a mistake.
func (s *Server) saveBook(w http.ResponseWriter, r *http.Request, _ *user) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 5<<20))
	if err != nil {
		fail(w, http.StatusBadRequest, "the zip file is larger than 5 MB", nil)
		return
	}
	files, err := book.Unzip(body)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error(), nil)
		return
	}
	b, warnings, err := book.Read(files) // b = book
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error(), nil)
		return
	}
	tx, err := s.db.BeginTx(r.Context(), nil) // tx = transaction
	if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	defer tx.Rollback()
	saved := time.Now()
	_, err = tx.ExecContext(r.Context(), `DELETE FROM book_file`)
	for name, text := range files {
		if err == nil {
			_, err = tx.ExecContext(r.Context(), `INSERT INTO book_file (name, text, saved_at) VALUES ($1, $2, $3)`, name, text, saved)
		}
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	s.library.set(b, &saved)
	chapters := 0
	for _, part := range b.Parts {
		chapters += len(part.Chapters)
	}
	if warnings == nil {
		warnings = []string{}
	}
	send(w, http.StatusOK, map[string]any{"chapters": chapters, "words": len(b.Words), "warnings": warnings})
}

// originalBook goes back to the book inside the program.
func (s *Server) originalBook(w http.ResponseWriter, r *http.Request, _ *user) {
	b, err := book.Load() // b = book
	if err == nil {
		_, err = s.db.ExecContext(r.Context(), `DELETE FROM book_file`)
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	s.library.set(b, nil)
	w.WriteHeader(http.StatusNoContent)
}
