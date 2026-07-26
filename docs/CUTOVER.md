# Go-only cutover

## Trạng thái

Server Manager hiện chạy **Go-only** trong Compose. `remotee` phục vụ toàn bộ API động, public sharing/file-request surfaces, static UI, health và readiness. Container C++ không còn nằm trong topology runtime và không còn fallback proxy trong Go.

Project `remotee` không chứa hoặc đọc source C++. Rollback, khi còn cần trong observation window, được cung cấp bằng một image C++ đã build sẵn qua `LEGACY_IMAGE`.

## Topology

```text
browser / reverse proxy
        |
        v
remotee (Go, port 80)
  |-- native API routes, /share/*, /request/* và static UI
  |-- PostgreSQL / host mounts
  `-- internal TCP --> docker-proxy:2375 --> /var/run/docker.sock
```

Production Compose kết nối Go app với PostgreSQL qua external network `server_manager_shared`. Local Compose quản lý PostgreSQL và Go app trên network `server_manager_local`. Cả hai topology có thêm internal network `docker-api`; proxy không publish port và app không mount Docker socket.

## Route ownership

Toàn bộ route động thuộc Go, gồm:

- authentication, sessions, profiles, users, sites, audit, settings và security center;
- system metrics và history;
- Docker containers, images và Compose stacks;
- chat, friendship, presence, conversations, messages, uploads và attachment streaming;
- storage volumes, index, listing/search/info, text editing, media/download và video progress;
- filesystem mutations, uploads, archive jobs và drag-download;
- Private Drive metadata, recent, tags, stars, trash, versions, checksum và duplicates;
- Office Preview qua LibreOffice;
- public/private file sharing, unlock, QR, download limits và reverse upload;
- File Requests và public submission uploads;
- `/healthz`, `/readyz`, authenticated `/metrics`, admin `/api/system/operations` và static UI.

Route inventory phải cho kết quả `MISSING_DYNAMIC 0`. Các path `/assets/*` có thể không match từng literal C++ vì Go phục vụ chúng qua generic static handler.

## Runtime configuration

Production bắt buộc có:

```bash
SERVER_MANAGER_DATABASE_PASSWORD=<database password, at least 12 characters>
SERVER_MANAGER_SECURITY_SECRET=<random secret, at least 32 characters>
SERVER_MANAGER_METRICS_TOKEN=<independent random token, at least 32 characters>
```

Các override thường dùng:

```bash
SERVER_MANAGER_DATABASE_HOST=postgres
SERVER_MANAGER_DATABASE_PORT=5432
SERVER_MANAGER_DATABASE_NAME=benzen-database
SERVER_MANAGER_DATABASE_USER=tuandvm
SESSION_LIFETIME_SECONDS=2592000
DOCKER_READ_ONLY=false
SERVER_MANAGER_DOCKER_HOST=tcp://docker-proxy:2375
```

Office Preview có các giới hạn tùy chọn:

```bash
SERVER_MANAGER_OFFICE_PREVIEW_TOKEN=<independent random value>
SERVER_MANAGER_OFFICE_PREVIEW_MAX_BYTES=67108864
SERVER_MANAGER_OFFICE_PREVIEW_MAX_OUTPUT_BYTES=134217728
SERVER_MANAGER_OFFICE_PREVIEW_TIMEOUT_SECONDS=120
SERVER_MANAGER_OFFICE_PREVIEW_CONCURRENCY=1
SERVER_MANAGER_OFFICE_PREVIEW_CACHE_RETENTION_HOURS=168
SERVER_MANAGER_MAX_HEADER_BYTES=65536
SERVER_MANAGER_MAX_REQUEST_BODY_BYTES=301989888
```

Production Compose ép `SERVER_MANAGER_SECURE_COOKIES=true` và `SERVER_MANAGER_REQUIRE_SECURE_SECRETS=true`; local Compose dùng `false` để hỗ trợ HTTP localhost. Production yêu cầu database password tối thiểu 12 ký tự, security secret, metrics token và Office-preview token tối thiểu 32 ký tự, đồng thời từ chối các giá trị mẫu đã biết. Khi tăng `files.maxUploadBytes`, phải tăng `SERVER_MANAGER_MAX_REQUEST_BODY_BYTES` tương ứng để chừa multipart overhead.

`/metrics` chỉ hoạt động khi có metrics token và chấp nhận `Authorization: Bearer <token>` hoặc `X-Metrics-Token`. Endpoint không gắn label theo URL/path để tránh cardinality không giới hạn. `/api/system/operations` yêu cầu admin session và trả build metadata, process counters cùng pgx pool statistics.

Không commit `.env`. Giá trị production không được dùng password hoặc secret mẫu trong repository.

## Khởi động

Production với PostgreSQL đã được nối vào network `server_manager_shared` phải dùng release manifest, registry digest references và standalone `docker-compose.release.yml`. Không chạy `docker compose up --build` trên production. Xem [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md).

Luồng rút gọn:

```bash
make production-preflight
SERVER_MANAGER_DEPLOY_CONFIRM=DEPLOY make production-deploy
make production-verify
make production-observe
```

Local:

```bash
cp .env.example .env
# Điền database/security/metrics/Office-preview/bootstrap secrets trong .env.
docker compose -f docker-compose.local.yml up -d --build --remove-orphans
```

`--remove-orphans` sẽ xóa container legacy còn sót từ topology cutover cũ.

## Validation bắt buộc

```bash
gofmt -w .
go test ./...
go test -race ./...
go vet ./...
CGO_ENABLED=0 go build ./cmd/server
make standalone-check
make compose-check
make smoke
make sharing-smoke
make file-request-smoke
make archive-smoke
make office-preview-smoke
make stacks-smoke
make observability-smoke
make docker-proxy-smoke
make production-soak-smoke
LEGACY_IMAGE=<immutable rollback image> make rollback-drill-smoke
make migration-smoke
make rate-limit-smoke
make http-limit-smoke
make restart-smoke
make backup-restore-smoke
make deployment-rehearsal
```

Kiểm tra thêm:

- `docker compose ... ps` có Go app, PostgreSQL local, Docker proxy và Office preview worker;
- app không mount `/var/run/docker.sock` và không chứa LibreOffice; proxy không publish port 2375;
- Office worker chạy non-root/read-only, không có mount và không nối database/Docker networks;
- Docker proxy cho phép lifecycle an toàn nhưng trả `403 docker_proxy_denied` cho `exec`, privileged/host namespace, Docker socket và bind mount ngoài stack root;
- log startup ghi `mode=go-only`;
- không có `migration_pending`, lỗi proxy hoặc request tới backend C++;
- unknown `/api/*` được Go trả 404, không rơi về static UI;
- re-authentication và API token giữ đúng status/error envelope;
- Office Preview trả PDF với `X-Frame-Options: SAMEORIGIN` và cache miss/hit đúng revision;
- login và File Request password trả `429` cùng `Retry-After` sau ngưỡng thất bại;
- body/header vượt giới hạn trả `413/431`;
- migration chạy được trên schema legacy mới và lần chạy thứ hai idempotent;
- restart dọn archive/Office staging orphan và app trở lại healthy;
- backup/restore drill phục hồi PostgreSQL và `.private-drive/state.json`, đồng thời kiểm tra SHA-256 bundle;
- `/healthz` chứa version/commit/build time; `/metrics` trả `401/200` đúng token và operations snapshot có process/database state;
- production-like soak không có transport/status error và app/proxy hồi phục sau controlled restart;
- rollback drill phục vụ toàn bộ legacy smoke trên port production, quay lại đúng Go build metadata và giữ nguyên stable DB/Private Drive digests;
- deployment rehearsal hoàn tất preflight, backup, migration, standalone release Compose, authenticated verify và evidence checksum trên namespace cô lập.



## Build và release metadata

Build development mặc định dùng `version=dev`, `commit=unknown`, `dirty=true`. Release build inject metadata bằng linker flags và gắn OCI labels cho app, Docker proxy và Office preview worker:

```bash
make release-build
```

Có thể override `REMOTEE_VERSION`, `REMOTEE_COMMIT`, `REMOTEE_BUILD_TIME`, `REMOTEE_DIRTY`. Sau deploy, đối chiếu metadata tại `/healthz`, metric `remotee_build_info`, startup JSON log và image labels trước khi chuyển traffic.

## Docker API isolation

Chỉ sidecar `docker-proxy` mount Unix socket. App và Docker Compose CLI dùng `tcp://docker-proxy:2375` trên internal network. Allowlist hỗ trợ các API cần cho:

- info, container/image listing và lifecycle;
- network/volume lifecycle của Compose;
- image pull/tag/remove;
- Docker Engine `/build`.

Proxy chặn container `exec`, archive copy, plugin/swarm/service/task/node, secrets/configs, prune, `/session`, `/grpc` và unknown paths. Vì Docker-container BuildKit driver cần `/grpc`, archive và container-control APIs, app không cài buildx và Compose runner ép `DOCKER_BUILDKIT=0`. Đây là lựa chọn bảo mật có chủ đích; Engine `/build` đã được E2E bằng scratch-image build qua proxy.

## Production-like soak và rollback drill

Gate soak local mặc định chạy 90 giây với 8 worker trên health, readiness, static UI và các status `401/404` dự kiến. Sau sustained load, script restart riêng Docker proxy rồi Go app, chạy lại Go/Docker smoke và xác nhận build metadata không đổi:

```bash
SOAK_SECONDS=90 SOAK_WORKERS=8 make production-soak-smoke
```

Để mô phỏng một cửa sổ dài hơn trước release production, tăng `SOAK_SECONDS` theo change window. Gate này chạy trên local Compose; nó không thay thế quan sát traffic, TLS, reverse proxy, external PostgreSQL hoặc storage production thật.

Rollback drill nhận một image C++ đã build sẵn, dừng Go app, publish C++ trên cùng port 8080, chạy smoke legacy, rồi khôi phục Go và kiểm tra:

- rollback artifact dùng cùng environment/mounts nhưng Docker mutations bị tắt;
- standalone C++ dùng `SERVER_MANAGER_SESSION_COOKIE_NAME=JSESSIONID`;
- stable tables có deterministic fingerprint trước/sau giống nhau;
- `.private-drive/state.json` có SHA-256 trước/sau giống nhau;
- Go `/healthz`, observability và Docker proxy smoke trở lại đúng release artifact.

```bash
LEGACY_IMAGE=<immutable rollback image> make rollback-drill-smoke
```

Script có trap phục hồi Go khi bất kỳ bước nào thất bại. Active Go sessions không được chia sẻ với in-memory Drogon sessions; người dùng phải đăng nhập lại trong một rollback thật. Xem bằng chứng lần chạy gần nhất tại [RELEASE_VALIDATION.md](RELEASE_VALIDATION.md).

## Backup và restore

Backup tạo PostgreSQL custom dump, snapshot Private Drive state dưới shared `flock`, metadata và SHA-256 checksums:

```bash
SERVER_MANAGER_POSTGRES_CONTAINER=server_manager_postgres \
SERVER_MANAGER_DATABASE_USER=tuandvm \
SERVER_MANAGER_DATABASE_NAME=benzen-database \
SERVER_MANAGER_WORKSPACE_ROOT=/home/ubuntu/Workspace \
./tools/backup-server-manager.sh /secure/backups/server-manager-$(date +%F-%H%M%S)
```

Restore mặc định từ chối khi app container còn chạy. Dừng app, kiểm tra backup được lấy từ nguồn tin cậy, rồi xác nhận rõ ràng:

```bash
docker compose stop app
SERVER_MANAGER_RESTORE_CONFIRM=RESTORE \
SERVER_MANAGER_POSTGRES_CONTAINER=server_manager_postgres \
SERVER_MANAGER_APP_CONTAINER=server_manager_app \
SERVER_MANAGER_DATABASE_USER=tuandvm \
SERVER_MANAGER_DATABASE_NAME=benzen-database \
SERVER_MANAGER_WORKSPACE_ROOT=/home/ubuntu/Workspace \
./tools/restore-server-manager.sh /secure/backups/<backup-directory>
docker compose start app
```

Bundle hiện bảo vệ tính toàn vẹn ngẫu nhiên bằng SHA-256, không cung cấp chữ ký/xác thực nguồn. Chỉ restore backup từ storage được kiểm soát. Script snapshot `state.json`; dữ liệu file gốc, trash và version blobs trong Samba phải được backup bằng cơ chế filesystem/storage riêng.

## Rollback

Rollback toàn bộ vẫn có thể dùng một image C++ bất biến được lưu ngoài project:

1. Xác minh digest của `LEGACY_IMAGE`.
2. Dừng Go app.
3. Publish lại port C++ theo topology trước cutover.
4. Đặt `SERVER_MANAGER_SESSION_COOKIE_NAME=JSESSIONID` cho C++ standalone.
5. Giữ nguyên PostgreSQL schema, Samba root và profile media volume.
6. Tắt Docker mutations trong rollback artifact trừ khi change approval yêu cầu rõ ràng.

Không rollback migration `020_remotee_session_bridge.sql` hoặc `021_public_share_unlock_sessions.sql`; các bảng/cột bổ sung tương thích và không cản C++ standalone.

Rollback theo từng route không còn được hỗ trợ trong runtime Go-only vì fallback proxy đã bị xóa. Thực hiện bằng revert commit hoặc deploy image Go trước đó.

## Điều kiện xóa hẳn C++ source ở repository cũ

`remotee` đã độc lập và không chứa các file này. Repository cha chỉ nên xóa `include/`, `src/`, `Dockerfile` legacy và bridge tests sau khi:

- Go-only đã chạy production ổn định qua cửa sổ quan sát đã thống nhất;
- backup/restore và rollback drill đã hoàn tất;
- không còn runbook hoặc deployment nào tham chiếu image C++;
- security review filesystem/Docker/public upload đã được ký duyệt;
- release artifact Go đã được lưu giữ và có khả năng rollback độc lập.
