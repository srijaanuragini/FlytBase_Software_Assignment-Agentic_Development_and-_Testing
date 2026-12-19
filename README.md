# FlytBase Live Incident Response & IncidentGuard

A real-time emergency response workspace (**Live Incident Response**) paired with an isolated, black-box Playwright testing platform (**IncidentGuard**), built by extending the official FlytBase Cockpit starter kit without replacing its simulator, video pipeline, or control API.

## Quick Start (One Command)

Prerequisites: Docker Desktop (with WSL2 on Windows) or Docker Engine + Compose plugin. No host Node/npm required.

```bash
docker compose up --build -d
```

Wait ~20–30 seconds for all 5 services (`backend`, `simulator`, `video`, `frontend`, `incidentguard`) to initialize.

| Service | URL | Purpose |
|---|---|---|
| **Live Incident Response** | http://localhost:4010 | Shared live workspace: incidents, map, drones, dynamic telemetry, video, markers, chat, DM, timeline |
| **Control Panel** | http://localhost:4000/dashboard | Starter-kit simulator control: take off, land, add drones, inject environment faults |
| **Bug Injection Console** | http://localhost:4000/bugs | Isolated toggles for 8 realistic product bugs (strictly isolated from QA runner) |
| **IncidentGuard QA** | http://localhost:4020 | Standalone Playwright E2E testing dashboard, live execution, evidence inspector, JSON export |

For dev mode with hot file syncing:

```bash
docker compose watch
```

## Key Features Implemented

### Live Incident Response (Product)
- **Incident management:** Create, list active/ended, join, leave, end, duplicate-join protection, server-confirmed actions.
- **Role-based participants & presence:** `commander`, `operator`, `responder`, `observer` (read-only enforced with HTTP `403`). Per-tab sessions allow multi-user testing across tabs/contexts.
- **Interactive 3D/2D Cesium map:** Live simulator drone positions, freshness-colored drone labels (`[DELAYED]`, `[STALE]`, `[OFFLINE]`), participant location pins, shared incident markers with click-to-place or accessible form creation.
- **Dynamic schema-tolerant telemetry:** Displays drone ID, core flight metrics, freshness state (`fresh`/`delayed`/`stale`/`disconnected`), last-update age, and automatically renders additional/custom telemetry fields while gracefully displaying `—` for missing optional fields.
- **Live WebRTC video:** Real WHEP streams bound per drone, explicit stream URL display, `requestVideoFrameCallback` + `currentTime` stall detection (`frozen`/`reconnecting`) so frozen streams are never labeled `live`.
- **Communication & persistence:** Group chat, direct messages (DM), idempotent `clientMsgId` deduplication, append-only activity timeline, late join, post-incident read-only review, atomic JSON persistence on Docker volume `incident_data`.

### IncidentGuard (QA System)
- Runs in its own isolated container (`testing/`) on port `:4020`.
- **Never** reads `/api/admin/bugs`, `/api/incidents/client-policy`, or bug configuration files.
- **14 scenarios across all 3 levels:**
  - **Level 1:** Responsive UI & console errors, rapid double-click Join guard, full E2E workflow, end-incident status truthfulness.
  - **Level 2:** API-vs-UI consistency, Cesium map coordinates vs `/api/control/state`, telemetry freshness under `sim-offline`, video-to-drone stream binding, `video-freeze` detection.
  - **Level 3:** Real-time multi-user chat & marker sync, `socket-kick` disconnect/recovery dedup, late join + refresh persistence + closed-incident audit attribution, Observer RBAC `403` enforcement, performance latency & ARIA landmarks.
- Captures reproducible evidence per run: screenshots, console errors, network errors, API/telemetry snapshots, metrics, reproduction steps, and exportable JSON reports.

## Running Tests

### Via IncidentGuard Dashboard (Recommended)
Open http://localhost:4020 and click:
- **Run All Levels (1–3)**
- Or targeted runs: **Level 1**, **Level 2**, **Level 3**

### Via CLI
```bash
# Run all levels synchronously and save JSON report
curl -s -X POST "http://localhost:4020/api/run?sync=true" -H "Content-Type: application/json" -d '{"levels":[1,2,3]}'

# Inspect health & latest history
curl -s http://localhost:4020/api/status
```

### Bug Injection Verification
Toggle any of `BUG-01` through `BUG-08` via http://localhost:4000/bugs or:

```bash
# Enable BUG-03 (swapped drone map coordinates)
curl -X POST http://localhost:4000/api/admin/bugs -H "Content-Type: application/json" -d '{"id":"BUG-03","enabled":true}'

# Disable all bugs (return to clean baseline)
curl -X DELETE http://localhost:4000/api/admin/bugs
```

## Documentation Index

- `docs/STARTER_KIT_ANALYSIS.md` — Analysis of existing FlytBase Cockpit architecture and gaps
- `docs/ARCHITECTURE.md` — System, backend, frontend, persistence, bug injection, and QA architecture
- `docs/REQUIREMENT_TRACEABILITY.md` — Documented vs inferred requirements matrix & risk mitigations
- `docs/TESTING_STRATEGY.md` — Oracle design, isolation model, flakiness/cost controls
- `docs/AGENT_WORK_LOG.md` — Coordinated six-agent engineering log
- `docs/DESIGN_DOCUMENT.md` & `docs/DESIGN_DOCUMENT.pdf` — Two-page submission design document
- `docs/VIDEO_DEMO_SCRIPT.md` — Five-minute demonstration script

## Stopping & Resetting

```bash
docker compose down          # stop services (preserves incident_data volume)
docker compose down -v       # stop services and wipe persisted incident store
```
