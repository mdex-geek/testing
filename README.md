# Student API

A Bun and Hono REST API for student records, backed by SQLite. Records persist across restarts. Production mode requires a bearer API key.

## Run locally

```bash
bun install
$env:API_KEY="a-local-development-secret-at-least-32-characters"
bun run start
```

The API listens on `http://localhost:3000`. SQLite defaults to `./data/students.sqlite`; configure `DATABASE_PATH` and `PORT` with environment variables.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Check server and database health (public) |
| `GET` | `/api/students?limit=50&offset=0` | List students with pagination |
| `GET` | `/api/students/:id` | Get a student |
| `POST` | `/api/students` | Create a student |
| `PUT` | `/api/students/:id` | Replace a student's fields |
| `DELETE` | `/api/students/:id` | Delete a student |

Send `Authorization: Bearer <API_KEY>` for `/api/*` requests when `API_KEY` is configured. In production, `API_KEY` must contain at least 32 characters. Keep it secret and use HTTPS at the deployment edge.

Create or update request body:

```json
{
  "name": "Sam Lee",
  "email": "sam@example.com",
  "course": "Biology"
}
```

Names and courses must be 1–120 characters; email must be valid and unique. API request bodies are limited to 16 KB. List results default to 50 and can be paged with `limit` (max 100) and `offset`.

## Container

Build with `docker build -t student-api .`, then run with a persistent volume mounted at `/app/data` and provide `API_KEY` through your deployment's secret manager. Do not commit real secrets or the SQLite database.

## Operational note

SQLite is suitable for a single API instance with persistent local storage. For multiple replicas or managed production deployments, use a shared database such as PostgreSQL and add deployment-specific backups, metrics, and rate limiting at the gateway.
