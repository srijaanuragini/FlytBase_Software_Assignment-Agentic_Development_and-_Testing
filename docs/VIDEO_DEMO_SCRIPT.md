# 5-Minute Demonstration Video Script

**Target length:** 4 minutes 45 seconds (strictly under 5 minutes)  
**Audio:** Record in your own voice (no generated voice-over).  
**Windows to have open before recording:**
1. Tab 1: `http://localhost:4010` — Live Incident Response Workspace
2. Tab 2: `http://localhost:4000/dashboard` — Starter-Kit Control Panel
3. Tab 3: `http://localhost:4000/bugs` — Isolated Bug Injection Console
4. Tab 4: `http://localhost:4020` — IncidentGuard QA Dashboard
5. Slide/Editor: `docs/ARCHITECTURE.md` diagram

---

## Segment 1 — Problem, Architecture & Agent Orchestration (0:00 – 1:45)

- **Visual:** Show `docs/ARCHITECTURE.md` Mermaid diagram + briefly pan over repo folders (`protocol/`, `backend/`, `frontend/`, `bug-injection/`, `testing/`).
- **Talking points:**
  - *"Hi, I'm demonstrating my FlytBase assignment: Live Incident Response and IncidentGuard."*
  - *"Rather than replacing the starter kit, I extended it cleanly: the existing deterministic simulator, Socket.io hub, MediaMTX WebRTC video, and Control API stay intact."*
  - *"New capabilities sit in modular layers: atomic file-backed JSON persistence on a Docker volume, incidents/participants/chat/markers/history in the backend, and a dark 3-column React + Cesium workspace."*
  - *"I orchestrated the build across 6 specialized engineering stages logged in `docs/AGENT_WORK_LOG.md`: Product Architect (Phase 0 traceability + architecture), Backend Engineer, Frontend Engineer, QA Automation Engineer, Reliability Engineer (bug injection & fault tests), and Integration Reviewer."*
  - *"Crucially, Bug Injection (`/api/admin/bugs`) is completely isolated from IncidentGuard (`:4020`). IncidentGuard never reads bug flags or imports backend code — it discovers bugs purely from observable UI, map coordinates, video URLs, live APIs, and multi-user sessions."*

## Segment 2 — Product Walkthrough (1:45 – 2:35)

- **Visual:** Tab 1 (`http://localhost:4010`).
- **Actions:**
  1. Create an incident *"Industrial Fire – Sector B"* as Commander.
  2. Show live drones with freshness pills (`FRESH`), expanded dynamic telemetry panel (drone ID, battery temp, voltage, GPS sats, last update age), and WebRTC video feed showing the bound drone ID + stream URL.
  3. Open a quick marker (`Fuel Tank Leak`) and send a team message.
  4. Switch briefly to Timeline tab showing attributed events (`incident_created`, `marker_added`, `message_sent`).

## Segment 3 — IncidentGuard Clean Baseline (2:35 – 3:05)

- **Visual:** Tab 4 (`http://localhost:4020`).
- **Actions:**
  - Show the clean baseline run report: **HEALTHY** across Levels 1, 2, and 3.
  - Point out key hard checks: Cesium map coordinates vs `/api/control/state`, telemetry freshness under `sim-offline`, video stream URL matching on drone switch, `video-freeze` detection, multi-user sync, `socket-kick` dedup recovery, audit attribution, and RBAC `403` enforcement.

## Segment 4 — Live Bug Injection Demo (3:05 – 4:15)

- **Visual:** Tab 3 (`http://localhost:4000/bugs`) → Tab 4 (`http://localhost:4020`).
- **Actions:**
  1. Enable **BUG-03** (*Swapped Drone Map Coordinates*) and **BUG-05** (*Video Label Changes Without Switching Stream*).
  2. Switch to IncidentGuard and click **Run Level 2 · Map, Video & Telemetry** (takes ~20–25 s!).
  3. Watch IncidentGuard turn **UNHEALTHY** with 2 exact critical failures — without ever being told which bugs were active!
  4. Click both failed rows to inspect **reproducible evidence**: screenshot, exact lat/lon delta in meters, expected vs actual bound stream URL (`drone-2` label streaming `drone-1`), timestamp, and reproduction steps.

## Segment 5 — Recovery, Trade-offs & Closing (4:15 – 4:45)

- **Visual:** Tab 3 → click **Disable All Bugs**, then Tab 4 showing healthy baseline report (or re-run L2 to show immediate recovery to `HEALTHY`).
- **Talking points:**
  - *"To keep testing fast and economical, every deterministic invariant — coordinates, stream URLs, counts, RBAC, dedup — runs in pure TypeScript + Playwright at zero LLM token cost, with a local TCP proxy enabling real WebRTC/WHEP inside Docker."*
  - *"With two more weeks, I'd add pixel-diff frame analysis on canvas-sampled video frames, PostgreSQL for multi-node HA, true OIDC auth, automated `axe-core` contrast sweeps, and an LLM exploratory agent strictly for subtle UX anomalies."*
  - *"Everything is reproducible with one `docker compose up --build` command. Thanks for watching!"*
