-- Website CMS content attached to booking offerings.
-- Idempotent: safe to re-run. Also applied on existing databases via migrations/004_cms.sql.

CREATE TABLE IF NOT EXISTS cms_offerings (
  id                 SERIAL PRIMARY KEY,
  offering_id        INTEGER NOT NULL UNIQUE REFERENCES offerings(id) ON DELETE CASCADE,
  slug               VARCHAR(160) NOT NULL,
  eyebrow            VARCHAR(80),
  headline           VARCHAR(200),
  summary            TEXT,
  body               TEXT,
  highlights         TEXT[] NOT NULL DEFAULT '{}',
  included_features  TEXT[] NOT NULL DEFAULT '{}',
  sort_order         INTEGER NOT NULL DEFAULT 0,
  is_featured        BOOLEAN NOT NULL DEFAULT FALSE,
  is_published       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT cms_offerings_slug_format CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

CREATE UNIQUE INDEX IF NOT EXISTS cms_offerings_slug_lower_idx
  ON cms_offerings (lower(slug));

CREATE INDEX IF NOT EXISTS cms_offerings_published_sort_idx
  ON cms_offerings (is_published, sort_order, id);

DROP TRIGGER IF EXISTS cms_offerings_updated_at ON cms_offerings;
CREATE TRIGGER cms_offerings_updated_at
  BEFORE UPDATE ON cms_offerings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS cms_offering_images (
  id               SERIAL PRIMARY KEY,
  cms_offering_id  INTEGER NOT NULL REFERENCES cms_offerings(id) ON DELETE CASCADE,
  original_name    VARCHAR(200) NOT NULL,
  stored_name      VARCHAR(80) NOT NULL,
  mime_type        VARCHAR(80) NOT NULL,
  size_bytes       INTEGER NOT NULL CHECK (size_bytes > 0),
  alt_text         VARCHAR(200),
  sort_order       INTEGER NOT NULL DEFAULT 0,
  is_cover         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS cms_offering_images_stored_name_idx
  ON cms_offering_images (stored_name);

CREATE INDEX IF NOT EXISTS cms_offering_images_cms_idx
  ON cms_offering_images (cms_offering_id, sort_order, id);

CREATE UNIQUE INDEX IF NOT EXISTS cms_offering_images_one_cover_idx
  ON cms_offering_images (cms_offering_id) WHERE is_cover;
