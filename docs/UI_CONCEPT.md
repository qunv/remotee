# Remotee UI concept

## Mục tiêu

UI Remotee dùng một concept duy nhất: **operations workspace**. Mỗi domain phải có cấu trúc, trạng thái và hành vi nhất quán để người dùng không phải học lại cách sử dụng ở từng màn hình.

## Cấu trúc source

Mỗi domain React nằm trong `ui/src/features/<domain>` và tách theo trách nhiệm:

- `<Domain>Page.tsx`: điều phối query, route bridge và state cấp màn hình;
- `<domain>-api.ts`: typed request/response contracts;
- `<domain>-model.ts` hoặc `<domain>-utils.ts`: pure functions và mapping;
- `components/`: component trình bày có thể kiểm thử độc lập;
- `hooks/`: lifecycle hoặc stateful behavior dùng lại trong domain;
- `<domain>-bridge.tsx`: compatibility mount/unmount khi domain chưa dùng React Router;
- `<domain>.css`: style chỉ dành cho domain.

Không đặt API calls, formatter, modal body và toàn bộ page layout trong cùng một file. Component trên khoảng 150-200 dòng phải được xem lại để tách theo chức năng.

## Shared primitives

Primitive dùng chung nằm trong `ui/src/components/ui`:

- `WorkspaceHeader`: eyebrow, title, description, meta và actions;
- `SegmentedTabs`: chuyển view/tab;
- `SearchField`: search input nhất quán;
- `QueryNotice`: lỗi query nhất quán;
- các primitive tiếp theo phải được thêm tại đây khi ít nhất hai domain dùng cùng interaction.

Không tạo abstraction chỉ để giảm vài dòng. Shared component phải giữ cùng semantics, accessibility và visual behavior giữa nhiều domain.

## Visual language

- Header: eyebrow uppercase → title → description → actions bên phải.
- Surface: dùng `panel`, `surface`, `surface-subtle`, `line` và shadow token hiện có.
- Button: primary cho hành động chính, secondary cho navigation/refresh, danger cho destructive action.
- Status: normal/success, warning, critical/danger và neutral; không tự tạo màu trạng thái riêng theo domain.
- Table: identity ở cột đầu, status ở giữa, actions ở cột cuối.
- Modal: title rõ ràng, mô tả tác động, nội dung cuộn được, actions cố định và destructive confirmation.
- Loading/error/empty: luôn có thông điệp rõ ràng và retry/action khi phù hợp.
- Icon: dùng Lucide React; icon trang trí phải `aria-hidden`.

## Interaction rules

- Fetch/cache/mutation dùng TanStack React Query.
- Sensitive mutation phải hỗ trợ security re-auth và retry đúng một lần.
- Destructive mutation phải có confirmation mô tả hậu quả.
- Viewer/read-only không được nhìn thấy control mutation.
- Escape đóng modal domain nhưng không được chặn modal security re-auth.
- Route, browser Back và command palette phải dùng cùng domain bridge.
- Domain xuất hiện ở nhiều surface như page, topbar quick center hoặc floating panel phải dùng chung query cache, model và presentation components; không tạo polling/state song song.

## Definition of done

Một domain chỉ hoàn tất khi:

1. API contracts typed;
2. page và component được tách theo trách nhiệm;
3. dùng shared primitives thay vì tạo pattern UI mới;
4. legacy template/style/renderer tương ứng đã xoá;
5. browser smoke kiểm tra route, loading, error, interaction và Back;
6. frontend, Go, race, Compose, standalone và domain smoke đều xanh;
7. commit riêng cho domain đã được tạo trước khi bắt đầu domain kế tiếp.
