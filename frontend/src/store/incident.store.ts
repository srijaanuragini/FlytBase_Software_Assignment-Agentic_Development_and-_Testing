import { create } from 'zustand';
import type {
  ChatChannel,
  ChatMessage,
  IncidentDetail,
  IncidentEvent,
  IncidentSummary,
  MapMarker,
  MarkerKind,
  Participant,
  ParticipantRole,
} from '@cockpit/protocol';
import { apiFetch } from '../api/client';

const SESSION_KEY = 'lir_session_id';
const ACTIVE_INC_KEY = 'lir_active_incident_id';
const ACTIVE_PART_KEY = 'lir_active_participant_id';

function getOrCreateSessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const created = `sess-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
    sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return `sess-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export interface ToastNotice {
  id: string;
  level: 'success' | 'error' | 'info';
  text: string;
}

export interface PendingMarkerCoords {
  latitude: number;
  longitude: number;
}

export interface IncidentState {
  sessionId: string;
  incidents: IncidentSummary[];
  activeIncident: IncidentDetail | null;
  me: Participant | null;
  loading: boolean;
  joiningId: string | null;
  lockJoinWhilePending: boolean;
  error: string | null;
  notice: ToastNotice | null;
  markerMode: boolean;
  pendingMarker: PendingMarkerCoords | null;
  chatChannel: ChatChannel;
  dmRecipientId: string | null;
  panToCoords: { latitude: number; longitude: number; seq: number } | null;

  fetchClientPolicy: () => Promise<void>;
  fetchIncidents: () => Promise<void>;
  restoreSession: () => Promise<void>;
  createIncident: (input: {
    name: string;
    description?: string;
    creatorName: string;
    creatorRole?: ParticipantRole;
    latitude?: number;
    longitude?: number;
  }) => Promise<boolean>;
  joinIncident: (
    incidentId: string,
    input: { name: string; role?: ParticipantRole; latitude?: number; longitude?: number },
  ) => Promise<boolean>;
  leaveIncident: () => Promise<void>;
  endIncident: () => Promise<boolean>;
  refreshActiveIncident: () => Promise<void>;
  sendMessage: (text: string) => Promise<boolean>;
  addMarker: (input: { kind: MarkerKind; label: string; note?: string; latitude: number; longitude: number }) => Promise<boolean>;
  deleteMarker: (markerId: string) => Promise<boolean>;
  updatePresence: (patch: { presence?: 'online' | 'away'; latitude?: number; longitude?: number }) => Promise<void>;

  setMarkerMode: (enabled: boolean) => void;
  setPendingMarker: (coords: PendingMarkerCoords | null) => void;
  setChatChannel: (ch: ChatChannel, recipientId?: string | null) => void;
  panMapTo: (latitude: number, longitude: number) => void;
  showNotice: (level: ToastNotice['level'], text: string) => void;
  clearNotice: () => void;
  clearError: () => void;

  applyIncidentList: (list: IncidentSummary[]) => void;
  applyIncidentUpdated: (summary: IncidentSummary) => void;
  applyParticipants: (participants: Participant[]) => void;
  applyMessage: (msg: ChatMessage) => void;
  applyMarker: (marker: MapMarker) => void;
  applyMarkerDeleted: (markerId: string) => void;
  applyEvent: (evt: IncidentEvent) => void;
}

const persistActive = (incidentId: string | null, participantId: string | null) => {
  try {
    if (incidentId) sessionStorage.setItem(ACTIVE_INC_KEY, incidentId);
    else sessionStorage.removeItem(ACTIVE_INC_KEY);
    if (participantId) sessionStorage.setItem(ACTIVE_PART_KEY, participantId);
    else sessionStorage.removeItem(ACTIVE_PART_KEY);
  } catch {
    /* ignore storage errors */
  }
};

export const useIncidentStore = create<IncidentState>((set, get) => ({
  sessionId: getOrCreateSessionId(),
  incidents: [],
  activeIncident: null,
  me: null,
  loading: false,
  joiningId: null,
  lockJoinWhilePending: true,
  error: null,
  notice: null,
  markerMode: false,
  pendingMarker: null,
  chatChannel: 'group',
  dmRecipientId: null,
  panToCoords: null,

  async fetchClientPolicy() {
    try {
      const policy = await apiFetch<{ lockJoinWhilePending: boolean }>('/api/incidents/client-policy');
      if (typeof policy?.lockJoinWhilePending === 'boolean') {
        set({ lockJoinWhilePending: policy.lockJoinWhilePending });
      }
    } catch {
      /* keep default */
    }
  },

  async fetchIncidents() {
    try {
      const res = await apiFetch<{ incidents: IncidentSummary[] }>('/api/incidents');
      set({ incidents: res.incidents });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  async restoreSession() {
    await get().fetchClientPolicy();
    await get().fetchIncidents();
    try {
      const savedInc = sessionStorage.getItem(ACTIVE_INC_KEY);
      const savedPart = sessionStorage.getItem(ACTIVE_PART_KEY);
      if (!savedInc) return;
      const detail = await apiFetch<IncidentDetail>(`/api/incidents/${savedInc}`);
      const me =
        detail.participants.find((p) => p.id === savedPart) ??
        detail.participants.find((p) => p.sessionId === get().sessionId) ??
        null;
      set({ activeIncident: detail, me });
    } catch {
      persistActive(null, null);
    }
  },

  async createIncident(input) {
    set({ loading: true, error: null });
    try {
      const res = await apiFetch<{ incident: IncidentDetail; participant: Participant }>('/api/incidents', {
        method: 'POST',
        body: { ...input, sessionId: get().sessionId },
      });
      persistActive(res.incident.id, res.participant.id);
      set({ activeIncident: res.incident, me: res.participant, loading: false });
      get().showNotice('success', `Incident "${res.incident.name}" created`);
      void get().fetchIncidents();
      return true;
    } catch (e) {
      set({ loading: false, error: (e as Error).message });
      return false;
    }
  },

  async joinIncident(incidentId, input) {
    await get().fetchClientPolicy();
    if (get().lockJoinWhilePending && get().joiningId === incidentId) return false;
    set({ joiningId: incidentId, error: null });
    try {
      const res = await apiFetch<{ incident: IncidentDetail; participant: Participant }>(`/api/incidents/${incidentId}/join`, {
        method: 'POST',
        body: { ...input, sessionId: get().sessionId },
      });
      persistActive(res.incident.id, res.participant.id);
      set({ activeIncident: res.incident, me: res.participant, joiningId: null });
      get().showNotice('success', `Joined "${res.incident.name}" as ${res.participant.name}`);
      void get().fetchIncidents();
      return true;
    } catch (e) {
      set({ joiningId: null, error: (e as Error).message });
      return false;
    }
  },

  async leaveIncident() {
    const { activeIncident, me } = get();
    if (!activeIncident) return;
    if (me) {
      try {
        await apiFetch(`/api/incidents/${activeIncident.id}/leave`, {
          method: 'POST',
          body: { participantId: me.id },
        });
      } catch (e) {
        set({ error: (e as Error).message });
        return;
      }
    }
    persistActive(null, null);
    set({ activeIncident: null, me: null, markerMode: false, pendingMarker: null, dmRecipientId: null, chatChannel: 'group' });
    get().showNotice('info', 'You left the incident');
    void get().fetchIncidents();
  },

  async endIncident() {
    const { activeIncident, me } = get();
    if (!activeIncident || !me) return false;
    set({ error: null });
    try {
      const res = await apiFetch<{ ok: boolean; incident: IncidentDetail }>(`/api/incidents/${activeIncident.id}/end`, {
        method: 'POST',
        body: { participantId: me.id },
      });
      if (res.ok) {
        // NOTE: Displays confirmation on API ok:true and refreshes incident state from backend response.
        set({ activeIncident: res.incident, markerMode: false, pendingMarker: null });
        get().showNotice('success', 'Incident ended');
        void get().fetchIncidents();
        return true;
      }
      return false;
    } catch (e) {
      set({ error: (e as Error).message });
      get().showNotice('error', (e as Error).message);
      return false;
    }
  },

  async refreshActiveIncident() {
    const active = get().activeIncident;
    if (!active) return;
    try {
      const detail = await apiFetch<IncidentDetail>(`/api/incidents/${active.id}`);
      const me = get().me;
      const updatedMe = me ? detail.participants.find((p) => p.id === me.id) ?? me : null;
      set({ activeIncident: detail, me: updatedMe });
    } catch {
      /* ignore transient refresh failure */
    }
  },

  async sendMessage(text) {
    const { activeIncident, me, chatChannel, dmRecipientId } = get();
    if (!activeIncident || !me || !text.trim()) return false;
    const clientMsgId = `cmsg-${Math.random().toString(36).slice(2, 10)}-${Date.now()}`;
    try {
      const res = await apiFetch<{ message: ChatMessage }>(`/api/incidents/${activeIncident.id}/messages`, {
        method: 'POST',
        body: {
          participantId: me.id,
          channel: chatChannel,
          recipientId: chatChannel === 'dm' ? dmRecipientId ?? undefined : undefined,
          text: text.trim(),
          clientMsgId,
        },
      });
      get().applyMessage(res.message);
      return true;
    } catch (e) {
      set({ error: (e as Error).message });
      get().showNotice('error', (e as Error).message);
      return false;
    }
  },

  async addMarker(input) {
    const { activeIncident, me } = get();
    if (!activeIncident || !me) return false;
    try {
      const res = await apiFetch<{ marker: MapMarker }>(`/api/incidents/${activeIncident.id}/markers`, {
        method: 'POST',
        body: { ...input, participantId: me.id },
      });
      get().applyMarker(res.marker);
      set({ markerMode: false, pendingMarker: null });
      get().showNotice('success', `Marker "${res.marker.label}" added`);
      return true;
    } catch (e) {
      set({ error: (e as Error).message });
      get().showNotice('error', (e as Error).message);
      return false;
    }
  },

  async deleteMarker(markerId) {
    const { activeIncident, me } = get();
    if (!activeIncident || !me) return false;
    try {
      await apiFetch(`/api/incidents/${activeIncident.id}/markers/${markerId}`, {
        method: 'DELETE',
        body: { participantId: me.id },
      });
      get().applyMarkerDeleted(markerId);
      return true;
    } catch (e) {
      set({ error: (e as Error).message });
      get().showNotice('error', (e as Error).message);
      return false;
    }
  },

  async updatePresence(patch) {
    const { activeIncident, me } = get();
    if (!activeIncident || !me) return;
    try {
      await apiFetch(`/api/incidents/${activeIncident.id}/participants/${me.id}/presence`, {
        method: 'POST',
        body: patch,
      });
    } catch {
      /* ignore presence hiccup */
    }
  },

  setMarkerMode: (markerMode) => set({ markerMode, pendingMarker: null }),
  setPendingMarker: (pendingMarker) => set({ pendingMarker }),
  setChatChannel: (chatChannel, recipientId) =>
    set({ chatChannel, dmRecipientId: recipientId !== undefined ? recipientId : get().dmRecipientId }),
  panMapTo: (latitude, longitude) => set({ panToCoords: { latitude, longitude, seq: (get().panToCoords?.seq ?? 0) + 1 } }),
  showNotice: (level, text) => {
    const id = `n-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    set({ notice: { id, level, text } });
    setTimeout(() => {
      if (get().notice?.id === id) set({ notice: null });
    }, 4500);
  },
  clearNotice: () => set({ notice: null }),
  clearError: () => set({ error: null }),

  applyIncidentList: (incidents) => set({ incidents }),

  applyIncidentUpdated: (summary) =>
    set((s) => {
      const incidents = s.incidents.some((i) => i.id === summary.id)
        ? s.incidents.map((i) => (i.id === summary.id ? summary : i))
        : [summary, ...s.incidents];
      if (!s.activeIncident || s.activeIncident.id !== summary.id) return { incidents };
      return { incidents, activeIncident: { ...s.activeIncident, ...summary } };
    }),

  applyParticipants: (participants) =>
    set((s) => {
      if (!s.activeIncident) return s;
      const myId = s.me?.id;
      const updatedMe = myId ? participants.find((p) => p.id === myId) ?? s.me : s.me;
      return {
        activeIncident: {
          ...s.activeIncident,
          participants,
          participantCount: participants.length,
          activeParticipantCount: participants.filter((p) => p.presence !== 'left').length,
        },
        me: updatedMe,
      };
    }),

  applyMessage: (msg) =>
    set((s) => {
      if (!s.activeIncident || s.activeIncident.id !== msg.incidentId) return s;
      const exists = s.activeIncident.messages.some(
        (m) => m.id === msg.id || (Boolean(msg.clientMsgId) && m.clientMsgId === msg.clientMsgId),
      );
      if (exists) return s;
      const messages = [...s.activeIncident.messages, msg];
      return { activeIncident: { ...s.activeIncident, messages, messageCount: messages.length } };
    }),

  applyMarker: (marker) =>
    set((s) => {
      if (!s.activeIncident || s.activeIncident.id !== marker.incidentId) return s;
      const exists = s.activeIncident.markers.some((m) => m.id === marker.id);
      if (exists) return s;
      const markers = [...s.activeIncident.markers, marker];
      return { activeIncident: { ...s.activeIncident, markers, markerCount: markers.length } };
    }),

  applyMarkerDeleted: (markerId) =>
    set((s) => {
      if (!s.activeIncident) return s;
      const markers = s.activeIncident.markers.filter((m) => m.id !== markerId);
      return { activeIncident: { ...s.activeIncident, markers, markerCount: markers.length } };
    }),

  applyEvent: (evt) =>
    set((s) => {
      if (!s.activeIncident || s.activeIncident.id !== evt.incidentId) return s;
      const exists = s.activeIncident.events.some((e) => e.id === evt.id);
      if (exists) return s;
      const events = [...s.activeIncident.events, evt];
      return { activeIncident: { ...s.activeIncident, events, eventCount: events.length } };
    }),
}));
