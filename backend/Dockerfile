# API-only image. For the full stack (API + built UI on one port) use the
# Dockerfile at the repository root.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    FORWARDED_ALLOW_IPS=127.0.0.1

WORKDIR /app
COPY requirements.txt requirements.lock ./
RUN pip install -r requirements.lock

COPY app ./app

RUN useradd --system --uid 10001 lab
USER lab

EXPOSE 8000 5353/udp
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health').status==200 else 1)"

# --proxy-headers makes request.url.scheme honour X-Forwarded-Proto from a
# trusted proxy, which is how the HSTS read endpoint learns the real scheme.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --no-access-log --no-server-header --proxy-headers --forwarded-allow-ips=\"$FORWARDED_ALLOW_IPS\""]
