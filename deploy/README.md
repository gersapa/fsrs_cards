# Hosted deployment

The API runs unchanged against PostgreSQL. SQLite remains the desktop default.

## Prerequisites

- Docker with Compose.
- The two read-only sibling packages at `../Kuremo/fsrs-core` and
  `../Kuremo/exam_revision` (or pass `--fsrs-core` / `--exam-revision` to the staging
  script).

## Run

From the repository root:

```powershell
python scripts/prepare_deploy_context.py
cd deploy
Copy-Item .env.example .env
# edit POSTGRES_PASSWORD and CORS_ORIGINS
docker compose up --build -d
```

The API container runs `alembic upgrade head` before starting (set `RUN_MIGRATIONS=0`
when running several replicas and migrate once separately), then serves
`0.0.0.0:8000`. `GET /health` is the readiness probe.

### Create a user and token

Tokens are stored as SHA-256 hashes; the raw token is printed once.

```powershell
docker compose exec api python /app/scripts/create_user.py --display-name "Learner"
docker compose exec api python /app/scripts/create_api_token.py --user-id <uuid>
```

Call the API with `Authorization: Bearer <token>`. `AUTH_MODE=local` is only for
single-user/local deployments and must not be used on a shared host.

## Configuration

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | `postgresql+psycopg://user:pass@host/db`; SQLite URLs still work. |
| `AUTH_MODE` | `bearer` (hosted) or `local` (desktop single profile). |
| `CORS_ORIGINS` | Comma-separated browser origins; empty means no CORS middleware. |
| `LOG_JSON` | `1` for structured JSON logs. |
| `RUN_MIGRATIONS` | `1` to run Alembic in the entrypoint. |
| `LIBRARY_PATH` | SQLite library path when no `DATABASE_URL` is set. |

## PostgreSQL notes

- Schema and migrations are portable (UUID, JSON, UTC timestamps, partial unique index).
- Daily-slot claims take a row lock on the user's settings row before counting, so
  concurrent submissions cannot exceed limits.
- Review history, sessions, priorities, groups, weights, and plans are user-scoped.
- Verify portability with a dedicated database:

```powershell
$env:TEST_POSTGRES_URL = "postgresql+psycopg://user:pass@127.0.0.1:5432/fsrs_cards_test"
cd apps/api
uv sync --extra postgres
uv run pytest tests/integration/postgres
```

The PostgreSQL suite runs the fsrs-core store contract, concurrent claims, schema
version checks, and bearer auth. It drops and recreates the schema in the test database.

## Backups and secrets

- PostgreSQL: use `pg_dump`/`pg_restore`; keep credentials out of source control.
- SQLite: checkpoint WAL or copy `library.sqlite`, `-wal`, and `-shm` together.
- Treat raw bearer tokens as secrets. Revoke a token by marking `revoked_at`; issue a
  replacement with the token script. Never store plaintext tokens.
- The hosted image sets `AUTH_MODE=bearer`; do not override it to `local` on a shared host.
