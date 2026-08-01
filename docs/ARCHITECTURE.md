# Kiến trúc Go đích cho Remotee

## Quyết định chính

`remotee` dùng **modular monolith theo domain**, đóng gói thành một Go binary trong giai đoạn đầu. Project hiện chia sẻ cùng PostgreSQL, session, Docker socket, host filesystem, `/proc`, `/sys` và các subprocess; tách microservice sớm sẽ làm migration và transaction phức tạp hơn mà chưa có lợi ích rõ ràng.

Luồng phụ thuộc bắt buộc:

```text
cmd/server
  -> internal/app                 composition root, lifecycle
    -> domain handler             HTTP transport
      -> domain service           use case, policy, orchestration
        -> domain repository port interface nhỏ do consumer sở hữu
          -> PostgreSQL/filesystem/Docker adapter
```

Không tạo lại một package `database`, `common`, `utils` hoặc `models` toàn cục.

## Domain boundaries

| Package | Trách nhiệm |
|---|---|
| `auth` | login, logout, `/me`, session resolution, API authentication |
| `users` | account, profile, preferences, friendship, presence |
| `sites` | site catalog và quyền user-site |
| `audit` | append/query audit events |
| `security` | reauth, account sessions, API token, IP allowlist, vault, integrity |
| `dockerops` | container, image và Docker dashboard summary |
| `stacks` | Compose discovery/version/deploy, automation, project/environment ownership, multi-server target, preview/terminal, external API v1, provider profiles, signed webhooks và safe MCP |
| `systemmetrics` | host sampling và metric history |
| `files` | volume, path-safe CRUD, upload/download, range, archive, file index |
| `sharing` | public shares, recipient policy, counters, video progress |
| `privatedrive` | tags, star, trash, versions, preview, file requests |
| `chat` | conversations, messages, attachments, unread và typing |

Friendship/presence thuộc `users`; `chat` chỉ consume một interface đọc eligibility. File primitives thuộc platform, nhưng policy vẫn nằm riêng trong `files`, `sharing`, `privatedrive` và `chat`.

## Platform packages

```text
internal/platform/
├── config/       đọc và validate remotee.json tương thích C++
├── httpx/        middleware, response/error, request ID, cookie helpers
├── postgres/     pool, transaction runner, health check; không chứa domain SQL
├── filesystem/   root confinement, symlink safety, atomic write, stream/range
├── docker/       typed Docker Engine client qua Unix socket
├── compose/      docker compose process adapter có timeout/output limit
├── metrics/      đọc proc/sys roots cấu hình được
└── crypto/       encryption, hashing, secure token và key rotation
```

`internal/app` là nơi duy nhất tạo concrete dependencies và quản lý startup/shutdown. Không dùng global singleton hoặc service locator.

## Cấu trúc trong một domain

Ví dụ khi bắt đầu convert `files`:

```text
internal/files/
├── model.go
├── errors.go
├── service.go
├── repository.go
├── repository_postgres.go
├── storage.go
├── handler.go
├── routes.go
└── service_test.go
```

Handler chỉ parse/validate transport và map response. Service chứa use case, authorization nghiệp vụ và transaction intent. Repository chứa SQL của domain. Adapter không biết HTTP hoặc user role. Mọi I/O nhận `context.Context`.

## Frontend architecture và HTTP compatibility

Frontend trong `ui/src` dùng React 19, TypeScript 7, Vite 8, TanStack React Query 5, Lucide React và Tailwind CSS 4 qua plugin Vite. Component architecture và visual rules được định nghĩa tại `docs/UI_CONCEPT.md`; page chỉ điều phối query/state, còn model, hooks và presentation components phải tách theo trách nhiệm. Vite tạo `ui/dist`; Go chỉ phục vụ entry document và asset đã build. React sở hữu login, authenticated application shell, typed navigation/router lifecycle, authenticated i18n lifecycle, Theme & UI Preferences lifecycle, Command Palette, Global Feedback Provider, Notification Center & Health Monitoring, Friends/Requests/Presence, Dashboard, Docker/Containers, Files workspace trên server, Client Drive qua File System Access API, Private Drive, Chat, Members directory, Profile, Access Control (Users/Sites), Activity/Audit, Settings và Security Center. `NavigationProvider` là owner duy nhất của route parsing/canonicalization, authorization, History API, browser Back/Forward, active navigation, translated page heading và screen mount/unmount/refresh; `screen-lifecycle.ts` ánh xạ route typed sang các React bridge. `I18nProvider` lấy language từ `UiPreferencesProvider`, expose typed translation/formatting context, render explicit shell navigation/topbar/command surfaces và giữ một compatibility `MutationObserver` chỉ trên `#app-shell` cho các React copy chưa migrate. `ui/legacy/i18n.js` không còn observer toàn document hay tự động `translate(document)`; engine chỉ giữ catalog lookup, plural/locale formatting, document language metadata và explicit `translate(root)`. React LoginPage sở hữu form, session restore, remember-username, same-origin safe redirect và locale; authenticated bootstrap chỉ tải i18n catalog/engine. `CompatibilityBridge.tsx` expose bounded `RemoteeCommandBridge` adapters, `NavigationProvider` tự cleanup modal host, authenticated app không request và Vite không emit `/assets/app.js`, `/assets/legacy-index.html`, `/assets/legacy-login.html`, `/assets/login.js` hoặc `/assets/login.css`; React bootstrap không còn parse legacy shell template, còn các snapshot cuối được lưu dưới `ui/legacy/retired/` cho migration history. Dashboard dùng typed queries cho overview, metrics/history, stacks, audit, settings và admin operations. Docker domain dùng typed queries/mutations cho stacks, containers và images; editor/detail/logs/topology/version flows được mount qua `RemoteeReactScreens`. Server Files workspace dùng React Query pagination/search và typed mutations cho create/rename/delete, copy/move, text revision editing, multipart upload và archive jobs. `useFileTransfer`, `TransferPanel`, `useFilesDragAndDrop` và `useExternalFileDrop` sở hữu upload/archive/pause-resume-cancel/drag-drop lifecycle; `FilePreviewModal` sở hữu text/image/audio/video/PDF/Office rendering và video progress; `TextEditorModal` sở hữu revision/conflict/cache lifecycle. Client Drive dùng browser handles và typed operations cùng `ClientDriveWorkspace`, `ClientDrivePreviewModal` và `ClientDriveTextEditorModal`. Files listing state, volume polling, clipboard, move picker, transfer sessions, Client Drive handles, modal hosts và drag/drop đều thuộc React; typed compatibility preview/navigation/share chỉ delegate sang screen adapter trong `CompatibilityBridge.tsx`. Private Drive tách typed API/model/controller/components cho search, recent, stars, tags, trash, duplicates, checksum, activity/version history, File Requests và share settings; JavaScript/CSS runtime cũ đã được retire. Files sharing tách typed API/model/controller/components cho create/history/revoke, public/private recipients, QR và advanced share settings; legacy Files template, HTML extraction và DOM event bridge đã được retire. Chat tách API/model/hooks/components và dùng một query cache chung cho full page, sidebar unread badge, topbar quick center, PIP và minimized bubbles. Members tách directory API, model, query hook, card/grid/avatar components; Profile navigation và direct messaging đi qua existing domain bridges. Profile tách read/edit/media/password/friendship lifecycle, giữ route `profileId`, Back, shell identity sync và direct Chat; outer `screen-root` không sở hữu children để nested React domain không bị remount khi shell compatibility cập nhật. Access Control dùng hai query key độc lập cho Users/Sites, pure role/scope model, focused table/cards và shared editor frame; user/site CRUD invalidates Members/Profile scopes và dùng shared `428` re-auth retry. Activity/Audit dùng query key riêng cho 20 event gần nhất và hash-chain integrity, pure category/filter model, typed table/detail components và focus-restoring drawer; Dashboard action và browser Back giữ route lifecycle. Settings dùng typed preferences contract/model, focused General/Appearance/Monitoring/Account components, hash-aware section navigation và một debounce mutation owner; live preview đi qua `RemoteePreferences`, first-login chỉ hydrate account cache/default mà không tự phát mutation nguy hiểm và Dashboard settings query được invalidate sau save. `UiPreferencesProvider` là shell owner cho account-scoped local cache, database synchronization, resolved system theme, accent CSS variables, density/font/motion/contact datasets, language value, topbar theme persistence và settings-change broadcasts; `I18nProvider` nhận language handoff và sở hữu document locale/translation lifecycle, còn `CompatibilityBridge.tsx` chỉ delegate get/preview/toggle cho consumer chuyển đổi. Security Center dùng query keys riêng cho sessions, notifications, tokens, allowlist, Vault và audit integrity; role-filtered token scopes, copy-once raw token state, least-privilege posture model và focused dialogs giữ page orchestration mỏng. Command Palette là React shell overlay dùng typed queries, bounded cache, abort signal, debounce, keyboard navigation và confirmation; bridge chỉ thực thi navigation/domain actions. Global Feedback Provider là React shell host quản lý toast, confirm/prompt queue, validation, focus trap/restore và modal body-lock; các global API cũ chỉ là adapters trong giai đoạn cutover. Notification Provider là React Query shell owner cho health snapshots, condition transitions, local persistence, unread/pin state và Notification Center; Dashboard/Chat chỉ gửi typed reports qua adapter. Friends Provider sở hữu một typed snapshot query cho friends/incoming requests/acceptance notifications/activity visibility; polling 10 giây đồng thời duy trì presence heartbeat, còn read/dismiss/presence mutations cập nhật cache optimistic và Members/Profile invalidates cùng query key. Quick center, sidebar, search, focus/outside-click lifecycle và direct Chat/Profile actions đều thuộc React; `RemoteeFriends` chỉ là adapter cutover. Global re-auth là một React shell host độc lập với route, gom concurrent callers trong promise queue; `apiRequest` và các consumer qua `RemoteeCommandBridge.api` gọi cùng bridge khi nhận `428 reauthRequired` và retry đúng một lần. `ui/legacy` chỉ còn i18n/symbol assets được phát hành và stylesheet compatibility được import lúc build; Vite không phục vụ standalone legacy CSS hoặc `/assets/screens/*`. Thư mục này không tham gia authenticated runtime và không phải nơi phát triển feature UI mới.

External automation contract thuộc `stacks` nhưng tách transport rõ ràng: Admin API giữ backward compatibility; `/api/v1` dùng envelope/version, resource-scoped token và mandatory idempotency cho mutation; `/api/mcp/v1` chỉ ánh xạ high-level project/stack/deployment use case. Provider credential luôn mã hoá, không nằm trong stack version, response, log hoặc MCP output.

Mỗi route Go phải giữ:

- method, path, query/body/multipart field names;
- JSON casing, empty/null semantics, status và error envelope;
- cookie `JSESSIONID`, SameSite và lifetime;
- `Range`, `Content-Range`, `Content-Disposition`, MIME và streaming behavior;
- public `/share/*`, `/request/*` và static asset paths;
- SPA routes `/login`, `/dashboard`, `/containers`, `/files`, `/chat`, `/members`, `/users`, `/activity`, `/profile`, `/settings`, `/security` cùng phục vụ Vite entry document;
- Vite asset có content hash được cache immutable, compatibility asset không được cache immutable.

Tạo contract fixtures cho từng endpoint. Cùng fixture phải chạy được trên C++ và Go, canonicalize timestamp/token động rồi so sánh kết quả.

## Database

Không tái tạo `database.cpp` trong Go. Mỗi domain sở hữu SQL, row mapping và transaction của chính nó. `platform/postgres` chỉ cung cấp pool và transaction runner. Giữ nguyên schema/migrations hiện tại trong giai đoạn parity; chỉ thêm migration mới sau khi ownership và backward compatibility đã rõ. Audit log giữ `actor_id` như historical identifier không có foreign key: user deletion không được phép rewrite audit rows vì hash chain bao gồm actor ID.

Repository interface chỉ được tạo khi service thực sự cần abstraction hoặc test double.

## Session migration

Session là blocker quan trọng nhất cho chạy song song. Kiến trúc đích dùng cookie opaque `JSESSIONID` và session server-side trong PostgreSQL. Middleware resolve một `Principal` bất biến một lần/request.

Không route xen kẽ endpoint authenticated sang Go trước khi có một trong hai giải pháp:

1. C++ và Go cùng dùng DB-backed session key; hoặc
2. toàn bộ auth cùng nhóm authenticated routes vẫn ở C++ cho tới cutover nguyên slice.

## Filesystem safety

Mọi thao tác host/share phải qua `platform/filesystem`:

- reject absolute path và path traversal;
- root confinement và kiểm tra symlink escape;
- atomic temporary upload + rename;
- enforce byte limit trong lúc stream;
- cancel khi client disconnect;
- bounded archive/process output;
- explicit allowlist cho removable roots;
- không log raw share token, secret hoặc file content.

## Docker và Compose

`platform/docker` giao tiếp Unix socket; `dockerops` map container/image use cases. `stacks` dùng Docker client, Compose adapter, filesystem và repository.

Read-only policy phải được enforce ở service lẫn adapter. Mọi subprocess có timeout, cancellation và output cap. Deploy/rollback dùng operation lock theo stack key. Secret không xuất hiện trong command line hoặc logs.

## Background jobs

Không tạo goroutine tự do trong handler. File index, system metrics, archive và cleanup workers được quản lý bởi app lifecycle, có context cancellation, bounded concurrency, panic recovery, state quan sát được và retry idempotent.

## Thứ tự migration

1. Bootstrap/config/health/static compatibility.
2. System metrics read và audit read.
3. Sites/settings/users read.
4. Auth + DB-backed sessions như một slice riêng.
5. User mutations và security center.
6. Docker containers/images.
7. Chat/friendship.
8. File read, range và streaming.
9. File mutation/index/archive/share.
10. Private drive.
11. Docker stacks cuối cùng vì kết hợp DB, filesystem, subprocess, Docker và secrets.

## Definition of done cho mỗi slice

- Route inventory và contract fixture đầy đủ.
- Boundary/import rules được giữ.
- Unit, integration và C++/Go parity tests pass.
- Timeout, cancellation, logs và metrics tồn tại.
- Có feature routing switch và rollback đã kiểm thử.
- Không tạo schema breaking change.
- Có security review nếu liên quan auth, filesystem, Docker hoặc secret.
