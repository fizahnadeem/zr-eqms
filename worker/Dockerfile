# syntax=docker/dockerfile:1
# Targets: "runtime" for the VM, "dev" adds lint, type check and test tools.
FROM python:3.12-slim AS base
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv PATH="/opt/venv/bin:$PATH" \
    # One thread per tesseract process: the worker bounds OCR concurrency itself (OCR_CONCURRENCY).
    OMP_THREAD_LIMIT=1
# OCR for scans (EVD-1, architecture 2.3): Tesseract with Arabic and English models.
# Security fixes for the base image's packages are applied at every build (trivy scan, security review).
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-ara tesseract-ocr-eng \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /srv/worker

FROM base AS deps
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project

FROM deps AS dev
# Fonts and bidi support only for generating synthetic sample files (tests/make_samples.py).
RUN apt-get update \
 && apt-get install -y --no-install-recommends fonts-hosny-amiri fonts-dejavu-core libfribidi0 \
 && rm -rf /var/lib/apt/lists/*
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-install-project
COPY . .
CMD ["sh", "-c", "ruff check . && ruff format --check . && mypy worker && pytest -q"]

FROM base AS runtime
COPY --from=deps /opt/venv /opt/venv
COPY worker ./worker
# Uploaded files are mounted read-only at /data/files (deploy/vm/docker-compose.yml).
RUN rm -f /usr/local/bin/uv && useradd --system --uid 10001 eqms
USER eqms
CMD ["python", "-m", "worker.main"]
