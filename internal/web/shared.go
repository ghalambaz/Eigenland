package web

import (
	"database/sql"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"eigenland/internal/directory"
)

// Things that all users share: companies and notes. Everybody with a login
// can add them. Only the person who added it (or an admin) can change a
// company; a note can be changed only by its author.

type company struct {
	Name     string   `json:"name"`
	Kind     string   `json:"kind"` // builder, bank or a section of the directory (kitchen, trades ...)
	Area     string   `json:"area"`
	Price    *float64 `json:"price"` // € per m², only builders; null = not known
	Included string   `json:"included"`
	Status   string   `json:"status"`
	Link     string   `json:"link"`
	Note     string   `json:"note"`
}

var companyStatus = []string{"Not contacted", "Contacted", "Offer received", "Not for us", "Chosen"}

func tooLong(limit int, texts ...string) bool {
	return slices.ContainsFunc(texts, func(text string) bool { return utf8.RuneCountInString(text) > limit })
}

// problem says in words what is wrong, "" = all good. known tells if a kind exists.
func (c *company) problem(known func(kind string) bool) string {
	c.Name, c.Link = strings.TrimSpace(c.Name), strings.TrimSpace(c.Link)
	link, err := url.Parse(c.Link)
	switch {
	case c.Name == "" || tooLong(100, c.Name):
		return "the company needs a name (up to 100 characters)"
	case !known(c.Kind):
		return "choose what kind of company it is"
	case !slices.Contains(companyStatus, c.Status):
		return "choose a status"
	case c.Price != nil && (*c.Price <= 0 || *c.Price > 100_000):
		return "this price is not possible"
	case c.Link != "" && (err != nil || link.Host == "" || link.Scheme != "https" && link.Scheme != "http"):
		return "the link must start with https://"
	case tooLong(200, c.Area, c.Included) || tooLong(2000, c.Note, c.Link):
		return "one of the texts is too long"
	}
	return ""
}

func (s *Server) companyKind(kind string) bool {
	return kind == "builder" || kind == "bank" || slices.ContainsFunc(s.directory.Sections, func(x directory.Section) bool { return x.ID == kind })
}

// readDirectory sends the companies with reviews and the "do it yourself" guide.
func (s *Server) readDirectory(w http.ResponseWriter, r *http.Request, _ *user) {
	send(w, http.StatusOK, s.directory)
}

func (s *Server) companies(w http.ResponseWriter, r *http.Request, u *user) {
	s.queryJSON(w, r, `
		SELECT coalesce(json_agg(json_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'area', c.area, 'price', c.price,
			'included', c.included, 'status', c.status, 'link', c.link, 'note', c.note, 'updatedAt', c.updated_at,
			'by', a.name, 'mine', c.created_by = $1 OR $2) ORDER BY lower(c.name), c.id), '[]'::json)
		FROM company c LEFT JOIN app_user a ON a.id = c.created_by`, u.ID, u.Admin)
}

func (s *Server) saveCompany(w http.ResponseWriter, r *http.Request, u *user) {
	var c company
	if !readJSON(w, r, &c) {
		return
	}
	if problem := c.problem(s.companyKind); problem != "" {
		fail(w, http.StatusBadRequest, problem, nil)
		return
	}
	if r.PathValue("id") == "" {
		_, err := s.db.ExecContext(r.Context(), `
			INSERT INTO company (name, kind, area, price, included, status, link, note, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
			c.Name, c.Kind, c.Area, c.Price, c.Included, c.Status, c.Link, c.Note, u.ID)
		s.finish(w, nil, err)
		return
	}
	s.change(w, r, `
		UPDATE company SET name = $2, kind = $3, area = $4, price = $5, included = $6, status = $7, link = $8, note = $9, updated_at = now()
		WHERE id = $1 AND (created_by = $10 OR $11)`,
		c.Name, c.Kind, c.Area, c.Price, c.Included, c.Status, c.Link, c.Note, u.ID, u.Admin)
}

func (s *Server) deleteCompany(w http.ResponseWriter, r *http.Request, u *user) {
	s.change(w, r, `DELETE FROM company WHERE id = $1 AND (created_by = $2 OR $3)`, u.ID, u.Admin)
}

type note struct {
	Title     string `json:"title"`
	Body      string `json:"body"`
	Published bool   `json:"published"` // false = draft, only the author sees it
}

func (s *Server) notes(w http.ResponseWriter, r *http.Request, u *user) {
	s.queryJSON(w, r, `
		SELECT coalesce(json_agg(json_build_object('id', n.id, 'title', n.title, 'body', n.body, 'published', n.published,
			'updatedAt', n.updated_at, 'by', a.name, 'mine', n.created_by = $1, 'canDelete', n.created_by = $1 OR $2)
			ORDER BY n.updated_at DESC, n.id DESC), '[]'::json)
		FROM note n LEFT JOIN app_user a ON a.id = n.created_by
		WHERE n.published OR n.created_by = $1`, u.ID, u.Admin)
}

func (s *Server) saveNote(w http.ResponseWriter, r *http.Request, u *user) {
	var n note
	if !readJSON(w, r, &n) {
		return
	}
	n.Title = strings.TrimSpace(n.Title)
	if n.Title == "" || tooLong(150, n.Title) || tooLong(50_000, n.Body) {
		fail(w, http.StatusBadRequest, "the note needs a title (up to 150 characters) and up to 50,000 characters of text", nil)
		return
	}
	if r.PathValue("id") == "" {
		_, err := s.db.ExecContext(r.Context(), `INSERT INTO note (title, body, published, created_by) VALUES ($1, $2, $3, $4)`,
			n.Title, n.Body, n.Published, u.ID)
		s.finish(w, nil, err)
		return
	}
	s.change(w, r, `UPDATE note SET title = $2, body = $3, published = $4, updated_at = now() WHERE id = $1 AND created_by = $5`,
		n.Title, n.Body, n.Published, u.ID)
}

func (s *Server) deleteNote(w http.ResponseWriter, r *http.Request, u *user) {
	// An admin can delete a published note, but not see or touch a draft of someone else.
	s.change(w, r, `DELETE FROM note WHERE id = $1 AND (created_by = $2 OR $3 AND published)`, u.ID, u.Admin)
}

// change runs a query for the id in the address and checks that it found a row.
func (s *Server) change(w http.ResponseWriter, r *http.Request, query string, args ...any) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "bad number", nil)
		return
	}
	res, err := s.db.ExecContext(r.Context(), query, append([]any{id}, args...)...) // res = result
	s.finish(w, res, err)
}

func (s *Server) finish(w http.ResponseWriter, res sql.Result, err error) {
	if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	if res != nil {
		if n, _ := res.RowsAffected(); n == 0 {
			fail(w, http.StatusNotFound, "it does not exist any more, or only its author can change it", nil)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

// setAdmin gives or takes the admin right. One admin must always stay.
func (s *Server) setAdmin(w http.ResponseWriter, r *http.Request, u *user) {
	var in struct { // in = input
		Name  string `json:"name"`
		Admin bool   `json:"admin"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	s.logins.mu.Lock() // one at a time, so two admins cannot remove each other
	var name string
	err := s.db.QueryRowContext(r.Context(), `
		UPDATE app_user SET admin = $2 WHERE name = $1
		AND ($2 OR EXISTS (SELECT 1 FROM app_user WHERE admin AND name <> $1)) RETURNING name`, in.Name, in.Admin).Scan(&name)
	s.logins.mu.Unlock()
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, http.StatusConflict, "one admin must stay", nil)
		return
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	if name == u.Name {
		u.Admin = in.Admin
	}
	s.sendLogin(w, r, u)
}
