package web

import (
	"net/http"
	"net/url"
	"strings"
)

// goodLink says if a text is a full web address.
func goodLink(text string) bool {
	link, err := url.Parse(text)
	return err == nil && link.Host != "" && (link.Scheme == "https" || link.Scheme == "http") && !tooLong(2000, text)
}

// searches returns the own pages of the users and the last look at every page.
// The list of the town pages is in the UI (LAND in web/src/lib/sources.ts).
func (s *Server) searches(w http.ResponseWriter, r *http.Request, u *user) {
	s.queryJSON(w, r, `
		SELECT coalesce(json_agg(json_build_object('id', p.id, 'url', p.url, 'name', p.name, 'mine', p.name <> '' AND (p.created_by = $1 OR $2),
			'checkedAt', p.checked_at, 'checkedBy', a.name, 'offers', p.offers, 'note', p.note) ORDER BY p.id), '[]'::json)
		FROM search_page p LEFT JOIN app_user a ON a.id = p.checked_by`, u.ID, u.Admin)
}

// addSearch adds an own page, for example a saved search of a portal.
func (s *Server) addSearch(w http.ResponseWriter, r *http.Request, u *user) {
	var in struct { // in = input
		Name string `json:"name"`
		URL  string `json:"url"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	in.Name, in.URL = strings.TrimSpace(in.Name), strings.TrimSpace(in.URL)
	if in.Name == "" || tooLong(100, in.Name) {
		fail(w, http.StatusBadRequest, "the page needs a name (up to 100 characters)", nil)
		return
	}
	if !goodLink(in.URL) {
		fail(w, http.StatusBadRequest, "the link must start with https://", nil)
		return
	}
	done, err := s.db.ExecContext(r.Context(), `INSERT INTO search_page (url, name, created_by) VALUES ($1, $2, $3)
		ON CONFLICT (url) DO NOTHING`, in.URL, in.Name, u.ID)
	if err == nil {
		if n, _ := done.RowsAffected(); n == 0 { // n = number of new rows
			fail(w, http.StatusConflict, "this page is already in the list", nil)
			return
		}
	}
	s.finish(w, nil, err)
}

// checkSearch saves that the user looked at a page today.
func (s *Server) checkSearch(w http.ResponseWriter, r *http.Request, u *user) {
	var in struct { // in = input
		URL    string `json:"url"`
		Offers int    `json:"offers"`
		Note   string `json:"note"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	in.Note = strings.TrimSpace(in.Note)
	if !goodLink(in.URL) {
		fail(w, http.StatusBadRequest, "the link must start with https://", nil)
		return
	}
	if in.Offers < 0 || in.Offers > 999 {
		fail(w, http.StatusBadRequest, "the number of offers must be between 0 and 999", nil)
		return
	}
	if tooLong(500, in.Note) {
		fail(w, http.StatusBadRequest, "one of the texts is too long", nil)
		return
	}
	// A town page of the app gets its row at the first look. An own page keeps its name.
	_, err := s.db.ExecContext(r.Context(), `
		INSERT INTO search_page (url, name, created_by, checked_at, checked_by, offers, note) VALUES ($1, '', $2, now(), $2, $3, $4)
		ON CONFLICT (url) DO UPDATE SET checked_at = now(), checked_by = excluded.checked_by, offers = excluded.offers, note = excluded.note`,
		in.URL, u.ID, in.Offers, in.Note)
	s.finish(w, nil, err)
}

func (s *Server) deleteSearch(w http.ResponseWriter, r *http.Request, u *user) {
	s.change(w, r, `DELETE FROM search_page WHERE id = $1 AND name <> '' AND (created_by = $2 OR $3)`, u.ID, u.Admin)
}
