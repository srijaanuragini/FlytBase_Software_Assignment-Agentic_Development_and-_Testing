import { useState, type FormEvent } from 'react';
import type { ParticipantRole } from '@cockpit/protocol';
import { useIncidentStore } from '../store/incident.store';
import { incidentRowTestId, joinIncidentBtnTestId, TESTIDS } from '../testids';

export function IncidentLobby() {
  const incidents = useIncidentStore((s) => s.incidents);
  const loading = useIncidentStore((s) => s.loading);
  const joiningId = useIncidentStore((s) => s.joiningId);
  const lockJoinWhilePending = useIncidentStore((s) => s.lockJoinWhilePending);
  const error = useIncidentStore((s) => s.error);
  const createIncident = useIncidentStore((s) => s.createIncident);
  const joinIncident = useIncidentStore((s) => s.joinIncident);

  // Create form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [creatorName, setCreatorName] = useState('Commander Alex');
  const [creatorRole, setCreatorRole] = useState<ParticipantRole>('commander');

  // Join defaults
  const [joinName, setJoinName] = useState('Responder Sam');
  const [joinRole, setJoinRole] = useState<ParticipantRole>('responder');

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !creatorName.trim()) return;
    await createIncident({
      name: name.trim(),
      description: description.trim(),
      creatorName: creatorName.trim(),
      creatorRole,
      latitude: 18.5204 + (Math.random() - 0.5) * 0.002,
      longitude: 73.8567 + (Math.random() - 0.5) * 0.002,
    });
  };

  const handleJoin = async (incidentId: string) => {
    if (!joinName.trim()) return;
    await joinIncident(incidentId, {
      name: joinName.trim(),
      role: joinRole,
      latitude: 18.5204 + (Math.random() - 0.5) * 0.003,
      longitude: 73.8567 + (Math.random() - 0.5) * 0.003,
    });
  };

  const activeList = incidents.filter((i) => i.status === 'active');
  const endedList = incidents.filter((i) => i.status === 'ended');

  return (
    <div className="lobby-backdrop" data-testid={TESTIDS.incidentLobby} role="dialog" aria-label="Live Incident Response Lobby">
      <div className="lobby-shell">
        <div className="lobby-header">
          <div>
            <div className="lobby-kicker">FlytBase Emergency Operations</div>
            <h1>Live Incident Response</h1>
            <p className="muted">
              Create or join a shared live operational workspace synchronized with real-time drones, telemetry, video, map markers, and team communications.
            </p>
          </div>
          <div className="lobby-links">
            <a className="dashboard-link" href="http://localhost:4000/dashboard" target="_blank" rel="noreferrer">
              Control panel ↗
            </a>
            <a className="dashboard-link" href="http://localhost:4020" target="_blank" rel="noreferrer">
              IncidentGuard QA ↗
            </a>
          </div>
        </div>

        {error && (
          <div className="lobby-error" role="alert">
            {error}
          </div>
        )}

        <div className="lobby-grid">
          <form className="lobby-card" onSubmit={handleCreate}>
            <h2>Start New Incident</h2>
            <label className="field">
              <span>Incident Name</span>
              <input
                type="text"
                required
                placeholder="e.g. Industrial Fire – Sector B"
                value={name}
                onChange={(e) => setName(e.target.value)}
                data-testid={TESTIDS.incidentNameInput}
              />
            </label>
            <label className="field">
              <span>Description</span>
              <textarea
                rows={3}
                placeholder="Brief situation summary, hazards, staging instructions..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                data-testid={TESTIDS.incidentDescInput}
              />
            </label>
            <div className="field-row">
              <label className="field">
                <span>Your Name</span>
                <input
                  type="text"
                  required
                  value={creatorName}
                  onChange={(e) => setCreatorName(e.target.value)}
                  data-testid={TESTIDS.creatorNameInput}
                />
              </label>
              <label className="field">
                <span>Role</span>
                <select
                  value={creatorRole}
                  onChange={(e) => setCreatorRole(e.target.value as ParticipantRole)}
                  data-testid={TESTIDS.creatorRoleSelect}
                >
                  <option value="commander">Commander</option>
                  <option value="operator">Operator</option>
                  <option value="responder">Responder</option>
                </select>
              </label>
            </div>
            <button type="submit" className="btn btn-primary" disabled={loading} data-testid={TESTIDS.createIncidentBtn}>
              {loading ? 'Creating…' : 'Start Incident'}
            </button>
          </form>

          <div className="lobby-card">
            <h2>Join Existing Incident</h2>
            <div className="field-row" style={{ marginBottom: 12 }}>
              <label className="field">
                <span>Display Name</span>
                <input
                  type="text"
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  data-testid={TESTIDS.joinNameInput}
                />
              </label>
              <label className="field">
                <span>Role</span>
                <select
                  value={joinRole}
                  onChange={(e) => setJoinRole(e.target.value as ParticipantRole)}
                  data-testid={TESTIDS.joinRoleSelect}
                >
                  <option value="responder">Responder</option>
                  <option value="operator">Operator</option>
                  <option value="commander">Commander</option>
                  <option value="observer">Observer (read-only)</option>
                </select>
              </label>
            </div>

            <div className="inc-section-label">Active Incidents ({activeList.length})</div>
            <ul className="incident-list">
              {activeList.map((inc) => (
                <li key={inc.id} className="incident-item" data-testid={incidentRowTestId(inc.id)}>
                  <div className="inc-info">
                    <div className="inc-name">
                      <span>{inc.name}</span>
                      <span className="pill pill-in_flight">{inc.status}</span>
                    </div>
                    {inc.description && <div className="muted inc-desc">{inc.description}</div>}
                    <div className="inc-meta">
                      {inc.activeParticipantCount} active · {inc.markerCount} markers · {inc.messageCount} msgs
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-join"
                    disabled={lockJoinWhilePending && joiningId === inc.id}
                    onClick={() => void handleJoin(inc.id)}
                    data-testid={joinIncidentBtnTestId(inc.id)}
                  >
                    {lockJoinWhilePending && joiningId === inc.id ? 'Joining…' : 'Join'}
                  </button>
                </li>
              ))}
              {activeList.length === 0 && <li className="muted empty-hint">No active incidents yet. Start one on the left.</li>}
            </ul>

            {endedList.length > 0 && (
              <>
                <div className="inc-section-label" style={{ marginTop: 14 }}>
                  Ended / Historical ({endedList.length})
                </div>
                <ul className="incident-list">
                  {endedList.map((inc) => (
                    <li key={inc.id} className="incident-item ended" data-testid={incidentRowTestId(inc.id)}>
                      <div className="inc-info">
                        <div className="inc-name">
                          <span>{inc.name}</span>
                          <span className="pill pill-unknown">ended</span>
                        </div>
                        <div className="inc-meta">
                          {inc.participantCount} participants · {inc.eventCount} events
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => void handleJoin(inc.id)}
                        data-testid={joinIncidentBtnTestId(inc.id)}
                      >
                        Review
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
