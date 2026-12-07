# Platai Configuration

All deployment configuration comes from environment variables, usually a `.env`
file next to the compose file (or in the checkout for development). Changes take
effect on restart. `.env.example` lists every variable with a safe default.

Profile settings (time zone, units, meal slots) are not configuration: they live
in the database and are changed in the app or through `/api/profile`.

---

## Server

| Variable | Default | Meaning |
|---|---|---|
| `PLATAI_HOST` | `0.0.0.0` | Address to listen on |
| `PLATAI_PORT` | `3192` | Port to listen on |
| `PLATAI_VERSION` | `dev` | Set in the Docker image from the release tag; shown in Settings. Not set by hand |
| `PLATAI_DATA_DIR` | `./data` (`/data` in the image) | Database, media and backups |
| `PLATAI_DB_PATH` | `<data dir>/platai.db` | Explicit database path, rarely needed |

## Install (deploy/compose.yaml only)

| Variable | Default | Meaning |
|---|---|---|
| `PLATAI_IMAGE` | `dockersette/platai:latest` | Image to run; pin a version such as `dockersette/platai:0.1` |
| `PLATAI_BIND_ADDRESS` | `127.0.0.1` | Host address to publish on. Use `0.0.0.0` for the LAN |
| `PLATAI_HTTP_PORT` | `3192` | Host port |

## AI (optional)

AI is off unless `AI_ENABLED=true` and a base URL and text model are set. Any
OpenAI-compatible endpoint works: a hosted provider, a gateway, or a local
server such as Ollama (`http://<host>:11434/v1`). Choose models by capability;
Platai does not recommend specific models.

| Variable | Default | Meaning |
|---|---|---|
| `AI_ENABLED` | `false` | Master switch |
| `AI_BASE_URL` | empty | OpenAI-compatible base URL, ending in `/v1` |
| `AI_API_KEY` | empty | Secret. Leave empty for local servers that need none |
| `AI_TEXT_MODEL` | empty | A model that supports chat/text generation |
| `AI_VISION_MODEL` | empty | A model that accepts image input; enables photo import |
| `AI_IMAGE_MODEL` | empty | A model for `/images/generations`; enables Chef's pictures of dishes |
| `AI_REASONING_EFFORT` | empty | `low`, `medium` or `high`: how long a reasoning text model thinks before answering. Lower is faster with less depth. Sent only with the text model; empty uses the provider's default. A model that does not accept it answers with an error |
| `AI_TIMEOUT_SECONDS` | `300` | How long one call to the provider may take before it fails with "The AI service did not answer in time" |

`GET /api/capabilities` shows the result: `ai` (text features available),
`aiVision` (photo import available) and `aiImage` (pictures available).

For example, a hosted provider with an API key:

```bash
AI_ENABLED=true
AI_BASE_URL=https://api.x.ai/v1
AI_API_KEY=<your key>
AI_TEXT_MODEL=<a text model from the provider's list>
AI_VISION_MODEL=<a model that accepts images>
AI_IMAGE_MODEL=<an image generation model>
```

Text and photo import send only the pasted text or the photo. Chef sends the
request or conversation and, while "Use my kitchen" is on, a summary of the
pantry, recipe names and this week's plan. A picture request sends the
recipe's name, description and ingredients. Each picture is billed by the
provider, so Platai makes one only when asked.

## Imports

| Variable | Default | Meaning |
|---|---|---|
| `IMPORT_ALLOW_PRIVATE_NETWORK` | `false` | Allow URL import from private network addresses (a recipe site on your LAN). |
