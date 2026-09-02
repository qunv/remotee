# Automated UI Review

Remotee includes an exploratory Playwright review harness for authenticated UI quality checks.

## What it checks

- signs in with the local smoke/admin account;
- discovers authenticated navigation routes;
- visits every discovered route;
- records console errors, uncaught browser exceptions, failed requests and HTTP 5xx responses;
- checks horizontal overflow and visible elements outside the viewport;
- runs WCAG A/AA accessibility checks with axe-core;
- flags interactive elements without usable labels;
- flags visible controls below the Remotee 40×36 px quality target and escalates web-minimum failures;
- flags visible text rendered below 10 px;
- enforces the mobile primary-navigation destination limit;
- checks command-palette and mobile More-menu focus restoration after Escape;
- checks theme-toggle state and browser back navigation;
- verifies screen chunks stay lazy on a dashboard cold load and that cold bridge actions wait for the target screen to become ready;
- verifies the user-level reduced-motion preference disables global motion independently of the OS preference;
- captures a full-page screenshot for every route;
- retains Playwright trace/video/screenshot artifacts on failures;
- writes structured JSON reports to `artifacts/review/`.

## Run

```bash
make local-up
make ui-review-desktop
make ui-review
```

Authentication defaults to `admin` and reads the local bootstrap password from `.env`. Override with `SMOKE_USERNAME` and `SMOKE_PASSWORD` when needed.

## Artifacts

- `artifacts/review/report-desktop.json`
- `artifacts/review/report-tablet.json`
- `artifacts/review/report-mobile.json`
- `artifacts/review/<project>/*.png`
- `artifacts/playwright-results/`
- `artifacts/playwright-report/`

The harness is exploratory rather than a replacement for deterministic smoke tests. Findings should be triaged, converted into regression tests where appropriate, fixed, and re-run.

## Phase 7 acceptance baseline

The 2026-09-02 final refactor run visits 11 routes per viewport and writes 33 route screenshots. Desktop, tablet and mobile reports each contain zero critical, high, medium and low findings. Bundle-loading and reduced-motion contract tests are intentionally executed only on the desktop project, so the complete three-project matrix reports 8 passed tests and 4 intentional skips.

Use `make smoke` together with `make ui-review`; the Playwright reviewer is not intended to replace backend/API smoke coverage.
