import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import {
  CLIENT_EVENTS,
  INCIDENT_EVENTS,
  SIM_EVENTS,
  parseTopic,
  topic as makeTopic,
} from '@cockpit/protocol';
import type {
  AlertPayload,
  Command,
  CommandAck,
  GlobalPositionPayload,
  PublishMessage,
  VideoPayload,
} from '@cockpit/protocol';
import type { BugController } from '../../../bug-injection/bugs/controller.js';
import type { FaultController } from '../control/faults.js';
import type { RetainedStore } from './retained.js';

export interface SocketDeps {
  simSharedSecret: string;
  corsOrigin: string[];
  orgId: string;
  retained: RetainedStore;
  bugs: BugController;
  onCommand: (cmd: Command) => Promise<CommandAck>;
  onSimStatus: (connected: boolean) => void;
  onAlert?: (deviceId: string, alert: AlertPayload) => void;
  onReconnectReplay?: (incidentId: string) => { messages: unknown[]; events: unknown[] };
  /** Set after construction so the controller can kick sockets through the hub. */
  faults?: () => FaultController | undefined;
}

export interface SocketHub {
  io: Server;
  publish: (msg: PublishMessage, opts?: { bypassFaults?: boolean; bypassRetain?: boolean }) => void;
  toIncident: (incidentId: string, event: string, payload: unknown) => void;
  toAll: (event: string, payload: unknown) => void;
  kickClients: () => void;
  kickSimulator: () => void;
}

export const incidentRoom = (incidentId: string) => `incident:${incidentId}`;

export function attachSocket(httpServer: HttpServer, deps: SocketDeps): SocketHub {
  const origin = deps.corsOrigin.includes('*') ? '*' : deps.corsOrigin;
  const io = new Server(httpServer, { cors: { origin } });
  // Tracks (incidentId:sessionId) pairs that have already joined at least once, to detect reconnects.
  const seenSessions = new Set<string>();

  const faults = () => deps.faults?.();

  const transformForBugs = (msg: PublishMessage): PublishMessage => {
    const parsed = parseTopic(msg.topic);
    if (!parsed) return msg;

    // BUG-03: Swap drone-1 map coordinates with drone-2 while keeping drone-1 label/topic.
    if (deps.bugs.isEnabled('BUG-03') && parsed.attribute === 'global_position' && parsed.deviceId === 'drone-1') {
      const other = deps.retained.get(makeTopic(deps.orgId, 'drone-2', 'global_position')) as GlobalPositionPayload | undefined;
      if (other) {
        return { topic: msg.topic, payload: other };
      }
    }

    // BUG-05: Video label changes on switch, but stream URL stays pinned to drone-1.
    if (deps.bugs.isEnabled('BUG-05') && parsed.attribute === 'video' && parsed.deviceId !== 'drone-1') {
      const p = msg.payload as VideoPayload | undefined;
      const drone1Video = deps.retained.get(makeTopic(deps.orgId, 'drone-1', 'video')) as VideoPayload | undefined;
      if (p?.enabled && drone1Video?.enabled && drone1Video.url) {
        return { topic: msg.topic, payload: { ...p, url: drone1Video.url } };
      }
    }

    return msg;
  };

  const publish = (msg: PublishMessage, opts?: { bypassFaults?: boolean; bypassRetain?: boolean }) => {
    const f = faults();
    if (!opts?.bypassFaults && f?.shouldDrop(msg.topic)) return;

    if (!opts?.bypassRetain && !msg.topic.endsWith('/alerts')) {
      deps.retained.set(msg.topic, msg.payload);
    }

    if (msg.topic.endsWith('/alerts')) {
      const parsed = parseTopic(msg.topic);
      if (parsed && deps.onAlert) {
        const a = msg.payload as AlertPayload;
        deps.onAlert(parsed.deviceId, a);
      }
    }

    const outgoing = transformForBugs(msg);
    const emit = () => io.of('/').to(outgoing.topic).emit(outgoing.topic, outgoing.payload);
    const delay = !opts?.bypassFaults ? (f?.delayFor() ?? 0) : 0;
    if (delay > 0) setTimeout(emit, delay);
    else emit();
  };

  io.of('/').use((_socket, next) => {
    if (faults()?.socketRefused()) return next(new Error('unavailable'));
    next();
  });

  io.of('/').on('connection', (socket) => {
    socket.on(CLIENT_EVENTS.SUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic !== 'string') return;
      socket.join(topic);
      const last = deps.retained.get(topic);
      if (last !== undefined) {
        const outgoing = transformForBugs({ topic, payload: last });
        socket.emit(topic, outgoing.payload);
      }
    });

    socket.on(CLIENT_EVENTS.UNSUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic === 'string') socket.leave(topic);
    });

    socket.on(INCIDENT_EVENTS.JOIN_ROOM, ({ incidentId, sessionId }: { incidentId: string; sessionId?: string }) => {
      if (typeof incidentId !== 'string' || !incidentId) return;
      socket.join(incidentRoom(incidentId));
      if (typeof sessionId === 'string' && sessionId) {
        const key = `${incidentId}:${sessionId}`;
        const isReconnect = seenSessions.has(key);
        seenSessions.add(key);
        // BUG-07: On reconnect, replay recent messages/events with mutated IDs so duplicates appear.
        if (isReconnect && deps.bugs.isEnabled('BUG-07') && deps.onReconnectReplay) {
          const replay = deps.onReconnectReplay(incidentId);
          setTimeout(() => {
            for (const m of replay.messages) socket.emit(INCIDENT_EVENTS.MESSAGE, m);
            for (const e of replay.events) socket.emit(INCIDENT_EVENTS.EVENT, e);
          }, 150);
        }
      }
    });

    socket.on(INCIDENT_EVENTS.LEAVE_ROOM, ({ incidentId }: { incidentId: string }) => {
      if (typeof incidentId === 'string' && incidentId) socket.leave(incidentRoom(incidentId));
    });

    socket.on(CLIENT_EVENTS.COMMAND, async (cmd: Command, ack?: (a: CommandAck) => void) => {
      const reply = (a: CommandAck) => ack?.(a);
      if (!cmd || typeof cmd.deviceId !== 'string' || typeof cmd.type !== 'string') {
        return reply({ ok: false, error: 'invalid command' });
      }
      reply(await deps.onCommand(cmd));
    });
  });

  const sim = io.of('/sim');
  sim.use((socket, next) => {
    if (socket.handshake.auth?.secret !== deps.simSharedSecret) return next(new Error('unauthorized'));
    if (faults()?.simRefused()) return next(new Error('unavailable'));
    next();
  });
  sim.on('connection', (socket) => {
    deps.onSimStatus(true);
    socket.on(SIM_EVENTS.PUBLISH, (msg: PublishMessage) => {
      if (msg && typeof msg.topic === 'string') publish(msg);
    });
    socket.on('disconnect', () => deps.onSimStatus(sim.sockets.size > 0));
  });

  return {
    io,
    publish,
    toIncident: (incidentId, event, payload) => {
      io.of('/').to(incidentRoom(incidentId)).emit(event, payload);
    },
    toAll: (event, payload) => {
      io.of('/').emit(event, payload);
    },
    kickClients: () => io.of('/').disconnectSockets(true),
    kickSimulator: () => sim.disconnectSockets(true),
  };
}
