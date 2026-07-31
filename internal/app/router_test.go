package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRouterPreservesNativeWildcardPathValues(t *testing.T) {
	native := http.NewServeMux()
	native.HandleFunc("GET /api/items/{id}/actions/{action}", func(w http.ResponseWriter, r *http.Request) {
		if r.PathValue("id") != "42" || r.PathValue("action") != "start" {
			t.Fatalf("path values = id:%q action:%q", r.PathValue("id"), r.PathValue("action"))
		}
		w.WriteHeader(http.StatusNoContent)
	})
	staticCalled := false
	router := newRouter(native, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		staticCalled = true
		http.NotFound(w, nil)
	}))
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/items/42/actions/start", nil))
	if response.Code != http.StatusNoContent || staticCalled {
		t.Fatalf("status=%d staticCalled=%v", response.Code, staticCalled)
	}
}

func TestRouterKeepsUnknownAPISurfaceOutOfStaticHandler(t *testing.T) {
	staticCalled := false
	router := newRouter(http.NewServeMux(), http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		staticCalled = true
		w.WriteHeader(http.StatusOK)
	}))
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/unknown", nil))
	if response.Code != http.StatusNotFound || staticCalled {
		t.Fatalf("status=%d staticCalled=%v", response.Code, staticCalled)
	}
}

func TestRouterFallsBackToStaticUI(t *testing.T) {
	router := newRouter(http.NewServeMux(), http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/assets/i18n.js" {
			t.Fatalf("static path = %q", r.URL.Path)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/assets/i18n.js", nil))
	if response.Code != http.StatusNoContent {
		t.Fatalf("status = %d", response.Code)
	}
}

func TestRouterKeepsDisabledMetricsOutOfStaticHandler(t *testing.T) {
	staticCalled := false
	router := newRouter(http.NewServeMux(), http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		staticCalled = true
		w.WriteHeader(http.StatusOK)
	}))
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if response.Code != http.StatusNotFound || staticCalled {
		t.Fatalf("status=%d staticCalled=%v", response.Code, staticCalled)
	}
}
