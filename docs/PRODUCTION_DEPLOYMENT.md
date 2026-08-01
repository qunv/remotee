# Production deployment

## Release được khóa

Runtime đã được soak và rollback-drill là:

- Git tag: `go-only-release-9e818bd`
- Runtime commit: `9e818bdbdc4bb2aa69b98c00e0797bcbc688cf62`
- Validation commit: `cc75500f702084b1d31919508cf8599c840df341`
- Local manifest: `releases/9e818bd/release.json`

Manifest `9e818bd` là evidence lịch sử cho topology hai image trước khi tách Office worker. Không deploy source hiện tại bằng manifest đó. Sau mỗi thay đổi runtime, bao gồm Phase 4 này, phải build đủ app/proxy/Office-worker images và freeze một release directory mới. Vì máy phát triển chưa có registry, manifest lịch sử có `deployableToAnotherHost=false`; không dùng local image ID như một registry digest.

## 1. Publish image bất biến

Đăng nhập registry trước, sau đó tạo một manifest mới trong thư mục trống:

```bash
REMOTEE_REGISTRY=registry.example.com/team \
  ./tools/freeze-release.sh \
  go-only-release-9e818bd \
  releases/9e818bd-published
```

Script sẽ:

1. Xác minh OCI revision của app, Docker proxy và Office preview worker khớp Git tag.
2. Tag và push app, Docker proxy, Office preview worker và C++ rollback image.
3. Lấy registry references dạng `repository@sha256:...`.
4. Tạo `release.json`, standalone `docker-compose.release.yml` và checksums.
5. Chỉ đặt `deployableToAnotherHost=true` sau khi đủ cả bốn registry digests.

Không sửa manifest đã phát hành. Nếu cần publish lại, dùng thư mục release mới và review chênh lệch digest.

Khi chạy từ source archive không có `.git`, cung cấp `REMOTEE_RUNTIME_COMMIT`, `REMOTEE_VALIDATION_COMMIT` và tùy chọn `REMOTEE_RELEASE_ID`. Tooling không tìm metadata từ thư mục cha.

## 2. Chuẩn bị production host

Production host cần:

- Docker Engine và Compose plugin;
- repository/config tương ứng release;
- external Docker network chứa PostgreSQL;
- Samba/workspace, server import root và stack root đã mount;
- `.private-drive/state.json` có thể đọc bởi deployment user;
- thư mục backup có quyền ghi;
- HTTPS endpoint đã được reverse proxy định tuyến tới app;
- smoke-test account dành riêng cho change window.

Các biến bắt buộc:

```bash
REMOTEE_DATABASE_HOST=postgres
REMOTEE_DATABASE_PORT=5432
REMOTEE_DATABASE_NAME=benzen-database
REMOTEE_DATABASE_USER=tuandvm
REMOTEE_DATABASE_PASSWORD=<strong value>
REMOTEE_SECURITY_SECRET=<independent random value>
REMOTEE_METRICS_TOKEN=<independent random value>
REMOTEE_OFFICE_PREVIEW_TOKEN=<independent random value>
# Required only when the database has no active administrator:
REMOTEE_BOOTSTRAP_ADMIN_USERNAME=admin
REMOTEE_BOOTSTRAP_ADMIN_DISPLAY_NAME=Administrator
REMOTEE_BOOTSTRAP_ADMIN_PASSWORD=<strong one-time bootstrap value>
REMOTEE_DATABASE_NETWORK=remotee_shared
REMOTEE_POSTGRES_CONTAINER=remotee_postgres
REMOTEE_WORKSPACE_ROOT=/home/ubuntu/Workspace
REMOTEE_SERVER_ROOT=/home/ubuntu/Server
REMOTEE_STACK_ROOT=/opt/remotee/stacks
REMOTEE_BACKUP_ROOT=/secure/backups/remotee
REMOTEE_RELEASE_EVIDENCE_ROOT=/secure/release-evidence/remotee
REMOTEE_PRODUCTION_URL=https://server.example.com
REMOTEE_PRODUCTION_SMOKE_USERNAME=<smoke account>
REMOTEE_PRODUCTION_SMOKE_PASSWORD=<smoke account password>
```

Không lưu smoke password hoặc production secrets trong Git. Sau khi ứng dụng đã tạo administrator đầu tiên thành công, xoá `REMOTEE_BOOTSTRAP_ADMIN_PASSWORD` khỏi runtime environment; các lần khởi động sau không cần biến này khi database đã có admin hoạt động.

## 3. Preflight

Đặt image references từ manifest đã publish:

```bash
export REMOTEE_APP_IMAGE='registry.example.com/team/remotee@sha256:...'
export REMOTEE_DOCKER_PROXY_IMAGE='registry.example.com/team/remotee-docker-proxy@sha256:...'
export REMOTEE_OFFICE_PREVIEW_IMAGE='registry.example.com/team/remotee-office-preview@sha256:...'
export REMOTEE_LEGACY_IMAGE='registry.example.com/team/remotee-legacy@sha256:...'
export RELEASE_MANIFEST=releases/9e818bd-published/release.json
make production-preflight
```

Preflight từ chối deployment khi:

- image không dùng registry digest;
- image revision không khớp runtime commit;
- production URL không dùng HTTPS;
- secret không đạt độ dài tối thiểu;
- PostgreSQL/network/mount/state/backup root chưa sẵn sàng;
- release Compose không render được.

`REMOTEE_ALLOW_HTTP_PRODUCTION=true` và `REMOTEE_ALLOW_LOCAL_RELEASE_IMAGES=true` chỉ dành cho isolated rehearsal.

## 4. Deploy có backup và migration

```bash
REMOTEE_DEPLOY_CONFIRM=DEPLOY make production-deploy
```

Luồng deploy cố định:

1. Chạy lại preflight.
2. Tạo PostgreSQL custom dump và Private Drive state snapshot có checksum.
3. Pull đúng digest references.
4. Chạy `remotee-migrate` bằng chính app image release.
5. Khởi động standalone `docker-compose.release.yml` với `--no-build`.
6. Chờ HTTP readiness và cả ba Docker healthchecks.
7. Xác minh build commit, Secure production behavior, metrics auth, Docker socket isolation và Office worker network/mount isolation.
8. Chạy authenticated Go smoke.
9. Ghi deployment evidence cùng SHA-256 checksums.

Release Compose không có trường `build:`; production deploy không thể rebuild source tại chỗ.

## 5. Backup restore và restore drill

Trước change window, backup gần nhất phải có restore drill pass; việc `pg_dump` thành công một mình không chứng minh artifact restore được.

```bash
REMOTEE_DRILL_CONFIRM=DRILL \
REMOTEE_POSTGRES_CONTAINER="$REMOTEE_POSTGRES_CONTAINER" \
REMOTEE_DATABASE_USER="$REMOTEE_DATABASE_USER" \
REMOTEE_DATABASE_NAME="$REMOTEE_DATABASE_NAME" \
./tools/restore-drill-remotee.sh /secure/backups/remotee/<timestamp>
```

Drill kiểm checksum, restore PostgreSQL bundle vào database tạm, xác minh migration/core tables và drop target. Database user production phải có quyền tạo/drop database tạm hoặc operator phải dùng một credential drill riêng có phạm vi phù hợp. Drill không sửa live PostgreSQL hoặc `.private-drive/state.json`.

Resource backup trong Stack Automation hỗ trợ verified restore và manual/scheduled isolated drill cho PostgreSQL, MySQL/MariaDB và MongoDB. Bật weekly drill sau khi schedule có backup thành công, route `backup.restore.*` và `backup.drill.*` qua webhook, rồi theo dõi history cho checksum, output và cleanup failure.

Restore production thật phải dừng app trước và cần explicit `REMOTEE_RESTORE_CONFIRM=RESTORE`. Runbook đầy đủ nằm tại [BACKUP_RESTORE.md](BACKUP_RESTORE.md).

## 6. Notification routing

Trước change window, tạo project-level Integration Profiles cho Slack, Telegram hoặc SMTP, sau đó tạo stack-level routes. Credential nằm trong encrypted `integration_profiles.credentials_cipher`; không đặt webhook URL, bot token hoặc SMTP password trong Compose, `.env`, route config hoặc release manifest.

Production checklist:

1. dùng service credential riêng và scope tối thiểu;
2. SMTP phải dùng `tls` hoặc `starttls`; `none` chỉ dành cho isolated relay test;
3. chạy **Send test** cho từng provider;
4. trigger event thật có kiểm soát và kiểm delivery history;
5. route failure/incident/restore events với minimum severity phù hợp;
6. cấu hình cooldown để giảm alert storm nhưng không suppress event bắt buộc;
7. kiểm `pending`, `failed`, `dead`, `suppressed`, attempts và last success trong observation window;
8. ghi rotation owner cho từng integration profile.

Slack/Telegram rate-limit dùng provider `Retry-After`; SMTP và lỗi transport dùng exponential backoff, tối đa tám attempts. HTTP delivery có at-least-once semantics nên provider có thể thấy duplicate khi request đã được nhận nhưng response bị mất. Runbook đầy đủ nằm tại [NOTIFICATION_ROUTING.md](NOTIFICATION_ROUTING.md).

## 7. Verify và observation window

Có thể chạy verifier riêng:

```bash
make production-verify
```

Mở cửa sổ quan sát tối thiểu 24–72 giờ tùy change policy:

```bash
REMOTEE_OBSERVE_SECONDS=86400 \
REMOTEE_OBSERVE_INTERVAL_SECONDS=30 \
OBSERVATION_DIR=/secure/release-evidence/remotee/observation-$(date -u +%Y%m%dT%H%M%SZ) \
make production-observe
```

Observation gate ghi health latency, runtime commit, app/proxy/Office-worker health, restart counters và error logs. Gate thất bại nếu có sample lỗi, metadata drift, restart tăng hoặc error/panic/migration failure.

Ngoài gate tự động, theo dõi reverse proxy/TLS, PostgreSQL saturation, Samba latency, disk usage, Office Preview/archive failures, rate-limit spikes và phản hồi người dùng.

## 8. Rollback readiness

Không xóa C++ source hoặc rollback image trong observation window. Trước change window:

- xác minh `REMOTEE_LEGACY_IMAGE` pull được bằng digest;
- giữ backup path và release evidence path ngoài application filesystem;
- review [CUTOVER.md](CUTOVER.md) và [RELEASE_VALIDATION.md](RELEASE_VALIDATION.md);
- dự kiến người dùng phải đăng nhập lại sau rollback vì Go session không dùng chung Drogon in-memory session.

## Rehearsal đã thực hiện

`RELEASE_MANIFEST=releases/<remotee-release>/release.json make deployment-rehearsal` chạy end-to-end trên namespace cô lập với PostgreSQL mới, port 18080 và production-name workflow. Tool chỉ nhận manifest Remotee `formatVersion: 2`; snapshot lịch sử theo contract cũ bị từ chối:

- preflight;
- pre-deployment backup;
- the canonical idempotent `001_init.sql` migration;
- immutable release Compose startup;
- authenticated smoke;
- build/health/metrics/Docker isolation verification;
- deployment evidence + checksums;
- automatic cleanup.

Rehearsal không thay thế production deploy. Máy phát triển hiện không có production Docker context, registry, external production network, production mounts hoặc production secrets; do đó không có traffic production nào được chuyển trong lần thực hiện này.
