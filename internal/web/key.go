package web

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"
)

// Every user can add an own API key of Anthropic. The app never sends the key back
// to the browser, only its last 4 letters. It is in the database as normal text, so
// the owner of this computer (and a file of "make backup") has it: the UI tells this.

var goodKey = regexp.MustCompile(`^sk-ant-[A-Za-z0-9_-]{20,300}$`)

// aiKey returns the key of this user, empty = no key.
func (s *Server) aiKey(ctx context.Context, u *user) (string, error) {
	var key string
	err := s.db.QueryRowContext(ctx, `SELECT coalesce(ai_key, '') FROM app_user WHERE id = $1`, u.ID).Scan(&key)
	return key, err
}

func (s *Server) saveKey(w http.ResponseWriter, r *http.Request, u *user) {
	var in struct { // in = input
		Key string `json:"key"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	in.Key = strings.TrimSpace(in.Key)
	// "admin" keys manage an account, and "oat" is the login of a Claude plan: both are wrong here.
	if !goodKey.MatchString(in.Key) || strings.HasPrefix(in.Key, "sk-ant-admin") || strings.HasPrefix(in.Key, "sk-ant-oat") {
		fail(w, http.StatusBadRequest, "this is not an API key of Anthropic, it begins with sk-ant-api", nil)
		return
	}
	if err := s.assistant.works(r.Context(), in.Key); errors.Is(err, errKey) {
		fail(w, http.StatusBadRequest, "Anthropic does not accept this key, please copy it again or create a new one", nil)
		return
	} else if err != nil {
		fail(w, http.StatusBadGateway, "the key could not be checked and is not saved, please try again", err)
		return
	}
	_, err := s.db.ExecContext(r.Context(), `UPDATE app_user SET ai_key = $2 WHERE id = $1`, u.ID, in.Key)
	s.finish(w, nil, err)
}

func (s *Server) deleteKey(w http.ResponseWriter, r *http.Request, u *user) {
	_, err := s.db.ExecContext(r.Context(), `UPDATE app_user SET ai_key = NULL WHERE id = $1`, u.ID)
	s.finish(w, nil, err)
}
