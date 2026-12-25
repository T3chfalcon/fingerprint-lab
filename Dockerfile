# Full stack: builds the React UI, then serves it and the API from one
# FastAPI process on :8000 (UDP :5353 for the optional DNS probe).

FROM node:22-alpine AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    LAB_STATIC_DIR=/app/static \
    FORWARDED_ALLOW_IPS=127.0.0.1
WORKDIR /app
COPY backend/requirements.txt backend/requirements.lock ./
# Exact, audited versions (requirements.lock); requirements.txt states the supported ranges.
RUN pip install -r requirements.lock
COPY backend/app ./app
COPY --from=ui /ui/dist ./static

RUN useradd --system --uid 10001 lab
USER lab

EXPOSE 8000 5353/udp
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health').status==200 else 1)"
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --no-access-log --no-server-header --proxy-headers --forwarded-allow-ips=\"$FORWARDED_ALLOW_IPS\""]
