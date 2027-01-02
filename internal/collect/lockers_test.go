package collect

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestLockers(t *testing.T) {
	conn := testDB(t)
	answer, question := "", ""
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		question = r.URL.Query().Get("data")
		_, _ = w.Write([]byte(answer))
	}))
	defer service.Close()
	c := New(conn, []Source{{Key: "lockers", Kind: "lockers", URL: service.URL}})
	c.client.Pause = time.Millisecond
	run := func(text string) (status, message, saved string) {
		answer = text
		c.Start(t.Context(), "lockers")
		c.Wait()
		if err := conn.QueryRow(`SELECT status, message FROM job ORDER BY id DESC LIMIT 1`).Scan(&status, &message); err != nil {
			t.Fatal(err)
		}
		_ = conn.QueryRow(`SELECT coalesce(string_agg(concat_ws(':', ext_id, kind, name, round(ST_X(geom)::numeric, 2)), ',' ORDER BY ext_id), '') FROM place`).Scan(&saved)
		return status, message, saved
	}
	const want = "node/1:locker:DHL Packstation:10.00,node/2:locker:Hermes:10.01,node/4:locker:10.02,way/1:locker:Amazon Locker:10.03"
	good := `{"elements":[
		{"type":"node","id":1,"lat":53.55,"lon":10.0,"tags":{"brand":"DHL Packstation; Smart City DB","operator":"DHL"}},
		{"type":"node","id":2,"lat":53.55,"lon":10.01,"tags":{"operator":"Hermes"}},
		{"type":"node","id":3,"lat":48.1,"lon":11.5,"tags":{"brand":"Munich"}},
		{"type":"node","id":4,"lat":53.55,"lon":10.02,"tags":{}},
		{"type":"way","id":1,"center":{"lat":53.55,"lon":10.03},"tags":{"brand":"Amazon Locker"}}]}`
	for range 2 { // the second run must replace, not add
		if status, message, saved := run(good); status != "ok" || saved != want {
			t.Fatal(status, message, saved)
		}
	}
	if !strings.Contains(question, `"amenity"="parcel_locker"`) || !strings.Contains(question, "(53.") {
		t.Fatal(question)
	}
	// An answer that is not complete keeps the old data.
	for _, bad := range []string{`{"remark":"runtime error: Query timed out","elements":[{"type":"node","id":9,"lat":53.55,"lon":10}]}`, `{"elements":[]}`, `<html>busy</html>`} {
		if status, _, saved := run(bad); status != "failed" || saved != want {
			t.Fatal(bad, status, saved)
		}
	}
}
