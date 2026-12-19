import { create } from 'zustand';
import {
  DEFAULT_FRESHNESS_THRESHOLDS,
  type AlertPayload,
  type AttitudePayload,
  type BatteryPayload,
  type DeviceInfo,
  type DockPayload,
  type FlightStatusPayload,
  type FreshnessState,
  type FreshnessThresholds,
  type GlobalPositionPayload,
  type HeartbeatPayload,
  type TelemetryAttribute,
  type VideoPayload,
} from '@cockpit/protocol';

export interface DeviceData {
  heartbeat?: HeartbeatPayload & Record<string, unknown>;
  global_position?: GlobalPositionPayload & Record<string, unknown>;
  attitude?: AttitudePayload & Record<string, unknown>;
  battery?: BatteryPayload & Record<string, unknown>;
  flight_status?: FlightStatusPayload & Record<string, unknown>;
  video?: VideoPayload & Record<string, unknown>;
  dock?: DockPayload & Record<string, unknown>;
  [extraAttr: string]: unknown;
}

export interface RigAlert extends AlertPayload {
  id: string;
  deviceId: string;
}

export type TrackPoint = [lon: number, lat: number, asl: number];

const MAX_ALERTS = 20;
const MAX_TRACK = 2000;

let alertSeq = 0;

export interface TelemetryState {
  devices: DeviceInfo[];
  selectedDeviceId: string | null;
  data: Record<string, DeviceData>;
  lastUpdated: Record<string, Record<string, number>>;
  lastPositionTs: Record<string, number>;
  thresholds: FreshnessThresholds;
  socketConnected: boolean;
  track: Record<string, TrackPoint[]>;
  alerts: RigAlert[];
  /** Bumped by panTo(); the map flies to the device when it sees a new seq. */
  panRequest: { deviceId: string; seq: number } | null;
  setDevices: (devices: DeviceInfo[]) => void;
  setThresholds: (t: FreshnessThresholds) => void;
  setSocketConnected: (connected: boolean) => void;
  select: (deviceId: string) => void;
  panTo: (deviceId: string) => void;
  applyPayload: (deviceId: string, attribute: TelemetryAttribute, payload: unknown) => void;
  pushAlert: (deviceId: string, alert: AlertPayload) => void;
  dismissAlert: (id: string) => void;
  reset: () => void;
}

export function getDeviceFreshness(
  state: Pick<TelemetryState, 'lastUpdated' | 'thresholds' | 'socketConnected'>,
  deviceId: string,
  nowMs = Date.now(),
): { status: FreshnessState; ageMs: number | null; lastUpdateMs: number | null } {
  const map = state.lastUpdated[deviceId];
  const timestamps = map ? Object.values(map).filter((v) => v > 0) : [];
  const lastUpdateMs = timestamps.length > 0 ? Math.max(...timestamps) : null;
  if (!state.socketConnected || !lastUpdateMs) {
    return { status: 'disconnected', ageMs: lastUpdateMs ? nowMs - lastUpdateMs : null, lastUpdateMs };
  }
  const ageMs = Math.max(0, nowMs - lastUpdateMs);
  if (ageMs >= state.thresholds.disconnectedMs) return { status: 'disconnected', ageMs, lastUpdateMs };
  if (ageMs >= state.thresholds.staleMs) return { status: 'stale', ageMs, lastUpdateMs };
  if (ageMs >= state.thresholds.delayedMs) return { status: 'delayed', ageMs, lastUpdateMs };
  return { status: 'fresh', ageMs, lastUpdateMs };
}

export const useTelemetryStore = create<TelemetryState>((set, get) => ({
  devices: [],
  selectedDeviceId: null,
  panRequest: null,
  data: {},
  lastUpdated: {},
  lastPositionTs: {},
  thresholds: DEFAULT_FRESHNESS_THRESHOLDS,
  socketConnected: false,
  track: {},
  alerts: [],

  setDevices(devices) {
    const { selectedDeviceId: current, data, track, lastUpdated, lastPositionTs } = get();
    const ids = new Set(devices.map((d) => d.id));
    const stillThere = current !== null && ids.has(current);
    const firstDrone = devices.find((d) => d.type === 'drone')?.id ?? devices[0]?.id ?? null;
    const prune = <T,>(rec: Record<string, T>): Record<string, T> =>
      Object.fromEntries(Object.entries(rec).filter(([id]) => ids.has(id)));
    set({
      devices,
      selectedDeviceId: stillThere ? current : firstDrone,
      data: prune(data),
      track: prune(track),
      lastUpdated: prune(lastUpdated),
      lastPositionTs: prune(lastPositionTs),
    });
  },

  setThresholds(thresholds) {
    set({ thresholds });
  },

  setSocketConnected(socketConnected) {
    set({ socketConnected });
  },

  select(deviceId) {
    set({ selectedDeviceId: deviceId });
  },

  panTo(deviceId) {
    set({ panRequest: { deviceId, seq: (get().panRequest?.seq ?? 0) + 1 } });
  },

  applyPayload(deviceId, attribute, payload) {
    if (attribute === 'alerts') {
      get().pushAlert(deviceId, payload as AlertPayload);
      return;
    }
    const now = Date.now();
    set((s) => {
      // Out-of-order protection for global_position timestamps (accept identical ts for retained/refresh).
      if (attribute === 'global_position') {
        const gp = payload as GlobalPositionPayload;
        const prevTs = s.lastPositionTs[deviceId] ?? 0;
        if (typeof gp?.timestamp === 'number' && gp.timestamp < prevTs) {
          return s;
        }
      }

      const next: DeviceData = { ...(s.data[deviceId] ?? {}), [attribute]: payload };
      const nextUpdated = {
        ...(s.lastUpdated[deviceId] ?? {}),
        [attribute]: now,
      };
      const patch: Partial<TelemetryState> = {
        data: { ...s.data, [deviceId]: next },
        lastUpdated: { ...s.lastUpdated, [deviceId]: nextUpdated },
      };

      if (attribute === 'global_position') {
        const gp = payload as GlobalPositionPayload;
        const p = gp?.position;
        if (typeof gp?.timestamp === 'number') {
          patch.lastPositionTs = { ...s.lastPositionTs, [deviceId]: gp.timestamp };
        }
        if (p && Number.isFinite(p.longitude) && Number.isFinite(p.latitude)) {
          const prev = s.track[deviceId] ?? [];
          const appended = [...prev, [p.longitude, p.latitude, p.elevation ?? 0] as TrackPoint];
          patch.track = { ...s.track, [deviceId]: appended.length > MAX_TRACK ? appended.slice(-MAX_TRACK) : appended };
        }
      }
      return patch;
    });
  },

  pushAlert(deviceId, alert) {
    set((s) => {
      const entry: RigAlert = { ...alert, deviceId, id: `a-${++alertSeq}` };
      const alerts = [...s.alerts, entry];
      return { alerts: alerts.length > MAX_ALERTS ? alerts.slice(-MAX_ALERTS) : alerts };
    });
  },

  dismissAlert(id) {
    set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) }));
  },

  reset() {
    set({
      devices: [],
      selectedDeviceId: null,
      data: {},
      lastUpdated: {},
      lastPositionTs: {},
      track: {},
      alerts: [],
      panRequest: null,
    });
  },
}));
