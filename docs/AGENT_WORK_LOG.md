# Agent Work Log

Tracks coordinated engineering stages simulating the six-agent team workflow (`Product Architect`, `Frontend Engineer`, `Backend Engineer`, `QA Automation Engineer`, `Reliability Engineer`, `Integration & Review Engineer`).

## Entry 001 — Phase 0: Requirements Analysis & Starter-Kit Inspection
- **Agent:** Agent 1 — Product Architect
- **Files created:** `docs/STARTER_KIT_ANALYSIS.md`, `docs/ARCHITECTURE.md`, `docs/REQUIREMENT_TRACEABILITY.md`, `docs/AGENT_WORK_LOG.md`
- **Key findings:** Host has Docker Engine 29.10.2 + Compose v5.8.1 + Python 3.15 (no host Node/npm). External *"Live Incident Response: Product Requirements"* document is missing from workspace; documented vs inferred items are explicitly tagged.

## Entry 002 — Phase 1: Starter-Kit Verification
- **Agent:** Agent 6 — Integration & Review Engineer
- **Actions:** Built & started original 4-service Docker Compose stack (`backend`, `simulator`, `video`, `frontend`).
- **Validation:** `GET /api/health` returned `status: ok, simulator: connected, video: up`; `GET /api/devices` returned 4 docks & 4 drones.

## Entry 003 — Phase 2 & 3: Protocol, Backend Persistence, Incidents & Comms
- **Agent:** Agent 3 — Backend Engineer
- **Files modified/created:**
  - `protocol/src/index.ts` (appended incident, role, participant, chat, marker, event, freshness types)
  - `backend/src/persistence/store.ts` (atomic JSON temp-file + rename persistence on Docker volume `incident_data`)
  - `backend/src/telemetry/freshness.ts` (configurable `FreshnessThresholds`: 2.5s / 6s / 15s)
  - `backend/src/incidents/service.ts`, `backend/src/incidents/router.ts` (lifecycle, idempotent join, presence, RBAC, group/DM chat, markers, audit history)
  - `backend/src/socket/server.ts`, `backend/src/socket/retained.ts`, `backend/src/app.ts`, `backend/src/config.ts`, `backend/src/index.ts`, `backend/src/control/router.ts`
  - `bug-injection/configuration/bugs.ts`, `bug-injection/bugs/controller.ts`, `backend/src/bugs/router.ts`, `backend/public/bugs.html`
- **Issue caught & fixed:** Missing `SIM_EVENTS` import in `backend/src/socket/server.ts` after refactor; fixed and rebuilt.

## Entry 004 — Phase 2 & 3: Live Incident Response Frontend Workspace
- **Agent:** Agent 2 — Frontend Engineer
- **Files modified/created:**
  - `frontend/src/socket/socket-client.ts` (added `emit`, `onEvent`, `onReconnect` while keeping manual kick/refusal reconnect logic)
  - `frontend/src/store/telemetry.store.ts` (freshness tracking, out-of-order position timestamp guard, extra field preservation)
  - `frontend/src/store/incident.store.ts` (per-tab `sessionId`, incident lifecycle, chat dedup, markers, events)
  - `frontend/src/components/IncidentLobby.tsx`, `ParticipantsPanel.tsx`, `ChatPanel.tsx`, `MarkersPanel.tsx`, `TimelinePanel.tsx`
  - Upgraded `CesiumMap.tsx` (freshness styling, participant pins, shared markers, click-to-place mode, read-only `window.__LIR_MAP_STATE__`), `TelemetryPanel.tsx` (dynamic extra fields), `DeviceList.tsx`, `SocketBadge.tsx`, `whep.ts` (`frozen` state detection), `VideoTile.tsx` (explicit `data-bound-drone` & `data-stream-url`), `CockpitPage.tsx`, `styles.css`.
- **Validation:** `tsc --noEmit` inside `frontend` container exited with 0 errors.

## Entry 005 — Phase 4 & 5: IncidentGuard QA System
- **Agent:** Agent 4 — QA Automation Engineer
- **Files created:**
  - `testing/package.json`, `testing/Dockerfile`, `testing/server.ts`, `testing/orchestrator/proxy.ts`, `testing/orchestrator/runner.ts`, `testing/browser/session.ts`, `testing/assertions/result.ts`
  - `testing/scenarios/level1.ts`, `testing/scenarios/level2.ts`, `testing/scenarios/level3.ts` (14 real-browser scenarios across all 3 levels)
  - `testing/dashboard/index.html` (IncidentGuard web dashboard on `:4020`)
- **Design decision:** Built transparent local TCP proxy inside `incidentguard` (`127.0.0.1:4010/4000/8889/8189` → Docker service names) so Chromium interacts with exact user URLs without modifying product code.

## Entry 006 — Real Integration Bugs Caught by IncidentGuard & Root-Cause Diagnostics
- **Agent:** Agent 5 — Reliability Engineer & Agent 6 — Integration & Review Engineer
- **Real bug #1 caught (Run `run-2026-12-19T14-25-55`):** `apiFetch()` already calls `JSON.stringify(opts.body)`, while `incident.store.ts` double-stringified bodies → `400 Bad Request` on `POST /api/incidents`. **Fixed** across all 8 API calls in `incident.store.ts`. TypeScript compilation had NOT caught this; IncidentGuard caught it immediately!
- **Real UI polish spotted from screenshots:** Moved `.notice-toast` to top-center so it never overlaps the FPV video footer, and prevented `Drone 1` wrapping inside `DeviceList`.
- **Real codec boundary diagnosed:** Playwright's open-source Chromium (`headless_shell`) reports `RTCRtpReceiver.getCapabilities('video')` = `['video/VP8']` only, whereas MediaMTX serves H.264 (`avc1`). Rather than allowing a false `PASS` on `L2-Video-Freeze-Detection`, tightened the test to require `beforeState === 'live'` and emit an honest `INCONCLUSIVE` when H.264 decode isn't available in headless Chromium.
- **Next step:** Record complete 8/8 bug detection matrix from live verification run (`task-238`), update docs, and render 2-page `docs/DESIGN_DOCUMENT.pdf`.
