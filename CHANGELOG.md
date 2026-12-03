# Changelog

All notable changes to Platai will be documented here.
Versions follow [Semantic Versioning](https://semver.org): `MAJOR.MINOR.PATCH`

- **MAJOR** — breaking changes (e.g. DB schema requires migration)
- **MINOR** — new features, backwards compatible
- **PATCH** — bug fixes, visual tweaks

---

## [Unreleased]

- Project foundation: Node.js server with SQLite migrations, API keys, capabilities endpoint, web app shell, Docker image and CI.
- A data directory Platai cannot write to (such as a `./data` bind mount that Docker created as root) now stops startup with a clear message instead of a SQLite error.
