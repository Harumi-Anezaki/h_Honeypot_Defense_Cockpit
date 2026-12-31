# The collector image: Python's standard library and this package, nothing else.
# Build from the repository root:  docker build -t honeypot-collector collector
# How it must be run (read-only, no capabilities, no outbound traffic) is described in SECURITY.md.
FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HONEYPOT_HOST=0.0.0.0 \
    HONEYPOT_PORT=8080 \
    HONEYPOT_LOG_DIR=/logs

# A fixed number, so that the log folder on the host can be handed to exactly this user.
RUN groupadd --gid 10001 honeypot \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin honeypot \
    && install -d -o 10001 -g 10001 -m 0750 /logs

WORKDIR /app
COPY honeypot ./honeypot

USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["python", "-m", "honeypot"]
