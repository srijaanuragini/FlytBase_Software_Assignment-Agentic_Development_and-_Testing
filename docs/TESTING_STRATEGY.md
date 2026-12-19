# IncidentGuard — Testing Strategy

## 1. Philosophy: Why Traditional Tests Aren't Enough

For real-time operational dashboards like **Live Incident Response**, a `200 OK` API response does **not** prove a correct screen:
- A drone's marker can sit at another drone's coordinates while labels look right.
- Cached stale telemetry can display as `FRESH` after the simulator disconnects.
- Selecting a new drone can update the header label while keeping the old video stream playing.
- Rapid double-clicking Join can enroll the same responder twice.
- Socket reconnection can silently duplicate chat messages or timeline events.

**IncidentGuard** (`testing/`, port `:4020`) tests the running product **strictly from the user's perspective** using multi-context Playwright Chromium browsers, cross-checking observable UI state against live APIs, simulator ground truth (`/api/control/state`), and real-time socket behavior.

## 2. Strict Black-Box Isolation

- Runs as its own container (`incidentguard`), never importing backend source code.
- **Zero awareness of bug flags:** never reads `/api/admin/bugs`, `/api/incidents/client-policy`, or `bug-injection/` files.
- Judges health purely from observable outcomes (DOM state, rendered Cesium entity positions, bound `<video>` stream URLs, backend API state, socket recovery behavior, HTTP status codes).
- Uses `/api/control/sim` and `/api/control/fault` strictly as deterministic **environment fixtures** (resetting simulator state, injecting `sim-offline`, `video-freeze`, and `socket-kick`).

## 3. How Expected Behavior Is Defined (Oracle Design)

Every scenario pairs an **observable UI claim** with an **independent ground-truth oracle**:

| Domain | UI Claim | Independent Oracle |
|---|---|---|
| Join idempotency | Single responder row after rapid double-click | Participant count in both People list UI and `/api/incidents/:id` |
| Action truthfulness | Success toast + `ended` badge | Both UI `data-status` and backend `incident.status` |
| Map & geospatial | Rendered drone marker position | Live `/api/control/state` coordinates (tolerance ≤ 55 m) via read-only `window.__LIR_MAP_STATE__()` |
| Telemetry freshness | `fresh` / `delayed` / `stale` / `disconnected` pill | Inject `sim-offline` fault, verify pill leaves `fresh` past `staleMs` (6 s) |
| Video association | Header label + `<video>` element | Actual bound `data-stream-url` / `data-stream-drone` extracted from WHEP URL path |
| Video freshness | Video badge (`live` / `frozen` / `reconnecting`) | Inject `video-freeze` fault, assert badge never stays falsely `live` |
| Multi-user sync | Session A chat & marker actions | Real-time arrival inside independent Session B Chromium context |
| Network recovery | Reconnect after `socket-kick` | Exact occurrence count (`=== 1`) of pre-disconnect messages |
| Audit & history | Closed incident timeline | Presence + true `actorName` attribution for `marker_added` and `participant_left` |
| Security / RBAC | Observer read-only role | HTTP `403` on unauthorized `POST /messages`, `POST /markers`, `POST /end` |

## 4. Levels & Categories Covered

- **Level 1 (Single-user UI & Workflows):** Visual & responsive layout (`1440×900` + `768×1024`), rapid double-click Join guard, complete E2E journey (`create → inspect drone → chat → marker → leave`), end-incident status truthfulness.
- **Level 2 (Live Data, Map, Video & Telemetry):** API-vs-UI device/telemetry consistency, Cesium map coordinate accuracy against simulator, telemetry freshness under `sim-offline`, video-to-drone stream association, `video-freeze` detection.
- **Level 3 (Multi-user, Time, Recovery, Security & Performance):** Multi-user real-time chat & shared marker sync, late join + browser refresh persistence, closed-incident audit history attribution, `socket-kick` recovery without duplicates, RBAC (`403` enforcement for Observers), performance latency budget & ARIA/keyboard landmarks.

## 5. Evidence & Failure Classification

Each scenario emits a structured record distinguishing `PASS`, `FAIL`, `WARNING`, and `INCONCLUSIVE`:
- **Never** reports an unverifiable scenario as `PASS`.
- Captures per-scenario screenshots (`testing/evidence/<runId>/<id>.png`), browser console errors, failed network requests, API/telemetry snapshots, measured latencies, timestamps, and step-by-step reproduction instructions.
- Persists run history in `testing/reports/history.json` with one-click JSON export in the dashboard.

## 6. Cost & Flakiness Control

1. **Deterministic reset:** Every run resets faults & simulator state (`speed: 3`) and uses unique run-scoped incident names (`QA-*-<runId>`).
2. **Transparent local TCP bridge:** A lightweight forwarder inside `incidentguard` routes `127.0.0.1:4010/4000/8889/8189` to `frontend/backend/video`, enabling real WebRTC/WHEP TCP playback in Docker Desktop without modifying the product.
3. **Zero wasted LLM calls:** All 14 deterministic invariants run in pure TypeScript + Playwright at zero API token cost, reserving LLM agents strictly for exploratory reasoning / future visual anomaly triage.
4. **Targeted execution:** Supports running individual levels (`L1`, `L2`, `L3`) or the full suite (`all`).
5. **No arbitrary sleeps where avoidable:** Uses Playwright `waitFor`, `waitForFunction`, and explicit socket/state transitions with bounded timeouts.

## 7. Known Unimplemented Checks / Future Extensions

- Continuous 1-hour soak/memory-leak profiling (currently bounded baseline load & latency checks).
- Pixel-level thermal/frame-diff validation via `canvas.getContext('2d')` on WebRTC `<video>` frames (currently `requestVideoFrameCallback` + `currentTime` + WHEP path verification).
- Automated WCAG color-contrast sweep via `axe-core`.
