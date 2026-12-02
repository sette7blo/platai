# Platai Security Model

What Platai protects, from whom, and the rules code must follow.

---

## 1. Trust model

Platai is a single-household app on a network the operator controls (home LAN,
VPN, or behind an authenticating reverse proxy). There are no user accounts.

Trusted: the server process, the SQLite database, the data directory, `.env`,
and the host.

Not trusted:

- the browser with any secret;
- web pages, feeds and files fetched or uploaded for import;
- AI output;
- any request body, query parameter or file, from any client.

---

## 2. Secrets

- Secrets (`AI_API_KEY`) come only from the environment.
- They are never committed, never returned to any client, never logged, and
  never included in an error message or a backup.
- `.env` and `.env.*` are gitignored; `.env.example` holds placeholders only.
- `/api/capabilities` returns booleans, never configuration values.
- `npm run arch` fails if client code names a server secret.

---

## 3. API keys

- Generated server-side (32 random bytes, `platai_` prefix), shown once at
  creation, stored as a SHA-256 hash with a short visible prefix.
- A request carrying `Authorization: Bearer ...` must carry a valid key, or it
  gets `401`. A request without the header is allowed: the trust boundary is the
  network (section 1).
- Revoking a key takes effect on the next request.
- Last-use time is recorded at most once a minute per key.

---

## 4. Cross-site requests

- State-changing requests from a browser on another site are refused, using the
  `Sec-Fetch-Site` header browsers set and pages cannot forge.
- JSON bodies require a JSON content type, which a cross-site page cannot send
  without a CORS preflight. Platai never grants CORS.
- Non-browser clients (the Omarchy plugin, agents, scripts) do not send
  `Sec-Fetch-Site` and are unaffected.

---

## 5. Request validation

- Every body, query parameter and upload is validated in the feature's routes or
  service before it reaches a repository: types, lengths, ranges, known enum
  values. Invalid input is `400` with a clear message, never `500`.
- JSON bodies are limited in size (`413`), and must be objects.
- Unknown fields in a write request are ignored, never stored.

---

## 6. Remote content (URL and RSS import)

Fetching a URL on the user's behalf must not become a way to probe the server's
network.

- Only `http` and `https` URLs.
- The resolved address must not be loopback, link-local, private or otherwise
  reserved unless the operator allows private addresses in `.env`
  (`IMPORT_ALLOW_PRIVATE_NETWORK=true`). The check is applied to every redirect.
- Timeouts on connect and on the whole request; a response size limit; at most
  5 redirects.
- Only the content types the importer understands are read.
- Fetched HTML is parsed for data, never stored or rendered as HTML.

---

## 7. Uploads and images

- Allowed image types are checked by content, not by name.
- Size limits apply before decoding.
- Stored images get server-generated names under `<data>/media/`; no client
  path ever reaches the filesystem.
- Media URLs are served only from the media directory, with path traversal
  refused.

---

## 8. Rendering

- The client builds DOM with `textContent` and attributes, never with
  `innerHTML` on data. Recipe text, imported content and AI output are plain
  text.
- Links from recipes (`sourceUrl`) open with `rel="noopener noreferrer"` and
  only for `http`/`https`.

---

## 9. AI

- The AI endpoint, key and models come from `.env`; the browser never talks to
  the AI provider.
- Only the data a feature needs is sent (see instruction.md section 14). Notes,
  API keys and settings are never sent.
- AI output is untrusted input: parsed, validated and converted to Platai's own
  types, then reviewed by the user before it changes anything.
- Timeouts and response size limits apply to every call.

---

## 10. Errors and logging

- `500` responses say "Internal server error" and nothing more; details go to
  the server log.
- Logs never contain secrets, API keys, full request bodies or uploaded files.

---

## 11. Backups

- A backup contains the database (including API key hashes) and media. It does
  not contain `.env`.
- Backups are personal data: the download is not cached, and the operator
  should store them privately.
- Restore validates the archive (expected files, a readable SQLite database,
  migrations this version knows) before replacing anything, and takes a safety
  backup first.

---

## 12. Container

- The image runs as a non-root user with a read-only root filesystem; only
  `/data` and a small `/tmp` are writable. All capabilities are dropped.
- The runtime image contains no build tools, no `.env` and no `.git`
  (checked by `npm run test:docker`).
- The public compose file binds to `127.0.0.1` by default; exposing Platai on
  the LAN is an explicit choice of the operator.

---

## 13. Network exposure

Platai has no login. Keep it on a trusted LAN or VPN, or put an authenticating
reverse proxy with HTTPS in front of it. Do not expose it directly to the
internet.
