# Platai

Recipes, meal planning, pantry and grocery lists on your own server. Data stays
in your SQLite database; AI is optional.

> Platai is in early development. The first usable release is `v0.1.0`; see the
> [roadmap](ROADMAP.md).

**Three tracks (do not mix them):**

| Track | What you do |
|-------|-------------|
| **Install / self-host** | Empty folder + the two files below -> published Docker image |
| **Develop** | Git clone -> `npm start` (no Docker required) |
| **Ship** | Version tag -> CI publishes `dockersette/platai` |

---

## Install (Docker Compose)

Create an empty directory with two files. No Node.js and no git checkout.

**compose.yaml**: copy [`deploy/compose.yaml`](deploy/compose.yaml).

**.env**

```bash
# Pin a release instead of latest for controlled upgrades, e.g.
# PLATAI_IMAGE=dockersette/platai:0.1
PLATAI_IMAGE=dockersette/platai:latest
PLATAI_BIND_ADDRESS=127.0.0.1
PLATAI_HTTP_PORT=3192

AI_ENABLED=false
```

Then:

```bash
chmod 600 .env
docker compose pull
docker compose up -d --wait
```

Open `http://localhost:3192`. Data lives in the `platai_data` volume and survives
upgrades (`docker compose pull && docker compose up -d --wait`).

Platai has no login: keep it on a trusted LAN or VPN, or behind an
authenticating reverse proxy. See [security](docs/security.md) and
[configuration](docs/configuration.md), including optional AI.

---

## Develop from source

```bash
git clone https://github.com/sette7blo/platai.git
cd platai
cp .env.example .env
npm ci
npm run check
npm start
```

`npm run dev` starts the Vite dev server with the API proxied to `npm start`.

Before working on the code, read [AGENTS.md](AGENTS.md). The product spec is
[docs/instruction.md](docs/instruction.md); ownership is in
[docs/modules.md](docs/modules.md); boundaries in
[docs/architecture.md](docs/architecture.md).

---

## Roadmap

Direction and order: [ROADMAP.md](ROADMAP.md). Work items:
[GitHub issues](https://github.com/sette7blo/platai/issues).

---

## Publish

CI (`.github/workflows/docker.yml`) runs `npm run check`, smoke-tests the image,
and pushes multi-arch images to `dockersette/platai`: `latest` from `main`,
semver tags from `vX.Y.Z` tags, which also create a GitHub Release from
`CHANGELOG.md`.

## License

MIT
