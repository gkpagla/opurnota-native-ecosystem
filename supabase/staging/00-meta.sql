-- Tracks which files are applied to STAGING, with a checksum so a changed file is never replayed silently.
CREATE SCHEMA IF NOT EXISTS staging_meta;
REVOKE ALL ON SCHEMA staging_meta FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS staging_meta.applied(
  name text PRIMARY KEY,
  sha256 text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);
