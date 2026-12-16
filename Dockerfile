FROM python:3.11.11-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PROMETHEUS_MULTIPROC_DIR=/tmp/prometheus_multiproc \
    FLASK_ENV=production

WORKDIR /app

RUN groupadd --gid 1001 stockflow \
    && useradd --uid 1001 --gid stockflow --shell /bin/sh --create-home stockflow \
    && mkdir -p /tmp/prometheus_multiproc \
    && chown -R stockflow:stockflow /app /tmp/prometheus_multiproc

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY --chown=stockflow:stockflow app ./app
COPY --chown=stockflow:stockflow scripts ./scripts
COPY --chown=stockflow:stockflow run.py gunicorn.conf.py ./

RUN chmod +x /app/scripts/entrypoint.sh /app/scripts/smoke_test.sh

USER stockflow

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
    CMD python -c "import urllib.request, sys; r = urllib.request.urlopen('http://127.0.0.1:5000/health', timeout=4); sys.exit(0 if r.status == 200 else 1)"

ENTRYPOINT ["/app/scripts/entrypoint.sh"]
