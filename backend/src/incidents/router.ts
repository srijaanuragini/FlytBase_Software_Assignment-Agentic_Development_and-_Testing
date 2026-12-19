import { Router } from 'express';
import type { ChatChannel, MarkerKind, ParticipantRole } from '@cockpit/protocol';
import type { BugController } from '../../../bug-injection/bugs/controller.js';
import { ServiceError, type IncidentService } from './service.js';

export function incidentRouter(service: IncidentService, bugs: BugController): Router {
  const r = Router();

  const handle = (res: import('express').Response, fn: () => unknown | Promise<unknown>, status = 200) => {
    Promise.resolve()
      .then(fn)
      .then((data) => res.status(status).json(data))
      .catch((e: unknown) => {
        if (e instanceof ServiceError) return res.status(e.status).json({ error: e.message });
        console.error('[incidents] error:', e);
        return res.status(500).json({ error: (e as Error).message || 'Internal error' });
      });
  };

  r.get('/', (_req, res) => handle(res, () => ({ incidents: service.listIncidents() })));

  // Neutral UI interaction policy endpoint (NOT called by testing system).
  r.get('/client-policy', (_req, res) =>
    res.json({
      lockJoinWhilePending: !bugs.isEnabled('BUG-01'),
    }),
  );

  r.post('/', (req, res) =>
    handle(
      res,
      () => {
        const b = req.body ?? {};
        return service.createIncident({
          name: String(b.name ?? ''),
          description: b.description !== undefined ? String(b.description) : undefined,
          creatorName: String(b.creatorName ?? ''),
          creatorRole: b.creatorRole as ParticipantRole | undefined,
          sessionId: String(b.sessionId ?? ''),
          latitude: typeof b.latitude === 'number' ? b.latitude : undefined,
          longitude: typeof b.longitude === 'number' ? b.longitude : undefined,
        });
      },
      201,
    ),
  );

  r.get('/:id', (req, res) => handle(res, () => service.getIncident(req.params.id)));

  r.post('/:id/join', (req, res) =>
    handle(res, () => {
      const b = req.body ?? {};
      return service.joinIncident(req.params.id, {
        name: String(b.name ?? ''),
        role: b.role as ParticipantRole | undefined,
        sessionId: String(b.sessionId ?? ''),
        latitude: typeof b.latitude === 'number' ? b.latitude : undefined,
        longitude: typeof b.longitude === 'number' ? b.longitude : undefined,
      });
    }),
  );

  r.post('/:id/leave', (req, res) =>
    handle(res, () => {
      const b = req.body ?? {};
      return { incident: service.leaveIncident(req.params.id, String(b.participantId ?? '')) };
    }),
  );

  r.post('/:id/end', (req, res) =>
    handle(res, () => {
      const b = req.body ?? {};
      return service.endIncident(req.params.id, String(b.participantId ?? ''));
    }),
  );

  r.post('/:id/participants/:pid/presence', (req, res) =>
    handle(res, () => {
      const b = req.body ?? {};
      return {
        participant: service.updateParticipantPresence(req.params.id, req.params.pid, {
          presence: b.presence === 'away' ? 'away' : b.presence === 'online' ? 'online' : undefined,
          latitude: typeof b.latitude === 'number' ? b.latitude : undefined,
          longitude: typeof b.longitude === 'number' ? b.longitude : undefined,
        }),
      };
    }),
  );

  r.get('/:id/messages', (req, res) =>
    handle(res, () => {
      const detail = service.getIncident(req.params.id);
      return { messages: detail.messages };
    }),
  );

  r.post('/:id/messages', (req, res) =>
    handle(
      res,
      () => {
        const b = req.body ?? {};
        const message = service.postMessage(req.params.id, {
          participantId: String(b.participantId ?? ''),
          channel: (b.channel === 'dm' ? 'dm' : 'group') as ChatChannel,
          text: String(b.text ?? ''),
          recipientId: b.recipientId ? String(b.recipientId) : undefined,
          clientMsgId: b.clientMsgId ? String(b.clientMsgId) : undefined,
        });
        return { message };
      },
      201,
    ),
  );

  r.get('/:id/markers', (req, res) =>
    handle(res, () => {
      const detail = service.getIncident(req.params.id);
      return { markers: detail.markers };
    }),
  );

  r.post('/:id/markers', (req, res) =>
    handle(
      res,
      () => {
        const b = req.body ?? {};
        const marker = service.addMarker(req.params.id, {
          participantId: String(b.participantId ?? ''),
          kind: (b.kind ?? 'note') as MarkerKind,
          label: String(b.label ?? ''),
          note: b.note !== undefined ? String(b.note) : undefined,
          latitude: Number(b.latitude),
          longitude: Number(b.longitude),
        });
        return { marker };
      },
      201,
    ),
  );

  r.delete('/:id/markers/:markerId', (req, res) =>
    handle(res, () => {
      const participantId = String(req.body?.participantId ?? req.query.participantId ?? '');
      service.deleteMarker(req.params.id, req.params.markerId, participantId);
      return { ok: true };
    }),
  );

  r.get('/:id/events', (req, res) =>
    handle(res, () => {
      const detail = service.getIncident(req.params.id);
      return { events: detail.events };
    }),
  );

  return r;
}
