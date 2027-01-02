CREATE EXTENSION IF NOT EXISTS postgis;

-- All districts of Germany. Filled from internal/geo/districts.json at start.
CREATE TABLE IF NOT EXISTS district (
    id    text PRIMARY KEY,
    name  text NOT NULL,
    state text NOT NULL,
    geom  geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS district_geom ON district USING gist (geom);

-- The line the admin draws. There is always exactly one row (id = 1).
CREATE TABLE IF NOT EXISTS collection_area (
    id         int PRIMARY KEY CHECK (id = 1),
    label      text NOT NULL,
    geom       geometry(MultiPolygon, 4326) NOT NULL,
    -- Where we keep data: the free district borders are simplified and can be
    -- 1-2 km off, so for chosen districts we also collect 2.5 km around them.
    -- For a drawn line this is the same as geom.
    collect_geom geometry(MultiPolygon, 4326) NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION with_margin(g geometry) RETURNS geometry LANGUAGE sql IMMUTABLE AS
$$ SELECT ST_Multi(ST_Transform(ST_Buffer(ST_Transform(g, 25832), 2500, 2), 4326)) $$;

-- One row per official land value (Bodenrichtwert). The same place can have
-- several values, for example one for houses and one for blocks of flats.
CREATE TABLE IF NOT EXISTS zone (
    source       text NOT NULL,
    ext_id       text NOT NULL,             -- id given by the source
    state        text NOT NULL,
    name         text,
    municipality text,
    value        numeric NOT NULL,          -- € per m²
    kind         text NOT NULL,             -- house, flat or other
    use_text     text,                      -- original text of the source
    plot_size    numeric,                   -- m² of the typical plot
    ref_date     date,                      -- Stichtag
    geom         geometry(MultiPolygon, 4326) NOT NULL,
    job_id       bigint NOT NULL,
    PRIMARY KEY (source, ext_id)
);
CREATE INDEX IF NOT EXISTS zone_geom ON zone USING gist (geom);
-- Finds the houses of a district fast. Without it, the start of the map took one minute.
CREATE INDEX IF NOT EXISTS zone_house_point ON zone USING gist (ST_PointOnSurface(geom)) WHERE kind = 'house';

-- One row per run of a collector.
CREATE TABLE IF NOT EXISTS job (
    id          bigserial PRIMARY KEY,
    source      text NOT NULL,
    status      text NOT NULL,              -- running, ok or failed
    message     text NOT NULL DEFAULT '',
    zones       int NOT NULL DEFAULT 0,
    started_at  timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);

-- General values that the admin can change (interest, building prices, ...).
CREATE TABLE IF NOT EXISTS setting (
    key   text PRIMARY KEY,
    value jsonb NOT NULL
);

-- One row per stop, supermarket, school, kindergarten, restaurant, doctor and so on.
CREATE TABLE IF NOT EXISTS place (
    source   text NOT NULL,
    ext_id   text NOT NULL,                 -- id given by the source
    kind     text NOT NULL,                 -- station, bus, locker, or one of placeKinds in collect/places.go
    name     text,
    modes    text,                          -- only stops: "U-Bahn, Bus"
    lines    text,                          -- only stops: "U1, 26, 167", the busiest first
    per_hour numeric,                       -- only stops: departures per hour, all lines and directions
    job_id   bigint NOT NULL,
    geom     geometry(Point, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS place_geom ON place USING gist (geom);

-- The way of every public transport line, for the map.
CREATE TABLE IF NOT EXISTS transport_line (
    source text NOT NULL,
    name   text NOT NULL,                   -- "U1"
    mode   text NOT NULL,                   -- U-Bahn, S-Bahn, Train, Tram, Ferry or Bus
    color  text,                            -- official color; null = not known
    job_id bigint NOT NULL,
    geom   geometry(MultiLineString, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS transport_line_geom ON transport_line USING gist (geom);

-- All rides of one working morning for the route search (package travel), packed.
CREATE TABLE IF NOT EXISTS timetable (
    source text PRIMARY KEY,
    job_id bigint NOT NULL,
    data   bytea NOT NULL
);

-- Official flood shapes, cut into small pieces.
CREATE TABLE IF NOT EXISTS flood (
    source text NOT NULL,
    kind   text NOT NULL,                   -- legal, planned or risk
    name   text,
    job_id bigint NOT NULL,
    geom   geometry(Geometry, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS flood_geom ON flood USING gist (geom);

-- Official noise maps, cut into small pieces.
CREATE TABLE IF NOT EXISTS noise (
    source text NOT NULL,
    kind   text NOT NULL,                   -- road or rail
    level  int NOT NULL,                    -- 55 = 55-59 dB(A), ..., 75 = 75 and more
    job_id bigint NOT NULL,
    geom   geometry(Geometry, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS noise_geom ON noise USING gist (geom);

-- The users of the first page. The first one is the admin.
CREATE TABLE IF NOT EXISTS app_user (
    id       bigserial PRIMARY KEY,
    name     text NOT NULL,
    salt     bytea NOT NULL,
    hash     bytea,                         -- null = the next login sets a new password
    admin    boolean NOT NULL DEFAULT false,
    settings jsonb                          -- house and money settings; null = setup not done
);
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS ai_key text; -- own API key of Anthropic, null = no key
CREATE UNIQUE INDEX IF NOT EXISTS app_user_name ON app_user (lower(name));

-- Builders and banks, added by the users. All users see them.
CREATE TABLE IF NOT EXISTS company (
    id         bigserial PRIMARY KEY,
    name       text NOT NULL,
    kind       text NOT NULL,               -- builder, bank or a section of the directory (kitchen, trades ...)
    area       text NOT NULL,
    price      numeric,                     -- € per m² of house, only builders
    included   text NOT NULL,
    status     text NOT NULL,
    link       text NOT NULL,
    note       text NOT NULL,
    created_by bigint NOT NULL,             -- app_user.id
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS note (
    id         bigserial PRIMARY KEY,
    title      text NOT NULL,
    body       text NOT NULL,
    published  boolean NOT NULL,            -- false = draft, only the author sees it
    created_by bigint NOT NULL,             -- app_user.id
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS place_source ON place (source);

-- Area score, 0 to 100 for each part. null = no data. The user's weights are not
-- in here: the browser combines the parts, so a new weight needs no new data.
ALTER TABLE zone ADD COLUMN IF NOT EXISTS s_price int, ADD COLUMN IF NOT EXISTS s_transport int,
    ADD COLUMN IF NOT EXISTS s_shops int, ADD COLUMN IF NOT EXISTS s_culture int,
    ADD COLUMN IF NOT EXISTS s_noise int;

-- 9999 = nothing found. Without it, least() ignores the empty value and gives full points.
-- The rules, also explained in the app (web/src/lib/score.ts):
-- transport: up to 60 points for the nearest station (all up to 400 m, none from 3 km) and
--            up to 40 for one good stop (all up to 200 m with 12 departures per hour, none from 1 km)
-- shops:     nearest supermarket: 100 up to 400 m, 0 from 2.5 km
-- culture:   10 points for each place within 2 km
-- noise:     the louder one of road and railway: less than 55 dB(A) = 100, 55 = 60, 60 = 35, 65 = 15, from 70 = 0
-- DROP is needed because an older version had no noise.
DROP FUNCTION IF EXISTS area_score(geometry);
CREATE FUNCTION area_score(p geometry, OUT transport int, OUT shops int, OUT culture int, OUT noise int) LANGUAGE sql STABLE AS $$
SELECT
    CASE WHEN EXISTS (SELECT 1 FROM public.place WHERE source = 'hvv') THEN round(
        60 * (SELECT greatest(0, least(1, 1 - (coalesce(min(public.ST_DistanceSphere(geom, p)), 9999) - 400) / 2600))
            FROM public.place WHERE kind = 'station' AND geom OPERATOR(public.&&) public.ST_Expand(p, 0.048, 0.028))
      + 40 * coalesce((SELECT max(greatest(0, least(1, 1 - (public.ST_DistanceSphere(geom, p) - 200) / 800)) * least(1, per_hour / 12))
            FROM public.place WHERE kind IN ('bus', 'station') AND geom OPERATOR(public.&&) public.ST_Expand(p, 0.016, 0.0095)), 0))::int END,
    CASE WHEN EXISTS (SELECT 1 FROM public.place WHERE source = 'osm') THEN round(
        100 * (SELECT greatest(0, least(1, 1 - (coalesce(min(public.ST_DistanceSphere(geom, p)), 9999) - 400) / 2100))
            FROM public.place WHERE kind = 'supermarket' AND geom OPERATOR(public.&&) public.ST_Expand(p, 0.04, 0.023)))::int END,
    CASE WHEN EXISTS (SELECT 1 FROM public.place WHERE source = 'osm') THEN least(100, 10 * (SELECT count(*)
            FROM public.place WHERE kind = 'culture' AND geom OPERATOR(public.&&) public.ST_Expand(p, 0.032, 0.0185)
              AND public.ST_DistanceSphere(geom, p) <= 2000))::int END,
    -- Without both maps we do not know enough.
    CASE WHEN (SELECT count(DISTINCT source) FROM public.job WHERE source IN ('noise-road', 'noise-rail') AND status = 'ok') = 2 THEN
        (SELECT CASE WHEN max(level) >= 70 THEN 0 WHEN max(level) >= 65 THEN 15 WHEN max(level) >= 60 THEN 35 WHEN max(level) >= 55 THEN 60 ELSE 100 END
            FROM public.noise WHERE public.ST_Intersects(geom, p)) END
$$;

-- Squares of 300 m with an area score, only for states that do not give us land
-- values. Without them these states would be gray on the map.
CREATE TABLE IF NOT EXISTS cell (
    state       text NOT NULL,
    s_transport int, s_shops int, s_culture int, s_noise int,
    geom        geometry(Polygon, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS cell_geom ON cell USING gist (geom);

-- Plots for sale, typed in by the users. All users see them.
CREATE TABLE IF NOT EXISTS plot (
    id         bigserial PRIMARY KEY,
    address    text NOT NULL,
    price      numeric NOT NULL,            -- asking price in €
    size       numeric NOT NULL,            -- m²
    link       text NOT NULL,
    note       text NOT NULL,
    geom       geometry(Point, 4326),       -- null = place on the map not chosen yet
    created_by bigint NOT NULL,             -- app_user.id
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS plot_vote (
    plot_id bigint NOT NULL REFERENCES plot ON DELETE CASCADE,
    user_id bigint NOT NULL,                -- app_user.id
    vote    text NOT NULL,                  -- yes, maybe or no
    PRIMARY KEY (plot_id, user_id)
);
-- How far we are with a plot, and what to do next. Every user can change it.
ALTER TABLE plot ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'found', -- found, called, visited, offer or rejected
    ADD COLUMN IF NOT EXISTS next_step text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS next_date date;

-- The weekly search list: pages with offers, and when somebody looked at them last.
-- The app never reads these pages. All users share the list.
CREATE TABLE IF NOT EXISTS search_page (
    id         bigserial PRIMARY KEY,
    url        text NOT NULL UNIQUE,
    name       text NOT NULL,               -- '' = a page of the app (LAND in web/src/lib/sources.ts)
    created_by bigint NOT NULL,             -- app_user.id
    checked_at timestamptz,                 -- null = nobody looked yet
    checked_by bigint,                      -- app_user.id
    offers     int NOT NULL DEFAULT 0,      -- new offers at the last look
    note       text NOT NULL DEFAULT ''
);

-- The changed book, one row for each text file. Empty = the book inside the program.
CREATE TABLE IF NOT EXISTS book_file (
    name     text PRIMARY KEY,              -- 01-start.md, words.txt, checked.txt
    text     text NOT NULL,
    saved_at timestamptz NOT NULL DEFAULT now()
);

-- Version 30 Dec 2026: lines, timetable and gas stations are new, so these two
-- collectors must run again. An old start time makes them due; this happens once.
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM setting WHERE key = 'collect-lines-again') THEN
        UPDATE job SET started_at = started_at - interval '60 days' WHERE source IN ('hvv', 'osm');
        INSERT INTO setting (key, value) VALUES ('collect-lines-again', 'true');
    END IF;
END $$;

-- The part of the collection area in one state. The district borders can be 1-2 km off, so a
-- run collects a little more than this.
CREATE OR REPLACE FUNCTION part_in(state_name text) RETURNS geometry LANGUAGE sql STABLE AS
$$ SELECT ST_Intersection(a.collect_geom, (SELECT ST_Union(d.geom) FROM district d WHERE d.state = state_name))
   FROM collection_area a WHERE a.id = 1 $$;

-- What a run has collected, only for sources with one state. The area can change later.
ALTER TABLE job ADD COLUMN IF NOT EXISTS area geometry(Geometry, 4326);

-- Version 30 Dec 2026 (2): the finished runs do not know their area yet, and mixed and
-- village areas (M, MD, MI) count as land for houses now, see kindOf in zone.go. Once.
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM setting WHERE key = 'job-area') THEN
        UPDATE job j SET area = part_in(s.state)
        FROM (VALUES ('hamburg', 'Hamburg'), ('flood-hamburg', 'Hamburg'), ('niedersachsen', 'Niedersachsen'),
                     ('flood-niedersachsen', 'Niedersachsen')) s (source, state), collection_area a
        WHERE j.source = s.source AND j.status = 'ok' AND j.started_at > a.updated_at;
        UPDATE zone SET kind = 'house' WHERE source = 'niedersachsen' AND kind = 'other' AND upper(trim(use_text)) IN ('M', 'MD', 'MDW', 'MI');
        INSERT INTO setting (key, value) VALUES ('job-area', 'true');
    END IF;
END $$;
