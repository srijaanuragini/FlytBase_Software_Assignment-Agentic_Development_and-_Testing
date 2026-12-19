# System Architecture — Live Incident Response & IncidentGuard

## 1. High-Level System Architecture

The solution extends the FlytBase Cockpit starter kit in place without replacing its simulator, video pipeline, or control API. Two new cleanly separated layers sit alongside it: **Bug Injection Control** (isolated admin panel + flags) and **IncidentGuard** (independent QA runner + dashboard).

```mermaid
flowchart TB
  subgraph Users["Browser Clients (Responders)"]
    UI["Live Incident Response UI\nReact 18 + Vite + Cesium + Zustand\n:4010"]
  end

  subgraph Core["Starter-Kit + Extended Backend"]
    API["Express + Socket.io Server\n:4000\nIncidents, Chat, Markers, History,\nControl API & Dashboard (/dashboard)"]
    DB[("Atomic JSON Event & Snapshot Store\n/app/data/incident-store.json\n(Docker Volume)")]
    BUG["Bug Injection Module\n/api/admin/bugs & /bugs UI\n(Isolated from QA Runner)"]
    SIM["Drone Simulator\ninternal :4100\nDeterministic State Machine"]
    MED["MediaMTX + ffmpeg\nWHEP :8889 | RTSP :8554 | ICE :8189"]
  end

  subgraph QA["IncidentGuard (Isolated Container :4020)"]
    ORCH["Test Orchestrator + Express API\n:4020"]
    PW["Playwright Multi-Context Browser Engine\nLevels 1, 2, 3 Scenarios"]
    EV["Evidence Store\nScreenshots, Logs, Snapshots, JSON Reports"]
  end

  UI <-->|"HTTP REST + Socket.io"| API
  UI <-->|"WebRTC (WHEP)"| MED
  API <-->|"Socket.io /sim + HTTP"| SIM
  API <-->|"MediaMTX v3 API"| MED
  API <-->|"Atomic Read/Write"| DB
  BUG -.->|"Runtime Feature Flags\n(NEVER exposed to QA)"| API
  BUG -.->|"Opaque Runtime Behavior\n(via frontend config sync)"| UI

  PW -->|"Real User Interaction"| UI
  ORCH -->|"Public APIs & Socket Ground Truth\n+ Control API Faults"| API
  ORCH --> EV
  ORCH --- PW
```

## 2. Design Principles & Key Decisions

1. **Extend, don't rewrite:** Reuse `protocol`, `simulator`, `video`, `socket-client.ts`, `CesiumMap.tsx`, and `whep.ts`.
2. **Persistence choice — Atomic File-Backed JSON Store (`backend/src/persistence/store.ts`):**
   - *Why not Postgres/Redis?* Unnecessary extra infrastructure for a single-node local Docker assignment.
   - *Why not `better-sqlite3`?* Requires native C++ compilation (`python3`, `make`, `g++`) on `node:20-alpine` and host Node is absent (cannot easily regenerate root `package-lock.json` on host).
   - *Why atomic JSON store?* Zero external dependencies, zero native builds, full durability across container restarts via a named Docker volume (`incident_data:/app/data`), atomic temp-file + `rename()` writes preventing partial corruption, structured collections (`incidents`, `participants`, `messages`, `markers`, `events`), and easy snapshot inspection for audit/testing.
3. **Authentication simplification:** Name + role join (`Commander`, `Operator`, `Responder`, `Observer`) issuing an opaque session token (`participantId` + HMAC-signed/server-verified token stored in `sessionStorage` per tab so two tabs/contexts act as distinct users). Role-based permissions enforced server-side (e.g., only `Commander` or incident creator can end an incident; `Observer` is read-only for markers and commands).
4. **Strict QA Isolation:** IncidentGuard runs in its own container (`testing/`) on port `4020`. It **never** calls `/api/admin/bugs`, **never** imports backend source files, and **never** reads bug-injection config files or environment variables. It judges correctness purely from user-visible UI, public APIs, simulator state snapshots, socket messages, and video playback metrics.

## 3. Protocol Extensions (`protocol/src/index.ts`)

Shared TypeScript contracts added to `@cockpit/protocol`:
- **Roles & Permissions:** `ParticipantRole = 'commander' | 'operator' | 'responder' | 'observer'`
- **Incidents:** `IncidentStatus = 'active' | 'ended'`, `IncidentSummary`, `IncidentDetail`, `Participant`
- **Collaboration:** `ChatMessage` (`channel: 'group' | 'dm'`, `senderId`, `recipientId?`, `clientMsgId` for idempotency), `MapMarker` (`id`, `incidentId`, `authorId`, `authorName`, `kind`, `label`, `note`, `latitude`, `longitude`, `createdAt`)
- **History / Audit:** `IncidentEvent` (`id`, `incidentId`, `type`, `actorId`, `actorName`, `summary`, `payload`, `timestamp`, `seq`)
- **Socket Events:**
  - Client → Server: `incident:join`, `incident:leave`, `incident:presence`
  - Server → Client (room `incident:{id}`): `incident:updated`, `incident:participants`, `incident:message`, `incident:marker`, `incident:marker_deleted`, `incident:event`
- **Telemetry Freshness:** `FreshnessState = 'fresh' | 'delayed' | 'stale' | 'disconnected'` (default configurable thresholds: Fresh ≤ 2.5 s, Delayed 2.5–6 s, Stale 6–15 s, Disconnected > 15 s or socket offline).

## 4. Backend Architecture (`backend/src/`)

New modular folders plugged into `createApp()`:
- `persistence/store.ts`: Atomic JSON repository with load/save, monotonic sequence generator (`seq`), schema versioning, and clean separation of domain entities.
- `incidents/service.ts` & `incidents/router.ts`:
  - `POST /api/incidents` — create incident + creator joins as `commander`.
  - `GET /api/incidents` — list active and ended incidents with participant counts.
  - `GET /api/incidents/:id` — full state snapshot (metadata, participants, messages, markers, events) supporting late join & review.
  - `POST /api/incidents/:id/join` — idempotent join guarded by `(incidentId, sessionId)` deduplication.
  - `POST /api/incidents/:id/leave` — marks participant left, records event.
  - `POST /api/incidents/:id/end` — role-checked (`commander`/creator), transitions incident to `ended`, freezes mutations, records closing event.
  - `POST /api/incidents/:id/participants/:pid/location` — updates responder geolocation/presence.
- `communications/router.ts`:
  - `GET|POST /api/incidents/:id/messages` — group & DM messaging with `clientMsgId` idempotency.
  - `GET|POST|DELETE /api/incidents/:id/markers` — shared map markers/annotations with author attribution.
- `telemetry/freshness.ts`: Shared freshness evaluator and simulator snapshot comparison endpoint (`GET /api/telemetry/meta` exposes configurable freshness thresholds).
- `bug-injection/` (separate top-level folder wired via `backend/src/bugs/bridge.ts`):
  - Admin endpoints under `/api/admin/bugs` (`GET`, `POST`, `DELETE`) + minimal web panel at `http://localhost:4000/bugs`.
  - Manages 8 independent realistic bug switches (see Section 8).

## 5. Frontend Architecture (`frontend/src/`)

Dark operational emergency-response theme extending the existing Cockpit layout:
- **Routes / Modes:**
  - Incident Lobby / Switcher Drawer (create, browse active/ended, join with name + role + optional starting location, leave, end).
  - Live Operational Workspace (active or read-only ended incident):
    - **Top Bar:** Incident badge + status pill (`ACTIVE` / `ENDED`), connection badge (`socket connected` / `reconnecting` / `disconnected`), participant count, `Leave` / `End Incident` controls, role pill, links to Control Panel & IncidentGuard.
    - **Left Rail (tabbed):**
      - *Devices*: Drones + docks with inline freshness pills (`FRESH`/`DELAYED`/`STALE`/`DISCONNECTED`).
      - *Telemetry*: Dynamic schema-tolerant panel rendering core flight fields + `last update age`, `freshness state`, `connection status`, `drone ID`, plus an **Additional Fields** section that automatically displays any unexpected or newly added simulator telemetry keys and gracefully displays `—` for missing optional fields.
      - *People*: Live participant list with role, online/disconnected presence, distance/coords, and `Locate` button.
    - **Center Canvas:** `CesiumMap` enhanced with:
      - Drone freshness visuals (dimmed/amber/red styling and stale label when telemetry stops updating; never silently freezes old coords as current).
      - Responder/participant markers on map with distinct pins and labels.
      - Shared incident annotations/markers with click-to-place mode, category (`hazard`, `fire`, `staging`, `medical`, `note`), author attribution, and tooltip.
    - **Video Tile (docked bottom-right on map):**
      - Shows bound `droneId`, active `streamUrl`, connection/freshness badge (`LIVE`, `CONNECTING`, `RECONNECTING`, `FROZEN`, `OFF`).
      - Frame-progress detector using `requestVideoFrameCallback` (fallback to `video.currentTime` delta + `canvas` luminance diff) so a genuinely frozen frame can **never** remain labeled `LIVE`.
      - `data-stream-drone` / `data-video-src` attributes expose the *actual* peer stream URL bound to the `<video>` element (separately from the label text) for honest debugging & semantic inspection.
    - **Right Rail (tabbed):**
      - *Chat*: Group channel + Direct Message thread selector, composer with disabled state when ended/observer, optimistic-free or confirmed send indicators, timestamps, sender attribution.
      - *Timeline*: Append-only historical event log (incident start/end, joins/leaves, drone takeoff/land/alerts, markers, messages) supporting late-join catch-up and post-incident review.
- **State Management:**
  - `telemetry.store.ts` (extended with `lastUpdated[deviceId][attr]`, freshness ticker, out-of-order timestamp guard).
  - `incident.store.ts` (new Zustand store for session identity, incidents list, active incident, participants, messages with `clientMsgId` dedup, markers, events, connection/recovery state).
- **Network Disconnection & Recovery:**
  - Preserves existing `socket-client.ts` manual reconnect logic.
  - On reconnect, re-subscribes to telemetry topics **and** fetches canonical incident state snapshot (`GET /api/incidents/:id`) merging by ID / `clientMsgId` / `seq` to prevent dropped updates and duplicate entries.

## 6. Testing System Architecture — IncidentGuard (`testing/`)

Standalone Node 20 + Express + Playwright container (`mcr.microsoft.com/playwright` base image, port `4020`):
- `orchestrator/`: Manages test runs, category selection, timeouts, retries (max 1 transient retry for infrastructure only, never hiding real bugs), history persistence (`reports/history.json`), JSON report export.
- `browser/`: Multi-context Chromium launcher with per-context console error capture, failed network request capture, and screenshot capture.
- `scenarios/`:
  - **Level 1 (`level1/`):** Visual & responsive layout (desktop 1440×900 + narrow 1024×768 / mobile), functional forms & buttons, rapid double-click join protection, full E2E incident journey (create → join → inspect drone → message → place marker → leave → end).
  - **Level 2 (`level2/`):** API-vs-UI consistency, Cesium map coordinate verification against `/api/control/state` (reads live rendered/exposed entity positions — not mocked coordinates), telemetry freshness & out-of-order/wrong-drone checks, dynamic extra-field tolerance, video-to-drone stream binding & frozen-video detection.
  - **Level 3 (`level3/`):** Dual/triple independent browser contexts (multi-user marker sync, group + DM chat sync, presence updates, duplicate event detection), browser refresh + late joiner + closed-incident audit history attribution/completeness, socket kick/drop/delay + `video-freeze` + `sim-offline` recovery via Control API, performance latency measurements (page load, socket update latency, message delivery latency), keyboard navigation / ARIA accessibility checks, role-based security/permission checks (e.g., observer cannot end incident or add marker).
- `assertions/`: Pure semantic checkers returning `{ status: 'PASS' | 'FAIL' | 'WARNING' | 'INCONCLUSIVE', severity, expected, actual, reproduction_steps, details }`.
- `dashboard/`: Dark QA dashboard UI served on `http://localhost:4020` showing live health summary, pass/fail/warning/inconclusive counts, category runner, execution history, individual failure inspector with inline screenshots, console logs, network logs, API/telemetry snapshots, and report export (JSON).

## 7. Fault Injection & Bug Injection Architecture

- **Environment Faults (existing starter kit):** Driven via `/api/control/fault` (`socket-kick`, `socket-refuse`, `socket-delay`, `socket-drop`, `sim-offline`, `video-freeze`, `video-stutter`, `video-degrade`, `video-flicker`).
- **Product Bug Injection (new `bug-injection/`):** 8 independently toggleable realistic bugs via `/api/admin/bugs` and `http://localhost:4000/bugs`. **Strictly isolated from IncidentGuard.**

| Bug ID | Level | Realistic Failure Description |
|---|---|---|
| `BUG-01` | L1 | **Duplicate Join on Double-Click:** Join button fails to disable while submitting AND backend skips idempotency check → responder appears twice in participant list. |
| `BUG-02` | L1 | **False Ended Status:** Ending an incident shows a success toast, but the incident status stays `active` instead of `ended`. |
| `BUG-03` | L2 | **Swapped Drone Map Coordinates:** On the map, `drone-1` renders coordinates belonging to `drone-2` while its label stays `Drone 1`. |
| `BUG-04` | L2 | **Stale Telemetry Shown as Fresh:** Freshness evaluator ignores timestamp age and always labels telemetry as `FRESH` even when updates stop or are dropped. |
| `BUG-05` | L2 | **Mismatched Video Stream on Switch:** Selecting another drone updates the video header label, but the WHEP player keeps streaming the previous drone's feed. |
| `BUG-06` | L3 | **Unsynchronized Shared Marker:** A newly placed map marker appears locally for the author, but fails to broadcast to other participants in the incident. |
| `BUG-07` | L3 | **Duplicate Events on Reconnect:** Socket reconnection skips `clientMsgId`/event `seq` deduplication, duplicating messages/timeline entries. |
| `BUG-08` | L3 | **Corrupted Audit History Attribution:** Incident history omits the `marker_added` or `participant_left` event (or attributes it to the wrong participant). |

## 8. Cost, Reliability & Flakiness Control

- **Deterministic setup:** Every test suite resets simulator state (`POST /api/control/sim {action:"reset"}`) and creates uniquely prefixed isolated incidents (`QA-<runId>-<scenario>`).
- **Zero arbitrary sleeps:** Use Playwright `expect.poll()`, explicit socket event waiters, and WebRTC `video.currentTime` / frame observers with bounded timeouts.
- **Deterministic checks first, zero wasted LLM calls:** Measurable invariants (coordinates, stream URLs, participant counts, timestamps, event attribution, RBAC status codes, latency thresholds) run 100% deterministically in code — fast, cheap, repeatable, zero hallucination. Optional semantic inspection hooks are documented as extension points without burning API cost on deterministic checks.
- **Clear failure classification:** Distinguish `PASS`, `FAIL`, `WARNING`, and `INCONCLUSIVE` (never report unverifiable state as `PASS`).
- **Evidence retention:** Per-run folder under `testing/evidence/<runId>/` containing full JSON report, failure screenshots, console logs, failed network requests, and API/telemetry snapshots.
