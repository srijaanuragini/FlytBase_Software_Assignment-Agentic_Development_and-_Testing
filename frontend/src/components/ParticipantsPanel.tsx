import { useIncidentStore } from '../store/incident.store';
import { TESTIDS } from '../testids';

export function ParticipantsPanel() {
  const incident = useIncidentStore((s) => s.activeIncident);
  const me = useIncidentStore((s) => s.me);
  const panMapTo = useIncidentStore((s) => s.panMapTo);

  if (!incident) return null;
  const participants = incident.participants;

  return (
    <section className="panel">
      <h2 className="panel-title">
        <span>Participants</span>
        <span className="muted" style={{ fontSize: 11 }}>
          {participants.filter((p) => p.presence !== 'left').length} active / {participants.length} total
        </span>
      </h2>
      <ul className="participant-list" data-testid={TESTIDS.participantsList} aria-label="Incident participants">
        {participants.map((p) => (
          <li key={p.id} className={`participant-row ${p.presence}`} data-participant-id={p.id} data-participant-name={p.name}>
            <div className="participant-main">
              <div className="participant-name">
                <span className={`presence-dot dot-${p.presence}`} aria-hidden="true" />
                <span>
                  {p.name}
                  {me?.id === p.id ? ' (you)' : ''}
                </span>
              </div>
              <div className="participant-meta">
                <span className="role-chip">{p.role}</span>
                <span className="muted">{p.presence}</span>
              </div>
            </div>
            {p.location && (
              <button
                type="button"
                className="btn-xs"
                onClick={() => panMapTo(p.location!.latitude, p.location!.longitude)}
                aria-label={`Locate ${p.name} on map`}
              >
                Locate
              </button>
            )}
          </li>
        ))}
        {participants.length === 0 && <li className="muted empty-hint">No participants yet</li>}
      </ul>
    </section>
  );
}
