package stacks

import (
	"net/http"
	"sort"
	"strings"

	"github.com/qunv/remotee/internal/access"
	platformcrypto "github.com/qunv/remotee/internal/platform/crypto"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

type catalogTemplate struct {
	Slug        string
	Name        string
	Category    string
	Description string
	Version     string
	ComposeYAML string
	Environment map[string]string
	Secrets     []string
}

var catalogTemplates = map[string]catalogTemplate{
	"postgres": {
		Slug: "postgres", Name: "PostgreSQL", Category: "database", Version: "16.4",
		Description: "PostgreSQL with persistent storage and Docker health checks.",
		ComposeYAML: `services:
  postgres:
    image: postgres:16.4-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: ${POSTGRES_DB}
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD_FILE: /run/secrets/postgres_password
    secrets: [postgres_password]
    volumes: [postgres_data:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $$POSTGRES_USER -d $$POSTGRES_DB"]
      interval: 10s
      timeout: 5s
      retries: 10
secrets:
  postgres_password:
    file: ./secrets/postgres_password
volumes:
  postgres_data:
`, Environment: map[string]string{"POSTGRES_DB": "app", "POSTGRES_USER": "app"}, Secrets: []string{"postgres_password"},
	},
	"mysql": {
		Slug: "mysql", Name: "MySQL", Category: "database", Version: "8.4",
		Description: "MySQL LTS with persistent storage and health checks.",
		ComposeYAML: `services:
  mysql:
    image: mysql:8.4
    restart: unless-stopped
    environment:
      MYSQL_DATABASE: ${MYSQL_DATABASE}
      MYSQL_USER: ${MYSQL_USER}
      MYSQL_PASSWORD_FILE: /run/secrets/mysql_password
      MYSQL_ROOT_PASSWORD_FILE: /run/secrets/mysql_root_password
    secrets: [mysql_password, mysql_root_password]
    volumes: [mysql_data:/var/lib/mysql]
    healthcheck:
      test: ["CMD-SHELL", "mysqladmin ping -h 127.0.0.1 -u$$MYSQL_USER --password=$$(cat /run/secrets/mysql_password)"]
      interval: 10s
      timeout: 5s
      retries: 12
secrets:
  mysql_password:
    file: ./secrets/mysql_password
  mysql_root_password:
    file: ./secrets/mysql_root_password
volumes:
  mysql_data:
`, Environment: map[string]string{"MYSQL_DATABASE": "app", "MYSQL_USER": "app"}, Secrets: []string{"mysql_password", "mysql_root_password"},
	},
	"mariadb": {
		Slug: "mariadb", Name: "MariaDB", Category: "database", Version: "11.4",
		Description: "MariaDB LTS with persistent storage.",
		ComposeYAML: `services:
  mariadb:
    image: mariadb:11.4
    restart: unless-stopped
    environment:
      MARIADB_DATABASE: ${MARIADB_DATABASE}
      MARIADB_USER: ${MARIADB_USER}
      MARIADB_PASSWORD_FILE: /run/secrets/mariadb_password
      MARIADB_ROOT_PASSWORD_FILE: /run/secrets/mariadb_root_password
    secrets: [mariadb_password, mariadb_root_password]
    volumes: [mariadb_data:/var/lib/mysql]
secrets:
  mariadb_password:
    file: ./secrets/mariadb_password
  mariadb_root_password:
    file: ./secrets/mariadb_root_password
volumes:
  mariadb_data:
`, Environment: map[string]string{"MARIADB_DATABASE": "app", "MARIADB_USER": "app"}, Secrets: []string{"mariadb_password", "mariadb_root_password"},
	},
	"mongodb": {
		Slug: "mongodb", Name: "MongoDB", Category: "database", Version: "8.0",
		Description: "MongoDB with root credentials and persistent storage.",
		ComposeYAML: `services:
  mongodb:
    image: mongo:8.0
    restart: unless-stopped
    environment:
      MONGO_INITDB_ROOT_USERNAME: ${MONGO_INITDB_ROOT_USERNAME}
      MONGO_INITDB_ROOT_PASSWORD_FILE: /run/secrets/mongodb_password
    secrets: [mongodb_password]
    volumes: [mongodb_data:/data/db]
secrets:
  mongodb_password:
    file: ./secrets/mongodb_password
volumes:
  mongodb_data:
`, Environment: map[string]string{"MONGO_INITDB_ROOT_USERNAME": "admin"}, Secrets: []string{"mongodb_password"},
	},
	"redis": {
		Slug: "redis", Name: "Redis", Category: "cache", Version: "7.4",
		Description: "Redis with append-only persistence and password authentication.",
		ComposeYAML: `services:
  redis:
    image: redis:7.4-alpine
    restart: unless-stopped
    command: ["sh", "-ec", "exec redis-server --appendonly yes --requirepass \"$$(cat /run/secrets/redis_password)\""]
    secrets: [redis_password]
    volumes: [redis_data:/data]
    healthcheck:
      test: ["CMD-SHELL", "redis-cli -a $$(cat /run/secrets/redis_password) ping | grep PONG"]
      interval: 10s
      timeout: 5s
      retries: 10
secrets:
  redis_password:
    file: ./secrets/redis_password
volumes:
  redis_data:
`, Environment: map[string]string{}, Secrets: []string{"redis_password"},
	},
	"rabbitmq": {
		Slug: "rabbitmq", Name: "RabbitMQ", Category: "messaging", Version: "4.0",
		Description: "RabbitMQ management image with persistent data.",
		ComposeYAML: `services:
  rabbitmq:
    image: rabbitmq:4.0-management-alpine
    restart: unless-stopped
    environment:
      RABBITMQ_DEFAULT_USER: ${RABBITMQ_DEFAULT_USER}
      RABBITMQ_DEFAULT_PASS_FILE: /run/secrets/rabbitmq_password
    secrets: [rabbitmq_password]
    volumes: [rabbitmq_data:/var/lib/rabbitmq]
    ports: ["15672"]
secrets:
  rabbitmq_password:
    file: ./secrets/rabbitmq_password
volumes:
  rabbitmq_data:
`, Environment: map[string]string{"RABBITMQ_DEFAULT_USER": "remotee"}, Secrets: []string{"rabbitmq_password"},
	},
	"minio": {
		Slug: "minio", Name: "MinIO", Category: "storage", Version: "RELEASE.2025-04-22",
		Description: "S3-compatible object storage with web console.",
		ComposeYAML: `services:
  minio:
    image: minio/minio:RELEASE.2025-04-22T22-12-26Z
    restart: unless-stopped
    command: ["server", "/data", "--console-address", ":9001"]
    environment:
      MINIO_ROOT_USER: ${MINIO_ROOT_USER}
      MINIO_ROOT_PASSWORD_FILE: /run/secrets/minio_password
    secrets: [minio_password]
    volumes: [minio_data:/data]
    ports: ["9000", "9001"]
secrets:
  minio_password:
    file: ./secrets/minio_password
volumes:
  minio_data:
`, Environment: map[string]string{"MINIO_ROOT_USER": "remotee"}, Secrets: []string{"minio_password"},
	},
	"meilisearch": {
		Slug: "meilisearch", Name: "Meilisearch", Category: "search", Version: "1.13",
		Description: "Fast application search engine with persisted indexes.",
		ComposeYAML: `services:
  meilisearch:
    image: getmeili/meilisearch:v1.13
    restart: unless-stopped
    environment:
      MEILI_ENV: production
      MEILI_MASTER_KEY_FILE: /run/secrets/meili_master_key
    secrets: [meili_master_key]
    volumes: [meili_data:/meili_data]
    ports: ["7700"]
secrets:
  meili_master_key:
    file: ./secrets/meili_master_key
volumes:
  meili_data:
`, Environment: map[string]string{}, Secrets: []string{"meili_master_key"},
	},
	"nginx": {
		Slug: "nginx", Name: "Nginx", Category: "web", Version: "1.27",
		Description: "Minimal Nginx web server with an exposed HTTP port.",
		ComposeYAML: `services:
  nginx:
    image: nginx:1.27-alpine
    restart: unless-stopped
    ports: ["${NGINX_PORT:-8080}:80"]
`, Environment: map[string]string{"NGINX_PORT": "8080"}, Secrets: nil,
	},
	"caddy": {
		Slug: "caddy", Name: "Caddy", Category: "web", Version: "2.10",
		Description: "Caddy web server suitable for static sites and reverse proxy experiments.",
		ComposeYAML: `services:
  caddy:
    image: caddy:2.10-alpine
    restart: unless-stopped
    ports: ["${CADDY_PORT:-8081}:80"]
    volumes: [caddy_data:/data, caddy_config:/config]
volumes:
  caddy_data:
  caddy_config:
`, Environment: map[string]string{"CADDY_PORT": "8081"}, Secrets: nil,
	},
	"nats": {
		Slug: "nats", Name: "NATS", Category: "messaging", Version: "2.11",
		Description: "NATS with JetStream persistence.",
		ComposeYAML: `services:
  nats:
    image: nats:2.11-alpine
    restart: unless-stopped
    command: ["-js", "-sd", "/data"]
    volumes: [nats_data:/data]
    ports: ["4222"]
volumes:
  nats_data:
`, Environment: map[string]string{}, Secrets: nil,
	},
	"valkey": {
		Slug: "valkey", Name: "Valkey", Category: "cache", Version: "8.0",
		Description: "Open source Redis-compatible cache with persistence.",
		ComposeYAML: `services:
  valkey:
    image: valkey/valkey:8.0-alpine
    restart: unless-stopped
    command: ["valkey-server", "--appendonly", "yes"]
    volumes: [valkey_data:/data]
volumes:
  valkey_data:
`, Environment: map[string]string{}, Secrets: nil,
	},
}

func (s *Service) catalogList(w http.ResponseWriter, r *http.Request) error {
	items := make([]map[string]any, 0, len(catalogTemplates))
	for _, template := range catalogTemplates {
		items = append(items, catalogTemplateView(template))
	}
	sort.Slice(items, func(i, j int) bool { return items[i]["name"].(string) < items[j]["name"].(string) })
	return httpx.OK(w, map[string]any{"items": items, "version": 1})
}

type catalogInstallInput struct {
	ProjectID     int64             `json:"projectId"`
	EnvironmentID int64             `json:"environmentId"`
	ServerID      int64             `json:"serverId"`
	Key           string            `json:"key"`
	Name          string            `json:"name"`
	Description   string            `json:"description"`
	Environment   map[string]string `json:"environment"`
	Deploy        *bool             `json:"deploy"`
}

func (s *Service) catalogInstall(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	template, ok := catalogTemplates[strings.TrimSpace(r.PathValue("template"))]
	if !ok {
		return httpx.NotFound(platformi18n.Text(r, "stack.catalogNotFound"))
	}
	var input catalogInstallInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.Key = strings.TrimSpace(input.Key)
	input.Name = strings.TrimSpace(input.Name)
	if !validStackKey(input.Key) || input.Name == "" || len(input.Name) > 100 || len(input.Description) > 2000 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidPayload"))
	}
	environment := copyStringMap(template.Environment)
	for key, value := range input.Environment {
		if _, allowed := environment[key]; !allowed {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidPayload"))
		}
		environment[key] = value
	}
	secrets := make(map[string]string, len(template.Secrets))
	generated := make(map[string]string, len(template.Secrets))
	for _, name := range template.Secrets {
		value, err := platformcrypto.RandomToken(24)
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
		secrets[name], generated[name] = value, value
	}
	deploy := boolValue(input.Deploy, true)
	scope, err := s.repository.ResolveCreateScope(r.Context(), input.ProjectID, input.EnvironmentID, input.ServerID, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.Forbidden(platformi18n.Text(r, "stack.scopeDenied"))
	}
	if scope.NamingPrefix != "" && !strings.HasPrefix(input.Key, scope.NamingPrefix+"-") {
		return httpx.BadRequest(platformi18n.Text(r, "stack.namingBoundary"))
	}
	payload := StackPayload{
		ProjectID: scope.ProjectID, EnvironmentID: scope.EnvironmentID, ServerID: scope.ServerID,
		Key: input.Key, Name: input.Name, Description: input.Description,
		ComposeYAML: template.ComposeYAML, Environment: environment, Secrets: secrets,
		Note: "Catalog " + template.Slug + "@" + template.Version, Deploy: &deploy,
	}
	validation, err := s.targets.Validate(r.Context(), payload.ServerID, payload.Key, payload.ComposeYAML, payload.Environment, payload.Secrets, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	stack, created, err := s.repository.Create(r.Context(), payload, validation.Config, principal.ID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !created {
		return httpx.Conflict(platformi18n.Text(r, "stack.duplicate"))
	}
	if err := s.repository.SetCatalogPin(r.Context(), stack.ID, template.Slug, template.Version); err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	response := map[string]any{
		"ok": true, "id": stack.ID, "key": stack.Key, "version": stack.VersionNumber,
		"template": catalogTemplateView(template), "generatedSecrets": generated,
		"deployed": false,
	}
	if deploy {
		deployment, deploymentCreated, err := s.enqueueDeployment(r, stack, "create", principal.ID)
		if err != nil {
			return err
		}
		response["queued"], response["deploymentId"], response["reused"] = true, deployment.ID, !deploymentCreated
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.catalog.install", stack.Key, map[string]any{
		"stackId": stack.ID, "template": template.Slug, "templateVersion": template.Version, "deployRequested": deploy,
	})
	status := http.StatusCreated
	if deploy {
		status = http.StatusAccepted
	}
	return httpx.JSON(w, status, response)
}

func (s *Service) catalogUpgrade(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	template, ok := catalogTemplates[strings.TrimSpace(r.PathValue("template"))]
	if !ok {
		return httpx.NotFound(platformi18n.Text(r, "stack.catalogNotFound"))
	}
	stack, ok, err := s.repository.Find(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	pin, pinned, err := s.repository.CatalogPin(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !pinned || pin.Slug != template.Slug {
		return httpx.Conflict(platformi18n.Text(r, "stack.catalogUpgradeMismatch"))
	}
	var input struct {
		Deploy *bool `json:"deploy"`
	}
	if r.ContentLength != 0 {
		if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
			return err
		}
	}
	environment := copyStringMap(template.Environment)
	for name := range environment {
		if value, exists := stack.Environment[name]; exists {
			environment[name] = value
		}
	}
	secrets := make(map[string]string, len(template.Secrets))
	generated := make(map[string]string)
	for _, name := range template.Secrets {
		if value, exists := stack.Secrets[name]; exists {
			secrets[name] = value
			continue
		}
		value, err := platformcrypto.RandomToken(24)
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
		secrets[name], generated[name] = value, value
	}
	deploy := boolValue(input.Deploy, true)
	payload := StackPayload{
		Key: stack.Key, Name: stack.Name, Description: stack.Description,
		ComposeYAML: template.ComposeYAML, Environment: environment, Secrets: secrets,
		Note: "Catalog upgrade " + pin.Version + " -> " + template.Version, Deploy: &deploy,
	}
	validation, err := s.compose.Validate(r.Context(), stack.Key, payload.ComposeYAML, payload.Environment, payload.Secrets, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	updated, created, err := s.repository.CreateVersion(r.Context(), stack.ID, payload, validation.Config, principal.ID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !created {
		return notFoundStack(r)
	}
	if err := s.repository.SetCatalogPin(r.Context(), stack.ID, template.Slug, template.Version); err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	response := map[string]any{
		"ok": true, "id": updated.ID, "version": updated.VersionNumber,
		"template": catalogTemplateView(template), "generatedSecrets": generated,
		"deployed": false,
	}
	if deploy {
		deployment, deploymentCreated, err := s.enqueueDeployment(r, updated, "update", principal.ID)
		if err != nil {
			return err
		}
		response["queued"], response["deploymentId"], response["reused"] = true, deployment.ID, !deploymentCreated
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.catalog.upgrade", stack.Key, map[string]any{
		"stackId": stack.ID, "template": template.Slug, "fromVersion": pin.Version,
		"toVersion": template.Version, "deployRequested": deploy,
	})
	status := http.StatusOK
	if deploy {
		status = http.StatusAccepted
	}
	return httpx.JSON(w, status, response)
}

func catalogTemplateView(template catalogTemplate) map[string]any {
	environment := copyStringMap(template.Environment)
	secretNames := append([]string(nil), template.Secrets...)
	sort.Strings(secretNames)
	return map[string]any{
		"slug": template.Slug, "name": template.Name, "category": template.Category,
		"description": template.Description, "version": template.Version,
		"environment": environment, "secretNames": secretNames,
	}
}

func copyStringMap(source map[string]string) map[string]string {
	output := make(map[string]string, len(source))
	for key, value := range source {
		output[key] = value
	}
	return output
}
