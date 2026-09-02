# Remotee UI/UX Pro Max refactor

This document is the product-wide UI direction for the React interface. It is derived from the `nextlevelbuilder/ui-ux-pro-max-skill` search workflow and is intentionally adapted to Remotee rather than copied literally.

## Product fit

Remotee is an enterprise server-operations and deployment-operations workspace. The closest verified skill matches are:

- **Status Page / Incident Management** — data-dense dashboard, real-time monitoring, severity indicators.
- **B2B Service / Enterprise tool** — accessible, professional, neutral visual language.
- **Minimalism & Swiss Style** — clear grid, restrained decoration, strong hierarchy, low visual noise.

The design-system search also suggested a marketing-style `Hero + Features + CTA` pattern. That pattern is **not** used inside the authenticated application because it does not fit an operations console. We keep the verified color/style/typography direction and apply it to an application shell instead.

## Design principles, in priority order

1. **Accessibility** — WCAG AA contrast, keyboard access, visible focus, semantic names, no color-only state.
2. **Touch & interaction** — adequate target size and spacing, deterministic hover/active/loading feedback, no hover-only actions.
3. **Performance** — no decorative dependencies that delay first paint; avoid layout shift and unnecessary animation.
4. **Style consistency** — one operational visual language across every domain screen.
5. **Responsive layout** — mobile-first behavior, no page-level horizontal overflow, explicit handling for data tables.
6. **Typography & color** — semantic tokens, readable labels, technical data hierarchy, minimal raw colors in feature CSS.
7. **Motion** — subtle 120–240 ms state transitions; reduced-motion always wins.
8. **Forms & feedback** — visible labels, inline validation, clear error placement, focus management after failed submit.
9. **Navigation** — predictable back/deep links; mobile primary navigation must not become an 8-item scrolling strip.
10. **Charts & data** — legends/tooltips, text or shape in addition to color, readable axes and values.

## Visual direction

### Style

- Minimal, technical, calm, high-information-density.
- Flat surfaces with borders; shadows only to communicate elevation.
- Avoid decorative gradients in core application surfaces. A subtle brand gradient is acceptable only in login/boot branding.
- Use Lucide/SVG icons; never emoji for product UI icons.

### Color roles

The skill returned a professional navy/blue palette. Remotee keeps its existing recognizable blue/cyan identity but normalizes it into semantic roles.

- Canvas: cool off-white / deep navy in dark mode.
- Surface: neutral white / raised navy.
- Foreground: near-black / near-white.
- Accent: blue used for action, selected state, focus and links.
- Cyan: reserved for small brand/operational highlights, not a second primary action color.
- Success, warning, danger: semantic only; each state must also have text/icon context.
- Raw hex values belong in the token layer or purpose-built content palettes (for example file-type colors), not ordinary feature components.

### Typography

The verified skill match was **Fira Code + Fira Sans** for technical dashboards. Remotee deliberately does not add a Google Fonts network dependency because the product must remain reliable in local/offline server environments.

Instead:

- UI/body: system sans stack (`Inter` when available, then `ui-sans-serif` / system fonts).
- Technical identifiers, paths, hashes, commands: system mono stack.
- Page title: 20–24 px.
- Section title: 16–18 px.
- Body: target 14–16 px depending on density.
- Supporting text: 12–13 px.
- Labels/eyebrows: 10–12 px only when short and high-contrast; never use 8 px for essential information.
- Unitless body line-height around 1.5.

## Interaction targets

The detailed skill lookup correctly distinguishes native 44/48 targets from WCAG web target sizing. Remotee uses a stronger product-quality target:

- Touch/mobile primary controls: **44 px minimum height** where layout permits.
- Desktop dense controls: 32–40 px depending on role; important actions use 40 px.
- WCAG target-size failures below the web minimum are treated as high severity.
- Adjacent touch controls: at least 8 px visual gap or equivalent non-overlapping target spacing.
- Focus must never be hidden behind sticky topbar, bottom navigation, drawers or chat overlays.

## Layout system

Reference viewports for automated review:

- 375–390 px mobile
- 768 px tablet portrait
- 1024 px compact desktop/tablet landscape
- 1440 px desktop

Rules:

- Authenticated content uses a bounded content width but fills available operational space.
- Cards/panels should align to a consistent grid rather than individually chosen widths.
- Tables may scroll inside an explicitly labelled/focusable region; the page itself must not scroll horizontally.
- Mobile bottom navigation exposes at most 5 primary destinations. Secondary destinations belong in a labelled More/menu surface.
- Sticky surfaces must reserve space and respect safe-area insets.

## Token architecture

`ui/legacy/tokens.css` becomes the canonical compatibility token layer during migration. New/refactored CSS should consume semantic tokens rather than re-declare foundational colors/sizes.

Target token groups:

- color: canvas/surface/foreground/muted/border/action/status
- type: font families, page/section/body/supporting/label sizes
- space: 4/8/12/16/20/24/32/40
- radius: xs/sm/md/lg/xl
- elevation: none/sm/md/overlay
- control: small/default/touch heights
- z-index: base/sticky/dropdown/drawer/modal/toast
- motion: fast/base/slow + standard easing

The older foundational token declarations in `ui/legacy/styles.css` should progressively stop being a second source of truth.

## Playwright quality gates

`make ui-review` is the product-wide UI gate. It should cover:

- runtime errors, failed requests and HTTP 5xx;
- WCAG A/AA through axe-core;
- viewport/page overflow;
- accessible names and form labels;
- touch/control target sizing;
- tiny essential text/readability checks;
- mobile navigation item count and scroll behavior;
- command palette open/close/focus restoration;
- navigation click + browser back/forward;
- theme toggle state;
- modal/drawer focus and Escape behavior where applicable;
- screenshots for login + every authenticated route on each viewport.

Findings found by this reviewer should be fixed or explicitly classified before a refactor phase is considered complete.

## Implementation sequence

1. Canonical tokens + shared UI primitives.
2. Shell/topbar/sidebar/mobile navigation.
3. Dashboard/Docker/Files.
4. Chat/Members/Access/Security/Profile/Settings/Activity.
5. Forms, feedback and overlay consistency.
6. Performance, motion and bundle splitting.
7. Full Playwright regression and final cleanup of legacy overrides.

## Completion report — 2026-09-02

All seven phases are complete. The main UI refactor and performance checkpoint is commit `72c770a` (`feat(ui): complete pro max refactor and performance polish`). Phase 7 then performs the final static cleanup, dependency audit, regression gates and documentation pass.

### Performance result

Production Vite output changed from one large authenticated JavaScript payload into route/screen chunks:

- initial JS: about **1,193.5 kB → 218.7 kB** uncompressed (about 82% smaller);
- initial JS gzip: about **309.3 kB → 68.7 kB** (about 78% smaller);
- Docker screen: about **467.2 kB → 179.6 kB** before terminal runtime;
- xterm runtime: about **287.3 kB**, now loaded only when an actual terminal session is opened;
- Files, Chat, Security, Settings, Profile, Access, Activity and Members are independent lazy screen chunks;
- login and authenticated application shells are split at the app-route boundary.

Cold bridge actions that depend on lazy screens use a bounded screen-ready handshake, so actions such as opening a stack, navigating/previewing a file and opening a conversation are not lost while a chunk is loading.

### Final visual and accessibility result

The Phase 7 static sweep removes all active CSS font declarations below 10 px. `ui/legacy/retired/` is intentionally excluded because it is not part of the active interface. This closes readability gaps in deep surfaces that are not always visible in a route-level screenshot, including Docker automation/scale details, chat PiP, private-drive dialogs and legacy file/stack overlays.

The final `make ui-review` run covers 11 routes on desktop, tablet and mobile and produces 33 route screenshots. Final structured reports are:

- desktop: **0 critical / 0 high / 0 medium / 0 low**;
- tablet: **0 critical / 0 high / 0 medium / 0 low**;
- mobile: **0 critical / 0 high / 0 medium / 0 low**.

The Playwright matrix reports 8 executed tests passed and 4 intentional skips because bundle-loading and reduced-motion contract checks run only once on the desktop project.

### Final engineering gates

The accepted Phase 7 tree passes:

- `npm ci`;
- full `npm audit` with **0 vulnerabilities** after moving the Vite/PostCSS transitive `nanoid` lock to 3.3.18;
- `npm run check` (TypeScript + production Vite build);
- `make smoke` against the local Go-only stack;
- `make ui-review` across desktop/tablet/mobile;
- `make full-gate` (UI check, standalone packaging check, Go race tests and Compose config validation).

For local smoke/full-gate runs, export `.env` into the process first because the smoke login and `standalone-check` expect required credentials/Compose variables in the environment:

```bash
set -a
. ./.env
set +a
make smoke
make full-gate
```

Phase 7 acceptance requires a clean `git diff --check`, zero active `<10px` typography declarations, zero Playwright findings on all three viewports, successful smoke/full gates, and a reviewed final diff before push.
