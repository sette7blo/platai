# ADR 002: SQLite is the source of truth; schema.org JSON is the exchange format

## Status

Accepted

## Context

Feedme kept each recipe as a schema.org JSON file and indexed it into SQLite.
Two copies of the same data drifted, needed sync and rebuild tools, and made
backup a set of folders rather than one consistent snapshot. Structured
ingredients (ADR 003) would make the JSON files even harder to keep in step.

## Decision

- All Platai data lives in SQLite, changed only through migrations and
  repositories.
- schema.org `Recipe` JSON is the import and export format. Platai's own fields
  (structured ingredients, tags, notes) go under a `platai` key so the file stays
  valid schema.org for other tools and imports back without loss.
- Backup is one archive with a consistent copy of the database plus media.

## Consequences

- No file-to-database sync, no rebuild step, one restore path.
- Users who want plain files export them; exports are a snapshot, not live data.
- The Feedme importer reads Feedme's JSON files once, during migration.
