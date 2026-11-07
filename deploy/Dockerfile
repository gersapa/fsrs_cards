# Build the Rust extension wheel for fsrs-full. The runtime image has no Rust
# toolchain, so the native scheduler/optimizer is compiled in a builder stage.
FROM rust:1.97-slim-bookworm AS fsrs-builder

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-pip python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && pip3 install --no-cache-dir --break-system-packages "maturin>=1.7,<2"

COPY deps/fsrs-full /build/fsrs-full
WORKDIR /build/fsrs-full
RUN maturin build --release --out /wheels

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
COPY --from=fsrs-builder /wheels /wheels
RUN pip install /wheels/*.whl /deps/exam-revision

COPY apps/api /app
RUN pip install ".[postgres]"

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENV AUTH_MODE=bearer \
    APP_ENV=production \
    LOG_JSON=1

EXPOSE 8000
ENTRYPOINT ["/entrypoint.sh"]
