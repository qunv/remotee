# Slack, Telegram và email notification routing

Remotee định tuyến domain events từ transactional outbox sang Slack, Telegram hoặc SMTP. Provider credential được mã hóa trong project Integration Profile; stack Notification Route chỉ tham chiếu profile và lưu destination/rule không nhạy cảm.

## 1. Kiến trúc delivery

```text
domain transaction
  -> event_outbox
    -> notification route matching
      -> notification_deliveries
        -> Slack / Telegram / SMTP worker
```

Các tính chất chính:

- domain mutation và outbox event được commit cùng transaction;
- mỗi cặp route/event có unique key, nên outbox retry không tạo delivery trùng;
- delivery claim dùng `FOR UPDATE SKIP LOCKED`;
- restart giữa lúc gửi chuyển `sending` thành `failed` để retry;
- tối đa tám attempts, exponential backoff tối đa một giờ;
- Slack/Telegram `Retry-After` được tôn trọng khi lớn hơn backoff mặc định;
- profile hoặc route bị disable sẽ tạm dừng delivery chưa gửi;
- history không chứa webhook URL, bot token hoặc SMTP password.

Delivery của HTTP provider có semantics at-least-once. Nếu provider nhận request nhưng connection mất trước khi Remotee đọc response, retry có thể tạo message trùng. Cooldown giảm noise nhưng không phải exactly-once guarantee của provider.

## 2. Tạo provider profile

Mở **Docker → Scale → Integration profiles**, chọn project của stack và tạo profile.

### Slack incoming webhook

Config JSON:

```json
{
  "username": "Remotee",
  "iconEmoji": ":satellite:"
}
```

Credentials JSON, write-only:

```json
{
  "webhookUrl": "https://hooks.slack.com/services/..."
}
```

`channel` nên cấu hình trên route khi webhook/app cho phép override. Không đặt webhook URL trong route config.

### Telegram bot

Config JSON:

```json
{
  "apiBaseUrl": "https://api.telegram.org",
  "defaultChatId": "-1001234567890"
}
```

Credentials JSON, write-only:

```json
{
  "botToken": "123456:..."
}
```

`chatId` có thể là numeric chat/channel ID hoặc `@channel_username`. Có thể override trên từng route.

### SMTP email

Config JSON:

```json
{
  "host": "smtp.example.com",
  "port": 587,
  "fromAddress": "remotee@example.com",
  "fromName": "Remotee",
  "encryption": "starttls"
}
```

Credentials JSON, write-only:

```json
{
  "username": "remotee@example.com",
  "password": "..."
}
```

`encryption` nhận `tls`, `starttls` hoặc `none`. Production phải dùng TLS hoặc STARTTLS. `none` chỉ dành cho relay private/isolated test. Khi server không cần authentication, gửi credentials `{}`.

Remotee resolve SMTP host, từ chối unspecified/multicast/link-local targets và dial IP đã kiểm tra để giảm DNS rebinding; TLS vẫn xác minh hostname cấu hình.

## 3. Tạo route trên stack

Mở **Docker → Stack → Automation → Slack / Telegram / email routing**.

Một route gồm:

- provider profile;
- event patterns;
- minimum severity;
- cooldown;
- provider destination;
- subject/body template tùy chọn;
- trạng thái enabled.

Event pattern hỗ trợ exact name, prefix wildcard như `deployment.*`, hoặc `*`.

Ví dụ route incident/restore quan trọng:

```json
{
  "profileId": 42,
  "name": "Production critical alerts",
  "eventPatterns": [
    "deployment.failed",
    "stack.health.*",
    "backup.restore.*",
    "backup.drill.failed"
  ],
  "config": {
    "minimumSeverity": "warning",
    "cooldownSeconds": 300,
    "channel": "#production-ops",
    "subjectTemplate": "{{event.severity}} · {{event.type}} · {{stack.name}}",
    "bodyTemplate": "Status={{status}}\nReason={{reason}}\nMessage={{message}}\nOccurred={{event.occurredAt}}"
  },
  "enabled": true
}
```

Provider destination fields:

| Provider | Route field |
| --- | --- |
| Slack | `channel`, optional |
| Telegram | `chatId`, optional nếu profile có `defaultChatId` |
| SMTP | `recipients`, bắt buộc, 1–20 địa chỉ |

## 4. Severity và cooldown

Remotee phân loại:

- `critical`: failed, dead, critical và incident opened;
- `warning`: cancelled/canceled, skipped, warning, degraded;
- `info`: các event còn lại, gồm succeeded/resolved/test.

Route có `minimumSeverity` là `info`, `warning` hoặc `critical`. Event dưới threshold vẫn tạo history `suppressed` với reason `below minimum severity`.

`cooldownSeconds` hợp lệ từ 0 đến 604800. Dedupe key dùng event type và stack/aggregate scope. Event giống nhau trong cooldown được ghi `suppressed` với reason `cooldown active`; không bị gửi ra provider.

Không dùng cooldown cho event mà từng occurrence phải được gửi độc lập. Với alert lặp, chọn cooldown phù hợp response policy và dựa vào delivery history để biết đã suppress bao nhiêu.

## 5. Template an toàn

Template không đọc JSON tùy ý. Chỉ các biến sau được hỗ trợ:

```text
{{event.type}} {{event.severity}} {{event.occurredAt}}
{{project.name}} {{project.key}}
{{environment.name}} {{environment.key}}
{{stack.name}} {{stack.key}}
{{server.name}} {{server.key}}
{{subject.type}} {{subject.id}}
{{status}} {{action}} {{reason}} {{cause}} {{message}} {{revision}}
{{deployment.id}} {{run.id}} {{backupRun.id}} {{restoreRun.id}}
{{schedule.id}} {{targetDatabase.name}}
```

Placeholder khác bị từ chối khi lưu route. Khi không cấu hình template, Remotee dùng formatter mặc định và chỉ đưa các payload field nằm trong allowlist vào message.

## 6. Test-send, retry và history

Nút **Send test** tạo event `notification.test` và đi qua cùng durable queue/worker với event thật. Test-send không bỏ qua provider validation hoặc retry policy.

Delivery history hiển thị:

- route/provider/event;
- severity/status;
- attempts và lần retry kế tiếp;
- HTTP/SMTP response code tối thiểu;
- provider message ID nếu có;
- suppression reason hoặc sanitized error.

Delivery `failed` hoặc `dead` có thể **Retry** thủ công. Retry reset attempt count và chỉ hoạt động khi route cùng provider profile vẫn enabled.

Các endpoint chính:

```http
POST   /api/docker/stacks/{stackId}/automation/notifications
PUT    /api/docker/stacks/{stackId}/automation/notifications/{routeId}
DELETE /api/docker/stacks/{stackId}/automation/notifications/{routeId}
POST   /api/docker/stacks/{stackId}/automation/notifications/{routeId}/test
POST   /api/docker/stacks/{stackId}/automation/notifications/deliveries/{deliveryId}/retry
```

Mọi mutation được audit và đi qua re-auth contract chung của UI khi session yêu cầu.

## 7. Production checklist

Trước khi enable route production:

1. tạo credential riêng, phạm vi tối thiểu và không dùng credential cá nhân;
2. test-send từng provider;
3. xác minh message tới đúng channel/chat/recipient;
4. trigger một event thật có kiểm soát;
5. kiểm delivery history, attempts, provider response và template;
6. kiểm minimum severity/cooldown bằng event lặp;
7. cấu hình provider-side retention/audit và on-call ownership;
8. ghi rotation owner và expiry review cho credential.

Theo dõi:

- `pending + sending` tăng liên tục;
- `failed` hoặc `dead`;
- time since `lastSucceededAt` của route quan trọng;
- `suppressed` tăng bất thường;
- provider rate-limit hoặc SMTP rejection.

Khi rotate credential, update Integration Profile. Route giữ nguyên profile reference và tự dùng cipher mới ở lần claim tiếp theo. Không xóa profile trước khi chuyển hoặc xóa các route phụ thuộc vì foreign key sẽ cascade route và history.

## 8. Sự cố thường gặp

- **Slack 4xx**: kiểm webhook còn active và channel override được phép.
- **Telegram 400**: kiểm chat ID, bot đã được thêm vào group/channel và có quyền gửi.
- **Telegram/Slack 429**: Remotee dùng `Retry-After`; xem attempts/availableAt trước khi retry tay.
- **SMTP TLS failure**: kiểm hostname chứng chỉ, port và encryption mode.
- **SMTP auth failure**: rotate app password/credential; raw provider response không được lưu.
- **Delivery bị suppressed**: kiểm severity threshold và cooldown thay vì retry.
- **Không có delivery**: kiểm event pattern, stack/project scope, route enabled và profile enabled.
