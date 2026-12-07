FROM node:22-alpine AS frontend-build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

FROM caddy:2.9.1-alpine
COPY --from=frontend-build /app/dist /srv/www
COPY deploy/caddy/Caddyfile /etc/caddy/Caddyfile
