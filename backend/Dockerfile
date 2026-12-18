# syntax=docker/dockerfile:1
# Multi-stage: build Rust API -> minimal runtime image
FROM rust:1-bookworm AS build
WORKDIR /src

# Build dependencies first so source changes don't recompile the whole tree.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs \
    && cargo build --release --locked \
    && rm -rf src

COPY migrations ./migrations
COPY src ./src
# COPY preserves old mtimes; touch so cargo does not reuse the dummy build above.
RUN find src migrations -type f -exec touch {} + \
    && cargo build --release --locked

FROM debian:bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --no-create-home app

COPY --from=build /src/target/release/furniture-backend /usr/local/bin/furniture-backend
USER app
ENV BIND_ADDR=0.0.0.0:3000
EXPOSE 3000
ENTRYPOINT ["furniture-backend"]
