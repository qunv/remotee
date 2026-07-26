(() => {
  'use strict';

  const languageStorageKey = 'server-manager-language';
  const supportedLanguages = Object.freeze(['vi', 'en']);

  // Vietnamese is the source language used by the current templates. English
  // entries are intentionally keyed by the exact Vietnamese UI text so new
  // screens can opt in without changing their markup structure.
  const dictionaries = Object.freeze({
    vi: Object.freeze({}),
    en: Object.freeze({
      'Ngôn ngữ': 'Language',
      'Ngôn ngữ giao diện': 'Interface language',
      'Tiếng Việt': 'Vietnamese',
      'Tiếng Anh': 'English',
      'Chọn ngôn ngữ hiển thị cho Server Manager.': 'Choose the display language for Server Manager.',
      'Tìm kiếm hoặc chạy lệnh…': 'Search or run a command…',
      'Tìm kiếm toàn hệ thống': 'Search across the system',
      'Tìm container, tệp, thành viên, cuộc trò chuyện, build…': 'Search containers, files, members, conversations, builds…',
      'Sẵn sàng': 'Ready',
      'Xác nhận thao tác': 'Confirm action',
      'Quay lại': 'Go back',
      'Thực hiện': 'Run action',
      'Đóng Command Palette': 'Close Command Palette',
      'Nhập lệnh như “restart postgres” hoặc “share UPDATE_LOG_CN.md”.': 'Try commands such as “restart postgres” or “share UPDATE_LOG_CN.md”.',
      'Chọn': 'Select',
      'Mở': 'Open',
      'Đóng': 'Close',
      'Tạo cổng nhận file an toàn': 'Create a secure file intake portal',
      'Người gửi chỉ có thể upload vào thư mục được chọn và không thể xem dữ liệu hiện có.': 'Senders can only upload to the selected folder and cannot view existing data.',
      'Thư mục nhận': 'Destination folder',
      'Chọn thư mục': 'Choose folder',
      'Chọn trực tiếp trong Samba Workspace bằng trình duyệt thư mục bên dưới.': 'Choose directly from Samba Workspace using the folder browser below.',
      'THƯ MỤC ĐANG DUYỆT': 'CURRENT FOLDER',
      'Thư mục gốc': 'Root folder',
      'Gốc': 'Root',
      'Thư mục cha': 'Parent folder',
      'Chọn thư mục này': 'Choose this folder',
      'Đang đọc thư mục…': 'Loading folders…',
      'Không có thư mục con': 'No subfolders',
      'Bạn vẫn có thể chọn thư mục hiện tại.': 'You can still choose the current folder.',
      'Không thể đọc thư mục': 'Could not load folder',
      'Phần mở rộng cho phép': 'Allowed extensions',
      'Tùy chọn': 'Optional',
      'Tạo cổng nhận file': 'Create a file intake portal',
      'Người gửi chỉ có thể upload vào thư mục bạn chọn và không thể xem dữ liệu hiện có.': 'Senders can only upload to the folder you choose and cannot view existing data.',
      'Thông tin yêu cầu': 'Request details',
      'Đặt tên, hướng dẫn và chọn chính xác thư mục nhận.': 'Name the request, add instructions, and choose the exact destination folder.',
      'Quy tắc upload': 'Upload rules',
      'Các trường có nhãn “Tùy chọn” có thể để trống.': 'Fields labeled “Optional” can be left blank.',
      'Nhận diện thương hiệu': 'Branding',
      'Tùy chọn · Mặc định dùng logo lục giác của Server Manager.': 'Optional · Uses the Server Manager hexagon logo by default.',
      'Yêu cầu thông tin người gửi': 'Require sender details',
      'Người gửi phải nhập họ tên và email trước khi upload.': 'Senders must enter their name and email before uploading.',
      'Ứng dụng được quản lý': 'Managed applications',
      'Cấu hình, deploy và theo dõi theo phiên bản': 'Configure, deploy, and track versions',
      'Compose được phát hiện': 'Discovered Compose projects',
      'Chưa được Server Manager quản lý': 'Not yet managed by Server Manager',
      'Các project đang chạy qua Docker Compose nhưng chưa có cấu hình và lịch sử phiên bản trong hệ thống.': 'Projects running through Docker Compose without configuration or version history in the system.',
      'Để trống để chấp nhận mọi loại file.': 'Leave blank to accept all file types.',
      'Để trống nếu không cần': 'Leave blank if not needed',
      'Không điền thì người gửi không cần mật khẩu.': 'Leave blank so senders do not need a password.',
      'Nhập 0 để không giới hạn.': 'Enter 0 for no limit.',
      'Hết hạn': 'Expires',
      'Để trống để link không tự hết hạn.': 'Leave blank so the link does not expire automatically.',
      'Tên thương hiệu': 'Brand name',
      'URL logo': 'Logo URL',
      'Logo xem trước': 'Logo preview',
      'Để trống sẽ dùng logo lục giác mặc định của Server Manager.': 'Leave blank to use the default Server Manager hexagon logo.',
      'Huỷ': 'Cancel',
      'Tạo link File Request': 'Create File Request link',
      'Đang tạo link…': 'Creating link…',
      'Tạo yêu cầu khác': 'Create another request',
      'Đang khôi phục phiên đăng nhập…': 'Restoring your session…',
      'Đang xác thực và mở lại trang bạn vừa sử dụng.': 'Authenticating and reopening your previous page.',
      'Đăng nhập hệ thống': 'System sign in',
      'Nhập thông tin tài khoản để tiếp tục vào bảng điều khiển.': 'Enter your account details to continue to the control panel.',
      'Tên đăng nhập': 'Username',
      'Nhập tên đăng nhập': 'Enter your username',
      'Mật khẩu': 'Password',
      'Nhập mật khẩu': 'Enter your password',
      'Nhớ tên đăng nhập trên thiết bị này': 'Remember username on this device',
      'Đăng nhập': 'Sign in',
      'Đăng xuất': 'Sign out',
      'Trung tâm điều khiển bảo mật': 'Secure control center',
      'Mọi dịch vụ máy chủ.': 'Every server service.',
      'Một nơi quản lý.': 'One place to manage.',
      'Theo dõi tài nguyên, vận hành container và quản lý dữ liệu nội bộ trên một nền tảng thống nhất.': 'Monitor resources, operate containers, and manage internal data from one unified platform.',
      'Kết nối được bảo vệ và phiên đăng nhập được mã hoá': 'Protected connection and encrypted session',
      'Tổng quan': 'Overview',
      'Docker containers': 'Docker containers',
      'Tệp Samba': 'Samba files',
      'Tệp và chia sẻ': 'Files and sharing',
      'Nhắn tin': 'Messages',
      'Thành viên': 'Members',
      'Người dùng': 'Users',
      'Nhật ký hoạt động': 'Activity log',
      'Hồ sơ của tôi': 'My profile',
      'Cài đặt': 'Settings',
      'Điều hướng chính': 'Main navigation',
      'Làm mới': 'Refresh',
      'Giao diện tối': 'Dark mode',
      'Giao diện sáng': 'Light mode',
      'Chuyển sang giao diện sáng': 'Switch to light mode',
      'Chuyển sang giao diện tối': 'Switch to dark mode',
      '● Đang kiểm tra Docker': '● Checking Docker',
      'Đang kiểm tra Docker': 'Checking Docker',
      'Thông báo': 'Notifications',
      'Tin nhắn': 'Messages',
      'Bạn bè': 'Friends',
      'Người liên hệ': 'Contacts',
      'Mở bảng bạn bè': 'Open friends panel',
      'Mở danh sách đầy đủ': 'Open full list',
      'Xem tất cả tin nhắn': 'View all messages',
      'Xem toàn bộ': 'View all',
      'Chưa có cuộc trò chuyện': 'No conversations yet',
      'Chưa có bạn bè': 'No friends yet',
      'Gửi lời mời từ trang cá nhân của một thành viên.': 'Send a request from a member profile.',
      'Lời mời kết bạn': 'Friend requests',
      'Không có lời mời kết bạn nào.': 'No friend requests.',
      'Hoạt động mới': 'Recent activity',
      'Trạng thái hoạt động': 'Activity status',
      'Đang đồng bộ…': 'Syncing…',
      'Hiển thị trạng thái hoạt động': 'Show activity status',
      'Cho phép bạn bè thấy khi bạn đang hoạt động': 'Allow friends to see when you are active',
      'Tìm người liên hệ': 'Search contacts',
      'Cuộc trò chuyện': 'Conversation',
      'Cửa sổ trò chuyện thu nhỏ': 'Compact chat window',
      'Các cuộc trò chuyện đã thu nhỏ': 'Minimized conversations',
      'Mở cuộc trò chuyện đầy đủ': 'Open full conversation',
      'Thu nhỏ thành bong bóng': 'Minimize to bubble',
      'Thu nhỏ cuộc trò chuyện thành bong bóng': 'Minimize conversation to bubble',
      'Đóng trò chuyện': 'Close chat',
      'Nhập tin nhắn…': 'Type a message…',
      'Gửi tin nhắn': 'Send message',
      'Chọn ảnh, video hoặc tệp từ thiết bị': 'Choose an image, video, or file from this device',
      'Đính kèm ảnh, video hoặc tệp từ thiết bị': 'Attach an image, video, or file from this device',
      'Chọn tệp từ Samba': 'Choose a file from Samba',
      'Đính kèm tệp từ Samba': 'Attach a file from Samba',
      'Chọn tệp Samba': 'Choose Samba file',
      'Đường dẫn Samba': 'Samba path',
      'Đang tải…': 'Loading…',
      'Đang tải tin nhắn…': 'Loading messages…',
      'Đóng': 'Close',
      'Huỷ': 'Cancel',
      'Lưu thay đổi': 'Save changes',
      'Tải xuống': 'Download',
      'Tải image': 'Pull image',
      'Tạo container': 'Create container',
      'Tạo container mới': 'Create a new container',
      'Tên container': 'Container name',
      'Lệnh shell (tuỳ chọn)': 'Shell command (optional)',
      'Biến môi trường (mỗi dòng một biến)': 'Environment variables (one per line)',
      'Ánh xạ port (mỗi dòng một port)': 'Port mappings (one per line)',
      'Khởi động ngay sau khi tạo': 'Start immediately after creation',
      'Không tự khởi động lại': 'Do not restart automatically',
      'Thêm image từ registry': 'Pull image from registry',
      'Image cần tải': 'Image to pull',
      'Image sẽ được tải từ registry mà Docker Engine đang cấu hình.': 'The image will be pulled from the registry configured in Docker Engine.',
      'Image nguồn': 'Source image',
      'Tag mới': 'New tag',
      'Docker không sửa nội dung image; thao tác này thêm hoặc thay thế tag trỏ tới image hiện có.': 'Docker does not modify image contents; this action adds or replaces a tag pointing to the existing image.',
      'Thêm người dùng': 'Add user',
      'Họ tên hiển thị': 'Display name',
      'Vai trò': 'Role',
      'Viewer — chỉ xem': 'Viewer — read only',
      'Operator — vận hành Docker': 'Operator — manage Docker',
      'Admin — toàn quyền': 'Admin — full access',
      'Tài khoản đang hoạt động': 'Account is active',
      'Thông tin cá nhân': 'Personal information',
      'Ngày sinh': 'Date of birth',
      'Quê quán': 'Hometown',
      'Học vấn': 'Education',
      'Giới thiệu bản thân': 'About',
      'Trường, chuyên ngành hoặc trình độ học vấn': 'School, major, or education level',
      'Một vài dòng giới thiệu về thành viên': 'A short introduction about this member',
      'Tối thiểu 4 ký tự': 'At least 4 characters',
      'Mật khẩu sẽ được băm trước khi lưu.': 'The password will be hashed before storage.',
      'Quyền truy cập site': 'Site access',
      'Admin luôn có quyền vào mọi site. Các vai trò khác chỉ truy cập site được chọn.': 'Admins always have access to every site. Other roles can access only selected sites.',
      'Lưu người dùng': 'Save user',
      'Thêm site': 'Add site',
      'Mã site': 'Site key',
      'Tên hiển thị': 'Display name',
      'Địa chỉ site (tuỳ chọn)': 'Site URL (optional)',
      'Site đang hoạt động': 'Site is active',
      'Lưu site': 'Save site',
      'Tạo thư mục': 'Create folder',
      'Tên thư mục': 'Folder name',
      'Không dùng ký tự': 'Do not use the characters',
      'trong tên.': 'in the name.',
      'Thông tin chi tiết': 'Details',
      'Đang đọc thông tin…': 'Reading information…',
      'Thư mục lớn có thể cần thêm thời gian để thống kê.': 'Large folders may take longer to analyze.',
      'Link chia sẻ': 'Share link',
      'Tạo link': 'Create link',
      'Tạo link chia sẻ': 'Create share link',
      'Tệp đang chia sẻ': 'Sharing item',
      'Ai có thể truy cập': 'Who can access',
      'Bất kỳ ai nhận được link': 'Anyone with the link',
      'Chỉ tài khoản được chỉ định': 'Only specified accounts',
      'Chọn người nhận': 'Choose recipients',
      'Người nhận phải đăng nhập đúng tài khoản để mở link.': 'Recipients must sign in with the specified account to open the link.',
      'Tìm theo tên hoặc tài khoản…': 'Search by name or username…',
      'Tìm người nhận': 'Search recipients',
      'Link hết hạn sau': 'Link expires after',
      '24 giờ': '24 hours',
      '7 ngày': '7 days',
      '30 ngày': '30 days',
      'Bất kỳ ai nhận được link đều có thể xem thông tin công khai và tải nội dung cho đến khi link hết hạn hoặc bị thu hồi.': 'Anyone with the link can view public information and download content until the link expires or is revoked.',
      'Mở thử link': 'Open link',
      'Sao chép link': 'Copy link',
      'Thu hồi link': 'Revoke link',
      'Trình soạn thảo văn bản': 'Text editor',
      'Đang đọc nội dung tệp…': 'Reading file contents…',
      'Nội dung tệp': 'File contents',
      'Tệp UTF-8, tối đa 5 MB · Ctrl/Cmd + S để lưu': 'UTF-8 file, up to 5 MB · Ctrl/Cmd + S to save',
      'Xem ảnh': 'Image viewer',
      'Đang tải ảnh…': 'Loading image…',
      'Tải ảnh xuống': 'Download image',
      'Điều khiển ảnh': 'Image controls',
      'Thu nhỏ': 'Zoom out',
      'Phóng to': 'Zoom in',
      'Vừa khung': 'Fit to screen',
      'Trình phát video': 'Video player',
      'Đang tải video…': 'Loading video…',
      'Tải video xuống': 'Download video',
      'Bạn đang xem đến': 'You stopped at',
      '. Có muốn xem tiếp không?': '. Continue watching?',
      'Tiến độ này đã được đồng bộ từ database.': 'This progress was synchronized from the database.',
      'Phát từ đầu': 'Play from beginning',
      'Tiếp tục': 'Continue',
      'Dòng thời gian video': 'Video timeline',
      'Phát video': 'Play video',
      'Tua lùi 10 giây': 'Seek back 10 seconds',
      'Tua tới 10 giây': 'Seek forward 10 seconds',
      'Tắt tiếng': 'Mute',
      'Âm lượng': 'Volume',
      'Tốc độ': 'Speed',
      'Kích thước': 'Size',
      'Tự động': 'Automatic',
      'Thu nhỏ Picture-in-Picture': 'Open Picture-in-Picture',
      'Toàn màn hình': 'Fullscreen',
      'Mở toàn màn hình': 'Open fullscreen',
      'Video phát trực tiếp từ tệp gốc. Tuỳ chọn độ phân giải thay đổi kích thước hiển thị, không chuyển mã chất lượng video.': 'Video streams directly from the original file. Resolution options change display size without transcoding the video.',
      'Tuỳ chọn tệp': 'File options',
      'Giao diện': 'Appearance',
      'Giám sát': 'Monitoring',
      'Tài khoản': 'Account',
      'Không gian làm việc theo cách của bạn': 'Your workspace, your way',
      'Cài đặt cá nhân được đồng bộ với database': 'Personal settings are synchronized with the database',
      'Các nhóm cài đặt': 'Settings groups',
      'Màu sắc và bố cục': 'Colors and layout',
      'Tần suất và cảnh báo': 'Refresh rates and alerts',
      'Git repository theo project': 'Git repositories by project',
      'Hồ sơ và khôi phục': 'Profile and recovery',
      'Thay đổi được áp dụng ngay trên toàn bộ Server Manager.': 'Changes are applied immediately across Server Manager.',
      'Cá nhân': 'Personal',
      'Chế độ hiển thị': 'Display mode',
      'Có thể tự đi theo giao diện hệ điều hành.': 'Can automatically follow the operating system appearance.',
      'Sáng': 'Light',
      'Tối': 'Dark',
      'Hệ thống': 'System',
      'Màu chủ đạo': 'Accent color',
      'Màu này được dùng cho nút, liên kết và trạng thái đang chọn.': 'This color is used for buttons, links, and selected states.',
      'Xanh dương': 'Blue',
      'Chàm': 'Indigo',
      'Tím': 'Violet',
      'Ngọc lục bảo': 'Emerald',
      'Hổ phách': 'Amber',
      'Hồng': 'Rose',
      'Mật độ giao diện': 'Interface density',
      'Thu gọn khoảng cách để hiển thị nhiều dữ liệu hơn.': 'Reduce spacing to display more data.',
      'Thoải mái': 'Comfortable',
      'Gọn': 'Compact',
      'Giảm chuyển động': 'Reduce motion',
      'Tắt phần lớn hiệu ứng và animation.': 'Disable most effects and animations.',
      'Hiện danh sách liên hệ': 'Show contacts panel',
      'Giữ panel bạn bè ở cạnh phải trên màn hình lớn.': 'Keep the friends panel on the right side of large screens.',
      'Nhịp cập nhật và ngưỡng cảnh báo': 'Refresh rates and alert thresholds',
      'Cân bằng giữa độ tức thời và tài nguyên trình duyệt.': 'Balance responsiveness and browser resource usage.',
      'CPU, RAM, disk và network.': 'CPU, RAM, disk, and network.',
      'Build log và trạng thái tiến trình.': 'Build logs and process status.',
      'Kiểm tra sức khoẻ nền': 'Background health check',
      'Khi không đứng ở Dashboard.': 'When the Dashboard is not open.',
      'Ngưỡng cảnh báo': 'Warning threshold',
      'Ngưỡng nguy cấp': 'Critical threshold',
      'Áp dụng chung cho CPU, RAM, I/O đĩa và dung lượng đĩa. Ngưỡng nguy cấp luôn phải cao hơn ngưỡng cảnh báo.': 'Applies to CPU, RAM, disk I/O, and disk usage. The critical threshold must always be higher than the warning threshold.',
      'Git pull theo từng project': 'Git pull by project',
      'URL được chọn theo thư mục làm việc trong container. Project cụ thể hơn sẽ được ưu tiên.': 'The URL is selected by the container working directory. More specific projects take priority.',
      'Toàn server': 'Server-wide',
      'Chỉ tài khoản Admin mới có thể xem và thay đổi cấu hình repository.': 'Only Admin accounts can view and change repository configuration.',
      'Không đặt token trực tiếp trong URL. Repository riêng tư tiếp tục dùng': 'Do not put tokens directly in URLs. Private repositories continue to use',
      'trong môi trường Docker.': 'in the Docker environment.',
      'Lưu cấu hình Git': 'Save Git configuration',
      'Tài khoản và khôi phục': 'Account and recovery',
      'Các thao tác nhanh cho không gian làm việc hiện tại.': 'Quick actions for the current workspace.',
      'Mở hồ sơ': 'Open profile',
      'Khôi phục mặc định': 'Restore defaults',
      'Khôi phục cài đặt mặc định cho tài khoản trên mọi thiết bị.': 'Restore default settings for this account on every device.',
      'Khôi phục': 'Restore',
      'Biểu đồ tải hệ thống': 'System load charts',
      '30 mẫu gần nhất': 'Latest 30 samples',
      'Tải tài nguyên': 'Resource load',
      'Lịch sử phần trăm tải CPU, RAM và disk': 'CPU, RAM, and disk load percentage history',
      'Lưu lượng mạng': 'Network traffic',
      'Lịch sử tốc độ download và upload': 'Download and upload speed history',
      'Bây giờ': 'Now',
      'Tải CPU': 'CPU load',
      'RAM sử dụng': 'RAM usage',
      'RAM đang sử dụng': 'RAM in use',
      'Disk sử dụng': 'Disk usage',
      'Dung lượng đĩa đang sử dụng': 'Disk space in use',
      'Tải I/O disk': 'Disk I/O load',
      'Tải đĩa': 'Disk load',
      'Tốc độ nhận / gửi': 'Receive / send rate',
      'Đã nhận': 'Received',
      'Đã gửi': 'Sent',
      'Thông tin máy chủ': 'Server information',
      'Thời gian hoạt động': 'Uptime',
      'Quyền truy cập': 'Access',
      'Trạng thái': 'Status',
      'Tài nguyên': 'Resources',
      'Đang chạy': 'Running',
      'Đang kiểm tra': 'Checking',
      'Đang kiểm tra…': 'Checking…',
      'Đang lấy dữ liệu': 'Fetching data',
      'Đang lấy mẫu': 'Collecting sample',
      'Đang tải': 'Loading',
      'Chưa cập nhật': 'Not updated yet',
      'Thao tác container chỉ khả dụng cho admin và operator. Chế độ chỉ đọc sẽ chặn mọi thay đổi.': 'Container actions are available only to admins and operators. Read-only mode blocks all changes.',
      '+ Tạo container': '+ Create container',
      '+ Thêm image': '+ Add image',
      'Theo dõi và điều khiển workload trực tiếp từ Docker Engine.': 'Monitor and control workloads directly from Docker Engine.',
      'Tìm theo container hoặc image': 'Search by container or image',
      'workload được phát hiện': 'workloads detected',
      'Thao tác': 'Actions',
      'Đang tải containers…': 'Loading containers…',
      'Tải image mới, cập nhật tag và xoá image không còn cần thiết.': 'Pull new images, update tags, and remove images that are no longer needed.',
      'Tìm theo image hoặc tag': 'Search by image or tag',
      'image được phát hiện': 'images detected',
      'Đang tải images…': 'Loading images…',
      'Quản lý tệp': 'File manager',
      'Duyệt Samba, kéo thả giữa các thư mục trên web, kéo từ máy tính vào để tải lên và kéo ra ngoài để tải xuống.': 'Browse Samba, drag between web folders, upload from your computer, and drag files out to download.',
      'Chọn ổ đĩa': 'Choose drive',
      'Ổ đĩa': 'Drive',
      '＋ Ổ máy này': '＋ This computer',
      'Cấp quyền truy cập một ổ đĩa hoặc thư mục trên máy này': 'Grant access to a drive or folder on this computer',
      '↻ Quét ổ': '↻ Rescan drives',
      'Quét lại ổ đĩa trên server': 'Rescan drives on the server',
      '⇧ Tải tệp lên': '⇧ Upload files',
      '⇧ Tải thư mục lên': '⇧ Upload folder',
      '+ Thư mục': '+ Folder',
      '↑ Lên thư mục': '↑ Up one folder',
      'Đường dẫn thư mục': 'Folder path',
      'Danh sách': 'List',
      'Lưới': 'Grid',
      'Kiểu hiển thị tệp': 'File view mode',
      'Xem dạng danh sách': 'List view',
      'Xem dạng lưới': 'Grid view',
      'Tên': 'Name',
      'Loại': 'Type',
      'Dung lượng': 'Size',
      'Tuỳ chọn': 'Options',
      'Đang tải tệp…': 'Loading files…',
      'Thả để tải lên': 'Drop to upload',
      'Tệp sẽ được tải vào thư mục hiện tại.': 'Files will be uploaded to the current folder.',
      'Đang chuẩn bị tải lên…': 'Preparing upload…',
      'Ⅱ Tạm dừng': 'Ⅱ Pause',
      '▶ Tiếp tục': '▶ Resume',
      '× Huỷ': '× Cancel',
      'Huỷ thao tác sao chép hoặc cắt': 'Cancel copy or cut operation',
      '⧉ Dán vào đây': '⧉ Paste here',
      '+ Cuộc trò chuyện': '+ Conversation',
      'Trao đổi trực tiếp, lập nhóm và chia sẻ tệp an toàn giữa các tài khoản.': 'Message directly, create groups, and securely share files between accounts.',
      'Danh sách cuộc trò chuyện': 'Conversation list',
      'Tìm cuộc trò chuyện': 'Search conversations',
      'Chọn một cuộc trò chuyện': 'Choose a conversation',
      'Chọn một cuộc trò chuyện ở bên trái hoặc tạo cuộc trò chuyện mới.': 'Choose a conversation on the left or create a new one.',
      'Tin nhắn được hiển thị tại đây': 'Messages appear here',
      'Bắt đầu trao đổi': 'Start messaging',
      'Tạo cuộc trò chuyện': 'Create conversation',
      'Chọn một người để nhắn riêng, hoặc chọn từ hai người để tạo nhóm.': 'Choose one person for a direct message, or choose two or more people to create a group.',
      'Tìm người dùng': 'Search users',
      'Tên hoặc tài khoản': 'Name or username',
      'Tên nhóm': 'Group name',
      'Ví dụ: Nhóm vận hành': 'Example: Operations team',
      'Tệp máy': 'Device file',
      'Gửi': 'Send',
      '+ Thêm người dùng': '+ Add user',
      'Tìm theo tên, quê quán, học vấn…': 'Search by name, hometown, education…',
      'Tìm và xem trang cá nhân của các thành viên đang hoạt động.': 'Find and view profiles of active members.',
      'Đang tải danh bạ thành viên…': 'Loading member directory…',
      '+ Thêm site': '+ Add site',
      'Tạo tài khoản, phân vai và cấp quyền vào từng site.': 'Create accounts, assign roles, and grant access to individual sites.',
      'Tổng quan phân quyền': 'Access overview',
      'Tổng tài khoản': 'Total accounts',
      'Đang hoạt động': 'Active',
      'Quản trị viên': 'Administrators',
      'Site được cấp': 'Granted sites',
      'Nguyên tắc quyền': 'Access rules',
      'Admin quản lý access và có quyền mọi site; operator vận hành Docker, viewer chỉ có thể quan sát.': 'Admins manage access and can use every site; operators manage Docker, while viewers can only observe.',
      'Khai báo site một lần, rồi cấp quyền trực tiếp trong hồ sơ người dùng.': 'Define each site once, then grant access directly in user profiles.',
      'Site được quản lý': 'Managed sites',
      'Đang tải người dùng…': 'Loading users…',
      'Đang tải site…': 'Loading sites…',
      'Hồ sơ thành viên': 'Member profile',
      'Thông tin cá nhân trong đội ngũ.': 'Personal information within the team.',
      'Đổi ảnh đại diện': 'Change avatar',
      'Xóa ảnh đại diện': 'Remove avatar',
      'Đổi ảnh bìa': 'Change cover photo',
      'Chọn ảnh bìa': 'Choose cover photo',
      'Xóa ảnh bìa': 'Remove cover photo',
      'Chi tiết cá nhân': 'Personal details',
      'Họ và tên': 'Full name',
      'Tỉnh/thành phố hoặc quê quán': 'Province, city, or hometown',
      'Chia sẻ đôi điều về bản thân': 'Share something about yourself',
      'Thông tin này được hiển thị cho các thành viên trong hệ thống.': 'This information is visible to members in the system.',
      'Cập nhật hồ sơ': 'Update profile',
      'Giới thiệu': 'About',
      'Thành viên chưa bổ sung lời giới thiệu.': 'This member has not added an introduction yet.',
      'Đổi mật khẩu': 'Change password',
      'Mật khẩu hiện tại': 'Current password',
      'Mật khẩu mới': 'New password',
      'Xác nhận mật khẩu': 'Confirm password',
      'Dùng ít nhất 8 ký tự và không đặt lại mật khẩu đang sử dụng.': 'Use at least 8 characters and do not reuse the current password.',
      'Phiên đăng nhập hiện tại vẫn được giữ sau khi đổi thành công.': 'The current session remains active after a successful change.',
      'sự kiện gần nhất được ghi nhận từ các thao tác quản trị.': 'latest events recorded from administrative actions.',
      'Đang tải nhật ký…': 'Loading activity log…',
      'Trạng thái hiện tại': 'Current status',
      'Trạng thái được đồng bộ từ microservice': 'Status synchronized from the microservice',
      '● Đang kết nối': '● Connecting',
      'Đồng bộ mỗi giây': 'Synchronized every second',
      'Thông tin build profile': 'Build profile information',
      'Chưa được tạo': 'Not created yet',
      'Bắt đầu': 'Start',
      'Đang kiểm tra toolchain và quyền truy cập source.': 'Checking the toolchain and source access.',
      'Chưa có tiến trình đang chạy': 'No process is currently running',
      'Sao chép log': 'Copy log',
      'Lịch sử build': 'Build history',
      'Đang tải lịch sử…': 'Loading history…',
      'Lịch sử tải firmware': 'Firmware download history',
      'Tải firmware': 'Download firmware',
      'Tệp': 'File',
      'Kết quả': 'Result',
      'Thời gian': 'Time',
      'Kết thúc': 'Finished',
      'Đang tải thông tin project…': 'Loading project information…',
      '0 lượt': '0 downloads',
      '1 giây': '1 second',
      '2 giây': '2 seconds',
      '3 giây': '3 seconds',
      '5 giây': '5 seconds',
      '10 giây': '10 seconds',
      '30 giây': '30 seconds',
      '60 giây': '60 seconds',
      'Chưa cập nhật': 'Not updated',
      'Không thể tải màn hình.': 'Unable to load the screen.'
    })
  });

  const dynamicPatterns = Object.freeze([
    [/^(\d+) mới$/u, '$1 new'],
    [/^(\d+) lời mời$/u, '$1 requests'],
    [/^(\d+) đang hoạt động$/u, '$1 online'],
    [/^(\d+) đã chọn$/u, '$1 selected'],
    [/^(\d+) dòng · (.+)$/u, '$1 lines · $2'],
    [/^(\d+) lượt$/u, '$1 downloads'],
    [/^(\d+) giờ gần đây$/u, 'Last $1 hours'],
    [/^(\d+) ngày gần đây$/u, 'Last $1 days'],
    [/^Đang tải (.+)…$/u, 'Loading $1…'],
    [/^Tìm theo (.+)$/u, 'Search by $1'],
    [/^Ví dụ: (.+)$/u, 'Example: $1']
  ]);

  const translatedAttributes = Object.freeze(['placeholder', 'title', 'aria-label']);
  const originalText = new WeakMap();
  const originalAttributes = new WeakMap();
  let currentLanguage = detectInitialLanguage();
  let translating = false;
  let observer = null;

  function normalizeLanguage(value) {
    const normalized = String(value || '').trim().toLowerCase();
    return supportedLanguages.includes(normalized) ? normalized : 'vi';
  }

  function detectInitialLanguage() {
    try {
      const direct = window.localStorage.getItem(languageStorageKey);
      if (supportedLanguages.includes(direct)) return direct;
      const settings = JSON.parse(window.localStorage.getItem('server-manager-ui-settings') || '{}');
      if (supportedLanguages.includes(settings.language)) return settings.language;
    } catch (_) { /* Use the browser locale below. */ }
    return String(navigator.language || '').toLowerCase().startsWith('en') ? 'en' : 'vi';
  }

  function compact(value) {
    return String(value || '').trim().replace(/\s+/gu, ' ');
  }

  function preserveWhitespace(source, translated) {
    const leading = String(source).match(/^\s*/u)?.[0] || '';
    const trailing = String(source).match(/\s*$/u)?.[0] || '';
    return `${leading}${translated}${trailing}`;
  }

  function translatePhrase(value, language = currentLanguage) {
    const source = String(value ?? '');
    if (language !== 'en') return source;
    const normalized = compact(source);
    if (!normalized) return source;
    const direct = dictionaries.en[normalized];
    if (direct) return preserveWhitespace(source, direct);
    for (const [pattern, replacement] of dynamicPatterns) {
      if (pattern.test(normalized)) return preserveWhitespace(source, normalized.replace(pattern, replacement));
    }
    return source;
  }

  function shouldSkipTextNode(node) {
    const parent = node.parentElement;
    if (!parent) return true;
    if (parent.closest('[data-i18n-ignore]')) return true;
    return ['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA'].includes(parent.tagName);
  }

  function translateTextNode(node) {
    if (shouldSkipTextNode(node)) return;
    const current = node.nodeValue || '';
    let source = originalText.get(node);
    if (currentLanguage === 'vi') {
      if (source !== undefined && current !== source) node.nodeValue = source;
      return;
    }
    if (source === undefined || translatePhrase(source, 'en') !== current) {
      source = current;
      originalText.set(node, source);
    }
    const translated = translatePhrase(source, 'en');
    if (translated !== current) node.nodeValue = translated;
  }

  function attributeSource(element, name, current) {
    let values = originalAttributes.get(element);
    if (!values) {
      values = new Map();
      originalAttributes.set(element, values);
    }
    let source = values.get(name);
    if (source === undefined || translatePhrase(source, 'en') !== current) {
      source = current;
      values.set(name, source);
    }
    return source;
  }

  function translateElementAttributes(element) {
    if (!(element instanceof Element) || element.closest('[data-i18n-ignore]')) return;
    const values = originalAttributes.get(element);
    for (const name of translatedAttributes) {
      if (!element.hasAttribute(name)) continue;
      const current = element.getAttribute(name) || '';
      if (currentLanguage === 'vi') {
        const source = values?.get(name);
        if (source !== undefined && source !== current) element.setAttribute(name, source);
        continue;
      }
      const source = attributeSource(element, name, current);
      const translated = translatePhrase(source, 'en');
      if (translated !== current) element.setAttribute(name, translated);
    }
  }

  function syncLanguageSelectors(root = document) {
    const selectors = [];
    if (root instanceof Element && root.matches('[data-language-select]')) selectors.push(root);
    if (root.querySelectorAll) selectors.push(...root.querySelectorAll('[data-language-select]'));
    selectors.forEach((select) => {
      if (select.value !== currentLanguage) select.value = currentLanguage;
    });
  }

  function translate(root = document) {
    if (!root || translating) return;
    translating = true;
    try {
      document.documentElement.lang = currentLanguage;
      if (root instanceof Element) translateElementAttributes(root);
      if (root.querySelectorAll) root.querySelectorAll('*').forEach(translateElementAttributes);

      const walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_TEXT,
        { acceptNode: (node) => shouldSkipTextNode(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }
      );
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(translateTextNode);
      syncLanguageSelectors(root);
    } finally {
      translating = false;
    }
  }

  function setLanguage(language, options = {}) {
    const next = normalizeLanguage(language);
    const changed = next !== currentLanguage;
    currentLanguage = next;
    if (options.persist !== false) {
      try { window.localStorage.setItem(languageStorageKey, next); } catch (_) { /* Optional cache. */ }
    }
    translate(document);
    if (changed && options.dispatch !== false) {
      document.dispatchEvent(new CustomEvent('server-manager-language-change', { detail: { language: next } }));
    }
    return next;
  }

  function startObserver() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver((mutations) => {
      if (translating) return;
      for (const mutation of mutations) {
        if (mutation.type === 'characterData') {
          translateTextNode(mutation.target);
          continue;
        }
        if (mutation.type === 'attributes') {
          translateElementAttributes(mutation.target);
          continue;
        }
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.TEXT_NODE) translateTextNode(node);
          else if (node.nodeType === Node.ELEMENT_NODE) translate(node);
        });
      }
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: translatedAttributes
    });
    translate(document);
  }

  window.ServerManagerI18n = Object.freeze({
    dictionaries,
    supportedLanguages,
    getLanguage: () => currentLanguage,
    setLanguage,
    t: (value, language = currentLanguage) => translatePhrase(value, normalizeLanguage(language)),
    translate
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  else startObserver();
})();
