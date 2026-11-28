# Hosted deployment

The API runs unchanged against PostgreSQL. SQLite remains the desktop default.

## Prerequisites

- Docker with Compose.
- The read-only siblings at `../Kuremo/fsrs-full` and `../fsrs-exam-optimizer`
  (or pass `--fsrs-full` / `--fsrs-exam-optimizer` to the staging script).
  `fsrs-full` is compiled in a Rust builder stage of the image.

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

### Upload size

The API accepts media uploads up to 250 MB per video, 80 MB per audio file, and 10 MB per
image, and reads an upload into memory while it is validated and stored. Specialized
`.fszc` imports accept one container or set part up to **4,000,000,000 bytes**. If a reverse
proxy or ingress sits in front of the container, raise its request-body limit above the
largest upload (for example nginx `client_max_body_size 4200m;` for 4 GB `.fszc` parts, or
lower the splitter's `--part-size` to fit a smaller proxy cap), allow a long read timeout
for a large part, and budget temp disk plus roughly twice the file size in RAM per
concurrent upload. The workbench keeps at most two media uploads in flight; set imports
upload one part at a time.

### Hosted accounts

`REGISTRATION_ENABLED=1` allows self-service signup through the workbench
(`POST /v1/auth/register`). There is **no email verification and no email-based password
reset**. Sessions use expiring opaque bearer tokens (30 days by default); the browser stores
the token in localStorage, so the deployment must serve the workbench over HTTPS with a
strict CSP. Sign out revokes the current token.

Disable registration after onboarding if the host is publicly reachable:

```powershell
# deploy/.env
REGISTRATION_ENABLED=0
docker compose up -d api
```

Reset a password and revoke all of that user's tokens (there is no email flow):

```powershell
echo "new-long-password" | docker compose exec -T api python /app/scripts/reset_password.py `
  --email learner@example.com --password-stdin
```

Create an account without the UI (works even when registration is disabled):

```powershell
echo "long-password" | docker compose exec -T api python /app/scripts/create_user.py `
  --display-name "Learner" --email learner@example.com --password-stdin --no-token
```

Management tokens remain available for automation and are stored as SHA-256 hashes; the raw
token is printed once. Management tokens do not expire unless `--expires-in-days` is passed.

```powershell
docker compose exec api python /app/scripts/create_user.py --display-name "Learner"
docker compose exec api python /app/scripts/create_api_token.py --user-id <uuid> --expires-in-days 30
```

Call the API with `Authorization: Bearer <token>`. `AUTH_MODE=local` is only for
single-user/local deployments and must not be used on a shared host.

### Workbench hosting

This slice ships the identity API and the browser login UI, not a hosted frontend server.
Build the workbench with `VITE_API_BASE_URL` pointing at the API (or serve it behind the same
origin/reverse proxy) and add its origin to `CORS_ORIGINS`. A committed nginx/compose web
service is deferred.

## Configuration

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | `postgresql+psycopg://user:pass@host/db`; SQLite URLs still work. |
| `AUTH_MODE` | `bearer` (hosted) or `local` (desktop single profile). |
| `CORS_ORIGINS` | Comma-separated browser origins; empty means no CORS middleware. |
| `LOG_JSON` | `1` for structured JSON logs. |
| `RUN_MIGRATIONS` | `1` to run Alembic in the entrypoint. |
| `LIBRARY_PATH` | SQLite library path when no `DATABASE_URL` is set. |
| `MEDIA_DATABASE_URL` | Optional media store URL. SQLite derives `<library-stem>.media.sqlite`; PostgreSQL uses `DATABASE_URL` when unset. |
| `FSRS_EMBEDDING_MODEL_DIR` | Directory containing `model.onnx` and `tokenizer.json`; default `<library-dir>/models/paraphrase-multilingual-MiniLM-L12-v2`. Without it, semantic retrieval reports unavailable. |
| `FSRS_EMBEDDING_PROVIDER` | `auto` (default; measure CPU vs GPU once per hardware fingerprint and route queries/indexing to the faster), `cpu` (force CPU for both), or `gpu` (force GPU for both, CPU fallback). Windows packages the Windows ML runtime; Linux uses the CPU runtime and skips calibration. |
| `FSRS_EMBEDDING_CALIBRATE` | `1` (default; measure when the cache is missing/stale), `0` (use the cache or defaults without measuring), or `force` (re-measure now). |
| `REGISTRATION_ENABLED` | `1` to allow self-service signup; code default is `0`. |
| `AUTH_TOKEN_TTL_HOURS` | Login token lifetime (default 720). |
| `STORAGE_KEY_SECRET` | 32+ random bytes used to derive each account’s browser-storage key. Without it, sign-out cannot seal local account data; bearer-mode startup logs a warning and `/v1/auth/storage-key` returns 503. |
| `PASSWORD_MIN_LENGTH` | Minimum password length (default 12, minimum 8). |
| `LOGIN_MAX_ATTEMPTS` / `LOGIN_WINDOW_MINUTES` | Login rate limit per IP and per IP+email (default 10 / 15). |
| `REGISTER_MAX_ATTEMPTS` / `REGISTER_WINDOW_MINUTES` | Registration rate limit (default 5 / 60). |

The rate limiter is in-process. Run one uvicorn worker (the default entrypoint) or add a
shared limiter before scaling to multiple workers or replicas. Behind a trusted reverse
proxy, the entrypoint's `--proxy-headers` supplies the client address.

## PostgreSQL notes

- Schema and migrations are portable (UUID, JSON, UTC timestamps, partial unique index).
- Daily-slot claims take a row lock on the user's settings row before counting, so
  concurrent submissions cannot exceed limits.
- Review history, sessions, priorities, groups, and weights are user-scoped.
- Verify portability with a dedicated database:

```powershell
$env:TEST_POSTGRES_URL = "postgresql+psycopg://user:pass@127.0.0.1:5432/fsrs_cards_test"
cd apps/api
uv sync --extra postgres
uv run pytest tests/integration/postgres
```

The PostgreSQL suite runs the `fsrs_core` store contract, concurrent claims, schema
version checks, bearer auth, and hosted identity (registration/login/logout/expiry). It
drops and recreates the schema in the test database.

## Backups and secrets

- PostgreSQL: use `pg_dump`/`pg_restore`; keep credentials out of source control. This
  deployment does not include hosted backup automation; schedule and rotate dumps according
  to your retention policy. The media store uses the same database by default, so one dump
  covers images; if `MEDIA_DATABASE_URL` points at a separate database, dump both.
- SQLite (desktop only): use Settings → Data & backups for online snapshots and restore.
  The maintenance endpoints report `supported: false` on PostgreSQL and reject backup
  creation with 409 `backup_unsupported`. Snapshots pair `library.sqlite` with
  `library.media.sqlite`. Manual copies of a live library require a WAL checkpoint or
  copying both databases and their `-wal`/`-shm` sidecars together.
- Treat raw bearer tokens and passwords as secrets. Only token hashes and Argon2id password
  hashes are stored. Revoke a token by marking `revoked_at`; reset a password with
  `reset_password.py`, which also revokes all tokens.
- The hosted image sets `AUTH_MODE=bearer`; do not override it to `local` on a shared host.
- Migration `0008_identity` is additive on upgrade. Downgrading it destroys account
  credentials and token expiries.
