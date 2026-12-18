# syntax=docker/dockerfile:1
# Multi-stage: build SPA (pnpm monorepo) -> nginx static serve
FROM node:22-alpine AS build
WORKDIR /repo

# deps layer (cache-friendly)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate \
 && pnpm install --frozen-lockfile

# full build
COPY . .
RUN pnpm build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
# Defaults for the template; deploy/deployment.yaml overrides them for k3s DNS.
ENV KUBE_DNS_IP=127.0.0.11 \
    BACKEND_UPSTREAM=furniture-backend:3000
RUN envsubst '${KUBE_DNS_IP} ${BACKEND_UPSTREAM}' \
      < /etc/nginx/templates/default.conf.template \
      > /etc/nginx/conf.d/default.conf \
    && nginx -t
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1