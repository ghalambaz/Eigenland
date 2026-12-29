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

-- One row per stop, supermarket, school, kindergarten or culture place.
CREATE TABLE IF NOT EXISTS place (
    source   text NOT NULL,
    ext_id   text NOT NULL,                 -- id given by the source
    kind     text NOT NULL,                 -- station, bus, supermarket, school, kindergarten, culture
    name     text,
    modes    text,                          -- only stops: "U-Bahn, Bus"
    lines    text,                          -- only stops: "U1, 26, 167", the busiest first
    per_hour numeric,                       -- only stops: departures per hour, all lines and directions
    job_id   bigint NOT NULL,
    geom     geometry(Point, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS place_geom ON place USING gist (geom);

-- Official flood shapes, cut into small pieces.
CREATE TABLE IF NOT EXISTS flood (
    source text NOT NULL,
    kind   text NOT NULL,                   -- legal, planned or risk
    name   text,
    job_id bigint NOT NULL,
    geom   geometry(Geometry, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS flood_geom ON flood USING gist (geom);

-- The users of the first page. The first one is the admin.
CREATE TABLE IF NOT EXISTS app_user (
    id       bigserial PRIMARY KEY,
    name     text NOT NULL,
    salt     bytea NOT NULL,
    hash     bytea,                         -- null = the next login sets a new password
    admin    boolean NOT NULL DEFAULT false,
    settings jsonb                          -- house and money settings; null = setup not done
);
CREATE UNIQUE INDEX IF NOT EXISTS app_user_name ON app_user (lower(name));

-- Builders and banks, added by the users. All users see them.
CREATE TABLE IF NOT EXISTS company (
    id         bigserial PRIMARY KEY,
    name       text NOT NULL,
    kind       text NOT NULL,               -- builder or bank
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
