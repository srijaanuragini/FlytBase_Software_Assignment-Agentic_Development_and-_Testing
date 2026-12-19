export type BugId =
  | 'BUG-01'
  | 'BUG-02'
  | 'BUG-03'
  | 'BUG-04'
  | 'BUG-05'
  | 'BUG-06'
  | 'BUG-07'
  | 'BUG-08';

export interface BugDefinition {
  id: BugId;
  code: string;
  title: string;
  level: 1 | 2 | 3;
  category: string;
  description: string;
  expected: string;
  faulty: string;
  trigger: string;
}

export const BUG_DEFINITIONS: BugDefinition[] = [
  {
    id: 'BUG-01',
    code: 'duplicate_join_double_click',
    title: 'Duplicate Join on Rapid Double-Click',
    level: 1,
    category: 'Functional UI',
    description: 'Join action omits in-flight button locking and backend idempotency deduplication.',
    expected: 'Clicking Join rapidly adds the responder exactly once to the incident.',
    faulty: 'A rapid double-click submits two joins and creates duplicate participant rows.',
    trigger: 'Double-click the Join button on an active incident.',
  },
  {
    id: 'BUG-02',
    code: 'false_ended_status',
    title: 'False Success Status After Ending Incident',
    level: 1,
    category: 'Functional UI / Workflow',
    description: 'End-incident endpoint reports success but leaves incident status as active.',
    expected: 'After ending an incident, its status transitions to ended and blocks further edits.',
    faulty: 'UI displays a success confirmation while the incident remains active.',
    trigger: 'Click End Incident as Commander and inspect the status badge and API state.',
  },
  {
    id: 'BUG-03',
    code: 'swapped_drone_coordinates',
    title: 'Drone Marker Displays Wrong Drone Coordinates',
    level: 2,
    category: 'Map & Geospatial',
    description: 'Telemetry fan-out swaps drone-1 coordinates with drone-2 while preserving labels.',
    expected: 'Each drone marker on the map matches its own simulator coordinates.',
    faulty: 'drone-1 appears at drone-2 coordinates while still labeled Drone 1.',
    trigger: 'Compare Drone 1 map coordinates against /api/control/state.',
  },
  {
    id: 'BUG-04',
    code: 'stale_telemetry_as_fresh',
    title: 'Stale Telemetry Displayed as Fresh',
    level: 2,
    category: 'Telemetry',
    description: 'Backend caching bug re-stamps cached telemetry with current timestamps while simulator is offline/stopped.',
    expected: 'When telemetry stops updating, freshness transitions from Fresh to Delayed/Stale/Disconnected.',
    faulty: 'Old cached telemetry continues to be emitted with fresh timestamps and displays as FRESH.',
    trigger: 'Trigger sim-offline fault or stop simulator and observe freshness indicator.',
  },
  {
    id: 'BUG-05',
    code: 'video_stream_mismatch',
    title: 'Video Label Changes Without Switching Stream',
    level: 2,
    category: 'Video & Media',
    description: 'Switching drones updates the selected label, but backend keeps publishing drone-1 stream URL for other drones.',
    expected: 'Selecting Drone 2 switches both the label and the actual WHEP video stream to drone-2.',
    faulty: 'Video header reads Drone 2 while the video element streams drone-1.',
    trigger: 'Select Drone 1 then Drone 2 and inspect the bound video stream URL.',
  },
  {
    id: 'BUG-06',
    code: 'unsynced_shared_marker',
    title: 'Shared Map Marker Not Broadcast to Peers',
    level: 3,
    category: 'Real-Time & Multi-User',
    description: 'Created map marker is saved and returned to the author, but fails to broadcast to other participants in the room.',
    expected: 'Markers placed by one participant appear promptly for all other participants.',
    faulty: 'Author sees the marker immediately; peer sessions never receive it in real time.',
    trigger: 'Open two browser sessions in the same incident and place a map marker from Session A.',
  },
  {
    id: 'BUG-07',
    code: 'duplicate_events_on_reconnect',
    title: 'Duplicate Messages & Timeline Events on Reconnect',
    level: 3,
    category: 'Network & Recovery',
    description: 'Reconnecting sockets receive replayed recent messages/events with mutated IDs bypassing deduplication.',
    expected: 'Socket reconnection recovers cleanly with no duplicate messages or timeline entries.',
    faulty: 'Recent chat messages and events appear multiple times after a socket kick/reconnect.',
    trigger: 'Send a message, trigger socket-kick fault, wait for reconnect, and inspect chat/timeline.',
  },
  {
    id: 'BUG-08',
    code: 'corrupted_audit_history',
    title: 'Missing or Misattributed Incident Audit History',
    level: 3,
    category: 'Audit & History',
    description: 'Audit logger drops marker_added events and misattributes participant_left events to "Unknown Responder".',
    expected: 'Every marker placement and participant leave is recorded accurately with true author attribution.',
    faulty: 'Closed/active history omits marker events or records wrong actor names.',
    trigger: 'Place a marker, have a participant leave, end the incident, and inspect the audit history.',
  },
];
