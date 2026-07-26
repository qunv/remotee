# UI symbols and images

Thư mục này là nguồn tập trung cho icon và hình ảnh tĩnh của giao diện web.

- Dùng tên file dạng `kebab-case`, ví dụ `server-logo.svg` hoặc `empty-folder.webp`.
- Icon dùng lại nhiều nơi đặt trong `ui-icons.svg` dưới dạng `<symbol>`.
- Minh hoạ trạng thái riêng đặt thành file độc lập, ví dụ `error-404.svg`.
- Truy cập asset qua `/assets/symbol/<tên-file>`.
- Chỉ dùng tên file phẳng; không tạo thư mục con vì route hiện tại chỉ nhận một cấp.
- Ảnh do người dùng tải lên và nội dung Samba không đặt trong thư mục này.
- Biểu đồ và SVG sinh động theo dữ liệu có thể tiếp tục được tạo trong JavaScript/HTML.

## Asset hiện có

- `favicon.svg`: logo Server Manager.
- `ui-icons.svg`: sprite icon giao diện dùng chung.
- `error-404.svg`: minh hoạ cho trang hoặc phản hồi không tìm thấy tài nguyên.
