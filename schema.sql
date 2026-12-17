CREATE TABLE IF NOT EXISTS sheets (
    id          INTEGER PRIMARY KEY,
    material    TEXT NOT NULL COLLATE NOCASE CHECK (length(material) BETWEEN 1 AND 48),
    rack        TEXT NOT NULL CHECK (length(rack) BETWEEN 1 AND 20),
    width       INTEGER NOT NULL CHECK (width BETWEEN 1 AND 10000),
    height      INTEGER NOT NULL CHECK (height BETWEEN 1 AND 10000),
    basis       INTEGER NOT NULL CHECK (basis >= 0),
    received    TEXT NOT NULL,
    parent_job  INTEGER,
    piece       TEXT,
    CHECK ((parent_job IS NULL AND piece IS NULL AND basis > 0)
        OR (parent_job IS NOT NULL AND piece IS NOT NULL)),
    UNIQUE (parent_job, piece),
    FOREIGN KEY (parent_job, piece) REFERENCES offcuts(job_id, code)
);

CREATE TABLE IF NOT EXISTS jobs (
    id          INTEGER PRIMARY KEY,
    label       TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 64),
    sheet_id    INTEGER NOT NULL REFERENCES sheets(id),
    part_w      INTEGER NOT NULL CHECK (part_w BETWEEN 1 AND 10000),
    part_h      INTEGER NOT NULL CHECK (part_h BETWEEN 1 AND 10000),
    qty         INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 100),
    kerf        INTEGER NOT NULL CHECK (kerf BETWEEN 0 AND 20),
    rotate      INTEGER NOT NULL CHECK (rotate IN (0,1)),
    minutes     INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 6000),
    rate        INTEGER NOT NULL CHECK (rate > 0),
    extras      INTEGER NOT NULL CHECK (extras >= 0),
    margin      INTEGER NOT NULL CHECK (margin BETWEEN 0 AND 95),
    quote       INTEGER NOT NULL CHECK (quote > 0),
    cols        INTEGER NOT NULL CHECK (cols BETWEEN 1 AND qty),
    turned      INTEGER NOT NULL CHECK (turned IN (0,1) AND turned <= rotate),
    split       TEXT NOT NULL CHECK (split IN ('vertical','horizontal')),
    opened      TEXT NOT NULL,
    cancelled   TEXT
);

-- Completion consumes the parent for good. Only cancellation releases it.
CREATE UNIQUE INDEX IF NOT EXISTS one_claim ON jobs(sheet_id) WHERE cancelled IS NULL;

CREATE TABLE IF NOT EXISTS offcuts (
    job_id      INTEGER NOT NULL REFERENCES jobs(id),
    code        TEXT NOT NULL CHECK (code IN ('A','B','C')),
    x           INTEGER NOT NULL CHECK (x >= 0),
    y           INTEGER NOT NULL CHECK (y >= 0),
    width       INTEGER NOT NULL CHECK (width >= 100),
    height      INTEGER NOT NULL CHECK (height >= 100),
    basis       INTEGER NOT NULL CHECK (basis >= 0),
    PRIMARY KEY (job_id, code)
);

CREATE TABLE IF NOT EXISTS results (
    job_id      INTEGER PRIMARY KEY REFERENCES jobs(id),
    actual_min  INTEGER NOT NULL CHECK (actual_min BETWEEN 0 AND 6000),
    actual_extra INTEGER NOT NULL CHECK (actual_extra >= 0),
    sale        INTEGER NOT NULL CHECK (sale >= 0),
    finished    TEXT NOT NULL
);

CREATE VIEW IF NOT EXISTS stock AS
SELECT s.*, j.id AS claimed_by,
       CASE WHEN r.job_id IS NOT NULL THEN 'Used'
            WHEN j.id IS NOT NULL THEN 'Held' ELSE 'Free' END AS state
FROM sheets s
LEFT JOIN jobs j ON j.sheet_id = s.id AND j.cancelled IS NULL
LEFT JOIN results r ON r.job_id = j.id;
