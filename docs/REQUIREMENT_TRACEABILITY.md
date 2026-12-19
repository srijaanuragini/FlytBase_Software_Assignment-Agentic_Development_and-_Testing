# Requirement Traceability Matrix

> **Note on Missing External Document:** The FlytBase assignment PDF references *"Live Incident Response: Product Requirements"* (§6, §7.1–§7.5, §8, §8.1, §9, FR-3.1, FR-3.3). That document is not present in the workspace or starter-kit repository. The **Source** column explicitly separates `DOCUMENTED` requirements (from the PDF + starter-kit docs) from `INFERRED` implementation decisions where external details were unavailable.

| ID | Requirement | Source | Product Module | Test Level & Scenario | Bug Hook |
|---|---|---|---|---|---|
| REQ-01 | Create, list, join, leave, and end incidents | DOCUMENTED (PDF §7.1) | `backend/src/incidents/`, `frontend/src/components/IncidentPanel.tsx` | L1: Incident Lifecycle & E2E Workflow | `BUG-01`, `BUG-02` |
| REQ-02 | Prevent duplicate participation on rapid double-click Join | DOCUMENTED (PDF p.4 example) | `backend/src/incidents/service.ts`, `frontend` Join button lock | L1: Rapid Double-Click Join Test | `BUG-01` |
| REQ-03 | Only display action success after backend confirms | DOCUMENTED (PDF p.2, p.5) | `frontend/src/store/incident.store.ts` | L1: End Incident Status Truthfulness | `BUG-02` |
| REQ-04 | Shared live picture: drones, participants, incident state | DOCUMENTED (PDF §7.2) | `frontend/src/components/CesiumMap.tsx`, `incident.store.ts` | L2/L3: Multi-user Live Workspace Sync | `BUG-03`, `BUG-06` |
| REQ-05 | Live drone locations on interactive map matching simulator | DOCUMENTED (PDF §7.2, p.5) | `CesiumMap.tsx` + exposed entity state inspector | L2: Map Position vs `/api/control/state` | `BUG-03` |
| REQ-06 | Dynamic, schema-tolerant drone telemetry (handles extra/missing fields) | DOCUMENTED (PDF §7.3, FR-3.3) | `TelemetryPanel.tsx` + `telemetry.store.ts` | L2: Telemetry Schema Tolerance & Accuracy | `BUG-04` |
| REQ-07 | Freshness states (`fresh`, `delayed`, `stale`, `disconnected`) | DOCUMENTED (PDF §7.3, §8.1) / Thresholds INFERRED | `backend/src/telemetry/freshness.ts`, `TelemetryPanel.tsx`, `CesiumMap.tsx` | L2/L3: Freshness under `socket-drop` / `sim-offline` | `BUG-04` |
| REQ-08 | Live video feed bound to correct drone; never label frozen as live | DOCUMENTED (PDF §7.3, p.2, p.5) | `VideoTile.tsx`, `whep.ts` | L2: Video Drone Association & `video-freeze` Detection | `BUG-05` |
| REQ-09 | Group messages and direct messages between participants | DOCUMENTED (PDF §7.4) | `backend/src/communications/`, `ChatPanel.tsx` | L1/L3: Group & DM Sync + Dedup | `BUG-07` |
| REQ-10 | Shared map markers & annotations with author attribution | DOCUMENTED (PDF §7.4, p.5) | `backend/src/communications/`, `CesiumMap.tsx` | L3: Multi-user Marker Sync & Attribution | `BUG-06` |
| REQ-11 | Participant presence & mocked/geolocated responder positions | DOCUMENTED (PDF p.3, §7.2) | `backend/src/incidents/`, `ParticipantsPanel.tsx`, `CesiumMap.tsx` | L3: Multi-user Presence Verification | — |
| REQ-12 | Incident activity timeline, late joining, closed-incident review | DOCUMENTED (PDF §7.5, §8) | `backend/src/persistence/store.ts`, `TimelinePanel.tsx` | L3: Late Join, Refresh Persistence, Closed Audit | `BUG-08` |
| REQ-13 | Network disconnection & recovery without duplicates or lost work | DOCUMENTED (PDF §8, p.5) | `socket-client.ts`, `incident.store.ts` | L3: `socket-kick`, `socket-drop`, `socket-delay`, `socket-refuse` | `BUG-07` |
| REQ-14 | Access, role-based permissions & audit history attribution | DOCUMENTED (PDF §8, p.5) / Role matrix INFERRED | `backend/src/incidents/service.ts` | L3: RBAC & Unauthorized Mutation Checks | `BUG-08` |
| REQ-15 | Responsive UI, usability & keyboard/ARIA accessibility | DOCUMENTED (PDF p.4–5) | `frontend/src/styles.css`, semantic HTML/ARIA | L1/L3: Viewport, Keyboard Nav & ARIA Audit | — |
| REQ-16 | Performance & real-time update latency | DOCUMENTED (PDF p.4) | Whole stack | L3: Load, Telemetry & Message Latency Benchmarks | — |
| REQ-17 | Standalone E2E testing system (all 3 levels + evidence + dashboard) | DOCUMENTED (PDF Part 2) | `testing/` (IncidentGuard :4020) | Self-verified across clean & buggy runs | All 8 |
| REQ-18 | Independent bug injection isolated from testing engine | DOCUMENTED (PDF p.4) | `bug-injection/` + `/api/admin/bugs` + `/bugs` UI | Clean=Healthy; Each bug=Detected w/ evidence | `BUG-01..08` |
| REQ-19 | Two-page PDF design doc + 5-min video demo script | DOCUMENTED (PDF p.6–7) | `docs/DESIGN_DOCUMENT.md` + PDF, `docs/VIDEO_DEMO_SCRIPT.md` | Verified page count ≤ 2 and content completeness | — |

## Technical Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| No Node/npm installed on Windows host | Cannot run `tsc` or `npm test` directly on host | Run typechecks, unit tests, builds, and Playwright inside Docker containers |
| WebRTC (`WHEP`) ICE connectivity from Dockerized Playwright container | Video player might fail to receive media frames inside container network | Configure `video/mediamtx.yml` / compose networking cleanly so Chromium in `incidentguard` reaches MediaMTX on `8889` and `8189` (or test via Playwright against `localhost` with `network_mode` / `extra_hosts` / ICE config). Verify live frame progress explicitly |
| Cesium WebGL in headless Chromium | Blank canvas or slow rendering in automated tests | Launch Chromium with SwiftShader WebGL flags (`--use-gl=angle`, `--use-angle=swiftshader`, `--enable-unsafe-swiftshader`) and expose read-only map entity telemetry hook for deterministic coordinate verification alongside screenshot inspection |
| Flaky timing in multi-user & video-freeze tests | False alarms on clean runs | Reset sim deterministically, use event-based polling (`expect.poll`), generous bounded timeouts, and separate `WARNING`/`INCONCLUSIVE` from `FAIL` |
| Persistence without native SQLite deps | Schema corruption on crash | Atomic write-to-temp-file + `rename()` on mounted Docker volume |
| Missing official PRD (§6–§9) | Ambiguous edge-case behavior | Explicitly mark inferred decisions (freshness thresholds, RBAC roles, join simplification) in docs and design PDF |
