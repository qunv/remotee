# Backup, restore và restore drill

Remotee có hai lớp bảo vệ dữ liệu độc lập:

1. **Resource backup** cho database thuộc từng Docker stack, vận hành trong tab Automation.
2. **Remotee backup bundle** cho chính PostgreSQL và Private Drive state của Remotee, vận hành bằng tooling trên host.

Restore thật và restore drill không dùng chung mục tiêu. Restore thật ghi đè database đã cấu hình; drill luôn dùng database tạm và phải cleanup sau khi kiểm tra.

## 1. Resource backup của Docker stack

Mỗi backup schedule lưu engine, network, database host/port/name/user, Docker secret chứa password, retention và đích local hoặc S3-compatible. Artifact thành công có kích thước và SHA-256 trong lịch sử run.

### Restore thật

Trong **Docker → Stack → Automation → Scheduled database backups**:

1. Chọn một backup run có trạng thái `succeeded`.
2. Chọn **Restore**.
3. Re-authenticate khi UI yêu cầu.
4. Nhập chính xác tên database đích.
5. Theo dõi mục **Recent restores and drills**.

API tương đương:

```http
POST /api/docker/stacks/{stackId}/automation/backups/{scheduleId}/runs/{runId}/restore
Content-Type: application/json

{"confirmation":"database_name"}
```

Trước khi database bị thay đổi, worker:

- chỉ nhận artifact từ backup run thành công;
- tải S3 bằng SigV4 hoặc resolve local artifact trong thư mục backup được quản lý;
- stage artifact vào thư mục private riêng của restore run;
- kiểm đúng kích thước và SHA-256 đã ghi khi backup;
- chạy helper container read-only, drop toàn bộ capabilities, bật `no-new-privileges`, giới hạn memory/PID và chỉ mount artifact cùng secret cần thiết;
- ghi audit log, outbox events, output và lỗi vào restore history.

Remotee chỉ cho phép một restore hoặc drill đang `queued`/`running` trên mỗi backup schedule. Khi service khởi động lại giữa operation, run đang chạy được đánh dấu `failed` thay vì âm thầm coi là thành công.

### Restore drill thủ công

Chọn **Drill** trên backup run thành công. Drill không ghi đè database cấu hình; Remotee tạo target dạng `remotee_drill_<schedule>_<nonce>`, restore artifact, chạy truy vấn xác minh tối thiểu và cleanup target qua shell trap.

API tương đương:

```http
POST /api/docker/stacks/{stackId}/automation/backups/{scheduleId}/runs/{runId}/drill
```

### Restore drill định kỳ

Mỗi backup schedule có policy riêng:

```http
PUT /api/docker/stacks/{stackId}/automation/backups/{scheduleId}/drill-policy
Content-Type: application/json

{"intervalMinutes":10080,"enabled":true}
```

`10080` phút tương đương một tuần. Khoảng hợp lệ là 60–525600 phút. Khi tới hạn, worker chọn backup thành công mới nhất. Nếu chưa có artifact hợp lệ hoặc schedule đang restore, policy được chuyển sang lần kế tiếp và phát event `backup.drill.skipped` với lý do rõ ràng.

### Quyền database cần thiết

| Engine | Restore thật | Drill cô lập |
| --- | --- | --- |
| PostgreSQL | connect và quyền tạo/ghi object trong database đích | thêm `CREATEDB`/`DROP DATABASE` cho target tạm |
| MySQL/MariaDB | quyền ghi schema/data trong database đích | thêm `CREATE DATABASE` và `DROP DATABASE` |
| MongoDB | restore/drop collection trong database đích | quyền tạo/drop database target và authenticate trên `admin` |

Dùng tài khoản riêng cho backup automation. Không lưu password trong environment hoặc command arguments; password phải nằm trong Docker secret được schedule tham chiếu.

### Events quan trọng

- `backup.restore.queued|started|succeeded|failed`
- `backup.drill.queued|started|succeeded|failed|skipped`

Các event này đi qua transactional outbox và có thể route tới outgoing webhook.

## 2. Backup bundle của chính Remotee

Bundle gồm:

- PostgreSQL custom dump `database.dump`;
- snapshot `.private-drive/state.json` dưới shared flock;
- `metadata.json`;
- `checksums.sha256`.

Tạo bundle vào một thư mục trống:

```bash
REMOTEE_POSTGRES_CONTAINER=remotee_postgres \
REMOTEE_DATABASE_USER=tuandvm \
REMOTEE_DATABASE_NAME=benzen-database \
REMOTEE_WORKSPACE_ROOT=/home/ubuntu/Workspace \
./tools/backup-remotee.sh /secure/backups/remotee/$(date -u +%Y%m%dT%H%M%SZ)
```

Thư mục backup phải nằm ngoài application filesystem, có backup/off-host replication và retention riêng.

## 3. Drill bundle không chạm live state

Chạy drill trước mỗi release lớn và theo lịch vận hành:

```bash
REMOTEE_DRILL_CONFIRM=DRILL \
REMOTEE_POSTGRES_CONTAINER=remotee_postgres \
REMOTEE_DATABASE_USER=tuandvm \
REMOTEE_DATABASE_NAME=benzen-database \
./tools/restore-drill-remotee.sh /secure/backups/remotee/<timestamp>
```

Hoặc:

```bash
REMOTEE_DRILL_CONFIRM=DRILL BACKUP_DIR=/secure/backups/remotee/<timestamp> make restore-drill
```

Tool thực hiện:

1. kiểm đủ file, strict SHA-256 và JSON metadata/state;
2. từ chối target trùng live database hoặc tên PostgreSQL không an toàn;
3. tạo database tạm;
4. chạy `pg_restore --exit-on-error --no-owner --no-privileges`;
5. xác minh migration history, public tables và core tables;
6. ghi migration/table/user/settings counts cùng thời gian chạy;
7. drop database tạm trên cả success, lỗi hoặc signal.

Drill yêu cầu database user có quyền tạo/drop database. Nó không yêu cầu dừng app vì không đụng live database hoặc live Private Drive state.

## 4. Restore bundle thật

Đây là thao tác phá hủy. Dừng application trước, giữ PostgreSQL chạy, rồi:

```bash
docker stop remotee_app

REMOTEE_RESTORE_CONFIRM=RESTORE \
REMOTEE_POSTGRES_CONTAINER=remotee_postgres \
REMOTEE_APP_CONTAINER=remotee_app \
REMOTEE_DATABASE_USER=tuandvm \
REMOTEE_DATABASE_NAME=benzen-database \
REMOTEE_WORKSPACE_ROOT=/home/ubuntu/Workspace \
./tools/restore-remotee.sh /secure/backups/remotee/<timestamp>
```

Sau restore:

1. chạy migrator của đúng release sẽ khởi động;
2. start app và chờ readiness/health;
3. xác minh login, settings, files/Private Drive, Docker stacks và audit;
4. kiểm build metadata đúng release;
5. lưu command output, thời gian bắt đầu/kết thúc, checksum bundle và người phê duyệt làm evidence.

Không đặt `REMOTEE_ALLOW_RUNNING_APP=true` trong production. Cờ này chỉ dành cho môi trường drill cô lập đã được kiểm soát.

## 5. RPO, RTO và điều kiện đạt

Mỗi drill record cần có:

- artifact timestamp và checksum;
- engine/database hoặc bundle source;
- thời gian queue, start, finish;
- restore duration;
- target tạm đã cleanup;
- số migration/table hoặc validation query tương ứng;
- kết quả `succeeded`/`failed` và lỗi đầy đủ;
- owner xử lý nếu vượt RTO hoặc artifact lỗi.

RPO thực tế bằng tuổi của backup thành công mới nhất có drill pass, không phải chỉ tuổi của backup mới nhất. RTO chỉ được coi là chứng minh sau khi có restore/drill thành công trên hạ tầng tương đương production.

Nếu checksum mismatch, artifact thiếu, cleanup lỗi hoặc validation query thất bại, coi backup đó là không dùng được; giữ artifact để điều tra, tạo backup mới và chạy lại drill trước change window.
