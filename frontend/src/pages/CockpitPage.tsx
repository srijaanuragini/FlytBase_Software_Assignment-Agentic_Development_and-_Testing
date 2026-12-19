import { Suspense, lazy, useEffect, useState } from 'react';
import { DEVICES_TOPIC, INCIDENT_EVENTS } from '@cockpit/protocol';
import type { ChatMessage, DeviceInfo, FreshnessThresholds, IncidentEvent, IncidentSummary, MapMarker, Participant } from '@cockpit/protocol';
import { apiFetch } from '../api/client';
import { config } from '../config';
import { useDeviceSubscriptions } from '../hooks/useDeviceSubscriptions';
import { socketClient } from '../socket/socket-client';
import { useIncidentStore } from '../store/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { AlertToasts } from '../components/AlertToasts';
import { ChatPanel } from '../components/ChatPanel';
import { DeviceList } from '../components/DeviceList';
import { IncidentLobby } from '../components/IncidentLobby';
import { MarkersPanel } from '../components/MarkersPanel';
import { ParticipantsPanel } from '../components/ParticipantsPanel';
import { SocketBadge } from '../components/SocketBadge';
import { TelemetryPanel } from '../components/TelemetryPanel';
import { TimelinePanel } from '../components/TimelinePanel';
import { VideoTile } from '../components/VideoTile';
import { TESTIDS } from '../testids';

const CesiumMap = lazy(() => import('../components/CesiumMap').then((m) => ({ default: m.CesiumMap })));

type LeftTab = 'ops' | 'people' | 'markers';
type RightTab = 'chat' | 'timeline';

export function CockpitPage() {
  const devices = useTelemetryStore((s) => s.devices);
  const setDevices = useTelemetryStore((s) => s.setDevices);
  const setThresholds = useTelemetryStore((s) => s.setThresholds);

  const activeIncident = useIncidentStore((s) => s.activeIncident);
  const me = useIncidentStore((s) => s.me);
  const sessionId = useIncidentStore((s) => s.sessionId);
  const notice = useIncidentStore((s) => s.notice);
  const clearNotice = useIncidentStore((s) => s.clearNotice);
  const restoreSession = useIncidentStore((s) => s.restoreSession);
  const leaveIncident = useIncidentStore((s) => s.leaveIncident);
  const endIncident = useIncidentStore((s) => s.endIncident);
  const refreshActiveIncident = useIncidentStore((s) => s.refreshActiveIncident);

  const [leftTab, setLeftTab] = useState<LeftTab>('ops');
  const [rightTab, setRightTab] = useState<RightTab>('chat');

  // Connect socket and subscribe to devices + incident events
  useEffect(() => {
    socketClient.connect(config.apiUrl, config.orgId);
    const unsubDevices = socketClient.subscribe(DEVICES_TOPIC, (payload) => {
      if (Array.isArray(payload)) setDevices(payload as DeviceInfo[]);
    });

    const inc = useIncidentStore.getState();
    const unsubs = [
      unsubDevices,
      socketClient.onEvent(INCIDENT_EVENTS.LIST_UPDATED, (list) => {
        if (Array.isArray(list)) inc.applyIncidentList(list as IncidentSummary[]);
      }),
      socketClient.onEvent(INCIDENT_EVENTS.UPDATED, (summary) => {
        if (summary) inc.applyIncidentUpdated(summary as IncidentSummary);
      }),
      socketClient.onEvent(INCIDENT_EVENTS.PARTICIPANTS, (participants) => {
        if (Array.isArray(participants)) inc.applyParticipants(participants as Participant[]);
      }),
      socketClient.onEvent(INCIDENT_EVENTS.MESSAGE, (msg) => {
        if (msg) inc.applyMessage(msg as ChatMessage);
      }),
      socketClient.onEvent(INCIDENT_EVENTS.MARKER, (marker) => {
        if (marker) inc.applyMarker(marker as MapMarker);
      }),
      socketClient.onEvent(INCIDENT_EVENTS.MARKER_DELETED, (p) => {
        const id = (p as { id?: string })?.id;
        if (id) inc.applyMarkerDeleted(id);
      }),
      socketClient.onEvent(INCIDENT_EVENTS.EVENT, (evt) => {
        if (evt) inc.applyEvent(evt as IncidentEvent);
      }),
      socketClient.onReconnect(() => {
        const active = useIncidentStore.getState().activeIncident;
        if (active) {
          socketClient.emit(INCIDENT_EVENTS.JOIN_ROOM, { incidentId: active.id, sessionId: useIncidentStore.getState().sessionId });
          void useIncidentStore.getState().refreshActiveIncident();
        }
      }),
    ];

    apiFetch<{ devices: DeviceInfo[] }>('/api/devices')
      .then((res) => {
        if (useTelemetryStore.getState().devices.length === 0) setDevices(res.devices);
      })
      .catch(() => undefined);

    apiFetch<{ thresholds: FreshnessThresholds }>('/api/telemetry/meta')
      .then((res) => {
        if (res?.thresholds) setThresholds(res.thresholds);
      })
      .catch(() => undefined);

    void restoreSession();

    return () => {
      for (const fn of unsubs) fn();
      socketClient.disconnect();
    };
  }, [restoreSession, setDevices, setThresholds]);

  // Join socket room whenever activeIncident changes
  useEffect(() => {
    const incId = activeIncident?.id;
    if (!incId) return;
    socketClient.emit(INCIDENT_EVENTS.JOIN_ROOM, { incidentId: incId, sessionId });
    return () => {
      socketClient.emit(INCIDENT_EVENTS.LEAVE_ROOM, { incidentId: incId });
    };
  }, [activeIncident?.id, sessionId]);

  useDeviceSubscriptions(devices, config.orgId);

  const canEnd =
    activeIncident?.status === 'active' &&
    me &&
    (me.role === 'commander' || activeIncident.creatorId === me.id);

  return (
    <div className="cockpit">
      <header className="cockpit-top">
        <div className="top-left">
          <div className="brand">FlytBase Live Incident Response</div>
          {activeIncident && (
            <div className="inc-badge">
              <span data-testid={TESTIDS.activeIncidentName}>{activeIncident.name}</span>
              <span
                data-testid={TESTIDS.activeIncidentStatus}
                data-status={activeIncident.status}
                className={`pill ${activeIncident.status === 'active' ? 'pill-in_flight' : 'pill-unknown'}`}
              >
                {activeIncident.status}
              </span>
            </div>
          )}
        </div>
        <div className="top-right">
          {me && <span className="role-pill">{me.name} · {me.role}</span>}
          <SocketBadge />
          {activeIncident && (
            <>
              <button type="button" className="btn-hdr" onClick={() => void refreshActiveIncident()} aria-label="Refresh incident state">
                Sync
              </button>
              {canEnd && (
                <button type="button" className="btn-hdr btn-hdr-danger" onClick={() => void endIncident()} data-testid={TESTIDS.endIncidentBtn}>
                  End Incident
                </button>
              )}
              <button type="button" className="btn-hdr" onClick={() => void leaveIncident()} data-testid={TESTIDS.leaveIncidentBtn}>
                Leave
              </button>
            </>
          )}
          <a className="dashboard-link" href={`${config.apiUrl}/dashboard`} target="_blank" rel="noreferrer">
            Control ↗
          </a>
          <a className="dashboard-link" href="http://localhost:4020" target="_blank" rel="noreferrer">
            QA ↗
          </a>
        </div>
      </header>

      <aside className="cockpit-left">
        <nav className="rail-tabs" aria-label="Operations panel tabs">
          <button type="button" className={leftTab === 'ops' ? 'active' : ''} onClick={() => setLeftTab('ops')}>
            Drones
          </button>
          <button type="button" className={leftTab === 'people' ? 'active' : ''} onClick={() => setLeftTab('people')}>
            People ({activeIncident?.activeParticipantCount ?? 0})
          </button>
          <button type="button" className={leftTab === 'markers' ? 'active' : ''} onClick={() => setLeftTab('markers')}>
            Markers ({activeIncident?.markerCount ?? 0})
          </button>
        </nav>
        {leftTab === 'ops' && (
          <>
            <DeviceList />
            <TelemetryPanel />
          </>
        )}
        {leftTab === 'people' && <ParticipantsPanel />}
        {leftTab === 'markers' && <MarkersPanel />}
      </aside>

      <main className="cockpit-map">
        {activeIncident?.status === 'ended' && (
          <div className="ended-banner" role="status">
            This incident has ended — read-only review mode. Historical timeline, markers, and messages remain preserved.
          </div>
        )}
        <Suspense fallback={<div className="map-loading">Loading map…</div>}>
          <CesiumMap />
        </Suspense>
        <VideoTile />
      </main>

      <aside className="cockpit-right">
        <nav className="rail-tabs" aria-label="Collaboration panel tabs">
          <button type="button" className={rightTab === 'chat' ? 'active' : ''} onClick={() => setRightTab('chat')}>
            Chat ({activeIncident?.messageCount ?? 0})
          </button>
          <button type="button" className={rightTab === 'timeline' ? 'active' : ''} onClick={() => setRightTab('timeline')}>
            Timeline ({activeIncident?.eventCount ?? 0})
          </button>
        </nav>
        {rightTab === 'chat' ? <ChatPanel /> : <TimelinePanel />}
      </aside>

      {notice && (
        <div
          className={`notice-toast notice-${notice.level}`}
          data-testid={TESTIDS.noticeToast}
          role="status"
          aria-live="polite"
          onClick={clearNotice}
        >
          {notice.text}
        </div>
      )}

      <AlertToasts />
      {!activeIncident && <IncidentLobby />}
    </div>
  );
}
