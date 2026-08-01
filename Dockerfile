ARG REMOTEE_VERSION=dev
ARG REMOTEE_COMMIT=unknown
ARG REMOTEE_BUILD_TIME=unknown
ARG REMOTEE_DIRTY=true

FROM node:24-bookworm-slim AS ui-build

WORKDIR /src/ui
COPY ui/package.json ui/package-lock.json ./
RUN npm ci
COPY ui/index.html ui/tsconfig.json ui/tsconfig.app.json ui/tsconfig.node.json ui/vite.config.ts ./
COPY ui/src ./src
COPY ui/legacy ./legacy
RUN npm run build

FROM golang:1.26-bookworm AS build

ARG REMOTEE_VERSION
ARG REMOTEE_COMMIT
ARG REMOTEE_BUILD_TIME
ARG REMOTEE_DIRTY
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY db ./db
COPY internal ./internal
RUN LDFLAGS="-s -w \
      -X github.com/qunv/remotee/internal/platform/buildinfo.Version=${REMOTEE_VERSION} \
      -X github.com/qunv/remotee/internal/platform/buildinfo.Commit=${REMOTEE_COMMIT} \
      -X github.com/qunv/remotee/internal/platform/buildinfo.BuildTime=${REMOTEE_BUILD_TIME} \
      -X github.com/qunv/remotee/internal/platform/buildinfo.Dirty=${REMOTEE_DIRTY}" \
    && CGO_ENABLED=0 go build -trimpath -ldflags="$LDFLAGS" -o /out/remotee ./cmd/server \
    && CGO_ENABLED=0 go build -trimpath -ldflags="$LDFLAGS" -o /out/remotee-migrate ./cmd/migrate \
    && CGO_ENABLED=0 go build -trimpath -ldflags="$LDFLAGS" -o /out/remotee-docker-proxy ./cmd/docker-proxy \
    && CGO_ENABLED=0 go build -trimpath -ldflags="$LDFLAGS" -o /out/remotee-office-preview ./cmd/office-preview \
    && CGO_ENABLED=0 go build -trimpath -ldflags="$LDFLAGS" -o /out/remotee-agent ./cmd/agent

FROM docker:29.2.1-cli AS dockercli

FROM debian:bookworm-slim AS docker-proxy

ARG REMOTEE_VERSION
ARG REMOTEE_COMMIT
ARG REMOTEE_BUILD_TIME
RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /out/remotee-docker-proxy ./remotee-docker-proxy
EXPOSE 2375
LABEL org.opencontainers.image.title="Remotee Docker API Proxy" \
      org.opencontainers.image.version="${REMOTEE_VERSION}" \
      org.opencontainers.image.revision="${REMOTEE_COMMIT}" \
      org.opencontainers.image.created="${REMOTEE_BUILD_TIME}"
CMD ["./remotee-docker-proxy"]

FROM debian:bookworm-slim AS agent

ARG REMOTEE_VERSION
ARG REMOTEE_COMMIT
ARG REMOTEE_BUILD_TIME
RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /out/remotee-agent ./remotee-agent
COPY --from=dockercli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=dockercli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
RUN mkdir -p /opt/remotee-agent/stacks
EXPOSE 8090
LABEL org.opencontainers.image.title="Remotee Agent" \
      org.opencontainers.image.version="${REMOTEE_VERSION}" \
      org.opencontainers.image.revision="${REMOTEE_COMMIT}" \
      org.opencontainers.image.created="${REMOTEE_BUILD_TIME}"
CMD ["./remotee-agent"]

FROM debian:bookworm-slim AS office-preview

ARG REMOTEE_VERSION
ARG REMOTEE_COMMIT
ARG REMOTEE_BUILD_TIME
RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
        ca-certificates curl libreoffice-nogui fonts-dejavu-core fonts-liberation2 \
    && groupadd --gid 10001 office \
    && useradd --uid 10001 --gid office --create-home --home-dir /home/office --shell /usr/sbin/nologin office \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /out/remotee-office-preview ./remotee-office-preview
USER 10001:10001
EXPOSE 8081
LABEL org.opencontainers.image.title="Remotee Office Preview Worker" \
      org.opencontainers.image.version="${REMOTEE_VERSION}" \
      org.opencontainers.image.revision="${REMOTEE_COMMIT}" \
      org.opencontainers.image.created="${REMOTEE_BUILD_TIME}"
CMD ["./remotee-office-preview"]

FROM debian:bookworm-slim AS app

ARG REMOTEE_VERSION
ARG REMOTEE_COMMIT
ARG REMOTEE_BUILD_TIME
RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates curl tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /out/remotee ./remotee
COPY --from=build /out/remotee-migrate ./remotee-migrate
COPY --from=dockercli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=dockercli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
COPY --from=ui-build /src/ui/dist ./ui
COPY config ./config
RUN mkdir -p /app/profile-media

ENV REMOTEE_CONFIG_FILE=/app/config/remotee.json \
    REMOTEE_UI_ROOT=/app/ui \
    REMOTEE_PROFILE_MEDIA_ROOT=/app/profile-media

EXPOSE 80
LABEL org.opencontainers.image.title="Remotee" \
      org.opencontainers.image.version="${REMOTEE_VERSION}" \
      org.opencontainers.image.revision="${REMOTEE_COMMIT}" \
      org.opencontainers.image.created="${REMOTEE_BUILD_TIME}"
CMD ["./remotee"]
