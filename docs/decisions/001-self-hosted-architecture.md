# ADR 001: Self-hosted, single-household architecture

## Status

Accepted

## Context

Platai replaces Feedme, a Flask app that grew into large files with recipe data
split between JSON files on disk and a SQLite index. Its sibling Setrai showed
that a Node.js server with built-in SQLite, a small TypeScript client and strict
feature boundaries is easier to extend with coding agents and simpler to run.

## Decision

- One Docker container, one data directory, one SQLite database.
- Node.js 22+ with built-in `node:http` and `node:sqlite`; no web framework, no
  ORM, no runtime npm dependencies unless a decision record allows one.
- A TypeScript client built by Vite, without a UI framework.
- One household on a trusted network: no accounts. API keys identify other apps.
- Every web app action is a REST endpoint, so the Omarchy plugin and agents use
  the same API as the app.
- AI is optional and provider-neutral (any OpenAI-compatible endpoint).

## Consequences

- Upgrades are "pull a new image"; migrations run at startup.
- Anything that needs multi-user access control is out of scope.
- Features depending on AI must also have a non-AI path.
