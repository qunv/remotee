# Remotee

`remotee` là ứng dụng quản trị máy chủ viết bằng Go. Toàn bộ route động và static UI hiện chạy Go-only; rollback C++ là artifact bên ngoài project và không còn là dependency source của `remotee`.

## Trạng thái

Native Go hiện gồm:

- auth, DB-backed session và API token;
- users, profiles và profile media;
- sites, audit, settings và security center;
- system metrics hiện tại/lịch sử;
- toàn bộ Docker container/image CRUD và actions;
- friendship, presence, conversations, messages, multipart uploads và attachment Range/download;
- volume discovery, indexed file list/search/info, media/download Range, text editing, mutations và video progress;
- Private Drive metadata, search, trash, versions và activity state;
- public/private file sharing, password unlock, reverse upload, QR và download limits;
- File Requests với password, sender metadata, extension/size quotas và submission history;
- managed ZIP archive jobs, cancellation, TTL cleanup và drag-download;
- Office Preview qua isolated LibreOffice worker, cache revision và resource limits;
- Docker stacks và Compose lifecycle qua Docker API proxy kiểm tra endpoint lẫn mutation body;
- build/release metadata, authenticated Prometheus metrics và admin operations snapshot;
- static UI, health và readiness.

Runtime Compose không còn container C++ hoặc fallback proxy. Rollback drill chỉ nhận một image C++ đã build sẵn qua `LEGACY_IMAGE`; project không cần source C++.

## Kiến trúc

```text
cmd/server
  -> internal/app
    -> domain handlers/services
      -> consumer-owned repository ports
        -> PostgreSQL/filesystem/Docker adapters
```

Project là modular monolith. Không dùng global database, service locator hoặc package `utils/models` dùng chung.

Tài liệu:

- [Standalone project contract](docs/STANDALONE.md)
- [Naming conventions](docs/NAMING.md)
- [Kiến trúc đích](docs/ARCHITECTURE.md)
- [Kế hoạch migration](docs/MIGRATION_PLAN.md)
- [Cutover, validation và rollback](docs/CUTOVER.md)
- [Production deployment](docs/PRODUCTION_DEPLOYMENT.md)
- [Release validation evidence](docs/RELEASE_VALIDATION.md)

## Chạy độc lập

```bash
cp .env.example .env
# Fill the blank secrets in .env with independent random values.
# Example generator: openssl rand -hex 32
make local-up
make smoke
```

`REMOTEE_BOOTSTRAP_ADMIN_PASSWORD` is used only when the database has no active administrator. Supply it for the first startup of a fresh database, then remove it from `.env` or the production runtime environment after the administrator has been created. Existing installations with an active admin do not require it.

Database schema được quản lý bởi một file duy nhất: `db/migrations/001_init.sql`. File này được PostgreSQL bootstrap và Go migrator dùng chung, có thể chạy lại an toàn, đồng thời loại bỏ toàn bộ bảng `firmware_*`.

Để chứng minh project không đọc bất kỳ file nào từ thư mục cha:

```bash
make standalone-check
STANDALONE_DOCKER_BUILD=true STANDALONE_RUNTIME=true make standalone-check
```

Chi tiết contract nằm trong [docs/STANDALONE.md](docs/STANDALONE.md).

## Development gates

```bash
gofmt -w .
go test ./...
go test -race ./...
go vet ./...
CGO_ENABLED=0 go build ./cmd/server
```

Từ project root:

```bash
docker compose -f docker-compose.local.yml config
docker compose -f docker-compose.local.yml up -d --build
APP_BASE_URL=http://127.0.0.1:8080 test/smoke/cutover.sh
APP_BASE_URL=http://127.0.0.1:8080 test/smoke/sharing.sh
APP_BASE_URL=http://127.0.0.1:8080 test/smoke/file_requests.sh
APP_BASE_URL=http://127.0.0.1:8080 test/smoke/archive.sh
APP_BASE_URL=http://127.0.0.1:8080 test/smoke/office_preview.sh
make migration-smoke
make rate-limit-smoke
make http-limit-smoke
make restart-smoke
make backup-restore-smoke
RELEASE_MANIFEST=releases/<remotee-release>/release.json make deployment-rehearsal
```

Docker daemon và Docker socket phải hoạt động để build/run topology Go-only, nhưng chỉ container `docker-proxy` được mount socket; app kết nối qua internal TCP network. Proxy không publish cổng ra host, allowlist endpoint và từ chối privileged mode, host namespaces, devices, added capabilities, Docker socket, `VolumesFrom`, custom runtime và bind mount ngoài stack root. Compose được ép dùng Docker Engine `/build` thay vì Docker-container BuildKit driver để không phải mở `exec`, archive, `/session` hoặc `/grpc`.

LibreOffice chỉ tồn tại trong image `office-preview`; worker chạy non-root/read-only, không có host mount và chỉ nối với app qua một internal network riêng bằng `REMOTEE_OFFICE_PREVIEW_TOKEN`. Production bật Secure cookies, yêu cầu database/security/metrics/Office-preview secrets mạnh, không seed tài khoản quản trị bằng credential cố định, giới hạn header/body và rate limit cho login/public password surfaces. `/metrics` yêu cầu `REMOTEE_METRICS_TOKEN`; admin đọc process/build/pgx snapshot tại `/api/system/operations`. `make release-build` inject version, commit, build time và dirty state vào binary cùng OCI labels. `make production-soak-smoke` chạy sustained read load và controlled restart; `make rollback-drill-smoke` chuyển port thật sang C++ rồi trở lại Go; `make deployment-rehearsal` kiểm tra preflight → backup → migration → immutable Compose → authenticated verify trên namespace cô lập. Production publish/deploy dùng [PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md). Kết quả gần nhất nằm trong [RELEASE_VALIDATION.md](docs/RELEASE_VALIDATION.md).

## Cấu trúc chính

```text
remotee/
├── Dockerfile
├── Makefile
├── config/
├── db/migrations/
├── ui/
├── tools/
├── releases/
├── cmd/
│   ├── server/
│   ├── migrate/
│   └── docker-proxy/
├── internal/
│   ├── app/
│   ├── access/
│   ├── auth/
│   ├── users/
│   ├── profilemedia/
│   ├── sites/
│   ├── settings/
│   ├── security/
│   ├── audit/
│   ├── systemmetrics/
│   ├── operations/
│   ├── dockerops/
│   ├── chat/
│   └── platform/
│       ├── config/
│       ├── postgres/
│       ├── httpx/
│       ├── migrate/
│       ├── filesystem/
│       ├── metrics/
│       ├── observability/
│       ├── buildinfo/
│       ├── docker/
│       ├── dockerproxy/
│       ├── compose/
│       └── crypto/
├── docs/
└── test/smoke/
```
