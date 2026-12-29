package web

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"errors"
	"net/http"
	"regexp"
	"sync"
	"time"
)

// The admin (Mohammad) logs in with a PIN. The first login sets it. The
// database keeps only a hash: a value from which nobody can read the PIN.

const (
	cookieName  = "eigenland_admin"
	loginDays   = 7
	maxFailures = 5
	lockTime    = 15 * time.Minute
)

type login struct {
	mu       sync.Mutex           // mu = mutex, protects the fields below
	sessions map[string]time.Time // cookie value -> valid until; empty after a restart
	failures int
	locked   time.Time // no login before this time
}

var goodPIN = regexp.MustCompile(`^\d{4,12}$`)

func hashPIN(pin string, salt []byte) ([]byte, error) {
	return pbkdf2.Key(sha256.New, pin, salt, 600_000, 32)
}

func (s *Server) loggedIn(r *http.Request) bool {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return false
	}
	s.login.mu.Lock()
	defer s.login.mu.Unlock()
	return time.Now().Before(s.login.sessions[cookie.Value])
}

// adminOnly lets a request pass only after the PIN login.
func (s *Server) adminOnly(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.loggedIn(r) {
			fail(w, http.StatusUnauthorized, "please log in with your PIN", nil)
			return
		}
		next(w, r)
	}
}

func (s *Server) loginState(w http.ResponseWriter, r *http.Request) {
	var set bool
	if err := s.db.QueryRowContext(r.Context(), `SELECT EXISTS (SELECT 1 FROM admin_pin)`).Scan(&set); err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	send(w, http.StatusOK, map[string]bool{"pinSet": set, "loggedIn": s.loggedIn(r)})
}

func (s *Server) doLogin(w http.ResponseWriter, r *http.Request) {
	var in struct { // in = input
		PIN string `json:"pin"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	// One login at a time, so nobody can test many PINs in parallel.
	s.login.mu.Lock()
	defer s.login.mu.Unlock()
	if time.Now().Before(s.login.locked) {
		fail(w, http.StatusTooManyRequests, "too many wrong PINs, wait 15 minutes", nil)
		return
	}
	if !goodPIN.MatchString(in.PIN) {
		fail(w, http.StatusBadRequest, "the PIN needs 4 to 12 digits", nil)
		return
	}
	var salt, hash []byte
	err := s.db.QueryRowContext(r.Context(), `SELECT salt, hash FROM admin_pin WHERE id = 1`).Scan(&salt, &hash)
	first := errors.Is(err, sql.ErrNoRows)
	if err != nil && !first {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	if first {
		salt = make([]byte, 16)
		rand.Read(salt)
	}
	given, err := hashPIN(in.PIN, salt)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not check the PIN", err)
		return
	}
	if first {
		_, err = s.db.ExecContext(r.Context(), `INSERT INTO admin_pin (id, salt, hash) VALUES (1, $1, $2)`, salt, given)
		if err != nil {
			fail(w, http.StatusInternalServerError, "database error", err)
			return
		}
	} else if subtle.ConstantTimeCompare(given, hash) != 1 {
		s.login.failures++
		if s.login.failures >= maxFailures {
			s.login.failures, s.login.locked = 0, time.Now().Add(lockTime)
		}
		fail(w, http.StatusForbidden, "wrong PIN", nil)
		return
	}
	s.login.failures = 0
	token := rand.Text() // the secret value in the cookie
	s.login.sessions[token] = time.Now().AddDate(0, 0, loginDays)
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: token, Path: "/", MaxAge: loginDays * 24 * 3600,
		HttpOnly: true, SameSite: http.SameSiteStrictMode})
	send(w, http.StatusOK, map[string]bool{"pinSet": true, "loggedIn": true})
}

func (s *Server) doLogout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(cookieName); err == nil {
		s.login.mu.Lock()
		delete(s.login.sessions, cookie.Value)
		s.login.mu.Unlock()
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteStrictMode})
	w.WriteHeader(http.StatusNoContent)
}
