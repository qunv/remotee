# Remotee naming conventions

Tài liệu này là nguồn chuẩn cho tên mới trong source và runtime hiện hành.

## Quy ước chính

| Phạm vi | Convention | Ví dụ |
|---|---|---|
| Tên sản phẩm | `Remotee` | tiêu đề UI, log, tài liệu |
| Slug | `remotee` | image, đường dẫn, storage key |
| Go module | `github.com/qunv/remotee` | import nội bộ |
| Biến môi trường ứng dụng | `REMOTEE_*` | `REMOTEE_DATABASE_PASSWORD` |
| Docker image | `remotee*` | `remotee:local`, `remotee-docker-proxy:local` |
| Container và network | `remotee_*` | `remotee_local_app`, `remotee_shared` |
| Đường dẫn quản lý | `/opt/remotee/*` | `/opt/remotee/stacks` |
| Browser storage/event namespace | `remotee-*` / `remotee:*` | `remotee-ui-settings` |
| File cấu hình | `config/remotee.json` | `REMOTEE_CONFIG_FILE` |

## Namespace được giữ riêng

Một process phụ chỉ dùng namespace riêng cho contract nội bộ của chính nó:

- `DOCKER_PROXY_*` cho Docker proxy;
- `OFFICE_PREVIEW_*` cho Office Preview worker;
- các biến tiêu chuẩn bên ngoài như `COMPOSE_PROJECT_NAME`, `POSTGRES_*`, `APP_BASE_URL`, `SMOKE_*` không bị đổi tên.

## Tương thích chuyển đổi

Source mới chỉ tạo tên `remotee`. Một số giá trị cũ vẫn được đọc tạm thời để không làm mất dữ liệu hoặc phá request từ UI đang cache:

- attachment chat đã lưu trong thư mục legacy;
- secret keep-marker từ phiên bản UI cũ;
- release snapshots, migration SQL đã phát hành và release-validation evidence.

Các ngoại lệ này phải được gắn rõ là `legacy` hoặc nằm trong artifact lịch sử. Không dùng chúng cho code hoặc cấu hình mới.

## Release

Không chỉnh sửa release directory đã freeze. Mọi thay đổi convention phải được build và freeze thành manifest `formatVersion: 2` mới. Production commands luôn yêu cầu `RELEASE_MANIFEST` rõ ràng, tránh vô tình deploy snapshot theo contract cũ.
