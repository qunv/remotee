.PHONY: up down logs build release-build ps local-up local-down ui-install ui-dev ui-typecheck ui-build ui-check ui-review ui-review-desktop ui-shell-smoke ui-files-smoke ui-file-mutations-smoke ui-chat-smoke ui-members-smoke ui-profile-smoke ui-access-smoke ui-activity-smoke ui-settings-smoke ui-security-smoke go-test go-race compose-check smoke sharing-smoke file-request-smoke archive-smoke office-preview-smoke stacks-smoke automation-smoke developer-platform-smoke scale-out-smoke external-ecosystem-smoke observability-smoke docker-proxy-smoke migration-smoke restart-smoke rate-limit-smoke http-limit-smoke backup-restore-smoke restore-drill production-soak-smoke rollback-drill-smoke release-freeze production-preflight production-deploy production-verify production-observe deployment-rehearsal standalone-check full-gate

up:
	docker compose up -d --build --remove-orphans

down:
	docker compose down

logs:
	docker compose logs -f

build:
	docker compose build

release-build:
	@in_git=false; \
	if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then in_git=true; fi; \
	version="$${REMOTEE_VERSION:-}"; \
	commit="$${REMOTEE_COMMIT:-}"; \
	dirty="$${REMOTEE_DIRTY:-}"; \
	if test -z "$$version"; then \
		if test "$$in_git" = true; then version="$$(git describe --tags --always 2>/dev/null || echo dev)"; else version=dev; fi; \
	fi; \
	if test -z "$$commit"; then \
		if test "$$in_git" = true; then commit="$$(git rev-parse --short=12 HEAD)"; else commit=unknown; fi; \
	fi; \
	if test -z "$$dirty"; then \
		if test "$$in_git" = true; then \
			if test -z "$$(git status --porcelain -- .)"; then dirty=false; else dirty=true; fi; \
		else dirty=true; fi; \
	fi; \
	build_time="$${REMOTEE_BUILD_TIME:-$$(date -u +%Y-%m-%dT%H:%M:%SZ)}"; \
	REMOTEE_VERSION="$$version" REMOTEE_COMMIT="$$commit" REMOTEE_BUILD_TIME="$$build_time" REMOTEE_DIRTY="$$dirty" docker compose build

ps:
	docker compose ps

local-up:
	mkdir -p local-data/workspace local-data/server local-data/stacks local-data/agent-stacks
	REMOTEE_LOCAL_UID=$$(id -u) REMOTEE_LOCAL_GID=$$(id -g) docker compose -f docker-compose.local.yml up -d --build --remove-orphans

local-down:
	docker compose -f docker-compose.local.yml down

ui-install:
	cd ui && npm ci

ui-dev:
	cd ui && npm run dev

ui-typecheck:
	cd ui && npm run typecheck

ui-build:
	cd ui && npm run build

ui-check:
	cd ui && npm run check

ui-review:
	set -a; . ./.env; set +a; cd ui && npm run review:e2e

ui-review-desktop:
	set -a; . ./.env; set +a; cd ui && npm run review:e2e:desktop

ui-shell-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/react_shell.sh

ui-files-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/react_files.sh

ui-file-mutations-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/react_file_mutations.sh

ui-chat-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/react_chat.sh

ui-members-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/react_members.sh

ui-profile-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/react_profile.sh

ui-access-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/react_access.sh

ui-activity-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/react_activity.sh

ui-settings-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/react_settings.sh

ui-security-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/react_security.sh

go-test:
	gofmt -w .
	go test ./...
	go vet ./...

go-race:
	go test -race ./...

compose-check:
	REMOTEE_DATABASE_PASSWORD=strong-test-password \
	REMOTEE_SECURITY_SECRET=0123456789abcdef0123456789abcdef \
	REMOTEE_METRICS_TOKEN=mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm \
	REMOTEE_OFFICE_PREVIEW_TOKEN=oooooooooooooooooooooooooooooooo \
	docker compose config >/dev/null
	REMOTEE_DATABASE_PASSWORD=strong-test-password \
	REMOTEE_SECURITY_SECRET=0123456789abcdef0123456789abcdef \
	REMOTEE_BOOTSTRAP_ADMIN_PASSWORD=bootstrap-test-password \
	REMOTEE_AGENT_TOKEN=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
	REMOTEE_METRICS_TOKEN=mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm \
	REMOTEE_OFFICE_PREVIEW_TOKEN=oooooooooooooooooooooooooooooooo \
	docker compose -f docker-compose.local.yml config >/dev/null
	REMOTEE_DATABASE_PASSWORD=strong-test-password \
	REMOTEE_SECURITY_SECRET=0123456789abcdef0123456789abcdef \
	REMOTEE_METRICS_TOKEN=mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm \
	REMOTEE_OFFICE_PREVIEW_TOKEN=oooooooooooooooooooooooooooooooo \
	REMOTEE_APP_IMAGE=remotee:release-check \
	REMOTEE_DOCKER_PROXY_IMAGE=remotee-docker-proxy:release-check \
	REMOTEE_OFFICE_PREVIEW_IMAGE=remotee-office-preview:release-check \
	docker compose -f docker-compose.release.yml config >/dev/null
	@! REMOTEE_DATABASE_PASSWORD=strong-test-password \
	REMOTEE_SECURITY_SECRET=0123456789abcdef0123456789abcdef \
	REMOTEE_METRICS_TOKEN=mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm \
	REMOTEE_OFFICE_PREVIEW_TOKEN=oooooooooooooooooooooooooooooooo \
	REMOTEE_APP_IMAGE=remotee:release-check \
	REMOTEE_DOCKER_PROXY_IMAGE=remotee-docker-proxy:release-check \
	REMOTEE_OFFICE_PREVIEW_IMAGE=remotee-office-preview:release-check \
	docker compose -f docker-compose.release.yml config | grep -q '^[[:space:]]*build:'

smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/cutover.sh

sharing-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/sharing.sh

file-request-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/file_requests.sh

archive-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/archive.sh

office-preview-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/office_preview.sh

migration-smoke:
	test/smoke/migrations.sh

restart-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/restart.sh

rate-limit-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/rate_limits.sh

http-limit-smoke:
	test/smoke/http_limits.sh

backup-restore-smoke:
	test/smoke/backup_restore.sh

restore-drill:
	./tools/restore-drill-remotee.sh $${BACKUP_DIR:?set BACKUP_DIR to a Remotee backup bundle}

stacks-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} bash test/smoke/stacks.sh

automation-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} bash test/smoke/automation.sh

developer-platform-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} bash test/smoke/developer_platform.sh

scale-out-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} bash test/smoke/scale_out.sh

external-ecosystem-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} bash test/smoke/external_ecosystem.sh

observability-smoke:
	APP_BASE_URL=$${APP_BASE_URL:-http://127.0.0.1:8080} test/smoke/observability.sh

docker-proxy-smoke:
	test/smoke/docker_proxy.sh

production-soak-smoke:
	SOAK_SECONDS=$${SOAK_SECONDS:-90} SOAK_WORKERS=$${SOAK_WORKERS:-8} test/smoke/production_soak.sh

rollback-drill-smoke:
	@test -n "$${LEGACY_IMAGE:-}" || { echo 'set LEGACY_IMAGE to a prebuilt rollback image' >&2; exit 1; }
	LEGACY_IMAGE="$${LEGACY_IMAGE}" test/smoke/rollback_drill.sh

release-freeze:
	./tools/freeze-release.sh $${RUNTIME_REVISION:?set RUNTIME_REVISION} $${RELEASE_DIR:?set RELEASE_DIR}

production-preflight:
	./tools/production-preflight.sh $${RELEASE_MANIFEST:?set RELEASE_MANIFEST to a Remotee release manifest}

production-deploy:
	./tools/deploy-production.sh $${RELEASE_MANIFEST:?set RELEASE_MANIFEST to a Remotee release manifest}

production-verify:
	./tools/verify-production.sh $${RELEASE_MANIFEST:?set RELEASE_MANIFEST to a Remotee release manifest}

production-observe:
	./tools/observe-production.sh $${RELEASE_MANIFEST:?set RELEASE_MANIFEST to a Remotee release manifest} $${OBSERVATION_DIR:-release-observation/$$(date -u +%Y%m%dT%H%M%SZ)}

deployment-rehearsal:
	./tools/deployment-rehearsal.sh $${RELEASE_MANIFEST:?set RELEASE_MANIFEST to a Remotee release manifest}

standalone-check:
	./tools/check-standalone.sh

full-gate: ui-check standalone-check go-race compose-check
