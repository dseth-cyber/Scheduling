# nginx/Dockerfile — reverse proxy + TLS termination (P2.3).
#
# The self-signed cert baked in here is for LOCAL/DEV ONLY — browsers will
# warn, and curl needs -k. A real deployment behind the company's shared web
# gateway (VM1) uses a real certificate instead; only this openssl step goes
# away, nginx.conf's proxy_pass target stays the same.
FROM nginx:alpine

RUN mkdir -p /etc/nginx/certs && \
    apk add --no-cache openssl && \
    openssl req -x509 -nodes -days 825 -newkey rsa:2048 \
      -keyout /etc/nginx/certs/dev.key \
      -out    /etc/nginx/certs/dev.crt \
      -subj "/CN=flexpack-scheduler.local" \
      -addext "subjectAltName=DNS:localhost,DNS:flexpack-scheduler.local,IP:127.0.0.1"

COPY nginx.conf /etc/nginx/nginx.conf

EXPOSE 80 443
