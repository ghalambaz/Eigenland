package web

import (
	"bytes"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/lib/pq"
)

// Everybody can add a user on the first page: a name and a password with 4 to
// 6 characters. The first user is the admin. The database keeps only a hash:
// a value from which the password cannot be read directly.

const (
	cookieName  = "eigenland_login"
	loginDays   = 7
	maxUsers    = 20
	maxFailures = 5
	lockTime    = 15 * time.Minute
)

type session struct {
	user  int64
	until time.Time
}

type logins struct {
	mu       sync.Mutex         // mu = mutex, protects the maps
	sessions map[string]session // cookie value -> user; empty after a restart
	failures map[int64]int      // user -> wrong passwords in a row
	locked   map[int64]time.Time
}

func newLogins() logins {
	return logins{sessions: map[string]session{}, failures: map[int64]int{}, locked: map[int64]time.Time{}}
}

type user struct {
	ID       int64           `json:"-"`
	Name     string          `json:"name"`
	Admin    bool            `json:"admin"`
	Settings json.RawMessage `json:"settings,omitempty"`
}

var goodName = regexp.MustCompile(`^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,18}[\p{L}\p{N}]$`)

func goodPassword(password string) bool {
	n := utf8.RuneCountInString(password) // n = number of characters
	return n >= 4 && n <= 6 && strings.TrimSpace(password) == password
}

func hashPassword(password string, salt []byte) ([]byte, error) {
	return pbkdf2.Key(sha256.New, password, salt, 600_000, 32)
}

// me returns the user of this request, or nil without a login.
func (s *Server) me(r *http.Request) (*user, error) {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return nil, nil
	}
	s.logins.mu.Lock()
	found, ok := s.logins.sessions[cookie.Value]
	s.logins.mu.Unlock()
	if !ok || time.Now().After(found.until) {
		return nil, nil
	}
	u := user{ID: found.user} // u = user
	var settings []byte
	err = s.db.QueryRowContext(r.Context(), `SELECT name, admin, settings FROM app_user WHERE id = $1`, u.ID).Scan(&u.Name, &u.Admin, &settings)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	u.Settings = settings
	return &u, err
}

// needs lets a request pass only with a login. admin = only the admin.
func (s *Server) needs(admin bool, next func(w http.ResponseWriter, r *http.Request, u *user)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u, err := s.me(r) // u = user
		switch {
		case err != nil:
			fail(w, http.StatusInternalServerError, "database error", err)
		case u == nil:
			fail(w, http.StatusUnauthorized, "please log in again", nil)
		case admin && !u.Admin:
			fail(w, http.StatusForbidden, "only the admin can change this", nil)
		default:
			next(w, r, u)
		}
	}
}

func (s *Server) adminOnly(next http.HandlerFunc) http.HandlerFunc {
	return s.needs(true, func(w http.ResponseWriter, r *http.Request, _ *user) { next(w, r) })
}

// loginState returns the names for the first page and who is logged in.
func (s *Server) loginState(w http.ResponseWriter, r *http.Request) {
	u, err := s.me(r) // u = user
	if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	s.sendLogin(w, r, u)
}

func (s *Server) sendLogin(w http.ResponseWriter, r *http.Request, u *user) {
	rows, err := s.db.QueryContext(r.Context(), `SELECT name, admin FROM app_user ORDER BY id`)
	if err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	defer rows.Close()
	users := []user{}
	for rows.Next() {
		var one user
		if err := rows.Scan(&one.Name, &one.Admin); err != nil {
			fail(w, http.StatusInternalServerError, "database error", err)
			return
		}
		users = append(users, one)
	}
	if err := rows.Err(); err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	send(w, http.StatusOK, map[string]any{"users": users, "me": u})
}

type nameAndPassword struct {
	Name     string `json:"name"`
	Password string `json:"password"`
}

const passwordRule = "the password needs 4 to 6 characters"

func (s *Server) addUser(w http.ResponseWriter, r *http.Request) {
	var in nameAndPassword // in = input
	if !readJSON(w, r, &in) {
		return
	}
	in.Name = strings.Join(strings.Fields(in.Name), " ")
	if !goodName.MatchString(in.Name) {
		fail(w, http.StatusBadRequest, "the name needs 2 to 20 letters or numbers", nil)
		return
	}
	if !goodPassword(in.Password) {
		fail(w, http.StatusBadRequest, passwordRule, nil)
		return
	}
	salt := make([]byte, 16)
	rand.Read(salt)
	hash, err := hashPassword(in.Password, salt)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not save the password", err)
		return
	}
	u := user{Name: in.Name} // u = user
	// One at a time, so there can be only one first user.
	s.logins.mu.Lock()
	err = s.db.QueryRowContext(r.Context(), `
		INSERT INTO app_user (name, salt, hash, admin)
		SELECT $1, $2, $3, count(*) = 0 FROM app_user HAVING count(*) < $4
		RETURNING id, admin`, in.Name, salt, hash, maxUsers).Scan(&u.ID, &u.Admin)
	s.logins.mu.Unlock()
	var problem *pq.Error
	switch {
	case errors.As(err, &problem) && problem.Code == "23505": // unique_violation
		fail(w, http.StatusConflict, "this name is already used", nil)
	case errors.Is(err, sql.ErrNoRows):
		fail(w, http.StatusConflict, "there are already 20 users", nil)
	case err != nil:
		fail(w, http.StatusInternalServerError, "database error", err)
	default:
		s.startSession(w, r, &u)
	}
}

func (s *Server) doLogin(w http.ResponseWriter, r *http.Request) {
	var in nameAndPassword // in = input
	if !readJSON(w, r, &in) {
		return
	}
	// One login at a time, so nobody can test many passwords in parallel.
	s.logins.mu.Lock()
	u, code, message, err := s.check(r, in) // u = user
	s.logins.mu.Unlock()
	if code != http.StatusOK {
		fail(w, code, message, err)
		return
	}
	s.startSession(w, r, u)
}

func (s *Server) check(r *http.Request, in nameAndPassword) (u *user, code int, message string, err error) {
	u = &user{}
	var salt, hash, settings []byte
	err = s.db.QueryRowContext(r.Context(), `SELECT id, name, admin, settings, salt, hash FROM app_user WHERE lower(name) = lower($1)`,
		in.Name).Scan(&u.ID, &u.Name, &u.Admin, &settings, &salt, &hash)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, http.StatusForbidden, "this user does not exist", nil
	}
	if err != nil {
		return nil, http.StatusInternalServerError, "database error", err
	}
	u.Settings = settings
	if time.Now().Before(s.logins.locked[u.ID]) {
		return nil, http.StatusTooManyRequests, "too many wrong passwords, wait 15 minutes", nil
	}
	if hash == nil && !goodPassword(in.Password) { // after "make reset-password"
		return nil, http.StatusBadRequest, passwordRule, nil
	}
	given, err := hashPassword(in.Password, salt)
	if err != nil {
		return nil, http.StatusInternalServerError, "could not check the password", err
	}
	if hash == nil {
		if _, err := s.db.ExecContext(r.Context(), `UPDATE app_user SET hash = $2 WHERE id = $1 AND hash IS NULL`, u.ID, given); err != nil {
			return nil, http.StatusInternalServerError, "database error", err
		}
	} else if subtle.ConstantTimeCompare(given, hash) != 1 {
		s.logins.failures[u.ID]++
		if s.logins.failures[u.ID] >= maxFailures {
			delete(s.logins.failures, u.ID)
			s.logins.locked[u.ID] = time.Now().Add(lockTime)
		}
		return nil, http.StatusForbidden, "wrong password", nil
	}
	delete(s.logins.failures, u.ID)
	return u, http.StatusOK, "", nil
}

func (s *Server) startSession(w http.ResponseWriter, r *http.Request, u *user) {
	token := rand.Text() // the secret value in the cookie
	s.logins.mu.Lock()
	s.logins.sessions[token] = session{u.ID, time.Now().AddDate(0, 0, loginDays)}
	s.logins.mu.Unlock()
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: token, Path: "/", MaxAge: loginDays * 24 * 3600,
		HttpOnly: true, SameSite: http.SameSiteStrictMode})
	s.sendLogin(w, r, u)
}

func (s *Server) doLogout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(cookieName); err == nil {
		s.logins.mu.Lock()
		delete(s.logins.sessions, cookie.Value)
		s.logins.mu.Unlock()
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteStrictMode})
	w.WriteHeader(http.StatusNoContent)
}

// saveSettings keeps house and money settings of one user. Only this user can read them in the app.
func (s *Server) saveSettings(w http.ResponseWriter, r *http.Request, u *user) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil || !json.Valid(body) || !bytes.HasPrefix(bytes.TrimSpace(body), []byte("{")) {
		fail(w, http.StatusBadRequest, "could not read the settings", err)
		return
	}
	if _, err := s.db.ExecContext(r.Context(), `UPDATE app_user SET settings = $2::jsonb WHERE id = $1`, u.ID, string(body)); err != nil {
		fail(w, http.StatusInternalServerError, "database error", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
