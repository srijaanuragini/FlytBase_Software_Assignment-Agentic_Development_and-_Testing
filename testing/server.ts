import { join } from 'node:path';
import cors from 'cors';
import express from 'express';
import { startLocalProxy } from './orchestrator/proxy.js';
import { TestOrchestrator } from './orchestrator/runner.js';

const PORT = Number(process.env.QA_PORT ?? 4020);
const orchestrator = new TestOrchestrator();

const app = express();
app.use(cors());
app.use(express.json());

app.use('/evidence', express.static(join(process.cwd(), 'evidence')));
app.use('/', express.static(join(process.cwd(), 'dashboard')));

app.get('/api/status', (_req, res) => res.json(orchestrator.getStatus()));
app.get('/api/history', (_req, res) => res.json({ history: orchestrator.getHistory() }));
app.get('/api/reports/:runId', (req, res) => {
  const report = orchestrator.getReport(req.params.runId);
  if (!report) return res.status(404).json({ error: 'Report not found' });
  return res.json(report);
});

app.post('/api/run', (req, res) => {
  const levels = Array.isArray(req.body?.levels) ? req.body.levels.map(Number) : [1, 2, 3];
  const sync = req.query.sync === 'true';

  if (orchestrator.getStatus().running) {
    return res.status(409).json({ error: 'A test run is already in progress' });
  }

  if (sync) {
    orchestrator
      .runSuite(levels)
      .then((report) => res.json(report))
      .catch((e) => res.status(500).json({ error: (e as Error).message }));
    return;
  }

  void orchestrator.runSuite(levels).catch((e) => console.error('[incidentguard] run failed:', e));
  return res.status(202).json({ started: true, levels });
});

async function main() {
  await startLocalProxy([
    { listenPort: 4010, targetHost: process.env.FRONTEND_HOST ?? 'frontend', targetPort: Number(process.env.FRONTEND_PORT ?? 5173), label: 'frontend' },
    { listenPort: 4000, targetHost: process.env.BACKEND_HOST ?? 'backend', targetPort: Number(process.env.BACKEND_PORT ?? 4000), label: 'backend' },
    { listenPort: 8889, targetHost: process.env.VIDEO_HOST ?? 'video', targetPort: Number(process.env.VIDEO_WHEP_PORT ?? 8889), label: 'video-whep' },
    { listenPort: 8189, targetHost: process.env.VIDEO_HOST ?? 'video', targetPort: Number(process.env.VIDEO_ICE_PORT ?? 8189), label: 'video-ice-tcp' },
  ]);

  app.listen(PORT, () => {
    console.log(`[incidentguard] QA dashboard listening on http://localhost:${PORT}`);
  });
}

void main();
