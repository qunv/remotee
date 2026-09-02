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
