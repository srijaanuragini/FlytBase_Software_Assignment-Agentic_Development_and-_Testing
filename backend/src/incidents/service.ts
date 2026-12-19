import { randomUUID } from 'node:crypto';
import type {
  ChatChannel,
  ChatMessage,
  IncidentDetail,
  IncidentEvent,
  IncidentEventType,
  IncidentSummary,
  MapMarker,
  MarkerKind,
  Participant,
  ParticipantRole,
} from '@cockpit/protocol';
import { INCIDENT_EVENTS } from '@cockpit/protocol';
import type { BugController } from '../../../bug-injection/bugs/controller.js';
import type { IncidentStore, StoredIncident } from '../persistence/store.js';

export class ServiceError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export interface IncidentBroadcaster {
  toIncident: (incidentId: string, event: string, payload: unknown) => void;
  toAll: (event: string, payload: unknown) => void;
}

export interface CreateIncidentInput {
  name: string;
  description?: string;
  creatorName: string;
  creatorRole?: ParticipantRole;
  sessionId: string;
  latitude?: number;
  longitude?: number;
}

export interface JoinIncidentInput {
  name: string;
  role?: ParticipantRole;
  sessionId: string;
  latitude?: number;
  longitude?: number;
}

export interface PostMessageInput {
  participantId: string;
  channel: ChatChannel;
  text: string;
  recipientId?: string;
  clientMsgId?: string;
}

export interface AddMarkerInput {
  participantId: string;
  kind: MarkerKind;
  label: string;
  note?: string;
  latitude: number;
  longitude: number;
}

const VALID_ROLES: ParticipantRole[] = ['commander', 'operator', 'responder', 'observer'];
const VALID_MARKERS: MarkerKind[] = ['hazard', 'fire', 'staging', 'medical', 'note'];

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class IncidentService {
  constructor(
    private readonly store: IncidentStore,
    private readonly broadcast: IncidentBroadcaster,
    private readonly bugs: BugController,
  ) {}

  private toSummary(inc: StoredIncident): IncidentSummary {
    const participants = this.store.state.participants[inc.id] ?? [];
    const messages = this.store.state.messages[inc.id] ?? [];
    const markers = this.store.state.markers[inc.id] ?? [];
    const events = this.store.state.events[inc.id] ?? [];
    return {
      ...inc,
      participantCount: participants.length,
      activeParticipantCount: participants.filter((p) => p.presence !== 'left').length,
      messageCount: messages.length,
      markerCount: markers.length,
      eventCount: events.length,
    };
  }

  listIncidents(): IncidentSummary[] {
    return Object.values(this.store.state.incidents)
      .map((i) => this.toSummary(i))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  getIncident(id: string): IncidentDetail {
    const inc = this.store.state.incidents[id];
    if (!inc) throw new ServiceError(404, 'Incident not found');
    const summary = this.toSummary(inc);
    return {
      ...summary,
      participants: this.store.state.participants[id] ?? [],
      messages: this.store.state.messages[id] ?? [],
      markers: this.store.state.markers[id] ?? [],
      events: this.store.state.events[id] ?? [],
    };
  }

  private emitList(): void {
    this.broadcast.toAll(INCIDENT_EVENTS.LIST_UPDATED, this.listIncidents());
  }

  private recordEvent(
    incidentId: string,
    type: IncidentEventType,
    actorId: string,
    actorName: string,
    summary: string,
    payload?: Record<string, unknown>,
  ): IncidentEvent | null {
    // BUG-08: Corrupted audit history (drops marker_added and misattributes participant_left).
    if (this.bugs.isEnabled('BUG-08')) {
      if (type === 'marker_added') return null;
      if (type === 'participant_left') {
        actorName = 'Unknown Responder';
        actorId = 'unknown';
        summary = `${actorName} left the incident`;
      }
    }

    const evt: IncidentEvent = {
      id: `evt-${randomUUID().slice(0, 8)}`,
      incidentId,
      seq: this.store.nextSequence(),
      type,
      actorId,
      actorName,
      summary,
      payload,
      timestamp: Date.now(),
    };
    const list = (this.store.state.events[incidentId] ??= []);
    list.push(evt);
    this.broadcast.toIncident(incidentId, INCIDENT_EVENTS.EVENT, evt);
    return evt;
  }

  private normalizeRole(raw?: string, fallback: ParticipantRole = 'responder'): ParticipantRole {
    if (raw && VALID_ROLES.includes(raw as ParticipantRole)) return raw as ParticipantRole;
    return fallback;
  }

  private defaultLocation(lat?: number, lon?: number) {
    if (typeof lat === 'number' && Number.isFinite(lat) && typeof lon === 'number' && Number.isFinite(lon)) {
      return { latitude: lat, longitude: lon, updatedAt: Date.now() };
    }
    return undefined;
  }

  createIncident(input: CreateIncidentInput): { incident: IncidentDetail; participant: Participant } {
    const name = input.name?.trim();
    const creatorName = input.creatorName?.trim();
    const sessionId = input.sessionId?.trim();
    if (!name) throw new ServiceError(400, 'Incident name is required');
    if (!creatorName) throw new ServiceError(400, 'Creator name is required');
    if (!sessionId) throw new ServiceError(400, 'Session ID is required');

    const now = Date.now();
    const incidentId = `inc-${randomUUID().slice(0, 8)}`;
    const creatorId = `p-${randomUUID().slice(0, 8)}`;
    const role = this.normalizeRole(input.creatorRole, 'commander');

    const incident: StoredIncident = {
      id: incidentId,
      name,
      description: (input.description ?? '').trim(),
      status: 'active',
      creatorId,
      creatorName,
      createdAt: now,
    };

    const participant: Participant = {
      id: creatorId,
      sessionId,
      incidentId,
      name: creatorName,
      role,
      presence: 'online',
      location: this.defaultLocation(input.latitude, input.longitude),
      joinedAt: now,
      lastSeenAt: now,
    };

    this.store.state.incidents[incidentId] = incident;
    this.store.state.participants[incidentId] = [participant];
    this.store.state.messages[incidentId] = [];
    this.store.state.markers[incidentId] = [];
    this.store.state.events[incidentId] = [];

    this.recordEvent(incidentId, 'incident_created', creatorId, creatorName, `${creatorName} started incident "${name}"`);
    this.recordEvent(incidentId, 'participant_joined', creatorId, creatorName, `${creatorName} (${role}) joined`);
    this.store.persist();
    this.emitList();

    return { incident: this.getIncident(incidentId), participant };
  }

  async joinIncident(
    incidentId: string,
    input: JoinIncidentInput,
  ): Promise<{ incident: IncidentDetail; participant: Participant; duplicate?: boolean }> {
    const inc = this.store.state.incidents[incidentId];
    if (!inc) throw new ServiceError(404, 'Incident not found');
    const name = input.name?.trim();
    const sessionId = input.sessionId?.trim();
    if (!name) throw new ServiceError(400, 'Participant name is required');
    if (!sessionId) throw new ServiceError(400, 'Session ID is required');

    // Allow late joining ended incidents strictly as read-only observers if desired,
    // or reject non-observer joins? For late review, mark existing/new viewers cleanly.
    const role = inc.status === 'ended' ? 'observer' : this.normalizeRole(input.role, 'responder');

    // BUG-01: Introduce slight delay and skip idempotency so rapid double-clicks create duplicates.
    if (this.bugs.isEnabled('BUG-01')) {
      await delay(180);
      const now = Date.now();
      const participant: Participant = {
        id: `p-${randomUUID().slice(0, 8)}`,
        sessionId,
        incidentId,
        name,
        role,
        presence: 'online',
        location: this.defaultLocation(input.latitude, input.longitude),
        joinedAt: now,
        lastSeenAt: now,
      };
      const list = (this.store.state.participants[incidentId] ??= []);
      list.push(participant);
      this.recordEvent(incidentId, 'participant_joined', participant.id, name, `${name} (${role}) joined`);
      this.store.persist();
      this.broadcast.toIncident(incidentId, INCIDENT_EVENTS.PARTICIPANTS, list);
      this.emitList();
      return { incident: this.getIncident(incidentId), participant, duplicate: list.filter((p) => p.sessionId === sessionId).length > 1 };
    }

    const list = (this.store.state.participants[incidentId] ??= []);
    const existing = list.find((p) => p.sessionId === sessionId);
    const now = Date.now();
    if (existing) {
      const wasLeft = existing.presence === 'left';
      existing.name = name;
      existing.presence = 'online';
      existing.lastSeenAt = now;
      if (input.latitude !== undefined && input.longitude !== undefined) {
        existing.location = this.defaultLocation(input.latitude, input.longitude);
      }
      if (wasLeft) {
        existing.leftAt = undefined;
        this.recordEvent(incidentId, 'participant_rejoined', existing.id, existing.name, `${existing.name} rejoined the incident`);
      }
      this.store.persist();
      this.broadcast.toIncident(incidentId, INCIDENT_EVENTS.PARTICIPANTS, list);
      this.emitList();
      return { incident: this.getIncident(incidentId), participant: existing };
    }

    const participant: Participant = {
      id: `p-${randomUUID().slice(0, 8)}`,
      sessionId,
      incidentId,
      name,
      role,
      presence: 'online',
      location: this.defaultLocation(input.latitude, input.longitude),
      joinedAt: now,
      lastSeenAt: now,
    };
    list.push(participant);
    this.recordEvent(incidentId, 'participant_joined', participant.id, name, `${name} (${role}) joined`);
    this.store.persist();
    this.broadcast.toIncident(incidentId, INCIDENT_EVENTS.PARTICIPANTS, list);
    this.emitList();
    return { incident: this.getIncident(incidentId), participant };
  }

  leaveIncident(incidentId: string, participantId: string): IncidentDetail {
    const inc = this.store.state.incidents[incidentId];
    if (!inc) throw new ServiceError(404, 'Incident not found');
    const list = this.store.state.participants[incidentId] ?? [];
    const p = list.find((item) => item.id === participantId);
    if (!p) throw new ServiceError(404, 'Participant not found');

    if (p.presence !== 'left') {
      p.presence = 'left';
      p.leftAt = Date.now();
      p.lastSeenAt = p.leftAt;
      this.recordEvent(incidentId, 'participant_left', p.id, p.name, `${p.name} left the incident`);
      this.store.persist();
      this.broadcast.toIncident(incidentId, INCIDENT_EVENTS.PARTICIPANTS, list);
      this.emitList();
    }
    return this.getIncident(incidentId);
  }

  updateParticipantPresence(
    incidentId: string,
    participantId: string,
    patch: { presence?: 'online' | 'away'; latitude?: number; longitude?: number },
  ): Participant {
    const inc = this.store.state.incidents[incidentId];
    if (!inc) throw new ServiceError(404, 'Incident not found');
    const list = this.store.state.participants[incidentId] ?? [];
    const p = list.find((item) => item.id === participantId);
    if (!p) throw new ServiceError(404, 'Participant not found');

    p.lastSeenAt = Date.now();
    if (patch.presence && p.presence !== 'left') p.presence = patch.presence;
    const loc = this.defaultLocation(patch.latitude, patch.longitude);
    if (loc) p.location = loc;

    this.store.persist();
    this.broadcast.toIncident(incidentId, INCIDENT_EVENTS.PARTICIPANTS, list);
    return p;
  }

  endIncident(incidentId: string, participantId: string): { ok: true; incident: IncidentDetail } {
    const inc = this.store.state.incidents[incidentId];
    if (!inc) throw new ServiceError(404, 'Incident not found');
    const list = this.store.state.participants[incidentId] ?? [];
    const actor = list.find((p) => p.id === participantId);
    if (!actor) throw new ServiceError(403, 'Only incident participants can end this incident');
    if (actor.role !== 'commander' && inc.creatorId !== actor.id) {
      throw new ServiceError(403, 'Only a commander or the incident creator can end this incident');
    }

    // BUG-02: Returns ok: true without actually transitioning status to 'ended'.
    if (this.bugs.isEnabled('BUG-02')) {
      return { ok: true, incident: this.getIncident(incidentId) };
    }

    if (inc.status !== 'ended') {
      inc.status = 'ended';
      inc.endedAt = Date.now();
      this.recordEvent(incidentId, 'incident_ended', actor.id, actor.name, `${actor.name} ended the incident`);
      this.store.persist();
      const summary = this.toSummary(inc);
      this.broadcast.toIncident(incidentId, INCIDENT_EVENTS.UPDATED, summary);
      this.emitList();
    }
    return { ok: true, incident: this.getIncident(incidentId) };
  }

  postMessage(incidentId: string, input: PostMessageInput): ChatMessage {
    const inc = this.store.state.incidents[incidentId];
    if (!inc) throw new ServiceError(404, 'Incident not found');
    if (inc.status === 'ended') throw new ServiceError(409, 'Cannot send messages to an ended incident');

    const participants = this.store.state.participants[incidentId] ?? [];
    const sender = participants.find((p) => p.id === input.participantId);
    if (!sender) throw new ServiceError(403, 'Join the incident before sending messages');
    if (sender.role === 'observer') throw new ServiceError(403, 'Observers have read-only access');

    const text = input.text?.trim();
    if (!text) throw new ServiceError(400, 'Message text is required');

    const channel: ChatChannel = input.channel === 'dm' ? 'dm' : 'group';
    let recipient: Participant | undefined;
    if (channel === 'dm') {
      recipient = participants.find((p) => p.id === input.recipientId);
      if (!recipient) throw new ServiceError(400, 'Valid recipient is required for direct messages');
    }

    const messages = (this.store.state.messages[incidentId] ??= []);
    if (input.clientMsgId) {
      const dup = messages.find((m) => m.clientMsgId === input.clientMsgId && m.senderId === sender.id);
      if (dup) return dup;
    }

    const message: ChatMessage = {
      id: `msg-${randomUUID().slice(0, 8)}`,
      incidentId,
      channel,
      senderId: sender.id,
      senderName: sender.name,
      recipientId: recipient?.id,
      recipientName: recipient?.name,
      text,
      clientMsgId: input.clientMsgId,
      timestamp: Date.now(),
    };
    messages.push(message);
    const summaryText =
      channel === 'dm' && recipient
        ? `${sender.name} sent a direct message to ${recipient.name}`
        : `${sender.name}: ${text.slice(0, 80)}`;
    this.recordEvent(incidentId, 'message_sent', sender.id, sender.name, summaryText, {
      channel,
      recipientId: recipient?.id,
      messageId: message.id,
    });
    this.store.persist();
    this.broadcast.toIncident(incidentId, INCIDENT_EVENTS.MESSAGE, message);
    this.emitList();
    return message;
  }

  addMarker(incidentId: string, input: AddMarkerInput): MapMarker {
    const inc = this.store.state.incidents[incidentId];
    if (!inc) throw new ServiceError(404, 'Incident not found');
    if (inc.status === 'ended') throw new ServiceError(409, 'Cannot place markers on an ended incident');

    const participants = this.store.state.participants[incidentId] ?? [];
    const author = participants.find((p) => p.id === input.participantId);
    if (!author) throw new ServiceError(403, 'Join the incident before placing markers');
    if (author.role === 'observer') throw new ServiceError(403, 'Observers cannot place map markers');

    const label = input.label?.trim();
    if (!label) throw new ServiceError(400, 'Marker label is required');
    if (!Number.isFinite(input.latitude) || !Number.isFinite(input.longitude)) {
      throw new ServiceError(400, 'Valid latitude and longitude are required');
    }
    const kind: MarkerKind = VALID_MARKERS.includes(input.kind) ? input.kind : 'note';

    const marker: MapMarker = {
      id: `mkr-${randomUUID().slice(0, 8)}`,
      incidentId,
      authorId: author.id,
      authorName: author.name,
      kind,
      label,
      note: (input.note ?? '').trim(),
      latitude: input.latitude,
      longitude: input.longitude,
      createdAt: Date.now(),
    };
    const list = (this.store.state.markers[incidentId] ??= []);
    list.push(marker);
    this.recordEvent(incidentId, 'marker_added', author.id, author.name, `${author.name} placed ${kind} marker "${label}"`, {
      markerId: marker.id,
      kind,
      latitude: marker.latitude,
      longitude: marker.longitude,
    });
    this.store.persist();

    // BUG-06: Skip broadcasting the new marker to peer sessions.
    if (!this.bugs.isEnabled('BUG-06')) {
      this.broadcast.toIncident(incidentId, INCIDENT_EVENTS.MARKER, marker);
    }
    this.emitList();
    return marker;
  }

  deleteMarker(incidentId: string, markerId: string, participantId: string): void {
    const inc = this.store.state.incidents[incidentId];
    if (!inc) throw new ServiceError(404, 'Incident not found');
    if (inc.status === 'ended') throw new ServiceError(409, 'Cannot modify markers on an ended incident');

    const participants = this.store.state.participants[incidentId] ?? [];
    const actor = participants.find((p) => p.id === participantId);
    if (!actor) throw new ServiceError(403, 'Join the incident first');
    if (actor.role === 'observer') throw new ServiceError(403, 'Observers cannot delete markers');

    const list = this.store.state.markers[incidentId] ?? [];
    const idx = list.findIndex((m) => m.id === markerId);
    if (idx === -1) throw new ServiceError(404, 'Marker not found');
    const [removed] = list.splice(idx, 1);

    this.recordEvent(incidentId, 'marker_deleted', actor.id, actor.name, `${actor.name} removed marker "${removed.label}"`, {
      markerId,
    });
    this.store.persist();
    this.broadcast.toIncident(incidentId, INCIDENT_EVENTS.MARKER_DELETED, { id: markerId, incidentId });
    this.emitList();
  }

  recordDroneCommand(deviceId: string, type: string, actorName = 'Operator'): void {
    for (const inc of Object.values(this.store.state.incidents)) {
      if (inc.status === 'active') {
        this.recordEvent(inc.id, 'drone_command', 'system', actorName, `${actorName} issued ${type} to ${deviceId}`, {
          deviceId,
          type,
        });
      }
    }
    this.store.persist();
  }

  recordDroneAlert(deviceId: string, message: string, level: string): void {
    for (const inc of Object.values(this.store.state.incidents)) {
      if (inc.status === 'active') {
        this.recordEvent(inc.id, 'drone_alert', deviceId, deviceId, `[${level.toUpperCase()}] ${message}`, {
          deviceId,
          level,
        });
      }
    }
    this.store.persist();
  }

  /** Used solely by BUG-07 to simulate duplicate message/event replay on reconnect. */
  getRecentForReconnectReplay(incidentId: string): { messages: ChatMessage[]; events: IncidentEvent[] } {
    const messages = (this.store.state.messages[incidentId] ?? []).slice(-3).map((m) => ({
      ...m,
      id: `${m.id}-dup-${randomUUID().slice(0, 4)}`,
      clientMsgId: undefined,
    }));
    const events = (this.store.state.events[incidentId] ?? []).slice(-3).map((e) => ({
      ...e,
      id: `${e.id}-dup-${randomUUID().slice(0, 4)}`,
      seq: this.store.nextSequence(),
    }));
    return { messages, events };
  }
}
