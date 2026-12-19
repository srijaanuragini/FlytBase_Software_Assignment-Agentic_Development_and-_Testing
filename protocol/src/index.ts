export const ORG_ID = 'flytbase';

export type FlightStatus = 'standby' | 'taking_off' | 'in_flight' | 'landing';

export type DroneAttribute =
  | 'heartbeat'
  | 'global_position'
  | 'attitude'
  | 'battery'
  | 'flight_status'
  | 'alerts'
  | 'video';

export type DockAttribute = 'heartbeat' | 'dock';

export type TelemetryAttribute = DroneAttribute | DockAttribute;

export const DRONE_ATTRIBUTES: DroneAttribute[] = [
  'heartbeat',
  'global_position',
  'attitude',
  'battery',
  'flight_status',
  'alerts',
  'video',
];

export const DOCK_ATTRIBUTES: DockAttribute[] = ['heartbeat', 'dock'];

export function topic(orgId: string, deviceId: string, attribute: TelemetryAttribute): string {
  return `${orgId}/${deviceId}/telemetry/${attribute}`;
}

export interface ParsedTopic {
  orgId: string;
  deviceId: string;
  attribute: TelemetryAttribute;
}

export function parseTopic(t: string): ParsedTopic | null {
  const parts = t.split('/');
  if (parts.length !== 4 || parts[2] !== 'telemetry') return null;
  return { orgId: parts[0], deviceId: parts[1], attribute: parts[3] as TelemetryAttribute };
}

export interface HeartbeatPayload {
  connected: boolean;
  system_time: number;
  device_heartbeat_timestamp: number;
}

export interface GlobalPositionPayload {
  position: {
    latitude: number;
    longitude: number;
    height: number;
    elevation: number;
    gps_satellites: number;
  };
  speed: { horizontal: number; vertical: number };
  home_position: { latitude: number; longitude: number; distance: number };
  timestamp: number;
}

export interface AttitudePayload {
  roll: number;
  pitch: number;
  yaw: number;
}

export interface BatteryPayload {
  percent: number;
  voltage: number;
  temperature: number;
  remaining_flight_time: number;
}

export interface FlightStatusPayload {
  flight_status: FlightStatus;
  mode: 'auto' | 'manual';
  in_air: boolean;
  armed: boolean;
}

export interface AlertPayload {
  level: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  timestamp: number;
}

export interface VideoPayload {
  enabled: boolean;
  url: string | null;
}

export type DockStatus = 'closed' | 'opening' | 'open' | 'closing';

export interface DockPayload {
  status: DockStatus;
  dock_location: { latitude: number; longitude: number; altitude: number };
  weather: {
    temperature: number;
    humidity: number;
    rainfall: number;
    wind: { speed: number; direction: number };
  };
}

export type CommandType = 'takeoff' | 'land';

export interface Command {
  deviceId: string;
  type: CommandType;
}

export interface CommandAck {
  ok: boolean;
  error?: string;
}

export interface SimControl {
  action: 'start' | 'stop' | 'reset';
  speed?: number;
}

export interface VideoControl {
  action: 'start' | 'stop';
  deviceId?: string;
}

export interface DeviceInfo {
  id: string;
  type: 'drone' | 'dock';
  name: string;
  dockId?: string;
  droneId?: string;
}

export interface DroneSnapshot {
  id: string;
  status: FlightStatus;
  latitude: number;
  longitude: number;
  height: number;
  heading: number;
  battery: number;
}

export interface SimSnapshot {
  running: boolean;
  speed: number;
  tick: number;
  drones: Record<string, DroneSnapshot>;
}

export const DEVICES_TOPIC = 'devices';

export interface AddDroneRequest {
  name?: string;
  latitude?: number;
  longitude?: number;
}

export interface PublishMessage {
  topic: string;
  payload: unknown;
}

export const CLIENT_EVENTS = {
  SUBSCRIBE: 'Subscribe',
  UNSUBSCRIBE: 'Unsubscribe',
  COMMAND: 'command',
} as const;

export const SIM_EVENTS = {
  PUBLISH: 'publish',
} as const;

export type FaultKind =
  | 'socket-kick'
  | 'socket-refuse'
  | 'socket-delay'
  | 'socket-drop'
  | 'sim-offline'
  | 'video-freeze'
  | 'video-stutter'
  | 'video-degrade'
  | 'video-flicker';

export const FAULT_KINDS: FaultKind[] = [
  'socket-kick',
  'socket-refuse',
  'socket-delay',
  'socket-drop',
  'sim-offline',
  'video-freeze',
  'video-stutter',
  'video-degrade',
  'video-flicker',
];

export interface FaultRequest {
  kind: FaultKind;
  /** Video faults only: one drone, or every drone when omitted. */
  deviceId?: string;
  /** How long the fault stays active. Omitted = until cleared (kick is instantaneous). */
  seconds?: number;
  /** socket-delay: milliseconds; socket-drop: percent 0..100; video-flicker: restart period in seconds. */
  value?: number;
}

export interface ActiveFault {
  kind: FaultKind;
  deviceId?: string;
  /** Epoch ms when it clears itself, or null when it stays until cleared. */
  until: number | null;
  value?: number;
}

/* ============================================================================
 * Live Incident Response Protocol Extensions
 * ============================================================================ */

export type ParticipantRole = 'commander' | 'operator' | 'responder' | 'observer';

export type IncidentStatus = 'active' | 'ended';

export type PresenceState = 'online' | 'away' | 'left';

export type FreshnessState = 'fresh' | 'delayed' | 'stale' | 'disconnected';

export interface FreshnessThresholds {
  delayedMs: number;
  staleMs: number;
  disconnectedMs: number;
}

export const DEFAULT_FRESHNESS_THRESHOLDS: FreshnessThresholds = {
  delayedMs: 2500,
  staleMs: 6000,
  disconnectedMs: 15000,
};

export interface ParticipantLocation {
  latitude: number;
  longitude: number;
  updatedAt: number;
}

export interface Participant {
  id: string;
  sessionId: string;
  incidentId: string;
  name: string;
  role: ParticipantRole;
  presence: PresenceState;
  location?: ParticipantLocation;
  joinedAt: number;
  leftAt?: number;
  lastSeenAt: number;
}

export type ChatChannel = 'group' | 'dm';

export interface ChatMessage {
  id: string;
  incidentId: string;
  channel: ChatChannel;
  senderId: string;
  senderName: string;
  recipientId?: string;
  recipientName?: string;
  text: string;
  clientMsgId?: string;
  timestamp: number;
}

export type MarkerKind = 'hazard' | 'fire' | 'staging' | 'medical' | 'note';

export interface MapMarker {
  id: string;
  incidentId: string;
  authorId: string;
  authorName: string;
  kind: MarkerKind;
  label: string;
  note: string;
  latitude: number;
  longitude: number;
  createdAt: number;
}

export type IncidentEventType =
  | 'incident_created'
  | 'incident_ended'
  | 'participant_joined'
  | 'participant_rejoined'
  | 'participant_left'
  | 'message_sent'
  | 'marker_added'
  | 'marker_deleted'
  | 'drone_command'
  | 'drone_alert'
  | 'system';

export interface IncidentEvent {
  id: string;
  incidentId: string;
  seq: number;
  type: IncidentEventType;
  actorId: string;
  actorName: string;
  summary: string;
  payload?: Record<string, unknown>;
  timestamp: number;
}

export interface IncidentSummary {
  id: string;
  name: string;
  description: string;
  status: IncidentStatus;
  creatorId: string;
  creatorName: string;
  createdAt: number;
  endedAt?: number;
  participantCount: number;
  activeParticipantCount: number;
  messageCount: number;
  markerCount: number;
  eventCount: number;
}

export interface IncidentDetail extends IncidentSummary {
  participants: Participant[];
  messages: ChatMessage[];
  markers: MapMarker[];
  events: IncidentEvent[];
}

export const INCIDENT_EVENTS = {
  JOIN_ROOM: 'incident:join_room',
  LEAVE_ROOM: 'incident:leave_room',
  UPDATED: 'incident:updated',
  PARTICIPANTS: 'incident:participants',
  MESSAGE: 'incident:message',
  MARKER: 'incident:marker',
  MARKER_DELETED: 'incident:marker_deleted',
  EVENT: 'incident:event',
  LIST_UPDATED: 'incidents:list_updated',
} as const;
