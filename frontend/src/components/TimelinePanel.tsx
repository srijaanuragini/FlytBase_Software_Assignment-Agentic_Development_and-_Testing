import { useIncidentStore } from '../store/incident.store';
import { TESTIDS } from '../testids';

function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function TimelinePanel() {
  const incident = useIncidentStore((s) => s.activeIncident);
  if (!incident) return null;

  const events = [...incident.events].reverse();

  return (
    <section className="panel timeline-panel">
      <h2 className="panel-title">
        <span>Activity Timeline</span>
        <span className="muted" style={{ fontSize: 11 }}>
          {incident.events.length} events
        </span>
      </h2>
      <ul className="timeline-list" data-testid={TESTIDS.timelineList} aria-label="Incident activity timeline">
        {events.map((evt) => (
          <li key={evt.id} className={`timeline-item type-${evt.type}`} data-event-type={evt.type} data-actor-name={evt.actorName}>
            <div className="tl-head">
              <span className="tl-type">{evt.type.replace(/_/g, ' ')}</span>
              <span className="muted tl-time">{fmtTime(evt.timestamp)}</span>
            </div>
            <div className="tl-summary">{evt.summary}</div>
            <div className="muted tl-actor">Actor: {evt.actorName}</div>
          </li>
        ))}
        {events.length === 0 && <li className="muted empty-hint">No events recorded yet.</li>}
      </ul>
    </section>
  );
}
