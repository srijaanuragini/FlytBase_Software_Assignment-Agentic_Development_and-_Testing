# Starter Kit Analysis — FlytBase Cockpit

## 1. Repository Overview

- **Repository:** `https://github.com/FlytBaseAILabs/flytbase-ahc-swe-qa-hackathon`
- **Local path:** `flytbase-ahc-swe-qa-hackathon/`
- **Execution model:** Docker Compose (`docker compose watch` for dev with hot sync; `docker compose -f docker-compose.yml up --build` for production nginx build). Host does not require Node/npm; Docker Desktop + WSL2 handles all services.
- **Monorepo workspaces:** `protocol`, `backend`, `simulator`, `frontend` (TypeScript 5.6, npm workspaces), plus `video` (MediaMTX + ffmpeg container).

## 2. Services & Ports

| Service | Host Port | Stack | Responsibility |
|---|---|---|---|
| `frontend` | `4010` (`5173` inside dev container, `80` in prod nginx) | React 18, Vite 5, Cesium 1.122, Zustand 5, socket.io-client 4.8 | Cockpit UI: map, device list, telemetry panel, WebRTC video tile, alerts |
| `backend` | `4000` | Express 4, socket.io 4.8, `tsx` | Socket.io fan-out + retained state, HTTP control API proxy, MediaMTX API driver, fault controller, vanilla JS control panel (`/dashboard`) |
| `simulator` | internal `4100` | Node 20, socket.io-client, seeded RNG | Deterministic dock & drone state machines; publishes telemetry at 1–2 Hz to `/sim` namespace |
| `video` | `8554` (RTSP), `8889` (WHEP), `8189` (WebRTC UDP/TCP), `127.0.0.1:9997` (MediaMTX API) | MediaMTX + ffmpeg | Four looping aerial clips (`sample-1.mp4` .. `sample-4.mp4`), rotated per drone index |

## 3. Existing Architecture & Key Modules

### `protocol/src/index.ts` (shared contract)
- `ORG_ID = 'flytbase'`, `DEVICES_TOPIC = 'devices'`
- Topic helper: `topic(orgId, deviceId, attribute)` → `flytbase/{deviceId}/telemetry/{attribute}`
- Drone attributes: `heartbeat`, `global_position`, `attitude`, `battery`, `flight_status`, `alerts`, `video`
- Dock attributes: `heartbeat`, `dock`
- Commands: `takeoff`, `land`
- Fault kinds (9): `socket-kick`, `socket-refuse`, `socket-delay`, `socket-drop`, `sim-offline`, `video-freeze`, `video-stutter`, `video-degrade`, `video-flicker`

### `backend/src/`
- `app.ts`: Express + HTTP server + Socket.io hub + `VideoController` + `FaultController` + `SimClient`.
- `socket/server.ts`:
  - Default `/` namespace for browsers (handshake `auth: { 'org-id': 'flytbase' }`).
  - `Subscribe` joins room and immediately replays last retained value (except `/alerts`).
  - `Unsubscribe` leaves room; `command` proxies to simulator HTTP API.
  - `/sim` namespace guarded by `SIM_SHARED_SECRET`.
- `control/router.ts`:
  - `GET /api/health` → `{ status, simulator, video, uptime }`
  - `GET /api/devices` → `{ devices, orgId }`
  - `GET /api/control/state` → full simulator snapshot (`running`, `speed`, `tick`, `drones`)
  - `POST /api/control/sim` → `{ action: 'start' | 'stop' | 'reset', speed? }`
  - `POST /api/control/command` → `{ deviceId, type: 'takeoff' | 'land' }`
  - `POST /api/control/drones` / `DELETE /api/control/drones/:id`
  - `POST /api/control/video` → `{ action: 'start' | 'stop', deviceId? }`
  - `GET|POST|DELETE /api/control/fault` (plus `DELETE /api/control/fault/:kind?deviceId=`)
- `control/faults.ts`: Timed windows for socket/sim faults and MediaMTX path pausing/re-encoding (`stutter` = 3 fps, `degrade` = 320x180 80kbit/s, `flicker` = periodic pause/resume).
- `control/video.ts`: Manages MediaMTX paths at runtime via `/v3/config/paths/add/{deviceId}` and `/delete/{deviceId}`. Rotates sample clips by numeric suffix in `deviceId` (`drone-1` → `sample-1.mp4`, etc.).

### `simulator/src/`
- `world.ts`: Default 4 dock+drone pairs spaced 150 m apart, seeded RNG (`SIM_SEED=42`), `SIM_TICK_MS=500`.
  - Every tick (2 Hz): `global_position`, `attitude`.
  - Every 2nd tick (1 Hz): `heartbeat`, `battery`, `flight_status`, dock `heartbeat`, dock `dock`.
  - On transition: `alerts` (`TAKEOFF`, `LANDED`, `LOW_BATTERY`, `CRITICAL_BATTERY`).
- `drone.ts`: `standby` → `taking_off` (3 m/s to 30 m) → `in_flight` (10 m/s fixed heading, 0.1%/s battery drain) → `landing` (return-to-dock unless critical battery ≤ 5%).

### `frontend/src/`
- `socket/socket-client.ts`: Ref-counted subscribe/unsubscribe; **handles manual reconnect** after `io server disconnect` (1 s) and middleware handshake rejection (2 s).
- `store/telemetry.store.ts`: Zustand store holding `devices`, `selectedDeviceId`, `data[deviceId][attribute]`, `track[deviceId]` (capped at 2000), `alerts` (capped at 20), `panRequest`.
- `components/CesiumMap.tsx`: 3D/2D Cesium globe, GLB drone models, dock SVG billboards, track polylines, dotted ground drop lines + height labels, pan-to-device, left-click selection. Dock staleness threshold is currently hardcoded to `5000 ms` (drones have no freshness UI yet).
- `components/TelemetryPanel.tsx`: Fixed 9-row table (battery, RLT/AGL/ASL, H-speed, V-speed, heading, wind, distance from home). Does not show `battery.temperature`, `voltage`, `remaining_flight_time`, `gps_satellites`, last-update time, freshness state, or unexpected/extra telemetry fields.
- `components/VideoTile.tsx` & `whep.ts`: Connects to WHEP URL, checks `video.currentTime` every 1 s with `STALL_MS = 4000`, auto-retries every 1.5 s. Shows `off` / `connecting` / `live` / `reconnecting`. Does **not** expose active stream metadata/drone association checksum for external verification, nor explicit `stale`/`frozen` state distinct from `reconnecting`.

## 4. Missing Pieces & Gaps Relative to Assignment Requirements

| Area | Starter Kit Status | Needed for Live Incident Response |
|---|---|---|
| Incidents | None | Create, list active/ended, join, leave, end, status lifecycle, duplicate-join guard |
| Participants & Presence | None | Name/role-based join, mocked/geolocated position, online/away/disconnected presence, late join |
| Persistence | None (in-memory only) | Persistent store surviving backend restart for incidents, participants, messages, markers, audit events |
| Communication | None | Group incident chat, direct messages (DM), unread indicators, real-time sync without duplicates |
| Shared Map Annotations | None | Shared markers/pins/zones with author attribution, category, timestamps, live sync on Cesium map |
| Drone Freshness & Dynamic Telemetry | Fixed 9 rows; no drone freshness states | Schema-tolerant rendering (handles extra/missing fields), configurable `Fresh`/`Delayed`/`Stale`/`Disconnected` thresholds |
| Video Association & Frozen Detection | Label reads `device.name`; `reconnecting` after 4 s stall | Explicit drone-ID binding verification, frame-progress freshness indicator, never label frozen stream as `live` |
| Activity Timeline & History | None | Append-only attributed event log, late-join catch-up, closed-incident read-only review |
| Bug Injection | Only environment faults (`socket-*`, `sim-offline`, `video-*`) | 8+ independent realistic product bug flags isolated from the testing system |
| E2E Testing System | Only Vitest unit tests | **IncidentGuard**: standalone Playwright-based multi-user QA orchestrator + evidence collector + live dashboard |

## 5. Missing External Requirements Document

The assignment PDF references an external document titled **"Live Incident Response: Product Requirements"** (citing sections §6, §7.1–§7.5, §8, §8.1, §9, FR-3.1, and FR-3.3). That document is **not** included in the workspace or the starter-kit repository.

- **Documented requirements** (confirmed from the PDF + starter kit README/reference/AGENTS.md) are marked `DOCUMENTED` in `docs/REQUIREMENT_TRACEABILITY.md`.
- **Inferred / reasonable implementation decisions** (where §6–§9 details are unavailable) are marked `INFERRED` so reviewers can clearly distinguish them.

## 6. Reusable Assets & Constraints

- **Reuse directly:** `protocol/` types and topic helpers, `simulator/` deterministic state machine, `video/` MediaMTX + WHEP pipeline, `backend/src/control/*` fault & control API, `frontend/src/socket/socket-client.ts`, `frontend/src/components/CesiumMap.tsx` + `whep.ts`, all dock/drone 3D models & SVG icons.
- **Windows / Docker constraints:** Host has Docker Engine + Compose v5.8.1 and Python 3.15, **no host Node/npm**. All TypeScript checks, unit tests, builds, and Playwright runs will execute inside Docker containers. Avoid native C++ Node addons on Alpine.
- **Critical starter-kit gotchas:**
  1. `socket.io-client` does not auto-reconnect after server kick or middleware refusal — keep the custom reconnect logic in `socket-client.ts`.
  2. Never retain `/alerts` topics on the backend (replays stale toasts on reconnect).
  3. Keep `cesium` hoisted in root workspace for `vite-plugin-cesium`.
  4. `frontend/public/config.js` drives dev-mode URLs; prod nginx uses `docker-entrypoint.sh`.
  5. `video/mediamtx.yml` advertises `127.0.0.1:8189` for ICE candidates — inside Dockerized Playwright, WHEP networking must reach the MediaMTX container properly (addressed via Docker network / `host.docker.internal` or host networking / additional ICE host config).
