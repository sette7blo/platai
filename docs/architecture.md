# Platai Architecture

System-wide rules. `docs/instruction.md` says what the product does;
`docs/modules.md` says who owns which code; this file says how the pieces fit.

---

## 1. Purpose

Platai is built to be changed safely by AI coding agents working one issue at a
time. The architecture optimizes for:

- a task needing only its feature directory and that feature's dependencies;
- boundaries a script can check (`npm run arch`);
- no hidden coupling through shared files, globals or the database.

---

## 2. Principles

1. Feature-owned modules with explicit dependencies.
2. One composition point on the server (`src/server/app.js`).
3. Raw SQL behind repositories; migrations for every schema change.
4. A REST API that is the only way in, for the web app and every other client.
5. Optional capabilities (AI) that the core never depends on.
6. Small files (100-300 lines, 400 maximum).

---

## 3. Repository structure

```text
src/server/            Node.js server (plain JavaScript, ES modules)
  index.js             startup and shutdown
  app.js               composition: services, routes, error handling
  config/              environment parsing and capabilities
  db/                  connection, migrations, repositories
  shared/              HTTP helpers and static file serving
  <feature>/           one directory per feature (see section 6)
src/client/            TypeScript web app built with Vite
  app/                 shell, navigation, routing, design tokens
  shared/              UI pieces used by several features
  <feature>/           one directory per feature
src/shared/            JSON data used by both sides (units, categories)
tests/                 server tests (node:test); tests/client/ for client tests
scripts/               architecture check, Docker smoke test, health check
docs/                  specification, architecture, modules, security, decisions
deploy/                the public install compose file
```

---

## 4. Server

- Node.js 22 or later, built-in `node:http` and `node:sqlite`. No web framework
  and no runtime dependencies unless a decision record allows one.
- `index.js` loads configuration, opens the database (which runs migrations) and
  starts the server built by `app.js`.
- `app.js` creates each feature's service and routes, and passes requests to the
  feature route handlers in order. Each handler returns `true` when it handled
  the request.
- Errors: a thrown error with `statusCode` becomes `{ "error": message }` with
  that status. Anything else is logged and returned as a generic `500` without
  details.
- Writes from a browser on another site are refused (`Sec-Fetch-Site`), and JSON
  bodies require a JSON content type. See `docs/security.md`.

### Feature layout

```text
src/server/<feature>/
  service.js     the feature's public contract, created with createXService(db, deps)
  routes.js      HTTP parsing and validation, calls the service only
  *.js           internal modules (parsers, calculations), not imported by others
```

Other features import only `service.js` (or a documented pure module such as
`ingredients/units.js`), never internals.

---

## 5. Database

- One SQLite file, WAL mode, foreign keys on.
- `src/server/db/migrations.js` holds the ordered migration list. Each migration
  runs once, inside a transaction, and is recorded in `schema_migrations`.
  Released migrations are never edited.
- Opening a database that has a migration this version does not know is refused,
  so an older image cannot damage newer data.
- Repositories in `src/server/db/repositories/` are the only code with SQL.
  Each feature may use only its own repositories (enforced by `npm run arch`).
- JSON columns are allowed for data that is always read and written whole
  (a recipe's step list); anything filtered or joined gets real columns.

---

## 6. Features and dependencies

| Feature | Owns | May depend on |
|---|---|---|
| `ingredients` | units, conversion, line parsing, foods and shopping categories | none |
| `recipes` | recipes, images, tags, export, cook log | ingredients, pantry |
| `imports` | inbox, URL, JSON, text and photo import | recipes, ingredients, ai |
| `meal-plan` | plan entries, slots, templates, meal suggestions | recipes, profile, pantry |
| `pantry` | pantry items and staples | ingredients |
| `groceries` | grocery list generation and check-off | meal-plan, recipes, pantry, ingredients, profile |
| `profile` | settings: time zone, units, week start, slots | none |
| `backup` | backup archives and restore | none (works on the database file) |
| `ai` | the OpenAI-compatible client and prompts | profile |
| `auth` | API keys | none |
| `chef` | the chef conversation and its kitchen summary (ADR 007) | ai, recipes, pantry, meal-plan |

Rules:

- Dependencies point one way. A cycle means the boundary is wrong; fix the
  design rather than adding an exception.
- Repositories per feature: `ingredients` -> `foods`; `recipes` -> `recipes`,
  `cook-log`; `imports` -> `inbox`; `meal-plan` -> `meal-plan`; `pantry` ->
  `pantry`; `groceries` -> `groceries`; `profile` -> `settings`; `auth` ->
  `api-keys`.
- A feature that must act on data of features depending on it gets the
  functions passed in by `app.js`, never an import: recipes get the profile's
  `today` and pantry setting, ingredients get `reassignFood` and
  `recipeCounts` to merge foods.
- Recipes use the pantry (ADR 005): taking used amounts after a cook runs
  after the cook is logged, and a pantry error never blocks the cook.
- The meal plan reads the pantry (ADR 006) for meal suggestions; it never
  changes it.
- The table is mirrored in `scripts/check-architecture.mjs`. Change both in the
  same pull request, with the reason in the description.

---

## 7. Client

- TypeScript compiled by Vite. No framework: features build DOM with small
  render functions and own their CSS file.
- `app/` owns the shell, primary navigation (`app/routes.ts`), capabilities and
  design tokens. A feature mounts its page into the shell's main element.
- Client features talk to the server only through their own `api.ts` wrapper
  around `fetch`. They never import another feature's internals; shared UI
  pieces live in `shared/`.
- Built assets have content hashes and are cached forever; `index.html` is
  revalidated on every load.

---

## 8. Client and server boundary

- The client never imports server code, and the server never imports client
  code (enforced).
- The client never sees secrets. `/api/capabilities` reports booleans only.
- Data shared by both sides (unit tables, categories) lives in `src/shared/` as
  JSON.

---

## 9. Capabilities

`GET /api/capabilities` returns `{ "ai": boolean, "aiVision": boolean }`.
`ai` is true only when AI is enabled and a base URL and text model are set;
`aiVision` additionally needs a vision model. The client hides what is not
available. The Docker health check uses this endpoint.

---

## 10. AI

- The `ai` feature is the only code that talks to an AI endpoint. Other features
  ask it for a typed result ("structure this text as a recipe draft") and get
  validated data or a clear error.
- Prompts live next to the code that uses them, in the `ai` feature.
- Responses are parsed and validated with the same rules as user input. Invalid
  output is an error, never a partial save.
- Timeouts and size limits apply to every call.

---

## 11. API keys

- Keys are random, prefixed `platai_`, shown once, stored as SHA-256 hashes.
- Without an `Authorization` header a request is allowed (trusted network, no
  login), as in Setrai. With one, the key must be valid or the request gets
  `401`.

---

## 12. Tests

- Server tests use `node:test` against a temporary database, through the
  service or over real HTTP with `createApp`.
- Client tests cover pure logic (formatting, routing, scaling display) compiled
  with `tsconfig.client.test.json`.
- Every behavior change adds a test, including one for what must not change.
- `npm run test:docker <image>` checks the built image end to end: health,
  non-root, read-only, data surviving container replacement.

---

## 13. Enforcement

`npm run arch` fails on: files over 400 lines, generic file names, client and
server importing each other, a feature importing a feature it may not, a feature
using another feature's repository, client code naming server secrets, and
missing required documents. CI runs `npm run check` before building images.

---

## 14. Changing the architecture

A change to the dependency table, a new feature directory, a new runtime
dependency or a change to the storage model needs:

1. a decision record in `docs/decisions/`;
2. updates to this file, `docs/modules.md` and the architecture check;
3. its own pull request, separate from feature work.
