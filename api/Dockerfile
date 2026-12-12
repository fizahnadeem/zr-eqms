# syntax=docker/dockerfile:1
# Targets: "runtime" for the VM, "dev" adds lint, type check and test tools.
FROM python:3.12-slim AS base
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv PATH="/opt/venv/bin:$PATH"
WORKDIR /srv/api

FROM base AS deps
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project

FROM deps AS dev
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-install-project
COPY . .
CMD ["sh", "-c", "ruff check . && ruff format --check . && mypy app && pytest -q"]

FROM base AS runtime
COPY --from=deps /opt/venv /opt/venv
COPY alembic.ini ./
COPY app ./app
COPY migrations ./migrations
# Security fixes for the base image's packages are applied at every build (trivy scan, security review); the
# package manager for Python (uv) is not needed at run time.
# /data/files: uploaded evidence (named volume); /data/outbox: development email outbox.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/* /usr/local/bin/uv \
 && useradd --system --uid 10001 eqms && mkdir -p /data/outbox /data/files && chown eqms /data/outbox /data/files && chmod 750 /data/files
USER eqms
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-server-header"]
