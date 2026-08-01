package httpx

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"runtime/debug"
	"strings"
	"time"

	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

type contextKey string

const requestIDKey contextKey = "request-id"

type Error struct {
	Status  int
	Message string
	Code    string
	Fields  map[string]any
	Cause   error
}

func (e *Error) Error() string {
	if e.Cause != nil {
		return e.Message + ": " + e.Cause.Error()
	}
	return e.Message
}
func (e *Error) Unwrap() error        { return e.Cause }
func BadRequest(message string) error { return &Error{Status: http.StatusBadRequest, Message: message} }
func Unauthorized(message string) error {
	return &Error{Status: http.StatusUnauthorized, Message: message}
}
func Forbidden(message string) error { return &Error{Status: http.StatusForbidden, Message: message} }
func NotFound(message string) error  { return &Error{Status: http.StatusNotFound, Message: message} }
func Conflict(message string) error  { return &Error{Status: http.StatusConflict, Message: message} }
func ServiceUnavailable(message string, cause error) error {
	return &Error{Status: http.StatusServiceUnavailable, Message: message, Cause: cause}
}

type Handler func(http.ResponseWriter, *http.Request) error

func Adapt(handler Handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := handler(w, r); err != nil {
			WriteErrorFor(w, r, err)
		}
	}
}

func LimitRequestBody(maximum int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if maximum <= 0 || r.Body == nil {
				next.ServeHTTP(w, r)
				return
			}
			if r.ContentLength > maximum {
				w.Header().Set("Connection", "close")
				WriteErrorFor(w, r, &Error{Status: http.StatusRequestEntityTooLarge, Message: "Dữ liệu yêu cầu vượt quá giới hạn cho phép.", Code: "request_too_large"})
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, maximum)
			next.ServeHTTP(w, r)
		})
	}
}

const DefaultContentSecurityPolicy = "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; worker-src 'self' blob:; manifest-src 'self'"

func SecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("Content-Security-Policy", DefaultContentSecurityPolicy)
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
		next.ServeHTTP(w, r)
	})
}

func JSON(w http.ResponseWriter, status int, value any) error {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	return json.NewEncoder(w).Encode(value)
}
func OK(w http.ResponseWriter, value any) error { return JSON(w, http.StatusOK, value) }
func WriteError(w http.ResponseWriter, err error) {
	writeError(w, nil, err)
}

func WriteErrorFor(w http.ResponseWriter, r *http.Request, err error) {
	writeError(w, r, err)
}

func writeError(w http.ResponseWriter, r *http.Request, err error) {
	var appErr *Error
	if !errors.As(err, &appErr) {
		appErr = &Error{Status: http.StatusInternalServerError, Message: "Đã xảy ra lỗi nội bộ."}
	}
	message, messageKey := platformi18n.LocalizeHTTPError(r, appErr.Status, appErr.Message)
	if r != nil && (strings.HasPrefix(r.URL.Path, "/api/v1") || strings.HasPrefix(r.URL.Path, "/api/mcp/v1")) {
		code := appErr.Code
		if code == "" {
			code = http.StatusText(appErr.Status)
			code = strings.ToLower(strings.ReplaceAll(code, " ", "_"))
		}
		errorValue := map[string]any{"code": code, "message": message}
		if messageKey != "" {
			errorValue["messageKey"] = messageKey
		}
		if len(appErr.Fields) > 0 {
			errorValue["fields"] = appErr.Fields
		}
		_ = JSON(w, appErr.Status, map[string]any{
			"apiVersion": "v1", "error": errorValue,
			"meta": map[string]any{"requestId": RequestID(r)},
		})
		return
	}
	body := map[string]any{"error": message}
	if messageKey != "" {
		body["messageKey"] = messageKey
	}
	if appErr.Code != "" {
		body["code"] = appErr.Code
	}
	for key, value := range appErr.Fields {
		body[key] = value
	}
	_ = JSON(w, appErr.Status, body)
}

func DecodeJSON(r *http.Request, limit int64, dst any) error {
	if r.Body == nil {
		return BadRequest("Dữ liệu yêu cầu không hợp lệ.")
	}
	reader := io.Reader(r.Body)
	if limit > 0 {
		reader = io.LimitReader(r.Body, limit+1)
	}
	decoder := json.NewDecoder(reader)
	if err := decoder.Decode(dst); err != nil {
		return BadRequest("Dữ liệu yêu cầu không hợp lệ.")
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return BadRequest("Dữ liệu yêu cầu không hợp lệ.")
	}
	return nil
}

func RequireString(value string, max int, message string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" || (max > 0 && len([]rune(value)) > max) {
		return "", BadRequest(message)
	}
	return value, nil
}

func RequestID(r *http.Request) string { id, _ := r.Context().Value(requestIDKey).(string); return id }
func WithRequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimSpace(r.Header.Get("X-Request-ID"))
		if id == "" || len(id) > 128 {
			var b [12]byte
			_, _ = rand.Read(b[:])
			id = hex.EncodeToString(b[:])
		}
		w.Header().Set("X-Request-ID", id)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), requestIDKey, id)))
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
	bytes  int64
}

func (w *statusWriter) WriteHeader(code int) {
	if w.status == 0 {
		w.status = code
		w.ResponseWriter.WriteHeader(code)
	}
}
func (w *statusWriter) Write(p []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	n, err := w.ResponseWriter.Write(p)
	w.bytes += int64(n)
	return n, err
}
func (w *statusWriter) Flush() {
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}
func (w *statusWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	hijacker, ok := w.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, fmt.Errorf("response writer does not support hijacking")
	}
	return hijacker.Hijack()
}
func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func RequestLog(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		sw := &statusWriter{ResponseWriter: w}
		next.ServeHTTP(sw, r)
		status := sw.status
		if status == 0 {
			status = http.StatusOK
		}
		logger.Info("http request", "request_id", RequestID(r), "method", r.Method, "path", r.URL.Path, "status", status, "bytes", sw.bytes, "duration_ms", time.Since(started).Milliseconds(), "remote_ip", ClientIP(r, false))
	})
}
func Recover(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				logger.Error("http panic", "request_id", RequestID(r), "panic", fmt.Sprint(v), "stack", string(debug.Stack()))
				WriteErrorFor(w, r, &Error{Status: 500, Message: "Đã xảy ra lỗi nội bộ."})
			}
		}()
		next.ServeHTTP(w, r)
	})
}
func Chain(handler http.Handler, middleware ...func(http.Handler) http.Handler) http.Handler {
	for i := len(middleware) - 1; i >= 0; i-- {
		handler = middleware[i](handler)
	}
	return handler
}

func ClientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if forwarded := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-For"), ",")[0]); net.ParseIP(forwarded) != nil {
			return forwarded
		}
		if real := strings.TrimSpace(r.Header.Get("X-Real-IP")); net.ParseIP(real) != nil {
			return real
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && net.ParseIP(host) != nil {
		return host
	}
	if net.ParseIP(r.RemoteAddr) != nil {
		return r.RemoteAddr
	}
	return "127.0.0.1"
}
