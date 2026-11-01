# Hosted API image. Build context is produced by scripts/prepare_deploy_context.py.
FROM python:3.11-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Install the read-only sibling libraries first so the API's path requirements
# are already satisfied when it is installed.
COPY deps /deps
RUN pip install /deps/fsrs-core /deps/exam-revision

COPY apps/api /app
RUN pip install ".[postgres]"

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENV AUTH_MODE=bearer \
    APP_ENV=production \
    LOG_JSON=1

EXPOSE 8000
ENTRYPOINT ["/entrypoint.sh"]
