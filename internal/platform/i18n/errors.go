package i18n

import (
	"net/http"
	"strings"
	"unicode"
)

type localizedMessage struct {
	key string
	vi  string
	en  string
}

var localizedErrors = map[string]localizedMessage{
	"Mã ổ đĩa không hợp lệ.": {"files.invalidVolume", "Mã ổ đĩa không hợp lệ.", "The storage volume ID is invalid."},
	"Ổ đĩa không còn được kết nối hoặc chưa được mount trên server.":                       {"files.volumeUnavailable", "Ổ đĩa không còn được kết nối hoặc chưa được mount trên server.", "The storage volume is disconnected or not mounted on the server."},
	"Đường dẫn không hợp lệ.":                                                              {"files.invalidPath", "Đường dẫn không hợp lệ.", "The file path is invalid."},
	"Chỉ được sử dụng đường dẫn nằm trong thư mục share.":                                  {"files.pathOutsideRoot", "Chỉ được sử dụng đường dẫn nằm trong thư mục share.", "Only paths inside the shared workspace are allowed."},
	"Không thể thao tác trên thư mục gốc.":                                                 {"files.rootMutationDenied", "Không thể thao tác trên thư mục gốc.", "The workspace root cannot be modified."},
	"Đường dẫn có tên tệp hoặc thư mục không hợp lệ.":                                      {"files.invalidPathName", "Đường dẫn có tên tệp hoặc thư mục không hợp lệ.", "The path contains an invalid file or folder name."},
	"Không tìm thấy tệp hoặc thư mục.":                                                     {"files.notFound", "Không tìm thấy tệp hoặc thư mục.", "The file or folder was not found."},
	"Không hỗ trợ thao tác qua symbolic link.":                                             {"files.symlinkDenied", "Không hỗ trợ thao tác qua symbolic link.", "Operations through symbolic links are not supported."},
	"Không thể đọc đường dẫn trong File Workspace.":                                        {"files.pathReadFailed", "Không thể đọc đường dẫn trong File Workspace.", "Unable to read the path in File Workspace."},
	"Đường dẫn đã chọn không phải thư mục.":                                                {"files.destinationNotDirectory", "Đường dẫn đã chọn không phải thư mục.", "The selected path is not a folder."},
	"Không thể đọc nội dung thư mục trong File Workspace.":                                 {"files.directoryReadFailed", "Không thể đọc nội dung thư mục trong File Workspace.", "Unable to read the folder contents in File Workspace."},
	"Vai trò hiện tại chỉ có quyền xem và tải tệp.":                                        {"files.viewOnlyRole", "Vai trò hiện tại chỉ có quyền xem và tải tệp.", "The current role can only view and download files."},
	"Volume này chỉ cho phép đọc.":                                                         {"files.readOnlyVolume", "Volume này chỉ cho phép đọc.", "This storage volume is read-only."},
	"Chỉ có thể thao tác tệp hoặc thư mục thông thường.":                                   {"files.regularItemOnly", "Chỉ có thể thao tác tệp hoặc thư mục thông thường.", "Only regular files and folders can be modified."},
	"Tên hoặc đường dẫn tệp không hợp lệ.":                                                 {"files.invalidNameOrPath", "Tên hoặc đường dẫn tệp không hợp lệ.", "The file name or path is invalid."},
	"Tên thư mục không hợp lệ.":                                                            {"files.invalidFolderName", "Tên thư mục không hợp lệ.", "The folder name is invalid."},
	"Tên này đã tồn tại trong thư mục.":                                                    {"files.nameExists", "Tên này đã tồn tại trong thư mục.", "An item with this name already exists in the folder."},
	"Nội dung đã nằm trong thư mục đích.":                                                  {"files.alreadyInDestination", "Nội dung đã nằm trong thư mục đích.", "The item is already in the destination folder."},
	"Không thể di chuyển thư mục vào chính nó hoặc thư mục con của nó.":                    {"files.invalidMoveDestination", "Không thể di chuyển thư mục vào chính nó hoặc thư mục con của nó.", "A folder cannot be moved into itself or one of its descendants."},
	"Không thể sao chép thư mục vào chính nó hoặc thư mục con của nó.":                     {"files.invalidCopyDestination", "Không thể sao chép thư mục vào chính nó hoặc thư mục con của nó.", "A folder cannot be copied into itself or one of its descendants."},
	"Thư mục đích đã có nội dung cùng tên.":                                                {"files.destinationNameExists", "Thư mục đích đã có nội dung cùng tên.", "The destination already contains an item with the same name."},
	"Không thể đổi tên tệp hoặc thư mục.":                                                  {"files.renameFailed", "Không thể đổi tên tệp hoặc thư mục.", "Unable to rename the file or folder."},
	"Không thể di chuyển tệp hoặc thư mục.":                                                {"files.moveFailed", "Không thể di chuyển tệp hoặc thư mục.", "Unable to move the file or folder."},
	"Không thể sao chép tệp hoặc thư mục.":                                                 {"files.copyFailed", "Không thể sao chép tệp hoặc thư mục.", "Unable to copy the file or folder."},
	"Không thể chuyển nội dung vào thùng rác.":                                             {"files.trashFailed", "Không thể chuyển nội dung vào thùng rác.", "Unable to move the item to Trash."},
	"Không thể xoá tệp hoặc thư mục.":                                                      {"files.deleteFailed", "Không thể xoá tệp hoặc thư mục.", "Unable to delete the file or folder."},
	"Không thể tạo thư mục trong File Workspace.":                                          {"files.createFolderFailed", "Không thể tạo thư mục trong File Workspace.", "Unable to create the folder in File Workspace."},
	"Dữ liệu upload không hợp lệ.":                                                         {"files.invalidUpload", "Dữ liệu upload không hợp lệ.", "The upload data is invalid."},
	"Hãy chọn đúng một tệp để tải lên.":                                                    {"files.singleUploadRequired", "Hãy chọn đúng một tệp để tải lên.", "Select exactly one file to upload."},
	"Tên tệp tải lên không hợp lệ.":                                                        {"files.invalidUploadName", "Tên tệp tải lên không hợp lệ.", "The uploaded file name is invalid."},
	"Tệp vượt quá dung lượng upload cho phép.":                                             {"files.uploadTooLarge", "Tệp vượt quá dung lượng upload cho phép.", "The file exceeds the allowed upload size."},
	"Tên tệp đã tồn tại. Bạn có thể chọn ghi đè để lưu phiên bản cũ.":                      {"files.uploadConflict", "Tên tệp đã tồn tại. Bạn có thể chọn ghi đè để lưu phiên bản cũ.", "A file with this name already exists. You can overwrite it after preserving the current version."},
	"Không thể ghi đè vì tên này đang được dùng bởi thư mục.":                              {"files.overwriteFolderDenied", "Không thể ghi đè vì tên này đang được dùng bởi thư mục.", "The item cannot be overwritten because this name is used by a folder."},
	"Không thể hoàn tất upload tệp.":                                                       {"files.uploadFailed", "Không thể hoàn tất upload tệp.", "Unable to complete the file upload."},
	"Đường dẫn nguồn hoặc thư mục đích không hợp lệ.":                                      {"files.invalidTransfer", "Đường dẫn nguồn hoặc thư mục đích không hợp lệ.", "The source path or destination folder is invalid."},
	"Tệp văn bản vượt quá giới hạn 5 MB của trình soạn thảo.":                              {"files.textTooLarge", "Tệp văn bản vượt quá giới hạn 5 MB của trình soạn thảo.", "The text file exceeds the editor's 5 MB limit."},
	"Không thể đọc nội dung tệp.":                                                          {"files.textReadFailed", "Không thể đọc nội dung tệp.", "Unable to read the file contents."},
	"Tệp không phải văn bản UTF-8 hoặc chứa dữ liệu nhị phân.":                             {"files.notUtf8Text", "Tệp không phải văn bản UTF-8 hoặc chứa dữ liệu nhị phân.", "The file is not UTF-8 text or contains binary data."},
	"Dữ liệu lưu tệp không hợp lệ.":                                                        {"files.invalidTextWrite", "Dữ liệu lưu tệp không hợp lệ.", "The file save request is invalid."},
	"Nội dung phải là UTF-8 hợp lệ và không vượt quá 5 MB.":                                {"files.invalidTextContent", "Nội dung phải là UTF-8 hợp lệ và không vượt quá 5 MB.", "The content must be valid UTF-8 and no larger than 5 MB."},
	"Tệp đã được thay đổi bởi tiến trình hoặc người dùng khác. Hãy tải lại trước khi lưu.": {"files.revisionConflict", "Tệp đã được thay đổi bởi tiến trình hoặc người dùng khác. Hãy tải lại trước khi lưu.", "The file was changed by another process or user. Reload it before saving."},
	"Không thể hoàn tất lưu tệp.":                                                          {"files.textSaveFailed", "Không thể hoàn tất lưu tệp.", "Unable to save the file."},
	"Định dạng tệp này không được hỗ trợ bởi trình soạn thảo văn bản.":                     {"files.textFormatUnsupported", "Định dạng tệp này không được hỗ trợ bởi trình soạn thảo văn bản.", "This file format is not supported by the text editor."},
	"Định dạng tệp này không được phép chỉnh sửa.":                                         {"files.textEditDenied", "Định dạng tệp này không được phép chỉnh sửa.", "This file format cannot be edited."},
	"Không thể đọc thông tin tệp hoặc thư mục.":                                            {"files.infoReadFailed", "Không thể đọc thông tin tệp hoặc thư mục.", "Unable to read file or folder information."},
	"Chỉ hỗ trợ xem thông tin tệp hoặc thư mục thông thường.":                              {"files.infoRegularOnly", "Chỉ hỗ trợ xem thông tin tệp hoặc thư mục thông thường.", "Information is available only for regular files and folders."},
	"Chỉ có thể xem trước tệp media thông thường.":                                         {"files.mediaRegularOnly", "Chỉ có thể xem trước tệp media thông thường.", "Only regular media files can be previewed."},
	"Định dạng tệp này không hỗ trợ xem trước trực tiếp.":                                  {"files.previewUnsupported", "Định dạng tệp này không hỗ trợ xem trước trực tiếp.", "This file format does not support direct preview."},
	"Chỉ có thể tải tệp thông thường.":                                                     {"files.downloadRegularOnly", "Chỉ có thể tải tệp thông thường.", "Only regular files can be downloaded."},
	"Hãy chọn một thư mục để tải xuống.":                                                   {"files.archiveFolderRequired", "Hãy chọn một thư mục để tải xuống.", "Select a folder to download."},
	"Chỉ có thể nén và tải xuống thư mục thông thường.":                                    {"files.archiveRegularFolderOnly", "Chỉ có thể nén và tải xuống thư mục thông thường.", "Only regular folders can be archived and downloaded."},
	"Mã tiến trình nén không hợp lệ.":                                                      {"files.invalidArchiveJob", "Mã tiến trình nén không hợp lệ.", "The archive job ID is invalid."},
	"Không tìm thấy tiến trình nén ZIP.":                                                   {"files.archiveJobNotFound", "Không tìm thấy tiến trình nén ZIP.", "The ZIP archive job was not found."},
	"Tệp ZIP chưa sẵn sàng để tải xuống.":                                                  {"files.archiveNotReady", "Tệp ZIP chưa sẵn sàng để tải xuống.", "The ZIP file is not ready to download."},
	"Tệp ZIP tạm không còn tồn tại.":                                                       {"files.archiveMissing", "Tệp ZIP tạm không còn tồn tại.", "The temporary ZIP file no longer exists."},
	"Từ khoá tìm tệp phải có từ 2 đến 160 ký tự.":                                          {"files.invalidSearch", "Từ khoá tìm tệp phải có từ 2 đến 160 ký tự.", "The file search query must contain between 2 and 160 characters."},
	"Chỉ mục tìm kiếm chưa khả dụng. Hãy thử lại sau ít phút.":                             {"files.searchUnavailable", "Chỉ mục tìm kiếm chưa khả dụng. Hãy thử lại sau ít phút.", "The search index is not available yet. Try again in a few minutes."},
}

// LocalizeError converts a stable server error message into the language requested by the client.
// The returned key can be used by the UI to retranslate a cached response after a language change.
func LocalizeError(r *http.Request, message string) (string, string) {
	entry, ok := localizedErrors[message]
	if !ok {
		return message, ""
	}
	if RequestLanguage(r) == English {
		return entry.en, entry.key
	}
	return entry.vi, entry.key
}

// LocalizeHTTPError also provides a safe generic English fallback for legacy
// Vietnamese-only handlers. Specific messages remain preferred through localizedErrors.
func LocalizeHTTPError(r *http.Request, status int, message string) (string, string) {
	localized, key := LocalizeError(r, message)
	if key != "" || RequestLanguage(r) != English || !looksVietnamese(message) {
		return localized, key
	}
	switch status {
	case http.StatusBadRequest:
		return "The request is invalid.", "api.invalidRequest"
	case http.StatusUnauthorized:
		return "Authentication is required.", "api.unauthorized"
	case http.StatusForbidden:
		return "You do not have permission to perform this action.", "api.forbidden"
	case http.StatusNotFound:
		return "The requested resource was not found.", "api.notFound"
	case http.StatusConflict:
		return "The request conflicts with the current state.", "api.conflict"
	case http.StatusRequestEntityTooLarge:
		return "The request exceeds the allowed size.", "api.requestTooLarge"
	case http.StatusServiceUnavailable:
		return "The service is temporarily unavailable.", "api.serviceUnavailable"
	default:
		if status >= http.StatusInternalServerError {
			return "An internal error occurred.", "api.internalError"
		}
		return "The request could not be completed.", "api.requestFailed"
	}
}

func looksVietnamese(value string) bool {
	if strings.TrimSpace(value) == "" {
		return false
	}
	for _, character := range value {
		if unicode.In(character, unicode.Latin) && character > unicode.MaxASCII {
			return true
		}
	}
	lower := strings.ToLower(value)
	for _, word := range []string{"không ", "đã ", "hãy ", "chỉ ", "tệp ", "thư mục", "người dùng", "mật khẩu", "yêu cầu"} {
		if strings.Contains(lower, word) {
			return true
		}
	}
	return false
}
