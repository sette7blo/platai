# Platai Agent Instructions

Platai is built to be maintained with AI coding agents. Keep changes local,
modular, and easy to understand without loading unrelated parts of the repository.

## Before making changes

1. Read the issue. Its "Out of scope" section is binding.
2. Read the relevant section of `docs/instruction.md` (product behavior).
3. Read the matching entry in `docs/modules.md` (ownership and dependencies).
4. Read only the owning feature directory and its documented dependencies.
5. Follow the boundaries in `docs/architecture.md`.
6. Follow `docs/security.md` when touching secrets, API keys, imports of remote
   content, or AI.

Do not scan unrelated feature directories unless the change genuinely crosses
those boundaries.

## Architecture rules

- Prefer source files between 100 and 300 lines. 400 lines is the maximum for
  handwritten source files; a file already near it may shrink, not grow.
- No generic junk-drawer files: `utils`, `helpers`, `common`, `misc`.
- Feature logic stays in the feature that owns it.
- Features talk to each other through their exported service, never through
  another feature's internals or repository.
- Database access goes through `src/server/db/repositories/`, with raw SQL. No ORM.
- Schema changes are new entries in `src/server/db/migrations.js`. Never edit a
  released migration.
- Every user action in the web app is a documented REST endpoint. The web app,
  the Omarchy plugin and agents use the same API; there are no private routes.
- AI is optional. Every feature must work with AI disabled, and AI output is
  treated as untrusted input (validated like anything else a user submits).
- The client never receives server secrets.

`npm run arch` enforces the size, naming, boundary and dependency rules.

## Feature boundaries

Server features (`src/server/<feature>/`): `ingredients`, `recipes`, `imports`,
`meal-plan`, `pantry`, `groceries`, `profile`, `backup`, `ai`, `auth`.

Client features (`src/client/<feature>/`): `app`, `recipes`, `imports`, `plan`,
`groceries`, `pantry`, `settings`, `shared`.

The allowed dependencies between them are listed in `docs/architecture.md` and
mirrored in `scripts/check-architecture.mjs`. Change both together, and only
when the issue calls for it.

## Configuration and secrets

Deployment configuration lives in `.env` and is documented in
`docs/configuration.md`. Optional integrations are off by default.

Secrets such as `AI_API_KEY` must never be committed, returned to the browser,
written to logs, or included in error messages.

## Documentation

`docs/instruction.md` is the authoritative product specification. If the code
and the spec disagree, do not silently pick one: fix the code, or update the
spec in the same change when the issue changes product behavior.

Update `docs/modules.md` when ownership or dependencies change. Record lasting
architectural decisions in `docs/decisions/`.

Add a `CHANGELOG.md` line under `[Unreleased]` for anything a self-hoster
upgrading would notice: a feature, a fix, an API change, a migration.

## Testing

Before completing a change, run:

```bash
npm run check
```

It runs the architecture check, server and client tests, type checks and the
build. A change is not complete while any of them fails. Add or update tests for
every behavior change, including a test for what must not be affected.

## Versions

Release versions come from git tags (`vX.Y.Z`); CI turns a tag into versioned
Docker images and a GitHub Release with notes from `CHANGELOG.md`. There is no
`VERSION` file, and `version` in `package.json` stays `0.0.0`.

## Conventions

- Commit messages: imperative, lowercase, no period (`add recipe search`).
- One issue, one branch, one PR, squash-merged with `Closes #N`.
- No emojis anywhere. No comments or commit text referring to AI tools.
- Comment only non-obvious logic.

## Scope discipline

Make the smallest change that correctly solves the issue. No unrelated
refactors, renames, dependency changes or cleanup. When a task touches several
features, identify the owning one first and keep the rest behind service
contracts.
