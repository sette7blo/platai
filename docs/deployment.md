# Platai Deployment

## Install from the published image

Use [`deploy/compose.yaml`](../deploy/compose.yaml) in an empty directory with a
`.env` (see the README). The container:

- listens on 3192 inside and publishes on `PLATAI_BIND_ADDRESS:PLATAI_HTTP_PORT`
  (default `127.0.0.1:3192`);
- keeps all data in the `platai_data` volume at `/data`;
- runs as a non-root user with a read-only filesystem and a health check on
  `/api/capabilities`.

Upgrade: `docker compose pull && docker compose up -d --wait`. Migrations run at
startup. An older image refuses a database written by a newer one, so roll back
by restoring a backup, not by pulling an older image.

## Develop with Docker

The repository's `compose.yaml` builds from the checkout and mounts `./data`.
Create that folder yourself before the first start. If Docker creates it, the
folder belongs to root, the container (which runs as uid 1000) cannot write
to it, and Platai stops with "cannot write to its data directory":

```bash
mkdir -p data
docker compose up -d --build
```

To fix a folder Docker already created: `sudo chown -R 1000:1000 data`. The
same applies to any bind mount used instead of the `platai_data` volume.

## Build the container from source

```bash
docker build -t platai:local .
npm run test:docker -- platai:local
```

The smoke test starts the public compose file against the image in an isolated
project, checks health, the built app, the non-root read-only runtime, and that
data survives container replacement, then removes everything it created.
