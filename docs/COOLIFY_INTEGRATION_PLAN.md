# Kế hoạch tích hợp các năng lực kiểu Coolify vào Remotee

## 1. Mục tiêu và nguyên tắc

Remotee đã có một nền tảng vận hành đáng kể: Docker container/image, Docker Compose stack, version và rollback, runtime/logs/topology, metrics, audit, RBAC, API token, backup/restore hệ thống và React UI. Vì vậy mục tiêu không phải sao chép Coolify thành một PaaS thứ hai, mà là bổ sung các mảnh còn thiếu để Remotee đi từ **server operations console** thành **deployment operations platform**.

Nguyên tắc thực hiện:

1. Mở rộng domain `stacks` và các boundary hiện có thay vì đưa kiến trúc Laravel/PHP của Coolify vào Remotee.
2. Xây nền dữ liệu và trạng thái trước khi thêm automation.
3. Mọi thao tác Docker/SSH phải có timeout, cancellation, output cap, audit và RBAC.
4. Secret không xuất hiện trong log, deployment output, webhook payload hoặc command line.
5. Mỗi milestone phải có API contract, UI, migration tương thích ngược và smoke test.
6. Không mở rộng sang multi-server hoặc browser terminal trước khi threat model và quyền truy cập được hoàn thiện.

## 2. Đối chiếu năng lực hiện tại

| Năng lực | Coolify | Remotee hiện tại | Khoảng trống thực tế |
|---|---|---|---|
| Compose application lifecycle | Có | Có create/import/version/deploy/rollback/logs | Thiếu deployment run riêng, trạng thái và output theo lần chạy |
| Git push-to-deploy | Có | Chưa có | Thiếu source model, webhook, commit metadata, deploy queue |
| Deployment notifications | Có nhiều channel | Notification Center cục bộ cho health | Thiếu event bền vững, delivery provider và retry |
| Health monitoring | Có | Có Docker/host metrics và runtime state | Thiếu policy theo application, lịch sử incident và auto-remediation |
| Domains/reverse proxy/SSL | Có | Managed site chỉ là access catalog | Thiếu domain routing, proxy configuration và certificate lifecycle |
| Database backup to S3 | Có | Có backup/restore toàn Remotee bằng script | Thiếu backup theo resource, lịch chạy, retention và object storage |
| One-click services/databases | Có catalog lớn | Có stack builder nhỏ | Thiếu catalog có version/schema/defaults/update strategy |
| Build from Git/source | Có | Compose build cục bộ | Thiếu clone credential, build run, commit provenance và cache policy |
| Preview environment | Có | Chưa có | Thiếu environment model, ephemeral routing và cleanup |
| Multi-server over SSH | Có | Một Docker target | Thiếu server inventory, encrypted credentials, agent/SSH executor |
| Browser terminal | Có | Chưa có | Thiếu PTY gateway, session audit, command policy và WebSocket security |
| Teams/projects/environments | Có | User/site RBAC | Thiếu project/environment ownership và resource-scoped role |
| Scheduled jobs | Có | Một số worker nội bộ | Thiếu user-defined cron execution, history và notification |
| Public resource API/webhooks | Có | Có authenticated Admin API | Thiếu stable external deployment API, outgoing webhook và idempotency |

## 3. Plan ban đầu

Plan ban đầu được xếp theo mức độ dễ nhìn thấy với người dùng:

1. Git repository + push-to-deploy.
2. Deployment notification.
3. Domain + automatic SSL.
4. Database backup to S3.
5. One-click service catalog.
6. Multi-server.
7. Preview environment.
8. Browser terminal.

### Vấn đề của plan ban đầu

Plan này hấp dẫn về mặt demo nhưng sai thứ tự phụ thuộc:

- Git webhook không có một deployment entity bền vững để trả trạng thái, chống chạy trùng hoặc truy vết lỗi.
- Notification không có event/outbox chuẩn nên dễ phụ thuộc trực tiếp vào HTTP request đang deploy.
- Domain/SSL cần model environment và ownership rõ ràng trước khi tự sửa reverse proxy.
- Multi-server và terminal làm tăng mạnh bề mặt tấn công khi Remotee hiện chỉ có một Docker endpoint.
- One-click catalog trước deployment provenance sẽ tạo nhiều cách deploy nhưng không có lịch sử vận hành thống nhất.

## 4. Plan đã review và cải tiến

### Phase 0 — Deployment foundation — **đã hoàn thành**

Phase 0 được triển khai trong một commit độc lập, gồm migration tăng dần, Go worker lifecycle, API `202 Accepted`, idempotency, cancel/retry, transactional outbox, React UI và smoke test PostgreSQL/Docker thật.

#### F0.1. Deployment runs và lịch sử triển khai — **đã hoàn thành**

**Giá trị:** tạo nguồn sự thật cho mỗi lần create/deploy/rebuild/redeploy/rollback.

**Server:**

- bảng `docker_stack_deployments`;
- trạng thái `running`, `succeeded`, `failed`;
- stack/version/action/actor/start/finish/output/error;
- output bị giới hạn kích thước và redact secret;
- endpoint đọc lịch sử theo stack;
- ghi deployment cho các thao tác thay đổi artifact đang chạy.

**UI:**

- tab `Deployments` trong stack detail;
- trạng thái, action, version, actor, duration;
- output/error có thể mở rộng;
- refresh sau mutation.

**Acceptance criteria:**

- create có deploy, start, rebuild, redeploy và rollback tạo record;
- lỗi Compose tạo record `failed`;
- secret không xuất hiện trong DB hoặc API response;
- viewer đọc được, chỉ operator/admin mới tạo deployment;
- migration không sửa checksum migration cũ.

#### F0.2. Operation queue và idempotency — **đã hoàn thành**

- chuyển deployment dài sang worker do app lifecycle quản lý;
- request tạo job trả `202` và deployment ID;
- operation lock theo stack vẫn được giữ;
- idempotency key cho webhook/API;
- cancel/retry có policy rõ ràng;
- startup đánh dấu/reconcile job `running` bị gián đoạn.

#### F0.3. Event outbox — **đã hoàn thành**

- outbox transaction cùng deployment status;
- event hiện có `deployment.queued/started/succeeded/failed/cancel_requested/cancelled`; phase sau bổ sung `container.unhealthy` và `backup.failed`;
- dispatcher có retry/backoff/dead-letter;
- payload không chứa secret và có schema version.

### Phase 1 — Automation có giá trị cao — **đã hoàn thành MVP**

Phase 1 được triển khai trên deployment queue/outbox của Phase 0: signed Git push trigger có commit provenance và deduplication, outgoing webhook HMAC có retry/dead-letter, Docker/HTTP health incident open–resolve, cùng logical database backup local hoặc S3-compatible. Các phần cần clone/build source thật được giữ ở F2.4; provider OAuth, auto-remediation và restore execution tiếp tục là hardening milestone sau MVP.

#### F1.1. Git source và push-to-deploy — **đã hoàn thành MVP**

- resource source: provider, repository, branch, Dockerfile/Compose path;
- repository/branch/Compose path metadata và webhook secret mã hoá;
- webhook HMAC signature verification;
- commit SHA, author, message được gắn vào deployment run;
- skip duplicate commit và debounce nhiều push liên tiếp;
- manual deploy vẫn dùng cùng pipeline.

**Đã chọn cho MVP:** generic Git URL + signed webhook. Deploy key/clone/build được đưa sang F2.4 vì Phase 1 chỉ queue redeploy artifact Compose hiện có.

#### F1.2. Notification delivery — **đã hoàn thành MVP**

- generic webhook có subscription theo stack/event pattern;
- HMAC signature, delivery history, response cap, retry/backoff và dead-letter;
- sử dụng outbox, không gửi đồng bộ trong handler deploy;
- Slack/Discord/Telegram/email giữ lại như provider adapters sau MVP.

#### F1.3. Application health policy và incident history — **đã hoàn thành MVP**

- chọn service chính, Docker health hoặc HTTP endpoint;
- interval/timeout/retry/start period;
- incident `open/resolved`, timeline và notification;
- không coi container `running` đồng nghĩa với application healthy;
- auto-restart opt-in được giữ thành hardening milestone riêng để tránh remediation loop trước khi có project quota.

#### F1.4. Resource backup schedules — **đã hoàn thành MVP**

- PostgreSQL/MySQL/MariaDB/MongoDB adapters trước;
- interval schedule, retention, encrypted destination và S3-compatible SigV4;
- backup run/history/checksum/size cho PostgreSQL/MySQL/MariaDB/MongoDB;
- helper container bị giới hạn, password đi qua secret file thay vì command argument;
- restore execution/download permission được giữ cho hardening milestone tiếp theo;
- không thay thế backup toàn hệ thống hiện có, mà bổ sung backup theo resource.

### Phase 2 — Networking và developer experience

#### F2.1. Domain, reverse proxy và automatic TLS

- domain ownership và uniqueness;
- service/port target;
- proxy adapter boundary, ưu tiên một provider đầu tiên;
- certificate status và renewal visibility;
- preview/dry-run config trước apply;
- rollback proxy config khi health check thất bại.

#### F2.2. Versioned one-click catalog

- manifest độc lập với UI: metadata, variables, secret fields, volumes, health checks;
- catalog version pinning;
- generated Compose đi qua validation/policy hiện có;
- upgrade tạo stack version mới, không sửa trực tiếp runtime;
- bắt đầu với 10–15 service phổ biến thay vì catalog hàng trăm mục.

#### F2.3. Scheduled tasks

- command chạy trong service/container được chọn;
- cron validation và timezone;
- execution run, output cap, timeout, cancellation;
- notification và RBAC;
- cấm host shell mặc định.

#### F2.4. Build from source

- Dockerfile trước, buildpack/Railpack sau;
- isolated build workspace, disk quota và cleanup;
- commit provenance, image digest, duration và logs;
- registry credential mã hoá;
- promotion/redeploy dùng immutable image digest.

### Phase 3 — Scale-out có kiểm soát

#### F3.1. Project/environment/resource ownership

- project và environment (`production`, `staging`, custom);
- resource-scoped role thay vì chỉ global admin/operator/viewer;
- quota và naming boundary;
- audit target chứa project/environment.

#### F3.2. Multi-server

- server inventory và health;
- encrypted SSH credential hoặc Remotee agent;
- per-server timeout/concurrency;
- Docker target abstraction thay cho singleton endpoint;
- migration/move resource là milestone riêng, không nằm trong MVP.

#### F3.3. Preview environments

- PR/MR webhook;
- deterministic environment key;
- ephemeral domain và TTL cleanup;
- quota, fork security và secret exposure policy;
- comment/status callback về Git provider.

#### F3.4. Browser terminal

- chỉ sau multi-server identity và resource-scoped authorization;
- PTY WebSocket với short-lived capability token;
- session start/stop audit và idle timeout;
- container exec trước, host SSH sau;
- không lưu raw keystroke chứa secret.

### Phase 4 — External ecosystem

#### F4.1. Stable deployment API và outgoing webhooks

- versioned API contract;
- idempotency key;
- deployment status endpoint;
- signed outgoing webhook;
- scoped tokens theo project/resource.

#### F4.2. Provider integrations và MCP

- GitHub/GitLab app flows;
- registry providers;
- object storage profiles;
- MCP chỉ expose high-level safe operations, không expose shell/Docker socket.

## 5. Thứ tự delivery đề xuất

| Milestone | Nội dung | Phụ thuộc | Rủi ro | Kết quả nhìn thấy |
|---|---|---|---|---|
| M1 | Deployment history | stack/version hiện có | Thấp | Có timeline deploy và lỗi |
| M2 | Async queue + outbox | M1 | Trung bình | Deploy không giữ HTTP request, event đáng tin cậy |
| M3 | Generic Git webhook | M2 | Trung bình | Push-to-deploy đầu tiên |
| M4 | Webhook/Slack notification | M2 | Thấp | Báo deploy thành công/thất bại |
| M5 | Health incident | M2/M4 | Trung bình | Phân biệt running và healthy |
| M6 | Scheduled resource backups | M2/M4 | Cao | Backup PostgreSQL lên S3-compatible |
| M7 | Domain + TLS | M5 | Cao | Public application routing an toàn |
| M8 | Catalog v1 | M1/M5 | Trung bình | Tạo nhanh service chuẩn hoá |
| M9 | Dockerfile source build | M2/M3 | Cao | Deploy app từ source |
| M10 | Project/environment RBAC | M3–M9 | Cao | Boundary cho multi-tenant nội bộ |
| M11 | Multi-server | M10 | Rất cao | Quản lý nhiều host |
| M12 | Preview + terminal | M7/M10/M11 | Rất cao | Developer workflow hoàn chỉnh |

## 6. Các quyết định sau vòng review

1. **Chọn deployment history thay vì Git webhook làm tính năng đầu tiên.** Đây là dependency chung cho automation, notification, API và debugging.
2. **Không sửa `001_init.sql`.** Remotee kiểm tra checksum migration; mọi schema mới dùng migration tăng dần.
3. **Không port code Coolify trực tiếp.** Chỉ tham khảo product behavior và contract, giữ modular monolith Go của Remotee.
4. **Không gửi notification trực tiếp trong request deploy.** Bắt buộc qua outbox ở phase kế tiếp.
5. **Không triển khai browser terminal sớm.** Terminal chỉ đứng sau resource-scoped auth, multi-server identity và threat model.
6. **Không xây catalog lớn ngay.** Catalog nhỏ, versioned và đi qua Compose policy hiện tại mang lại giá trị cao hơn.
7. **Không gộp backup toàn hệ thống với backup database.** Hai loại có lifecycle, retention và restore contract khác nhau.
8. **Mọi build/deploy phải tạo provenance.** Tối thiểu gồm version, source/commit khi có, actor, action, thời gian và kết quả.

## 7. Definition of done chung

- migration tương thích nâng cấp và rollback data-safe;
- API contract typed ở Go/TypeScript;
- RBAC/read-only policy được giữ;
- timeout, cancellation, output cap và secret redaction;
- audit hoặc deployment event tương ứng;
- unit test + Go test + UI typecheck/build + smoke test;
- UI hỗ trợ loading/error/empty và responsive;
- tài liệu vận hành và rủi ro được cập nhật.
