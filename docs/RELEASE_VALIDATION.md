# Release validation evidence

## Scope

This report records the local production-like soak and full rollback drill for the Go-only release artifact built from commit `9e818bdbdc4b` on July 26, 2026.

This is release evidence for the local Compose topology. It does **not** replace a production observation window covering the real reverse proxy, TLS termination, external PostgreSQL, Samba/storage latency, host pressure, or real user traffic.

## Release artifact

| Item | Value |
| --- | --- |
| Version | `9e818bd` |
| Commit | `9e818bdbdc4b` |
| Build time | `2026-07-26T09:23:33Z` |
| Dirty | `false` |
| Go image ID | `sha256:5bc8b07f197b705ceca2becd1e39e0f51da0f67c5a65a98c5ee2af2cccabe465` |
| Legacy rollback tag | `server-manager-legacy:rollback-9e818bd` |
| Legacy image ID | `sha256:9e236e08d11335c09e2b1ef7700f1c42dbdbc7a18d2e699ba67996e87cf65f1e` |

The Go build metadata matched across `/healthz`, startup JSON logs and OCI labels for the app and Docker proxy images. The annotated Git tag `go-only-release-9e818bd` points to the runtime commit. `releases/9e818bd/release.json` records the local image IDs and Compose checksums; because no registry was configured, it correctly reports `deployableToAnotherHost=false`.

## Production-like soak

Command:

```bash
SOAK_SECONDS=90 SOAK_WORKERS=8 make production-soak-smoke
```

Results:

| Metric | Result |
| --- | ---: |
| Duration | 90 seconds |
| Workers | 8 |
| Requests | 65,473 |
| Errors | 0 |
| HTTP 200 | 37,414 |
| HTTP 401 expected | 18,706 |
| HTTP 404 expected | 9,353 |
| Mean latency | 0.827 ms |
| p50 latency | 0.725 ms |
| p95 latency | 1.478 ms |
| p99 latency | 2.750 ms |
| Maximum latency | 5.855 ms |

After sustained load, the drill restarted the Docker proxy and Go app independently. Both returned to `healthy`; Go smoke, Docker proxy smoke and build metadata verification passed.

## Rollback drill

Command:

```bash
LEGACY_IMAGE=server-manager-legacy:rollback-9e818bd make rollback-drill-smoke
```

Sequence:

1. Captured Go build metadata, a deterministic fingerprint of stable PostgreSQL tables and the SHA-256 of `.private-drive/state.json`.
2. Stopped the Go app and published the C++ rollback artifact on port 8080.
3. Reused the release container environment and mounts, forced Docker mutations off and used `JSESSIONID` for standalone legacy sessions.
4. Passed legacy readiness, login, auth, settings, system metrics, Docker read paths, chat, files, stacks and logout smoke checks.
5. Removed the C++ container and restored the same Go release artifact.
6. Passed Go smoke, observability smoke and Docker proxy isolation smoke.
7. Compared build metadata and data fingerprints before and after.

Results:

| Metric | Result |
| --- | --- |
| Legacy ready after traffic switch | 1 second |
| Go healthy after recovery start | 6 seconds |
| Stable PostgreSQL fingerprint before/after | `347d4958a331af8a5268cb6e881edad004a0a50e7a237ce694c168c9398b16d6` |
| Private Drive state SHA-256 before/after | `668639e4feb7ceec6871d45041e206c446ba00e2cad09b93813fea4831157a99` |
| Go build metadata before/after | identical |
| Final app state | healthy |
| Final Docker proxy state | healthy |
| Final PostgreSQL state | healthy |

## Full deployment rehearsal

Command:

```bash
make deployment-rehearsal
```

The rehearsal used an isolated Compose project, dedicated container names, a dedicated Docker database network, a fresh PostgreSQL 16 instance, a self-generated minimal Private Drive state fixture and port 18080. It did not stop or reconfigure the local development stack.

Passed stages:

1. Production preflight with local-image override explicitly enabled.
2. PostgreSQL custom dump and Private Drive state backup with checksums.
3. Legacy schema bootstrap followed by release `remotee-migrate`.
4. Startup from standalone `docker-compose.release.yml`, which contains no `build:` field.
5. Docker health convergence for app and Docker proxy.
6. Authenticated readiness, login, settings, metrics, operations, Docker read, chat, files and stacks smoke.
7. Runtime commit, dirty flag, metrics authorization and Docker socket isolation verification.
8. Deployment evidence generation with SHA-256 checksums.
9. Automatic removal of rehearsal containers, networks and volumes.

Two deployment issues were found and fixed during rehearsal:

- HTTP readiness became available before Docker marked the app healthcheck `healthy`; the verifier now waits for both signals.
- When the checksummed Compose file was loaded from the release directory, relative bind paths initially resolved under that directory; all release Compose commands now set the repository as `--project-directory` while still loading the checksummed bundle file.

The final rehearsal passed from the release bundle after both fixes.

## Production deployment status

No production traffic was changed from this workstation. The machine has only the local Docker context and currently lacks a configured registry, production external PostgreSQL network, production `/home/ubuntu` and `/opt/server-manager` mounts, and production secrets. Actual deployment therefore remains blocked at the intended preflight boundary.

The next operational action is to publish all three images to a registry, regenerate a manifest containing `repository@sha256:...` references, and run the production change window using [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md).

## Operational conclusions

- The rollback artifact can take over the published port and serve the legacy contract against the current schema and shared storage.
- Returning to Go restores the exact release artifact without stable-data drift.
- Active Go sessions are not shared with the in-memory Drogon session store; users must authenticate again during a real rollback.
- The C++ rollback artifact still mounts the Docker socket directly. The drill forces application-level Docker read-only mode, but this remains a legacy risk and is one reason not to keep C++ as a long-term runtime.
- Do not delete C++ source or the rollback image solely because this local drill passed. First complete the agreed production observation window and confirm the release artifact is stored in a rollback-capable registry or artifact repository.
