FROM ghcr.io/jdx/mise:debian AS builder

WORKDIR /app

COPY mise.toml ./
RUN mise trust && mise install

COPY package.json bun.lock ./
RUN mise exec -- bun install --frozen-lockfile --network-concurrency=4

COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
RUN mise exec -- bun run build

FROM docker.io/library/nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

