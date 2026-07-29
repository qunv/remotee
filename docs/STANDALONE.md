# Standalone project contract

`remotee` is a complete project root. Copying this directory to another location must preserve the ability to build, test, run locally and deploy without reading files from its former parent directory.

## Owned inside this project

```text
remotee/
├── cmd/ and internal/          Go source
├── config/                     runtime configuration
├── db/migrations/              canonical idempotent schema (`001_init.sql`)
├── ui/                         React/TypeScript source, legacy bridge and Vite config
├── test/smoke/                 runtime and operational gates
├── tools/                      backup, release and deployment tooling
├── releases/                   immutable release manifests
├── Dockerfile
├── docker-compose.yml
├── docker-compose.local.yml
├── docker-compose.release.yml
├── Makefile
├── .env.example
└── go.mod / go.sum
```

`db/migrations/001_init.sql` is the single canonical schema source. PostgreSQL bootstrap and the Go `remotee-migrate` command use the same embedded file. The migration is idempotent, consolidates pre-existing Remotee schemas, and removes all `firmware_*` tables. It never seeds a known administrator password; on the first application startup, `REMOTEE_BOOTSTRAP_ADMIN_PASSWORD` must be supplied when no active admin exists.

## Independence rules

- Docker build context is `remotee/` itself.
- No Dockerfile `COPY` reads from `..`.
- Default config is `config/remotee.json`.
- Default UI is resolved as `ui/dist`; run `npm ci && npm run build` inside `ui/` before starting the Go binary directly.
- `go generate ./internal/files` reads `internal/files/text_contract.json`, not C++ source.
- Operational scripts resolve their project root from their own location.
- Release freeze accepts `REMOTEE_RUNTIME_COMMIT` and `REMOTEE_VALIDATION_COMMIT`, so a source archive without `.git` does not fall back to metadata from a parent repository.
- Deployment rehearsal creates a minimal Private Drive state fixture itself; `REMOTEE_SOURCE_LOCAL_APP_CONTAINER` is an optional override, not a dependency.
- No symlink may escape the project directory.
- C++ rollback is optional and supplied only as an already-built `LEGACY_IMAGE`.
- LibreOffice is owned by the isolated `office-preview` image; the app image must not contain the converter.

## Verification

Run the copy-based gate:

```bash
make standalone-check
```

It copies the project into a temporary directory and runs:

- deterministic frontend install, TypeScript check and Vite production build;
- deterministic `go generate`;
- `go test ./...` and `go vet ./...`;
- builds all four Go commands (`server`, `migrate`, `docker-proxy`, `office-preview`);
- renders development, local and immutable release Compose files.

To additionally build images and start a completely isolated local stack from the temporary copy:

```bash
STANDALONE_DOCKER_BUILD=true \
STANDALONE_RUNTIME=true \
make standalone-check
```

The runtime mode uses unique container, image and network names plus port `18081`, runs authenticated Go smoke, Docker proxy body-policy smoke and Office worker isolation smoke, then removes all temporary resources.

For release generation from an exported source directory without Git metadata:

```bash
REMOTEE_RUNTIME_COMMIT=<40-character runtime SHA> \
REMOTEE_VALIDATION_COMMIT=<40-character validation SHA> \
REMOTEE_RELEASE_ID=<safe release id> \
  ./tools/freeze-release.sh <human-readable revision> releases/<release id>
```

## Parent repository compatibility

The former parent repository may retain C++ rollback source and compatibility wrappers during its observation window. Those files are not part of this project contract. New Go development, release generation and deployment commands should run from this directory.
