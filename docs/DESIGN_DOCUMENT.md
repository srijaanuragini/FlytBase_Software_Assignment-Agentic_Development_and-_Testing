# Live Incident Response & IncidentGuard — Design Document

> **PDF Version:** `docs/DESIGN_DOCUMENT.pdf` (strictly 2 pages, A4).

## 1. Agent Orchestration & Development Workflow
We treated the build as an Agentic Development Lifecycle (ADLC) across six coordinated role stages logged in `docs/AGENT_WORK_LOG.md`, with Phase 0 planning gated before implementation:
1. **Product Architect:** Cloned starter kit, audited APIs/sockets/faults, mapped documented vs inferred requirements (`docs/REQUIREMENT_TRACEABILITY.md`), wrote `docs/ARCHITECTURE.md`.
2. **Backend Engineer:** Extended `protocol/`, built atomic JSON persistence, incident/participant/chat/marker/audit services, RBAC, freshness metadata, and isolated bug hooks.
3. **Frontend Engineer:** Built the dark 3-column React + Cesium workspace (`IncidentLobby`, dynamic `TelemetryPanel`, freshness-aware `CesiumMap`, `VideoTile` with stall detection, `ChatPanel`, `MarkersPanel`, `TimelinePanel`).
4. **QA Automation Engineer:** Built standalone **IncidentGuard** (`testing/`, port `:4020`) with Playwright multi-context sessions, transparent Docker TCP proxy, 14 scenarios across Levels 1–3, and evidence dashboard.
5. **Reliability Engineer:** Wired 8 independently toggleable realistic bugs (`bug-injection/`) plus starter-kit fault scenarios (`sim-offline`, `socket-kick`, `video-freeze`).
6. **Integration & Review Engineer:** Executed clean baseline runs, fixed real bugs caught by IncidentGuard (`apiFetch` double-`JSON.stringify`, `SIM_EVENTS` import, UI overlaps), ran the 8/8 bug sweep, and generated submission deliverables.

## 2. Product Architecture
We extended the FlytBase Cockpit starter kit in place — preserving its deterministic simulator (`:4100`), Socket.io hub (`:4000`), MediaMTX/WHEP video pipeline (`:8889`), and Control API — while adding three modular layers:
- **Backend (`backend/src/`):** Express + Socket.io hub extended with `persistence/store.ts` (atomic temp-file + rename JSON store on Docker volume `incident_data`), `incidents/` (lifecycle, idempotent join, presence, RBAC), `communications/` (group/DM chat with `clientMsgId` dedup, shared markers), and `telemetry/freshness.ts` (configurable thresholds: Delayed 2.5 s, Stale 6 s, Disconnected 15 s).
- **Frontend (`frontend/src/`):** React 18 + Zustand 5 + Cesium 1.122. `incident.store.ts` uses per-tab `sessionStorage` identities so multiple browser contexts act as distinct responders. `telemetry.store.ts` guards against out-of-order position timestamps and dynamically renders extra/unknown telemetry fields (`FR-3.3`). `VideoTile.tsx` tracks `requestVideoFrameCallback`/`currentTime` progress and exposes actual bound stream URLs separately from header labels. `CesiumMap.tsx` renders freshness-tagged drone labels, responder pins, shared markers, click-to-place mode, and a read-only `window.__LIR_MAP_STATE__()` coordinate handle.
- **Bug Injection (`bug-injection/`):** 8 independent flags toggled via `/api/admin/bugs` and `http://localhost:4000/bugs`, taking effect immediately without container restarts.

## 3. Main Implementation Simplifications
- **Missing external PRD:** The referenced *"Live Incident Response: Product Requirements"* document was unavailable in the workspace; documented vs inferred decisions (freshness thresholds, role matrix) are explicitly labeled in `docs/REQUIREMENT_TRACEABILITY.md`.
- **Auth:** Name + role selection (`commander`, `operator`, `responder`, `observer`) with per-tab `sessionId` rather than OIDC/passwords; RBAC (`403`) is enforced server-side.
- **Persistence:** Zero-dependency atomic JSON store on a named Docker volume instead of Postgres/Redis (no extra infra, zero native C++ build friction on Alpine).
- **Location & Video:** Responders use mocked/simulated coordinates; drones use the starter kit's looping aerial MP4 clips via MediaMTX.

## 4. Testing-System Architecture — IncidentGuard
IncidentGuard runs in its own isolated Docker container (`mcr.microsoft.com/playwright:v1.49.1-noble`, port `:4020`).
- **Strict Isolation:** Never imports backend code and never calls `/api/admin/bugs`, `/api/incidents/client-policy`, or reads bug config files.
- **Local TCP Proxy:** Routes `127.0.0.1:4010/4000/8889/8189` to `frontend`/`backend`/`video` inside Docker so Chromium exercises the exact user-facing URLs with zero app hacks.
- **Dashboard & Evidence:** Real-time runner controls (All / L1 / L2 / L3), run history (`history.json`), JSON report export, per-scenario screenshots, console/network errors, API/telemetry snapshots, metrics, and reproduction steps.

## 5. How Expected Behavior Is Defined (Oracle Design)
Each scenario cross-checks an **observable UI claim** against an **independent oracle**:
- Join idempotency → participant count in UI People list AND `/api/incidents/:id` (`=== 1`).
- Action truthfulness → toast vs UI `data-status` AND backend `incident.status`.
- Map accuracy → rendered Cesium coordinates (`__LIR_MAP_STATE__`) vs `/api/control/state` (≤ 55 m tolerance).
- Telemetry freshness → UI freshness badge after injecting `sim-offline` fault past `staleMs`.
- Video association & freshness → actual bound `<video>` WHEP URL path vs selected drone ID; `video-freeze` precondition requires `live` first (refusing false `PASS`).
- Multi-user sync & recovery → second isolated browser context arrival + exact occurrence count (`=== 1`) post `socket-kick`.
- Audit & RBAC → persisted event actor names after closing + HTTP `403` on Observer mutations.

## 6. Testing Levels & Categories Covered (14 Scenarios)
- **Level 1 (4):** Visual & responsive UI (`1440×900` + `768×1024`), rapid double-click Join guard, E2E workflow (`create → drone → chat → marker → leave`), end-incident status truthfulness.
- **Level 2 (5):** API-vs-UI consistency, Cesium map geospatial verification, telemetry freshness under `sim-offline`, video-to-drone stream binding, `video-freeze` detection.
- **Level 3 (5):** Multi-user real-time chat & marker sync, `socket-kick` disconnect/recovery deduplication, late join + refresh persistence + closed-incident audit attribution, Observer RBAC `403` enforcement, performance latency & ARIA landmarks.

## 7. Injected Bugs & Detection Results (8/8 Caught)
All 8 bugs were toggled ON independently via `/api/admin/bugs` and detected black-box with **zero** false negatives:

| Bug | Lvl | Fault | Detecting Scenario | Evidence Observed |
|---|---|---|---|---|
| `BUG-01` | L1 | Duplicate join on double-click | `L1-DoubleClick-Join` | `FAIL`: API=2, UI=2 `"Rapid Responder"` |
| `BUG-02` | L1 | False success ending incident | `L1-End-Incident-Truth` | `FAIL`: Toast=`"Incident ended"`, UI/API=`"active"` |
| `BUG-03` | L2 | Swapped drone map coords | `L2-Map-Geospatial` | `FAIL`: `drone-1` delta=`158m` vs sim truth |
| `BUG-04` | L2 | Stale telemetry shown as fresh | `L2-Telemetry-Freshness` | `FAIL`: UI=`"fresh"` while sim=`"disconnected"` |
| `BUG-05` | L2 | Video label ≠ actual stream | `L2-Video-Association` | `FAIL`: `drone-2` label streaming `drone-1/whep` |
| `BUG-06` | L3 | Marker not broadcast to peers | `L3-MultiUser-Sync` | `FAIL`: Chat synced (227 ms); marker missing on B |
| `BUG-07` | L3 | Duplicate events on reconnect | `L3-Network-Recovery` | `FAIL`: Pre-disconnect message appeared `2` times |
| `BUG-08` | L3 | Corrupted audit history | `L3-Late-Join-And-History` | `FAIL`: Dropped `marker_added`; `"Unknown Responder"` |

**Bonus real bug caught organically:** On IncidentGuard's very first run, it caught a real `apiFetch()` double-`JSON.stringify()` bug (`400 Bad Request`) that `tsc --noEmit` missed.

## 8. Cost & Flakiness Management
- **Zero LLM token cost on deterministic checks:** All 14 invariants execute in pure TypeScript + Playwright; LLMs are reserved for future exploratory anomaly triage.
- **Deterministic state & isolation:** Every run clears faults, resets simulator (`speed: 3`), and creates unique run-scoped incident IDs.
- **Honest failure taxonomy:** Separates `PASS`, `FAIL`, `WARNING`, and `INCONCLUSIVE`. Notably, Playwright's open-source Chromium ships VP8-only (no proprietary H.264 decode), so `L2-Video-Freeze-Detection` honestly reports `INCONCLUSIVE` instead of a fake `PASS` when `beforeState !== 'live'`.
- **Targeted execution:** Individual level runs (`L1` ~20 s, `L2` ~40 s, `L3` ~35 s) keep feedback loops fast.

## 9. Tools & Models Used
- **Stack:** TypeScript 5.6, React 18, Vite 5, Cesium 1.122, Zustand 5, Express 4, Socket.io 4.8, MediaMTX + ffmpeg (WebRTC/WHEP), Playwright 1.49.1, Docker Compose v5.8.1.
- **Agentic Environment:** Antigravity with Gemini Helium (High) driving six-stage structured engineering, real-browser execution, screenshot review, and PDF generation.

## 10. With Two Additional Weeks
1. Install full Google Chrome channel (or VP8 simulcast track) in Playwright plus canvas pixel-diff checks for true H.264 frame-freeze detection.
2. Add PostgreSQL + Redis adapter for horizontal multi-node HA and real OIDC/JWT auth with audit signing.
3. Add 1-hour soak/memory-leak profiling, `axe-core` WCAG contrast automation, and an LLM-powered exploratory chaos agent strictly for subtle multi-feature interaction anomalies.
4. Build richer map annotations (polygons, evacuation corridors, drone flight-path planning) and CI/CD gating per PR.
