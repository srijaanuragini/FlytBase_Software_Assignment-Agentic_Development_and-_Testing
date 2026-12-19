import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { parseTopic } from '@cockpit/protocol';
import type { Command, CommandAck, GlobalPositionPayload, HeartbeatPayload } from '@cockpit/protocol';
import { BugController } from '../../bug-injection/bugs/controller.js';
import { bugAdminRouter } from './bugs/router.js';
import { FaultController } from './control/faults.js';
import { controlRouter } from './control/router.js';
import { SimClient } from './control/sim-client.js';
import { VideoController } from './control/video.js';
import { incidentRouter } from './incidents/router.js';
import { IncidentService } from './incidents/service.js';
import { IncidentStore } from './persistence/store.js';
import { RetainedStore } from './socket/retained.js';
import { attachSocket } from './socket/server.js';
import { readFreshnessThresholds } from './telemetry/freshness.js';

export interface AppOptions {
  simSharedSecret: string;
  simUrl: string;
  corsOrigin: string[];
  orgId: string;
  videoApiUrl: string;
  videoRtspInternal: string;
  videoWhepPublicUrl: string;
  videoSampleFiles: string[];
  incidentDbPath?: string;
  activeBugs?: string[];
}

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp(opts: AppOptions) {
  const app = express();
  const httpServer = createServer(app);
  const retained = new RetainedStore();
  const sim = new SimClient(opts.simUrl);
  const store = new IncidentStore(opts.incidentDbPath);
  const bugs = new BugController(opts.activeBugs ?? []);
  const freshnessThresholds = readFreshnessThresholds();
  const startedAt = Date.now();
  let simConnected = false;
  let faults: FaultController | undefined;
  let incidentService: IncidentService | undefined;

  const hub = attachSocket(httpServer, {
    simSharedSecret: opts.simSharedSecret,
    corsOrigin: opts.corsOrigin,
    orgId: opts.orgId,
    retained,
    bugs,
    onCommand: async (cmd: Command): Promise<CommandAck> => {
      try {
        const res = await sim.command(cmd);
        if (res.ok) incidentService?.recordDroneCommand(cmd.deviceId, cmd.type);
        return res;
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
    onSimStatus: (connected) => {
      simConnected = connected;
    },
    onAlert: (deviceId, alert) => {
      incidentService?.recordDroneAlert(deviceId, alert.message, alert.level);
    },
    onReconnectReplay: (incidentId) => {
      return incidentService?.getRecentForReconnectReplay(incidentId) ?? { messages: [], events: [] };
    },
    faults: () => faults,
  });

  incidentService = new IncidentService(
    store,
    {
      toIncident: hub.toIncident,
      toAll: hub.toAll,
    },
    bugs,
  );

  const video = new VideoController({
    apiUrl: opts.videoApiUrl,
    rtspInternal: opts.videoRtspInternal,
    whepPublicUrl: opts.videoWhepPublicUrl,
    sampleFiles: opts.videoSampleFiles,
    orgId: opts.orgId,
    publish: hub.publish,
  });

  faults = new FaultController({
    kickClients: hub.kickClients,
    kickSimulator: hub.kickSimulator,
    video,
    droneIds: async () => (await sim.devices()).filter((d) => d.type === 'drone').map((d) => d.id),
  });

  // BUG-04: Re-emit cached stale telemetry with fresh Date.now() timestamps every second
  // so stale/offline drones falsely display as FRESH.
  const staleFreshTimer = setInterval(() => {
    if (!bugs.isEnabled('BUG-04')) return;
    const now = Date.now();
    for (const [t, payload] of retained.entries()) {
      const parsed = parseTopic(t);
      if (!parsed || !parsed.deviceId.startsWith('drone-')) continue;
      if (parsed.attribute === 'heartbeat') {
        const hb = payload as HeartbeatPayload;
        hub.publish(
          { topic: t, payload: { ...hb, connected: true, system_time: now, device_heartbeat_timestamp: now } },
          { bypassFaults: true, bypassRetain: true },
        );
      } else if (parsed.attribute === 'global_position') {
        const gp = payload as GlobalPositionPayload;
        hub.publish(
          { topic: t, payload: { ...gp, timestamp: now } },
          { bypassFaults: true, bypassRetain: true },
        );
      }
    }
  }, 1000);
  staleFreshTimer.unref?.();

  // Immediately re-broadcast video & position topics whenever bug toggles change so effects are instant.
  const reannounceDynamicTopics = () => {
    for (const [t, payload] of retained.entries()) {
      const parsed = parseTopic(t);
      if (!parsed) continue;
      if (parsed.attribute === 'video' || parsed.attribute === 'global_position') {
        hub.publish({ topic: t, payload }, { bypassFaults: true, bypassRetain: true });
      }
    }
  };

  app.use(cors({ origin: opts.corsOrigin.includes('*') ? '*' : opts.corsOrigin }));
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.method !== 'GET') {
      console.log(
        `[backend] ${req.method} ${req.path} from ${req.ip} ua=${(req.get('user-agent') ?? '').slice(0, 40)} ref=${req.get('referer') ?? '-'}`,
      );
    }
    next();
  });

  app.get('/api/health', async (_req, res) => {
    res.json({
      status: 'ok',
      simulator: simConnected ? 'connected' : 'disconnected',
      video: (await video.isUp()) ? 'up' : 'down',
      uptime: Math.round((Date.now() - startedAt) / 1000),
    });
  });

  app.get('/api/telemetry/meta', (_req, res) => {
    res.json({
      thresholds: freshnessThresholds,
      simulator: simConnected ? 'connected' : 'disconnected',
    });
  });

  app.get('/api/devices', async (_req, res) => {
    try {
      const devices = await sim.devices();
      res.json({ devices, orgId: opts.orgId });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });

  app.use('/api/incidents', incidentRouter(incidentService, bugs));
  app.use('/api/control', controlRouter(sim, video, faults, (deviceId, type) => incidentService?.recordDroneCommand(deviceId, type)));

  // Isolated bug injection admin API (NOT consumed by IncidentGuard).
  app.use('/api/admin/bugs', bugAdminRouter(bugs, { onBugChange: reannounceDynamicTopics }));
  app.get('/bugs', (_req, res) => res.sendFile(join(publicDir, 'bugs.html')));

  app.get('/dashboard', (_req, res) => res.sendFile(join(publicDir, 'dashboard.html')));
  app.use('/dashboard', express.static(publicDir));
  app.get('/', (_req, res) => res.redirect('/dashboard'));

  return { app, httpServer, io: hub.io, publish: hub.publish, sim, video, retained, faults, incidentService, bugs, store };
}
