# Remotee

`remotee` là ứng dụng quản trị máy chủ với backend Go và frontend React/TypeScript. Go phục vụ Admin API cùng bundle production do Vite tạo; rollback C++ là artifact bên ngoài project và không còn là dependency source của `remotee`.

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
- Docker stacks, version/rollback, hàng đợi deployment bền vững có idempotency/cancel/retry, Git push trigger, signed webhook delivery, Slack/Telegram/SMTP notification routing với severity/cooldown/template/retry, health incidents, logical database backups, verified restore, scheduled isolated restore drills, transactional outbox và Compose lifecycle qua Docker API proxy kiểm tra endpoint lẫn mutation body;
- project/environment ownership, resource-scoped RBAC, Remotee Agent multi-server target, preview environments và one-time audited container terminal;
- external API `/api/v1`, project/stack-scoped tokens, signed versioned webhooks, encrypted GitHub/GitLab/registry/S3/Slack/Telegram/SMTP profiles và safe MCP `/api/mcp/v1` chỉ expose high-level deployment operations;
- build/release metadata, authenticated Prometheus metrics và admin operations snapshot;
- React 19 UI viết bằng TypeScript 7 (`.tsx`), build bằng Vite 8;
- TanStack React Query 5 cho Admin API, cache, mutation và trạng thái request;
- Lucide React cho icon và Tailwind CSS 4 qua plugin Vite;
- static bundle, health và readiness.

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
- [UI concept và component rules](docs/UI_CONCEPT.md)
- [Cutover, validation và rollback](docs/CUTOVER.md)
- [Production deployment](docs/PRODUCTION_DEPLOYMENT.md)
- [Backup, restore và restore drill](docs/BACKUP_RESTORE.md)
- [Slack, Telegram và email notification routing](docs/NOTIFICATION_ROUTING.md)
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

`REMOTEE_DATABASE_NAME` and `REMOTEE_DATABASE_USER` default to `remotee`. If your database was created with other names, keep both variables set to those names in `.env` or the production environment: changing them does not rename the database.

Database schema được quản lý bằng các migration tăng dần trong `db/migrations/`. Go migrator lưu checksum, từ chối thay đổi migration đã áp dụng và chạy lại an toàn; `001_init.sql` vẫn là baseline còn mọi capability mới dùng migration mới.

Để chứng minh project không đọc bất kỳ file nào từ thư mục cha:

```bash
make standalone-check
STANDALONE_DOCKER_BUILD=true STANDALONE_RUNTIME=true make standalone-check
```

Chi tiết contract nằm trong [docs/STANDALONE.md](docs/STANDALONE.md).

## Frontend development

```bash
make ui-install
make ui-dev       # Vite dev server tại http://127.0.0.1:5173, proxy /api sang :8080
make ui-typecheck
make ui-build     # tạo ui/dist cho Go static server
make ui-check
make ui-shell-smoke  # Chrome headless: shell, typed navigation/i18n, Dashboard, Docker views/modals, Back/Forward, theme và logout
make ui-files-smoke           # Files browser, React preview/editor adapter, inspector, sharing/Private Drive và Back
make ui-file-mutations-smoke  # create/upload/edit/copy/move/archive/delete với cleanup chọn lọc
make ui-chat-smoke            # Chat page, quick center, PIP, attachment, edit/revoke và fixture cleanup
make ui-members-smoke         # Members search, Profile/Back, direct Chat và Access Control
make ui-profile-smoke         # Profile edit/media/password/friendship/Back/Chat với fixture cleanup
make ui-access-smoke          # Users/Sites CRUD, scope, Profile/Back, Chat và cleanup
make ui-activity-smoke        # Audit integrity, filters, detail/copy, Dashboard/Back và cleanup
make ui-settings-smoke        # First-login defaults, re-auth, live preview, persistence, reset và Back
make ui-security-smoke        # Sessions, token copy-once, allowlist, Vault, audit, viewer role và cleanup
```

UI mới nằm trong `ui/src`. React hiện sở hữu login, toàn bộ authenticated application shell, typed navigation/router lifecycle, authenticated i18n lifecycle, Theme & UI Preferences lifecycle, Command Palette, Global Feedback Provider, Notification Center & Health Monitoring, Friends/Requests/Presence, Dashboard, Docker/Containers, Files workspace trên server, Client Drive qua File System Access API, Private Drive, Chat, Members directory, Profile, Access Control (Users/Sites), Activity/Audit, Settings và Security Center. `NavigationProvider` quản lý route parsing/canonicalization, quyền truy cập admin, history push/replace, browser Back/Forward, active sidebar, page heading và mount/unmount/refresh của tất cả screen; `I18nProvider` lấy language từ preferences, render explicit các shell surface chính và giới hạn compatibility translation observer trong `#app-shell` cho phần React copy chưa migrate. `ui/legacy/i18n.js` chỉ còn catalog lookup, locale formatting, document language sync và explicit `translate(root)`; nó không còn global `MutationObserver` hay tự quét document. Login React tự quản lý locale của nó; authenticated bootstrap chỉ tải i18n catalog/engine, còn `CompatibilityBridge.tsx` expose các adapter command/domain tối thiểu và không tải `/assets/app.js`. Files dùng typed pagination/search, list/grid, breadcrumb, metadata inspector, preview, text editor, video progress, mutations, multipart upload và ZIP archive jobs. Server Files và Client Drive browser/transfer/modal/drag-drop lifecycle đều thuộc React; typed compatibility actions trong `CompatibilityBridge.tsx` chỉ delegate navigation, preview và sharing qua screen adapter, không còn global Files runtime hoặc listener từ `app.js`. Private Drive dùng React Query cho search/recent/star/tags/trash/duplicates, checksum, activity/version history, File Requests và share settings; runtime JavaScript/CSS legacy đã được retire. Files sharing cũng thuộc React với typed create/history/revoke queries, public/private recipients, QR và advanced share settings; legacy Files template và DOM event bridge đã được retire. Chat dùng một React Query cache chung cho full page, sidebar unread badge, topbar quick center, PIP và minimized bubbles; conversation/message polling, typing heartbeat, local/Storage attachments, edit, hide và revoke được tách thành hooks và components riêng. Members dùng typed profile directory query, reusable card/grid/avatar components, Profile navigation và direct Chat bridge. Profile tách read/edit/media/password/friendship hooks, đồng bộ shell identity qua compatibility bridge mà không remount domain, giữ browser Back và direct Chat. Access Control tách Users/Sites queries, CRUD mutations, role/scope model, table/cards và editor dialogs; mọi mutation nhạy cảm dùng shared re-auth contract. Activity/Audit tách typed event/integrity queries, pure category/filter model, summary, filters, table và accessible detail drawer; API hiện hiển thị 20 event gần nhất. Settings tách typed preferences model, four focused sections, hash/viewport navigation và debounce persistence; first-login chỉ dùng account cache/default, còn mutation đầu tiên đi qua shared re-auth trước khi lưu PostgreSQL. UI Preferences Provider sở hữu account-scoped cache, DOM theme/accent/density/font/motion/contact datasets, system-theme listener, topbar toggle và `RemoteePreferences` adapter; `CompatibilityBridge.tsx` chỉ giữ delegate typed cho các consumer đang chuyển đổi. Security Center tách posture, sessions, login alerts, scoped API tokens, admin allowlist, encrypted Vault và audit integrity thành query/mutation/component boundaries; raw token chỉ sống trong dialog copy-once và viewer không nhận admin scopes. Command Palette dùng typed React Query search cho container, file, member, conversation và audit; quick actions, container mutations, file sharing, debounce/abort, keyboard navigation và confirmation đều thuộc React, còn `RemoteeCommandPalette` chỉ là adapter tương thích. Global Feedback Provider sở hữu toast, confirm, prompt, dialog queue, focus restoration và modal body-lock; `systemToast`, `systemConfirm`, `systemPrompt` và `RemoteeModalHost` chỉ còn là adapter tương thích. Notification Provider sở hữu local persistence, unread/pin state, Docker/host/network conditions, threshold hysteresis và health polling theo settings; Dashboard/Chat chỉ report qua `RemoteeNotifications`. Friends Provider dùng một React Query snapshot chung cho quick center/sidebar, polling 10 giây làm presence heartbeat, optimistic read/dismiss/presence mutations và cache invalidation từ Members/Profile; `RemoteeFriends` chỉ còn là adapter tương thích. Global re-auth host cũng thuộc React shell, gom concurrent `428 reauthRequired` requests vào một promise queue rồi retry mỗi request đúng một lần. Dashboard, Docker, Files/Client Drive/Private Drive/Sharing, Chat, Friends/Presence, Members, Profile, Access Control, Activity, Settings và Security không còn tải domain runtime legacy tương ứng; authenticated app không request và Vite không còn emit `/assets/app.js`, `/assets/legacy-index.html`, `/assets/legacy-login.html`, `/assets/login.js` hay `/assets/login.css`; React LoginPage sở hữu form/session restore/remember-username/safe redirect/locale, các snapshot cuối được giữ dưới `ui/legacy/retired/` cho migration history, còn global compatibility API được dựng và cleanup bởi typed React providers. Các stylesheet compatibility còn cần thiết chỉ được import lúc build vào bundle React; Vite không phát hành standalone `/assets/*.css` legacy hoặc thư mục `/assets/screens/`.

## Development gates

```bash
make ui-check
make ui-shell-smoke
make ui-files-smoke
make ui-file-mutations-smoke
make ui-chat-smoke
make ui-members-smoke
make ui-profile-smoke
make ui-access-smoke
make ui-activity-smoke
make ui-settings-smoke
make ui-security-smoke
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
make stacks-smoke
make automation-smoke
make developer-platform-smoke
REMOTEE_AGENT_TOKEN=<agent-token> make scale-out-smoke
make external-ecosystem-smoke
make rate-limit-smoke
make http-limit-smoke
make restart-smoke
make backup-restore-smoke       # verified bundle, isolated drill, destructive restore and state verification
REMOTEE_DRILL_CONFIRM=DRILL BACKUP_DIR=/secure/backups/remotee/<timestamp> make restore-drill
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
│   ├── src/                React + TypeScript source
│   ├── legacy/             active compatibility assets + retired migration snapshots
│   ├── vite.config.ts
│   └── package.json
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

## Giấy phép

Remotee được phát hành theo [giấy phép MIT](LICENSE).
