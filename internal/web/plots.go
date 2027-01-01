package web

import (
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

type plot struct {
	Address string   `json:"address"`
	Price   float64  `json:"price"`
	Size    float64  `json:"size"`
	Link    string   `json:"link"`
	Note    string   `json:"note"`
	Lng     *float64 `json:"lng"` // null = place on the map not chosen yet
	Lat     *float64 `json:"lat"`
}

func (p *plot) problem() string {
	p.Address, p.Link = strings.TrimSpace(p.Address), strings.TrimSpace(p.Link)
	link, err := url.Parse(p.Link)
	switch {
	case p.Address == "" || tooLong(200, p.Address):
		return "the plot needs an address (up to 200 characters)"
	case p.Price <= 0 || p.Price > 1e9 || p.Size <= 0 || p.Size > 1e7:
		return "price and size must be bigger than 0"
	case p.Link != "" && (err != nil || link.Host == "" || link.Scheme != "https" && link.Scheme != "http"):
		return "the link must start with https://"
	case tooLong(2000, p.Note, p.Link):
		return "one of the texts is too long"
	case (p.Lng == nil) != (p.Lat == nil) || p.Lng != nil && (*p.Lng < 5 || *p.Lng > 16 || *p.Lat < 47 || *p.Lat > 56):
		return "this place is not in Germany"
	}
	return ""
}

// plots returns all plots with everything the app knows about their place.
func (s *Server) plots(w http.ResponseWriter, r *http.Request, u *user) {
	s.queryJSON(w, r, `
		SELECT coalesce(json_agg(json_build_object('id', p.id, 'address', p.address, 'price', p.price, 'size', p.size,
			'link', p.link, 'note', p.note, 'lng', ST_X(p.geom), 'lat', ST_Y(p.geom), 'createdAt', p.created_at,
			'by', a.name, 'mine', p.created_by = $1 OR $2, 'status', p.status, 'nextStep', p.next_step, 'nextDate', p.next_date,
			'state', (SELECT d.state FROM district d WHERE ST_Intersects(d.geom, p.geom) LIMIT 1),
			'landValue', z.value, 'zoneName', z.name, 'refDate', z.ref_date,
			'score', json_build_object('price', z.s_price, 'transport', s.transport, 'shops', s.shops, 'culture', s.culture, 'noise', s.noise),
			'flood', coalesce((SELECT json_agg(DISTINCT f.kind) FROM flood f WHERE ST_Intersects(f.geom, p.geom)), '[]'::json),
			'votes', coalesce((SELECT json_object_agg(v.name, pv.vote) FROM plot_vote pv JOIN app_user v ON v.id = pv.user_id
			          WHERE pv.plot_id = p.id), '{}'::json)) ORDER BY p.created_at DESC, p.id DESC), '[]'::json)
		FROM plot p LEFT JOIN app_user a ON a.id = p.created_by
		LEFT JOIN LATERAL area_score(p.geom) s ON p.geom IS NOT NULL
		LEFT JOIN LATERAL (SELECT * FROM zone WHERE kind = 'house' AND ST_Intersects(geom, p.geom)
			ORDER BY ST_Area(geom), ext_id LIMIT 1) z ON true`, u.ID, u.Admin)
}

func (s *Server) savePlot(w http.ResponseWriter, r *http.Request, u *user) {
	var p plot
	if !readJSON(w, r, &p) {
		return
	}
	if problem := p.problem(); problem != "" {
		fail(w, http.StatusBadRequest, problem, nil)
		return
	}
	if r.PathValue("id") == "" {
		_, err := s.db.ExecContext(r.Context(), `
			INSERT INTO plot (address, price, size, link, note, geom, created_by)
			VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6::float8, $7::float8), 4326), $8)`,
			p.Address, p.Price, p.Size, p.Link, p.Note, p.Lng, p.Lat, u.ID)
		s.finish(w, nil, err)
		return
	}
	s.change(w, r, `
		UPDATE plot SET address = $2, price = $3, size = $4, link = $5, note = $6, geom = ST_SetSRID(ST_MakePoint($7::float8, $8::float8), 4326)
		WHERE id = $1 AND (created_by = $9 OR $10)`, p.Address, p.Price, p.Size, p.Link, p.Note, p.Lng, p.Lat, u.ID, u.Admin)
}

func (s *Server) deletePlot(w http.ResponseWriter, r *http.Request, u *user) {
	s.change(w, r, `DELETE FROM plot WHERE id = $1 AND (created_by = $2 OR $3)`, u.ID, u.Admin)
}

func (s *Server) votePlot(w http.ResponseWriter, r *http.Request, u *user) {
	var in struct { // in = input
		Vote string `json:"vote"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if in.Vote != "yes" && in.Vote != "maybe" && in.Vote != "no" {
		fail(w, http.StatusBadRequest, "vote yes, maybe or no", nil)
		return
	}
	s.change(w, r, `INSERT INTO plot_vote (plot_id, user_id, vote) SELECT id, $2, $3 FROM plot WHERE id = $1
		ON CONFLICT (plot_id, user_id) DO UPDATE SET vote = excluded.vote`, u.ID, in.Vote)
}

// stepPlot saves how far we are with a plot and what to do next. Every user can do this.
func (s *Server) stepPlot(w http.ResponseWriter, r *http.Request, u *user) {
	var in struct { // in = input
		Status   string  `json:"status"`
		NextStep string  `json:"nextStep"`
		NextDate *string `json:"nextDate"` // like 2027-01-31, null = no date
	}
	if !readJSON(w, r, &in) {
		return
	}
	in.NextStep = strings.TrimSpace(in.NextStep)
	if !slices.Contains([]string{"found", "called", "visited", "offer", "rejected"}, in.Status) {
		fail(w, http.StatusBadRequest, "unknown status", nil)
		return
	}
	if tooLong(200, in.NextStep) {
		fail(w, http.StatusBadRequest, "one of the texts is too long", nil)
		return
	}
	if in.NextDate != nil {
		if _, err := time.Parse(time.DateOnly, *in.NextDate); err != nil {
			fail(w, http.StatusBadRequest, "this is not a date", nil)
			return
		}
	}
	s.change(w, r, `UPDATE plot SET status = $2, next_step = $3, next_date = $4 WHERE id = $1`, in.Status, in.NextStep, in.NextDate)
}
