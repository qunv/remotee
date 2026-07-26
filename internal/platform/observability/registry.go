package observability

import (
	"bufio"
	"crypto/subtle"
	"fmt"
	"io"
	"net"
	"net/http"
	"runtime"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/qunv/server-manager/remotee/internal/platform/buildinfo"
)

type Registry struct {
	startedAt time.Time

	inFlight      atomic.Int64
	requests      atomic.Uint64
	responseBytes atomic.Uint64
	durationNanos atomic.Uint64
	statusClasses [6]atomic.Uint64
}

type Snapshot struct {
	StartedAt               time.Time         `json:"startedAt"`
	UptimeSeconds           float64           `json:"uptimeSeconds"`
	RequestsTotal           uint64            `json:"requestsTotal"`
	RequestsInFlight        int64             `json:"requestsInFlight"`
	ResponseBytesTotal      uint64            `json:"responseBytesTotal"`
	RequestDurationSeconds  float64           `json:"requestDurationSeconds"`
	ResponsesByStatusClass  map[string]uint64 `json:"responsesByStatusClass"`
	Goroutines              int               `json:"goroutines"`
	HeapAllocBytes          uint64            `json:"heapAllocBytes"`
	HeapObjects             uint64            `json:"heapObjects"`
	ProcessResidentSetBytes uint64            `json:"processResidentSetBytes,omitempty"`
}

func New() *Registry { return &Registry{startedAt: time.Now().UTC()} }

func (r *Registry) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		started := time.Now()
		r.inFlight.Add(1)
		defer r.inFlight.Add(-1)

		writer := &metricWriter{ResponseWriter: w}
		next.ServeHTTP(writer, request)
		status := writer.status
		if status == 0 {
			status = http.StatusOK
		}
		r.requests.Add(1)
		r.responseBytes.Add(uint64(max(writer.bytes, 0)))
		r.durationNanos.Add(uint64(time.Since(started)))
		class := status / 100
		if class >= 1 && class <= 5 {
			r.statusClasses[class].Add(1)
		}
	})
}

func (r *Registry) Snapshot() Snapshot {
	var memory runtime.MemStats
	runtime.ReadMemStats(&memory)
	now := time.Now().UTC()
	status := make(map[string]uint64, 5)
	for class := 1; class <= 5; class++ {
		status[strconv.Itoa(class)+"xx"] = r.statusClasses[class].Load()
	}
	return Snapshot{
		StartedAt: r.startedAt, UptimeSeconds: now.Sub(r.startedAt).Seconds(),
		RequestsTotal: r.requests.Load(), RequestsInFlight: r.inFlight.Load(),
		ResponseBytesTotal:     r.responseBytes.Load(),
		RequestDurationSeconds: float64(r.durationNanos.Load()) / float64(time.Second),
		ResponsesByStatusClass: status, Goroutines: runtime.NumGoroutine(),
		HeapAllocBytes: memory.HeapAlloc, HeapObjects: memory.HeapObjects,
		ProcessResidentSetBytes: residentSetBytes(),
	}
}

func (r *Registry) MetricsHandler(token string) http.Handler {
	token = strings.TrimSpace(token)
	return http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		if token == "" || !validMetricsToken(request, token) {
			w.Header().Set("WWW-Authenticate", `Bearer realm="metrics"`)
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = io.WriteString(w, r.prometheus())
	})
}

func validMetricsToken(request *http.Request, expected string) bool {
	provided := strings.TrimSpace(request.Header.Get("X-Metrics-Token"))
	if authorization := strings.TrimSpace(request.Header.Get("Authorization")); strings.HasPrefix(authorization, "Bearer ") {
		provided = strings.TrimSpace(strings.TrimPrefix(authorization, "Bearer "))
	}
	if len(provided) != len(expected) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(provided), []byte(expected)) == 1
}

func (r *Registry) prometheus() string {
	snapshot := r.Snapshot()
	build := buildinfo.Current()
	var output strings.Builder
	writeHelpType := func(name, help, kind string) {
		fmt.Fprintf(&output, "# HELP %s %s\n# TYPE %s %s\n", name, help, name, kind)
	}
	writeHelpType("remotee_build_info", "Build and release metadata.", "gauge")
	fmt.Fprintf(&output, "remotee_build_info{version=%q,commit=%q,build_time=%q,dirty=%q,go_version=%q} 1\n",
		promLabel(build.Version), promLabel(build.Commit), promLabel(build.BuildTime), strconv.FormatBool(build.Dirty), promLabel(build.GoVersion))
	writeHelpType("remotee_uptime_seconds", "Process uptime in seconds.", "gauge")
	fmt.Fprintf(&output, "remotee_uptime_seconds %.3f\n", snapshot.UptimeSeconds)
	writeHelpType("remotee_http_requests_total", "Completed HTTP requests.", "counter")
	fmt.Fprintf(&output, "remotee_http_requests_total %d\n", snapshot.RequestsTotal)
	writeHelpType("remotee_http_requests_in_flight", "Current in-flight HTTP requests.", "gauge")
	fmt.Fprintf(&output, "remotee_http_requests_in_flight %d\n", snapshot.RequestsInFlight)
	writeHelpType("remotee_http_response_bytes_total", "Total response body bytes.", "counter")
	fmt.Fprintf(&output, "remotee_http_response_bytes_total %d\n", snapshot.ResponseBytesTotal)
	writeHelpType("remotee_http_request_duration_seconds_sum", "Cumulative HTTP request duration in seconds.", "counter")
	fmt.Fprintf(&output, "remotee_http_request_duration_seconds_sum %.6f\n", snapshot.RequestDurationSeconds)
	writeHelpType("remotee_http_request_duration_seconds_count", "Completed requests included in the duration sum.", "counter")
	fmt.Fprintf(&output, "remotee_http_request_duration_seconds_count %d\n", snapshot.RequestsTotal)
	writeHelpType("remotee_http_responses_total", "HTTP responses by status class.", "counter")
	for _, class := range []string{"1xx", "2xx", "3xx", "4xx", "5xx"} {
		fmt.Fprintf(&output, "remotee_http_responses_total{class=%q} %d\n", class, snapshot.ResponsesByStatusClass[class])
	}
	writeHelpType("remotee_go_goroutines", "Current goroutine count.", "gauge")
	fmt.Fprintf(&output, "remotee_go_goroutines %d\n", snapshot.Goroutines)
	writeHelpType("remotee_go_heap_alloc_bytes", "Allocated heap bytes.", "gauge")
	fmt.Fprintf(&output, "remotee_go_heap_alloc_bytes %d\n", snapshot.HeapAllocBytes)
	writeHelpType("remotee_go_heap_objects", "Allocated heap object count.", "gauge")
	fmt.Fprintf(&output, "remotee_go_heap_objects %d\n", snapshot.HeapObjects)
	if snapshot.ProcessResidentSetBytes > 0 {
		writeHelpType("remotee_process_resident_memory_bytes", "Resident set size in bytes.", "gauge")
		fmt.Fprintf(&output, "remotee_process_resident_memory_bytes %d\n", snapshot.ProcessResidentSetBytes)
	}
	return output.String()
}

func promLabel(value string) string {
	value = strings.ReplaceAll(value, `\`, `\\`)
	value = strings.ReplaceAll(value, "\n", `\n`)
	return strings.ReplaceAll(value, `"`, `\"`)
}

type metricWriter struct {
	http.ResponseWriter
	status int
	bytes  int64
}

func (w *metricWriter) WriteHeader(status int) {
	if w.status == 0 {
		w.status = status
		w.ResponseWriter.WriteHeader(status)
	}
}

func (w *metricWriter) Write(data []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	count, err := w.ResponseWriter.Write(data)
	w.bytes += int64(count)
	return count, err
}

func (w *metricWriter) ReadFrom(reader io.Reader) (int64, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	if destination, ok := w.ResponseWriter.(io.ReaderFrom); ok {
		count, err := destination.ReadFrom(reader)
		w.bytes += count
		return count, err
	}
	count, err := io.Copy(struct{ io.Writer }{w.ResponseWriter}, reader)
	w.bytes += count
	return count, err
}

func (w *metricWriter) Flush() {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	if flusher, ok := w.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (w *metricWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	hijacker, ok := w.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, fmt.Errorf("response writer does not support hijacking")
	}
	return hijacker.Hijack()
}

func (w *metricWriter) Push(target string, options *http.PushOptions) error {
	if pusher, ok := w.ResponseWriter.(http.Pusher); ok {
		return pusher.Push(target, options)
	}
	return http.ErrNotSupported
}

func (w *metricWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
