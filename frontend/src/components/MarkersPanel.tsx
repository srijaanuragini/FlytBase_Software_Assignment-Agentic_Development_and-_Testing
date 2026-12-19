import { useState, type FormEvent } from 'react';
import type { MarkerKind } from '@cockpit/protocol';
import { useIncidentStore } from '../store/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';

export function MarkersPanel() {
  const incident = useIncidentStore((s) => s.activeIncident);
  const me = useIncidentStore((s) => s.me);
  const markerMode = useIncidentStore((s) => s.markerMode);
  const pendingMarker = useIncidentStore((s) => s.pendingMarker);
  const setMarkerMode = useIncidentStore((s) => s.setMarkerMode);
  const setPendingMarker = useIncidentStore((s) => s.setPendingMarker);
  const addMarker = useIncidentStore((s) => s.addMarker);
  const deleteMarker = useIncidentStore((s) => s.deleteMarker);
  const panMapTo = useIncidentStore((s) => s.panMapTo);

  const selectedDronePos = useTelemetryStore((s) => {
    const id = s.selectedDeviceId ?? 'drone-1';
    return s.data[id]?.global_position?.position;
  });

  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<MarkerKind>('hazard');
  const [note, setNote] = useState('');
  const [showForm, setShowForm] = useState(false);

  if (!incident) return null;
  const isReadOnly = incident.status === 'ended' || me?.role === 'observer' || !me;
  const formOpen = showForm || pendingMarker !== null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    const lat = pendingMarker?.latitude ?? selectedDronePos?.latitude ?? 18.5204;
    const lon = pendingMarker?.longitude ?? selectedDronePos?.longitude ?? 73.8567;
    const ok = await addMarker({ kind, label: label.trim(), note: note.trim(), latitude: lat, longitude: lon });
    if (ok) {
      setLabel('');
      setNote('');
      setShowForm(false);
    }
  };

  return (
    <section className="panel">
      <h2 className="panel-title">
        <span>Shared Markers</span>
        <span className="muted" style={{ fontSize: 11 }}>
          {incident.markers.length}
        </span>
      </h2>

      {!isReadOnly && (
        <div className="marker-actions">
          <button
            type="button"
            className={`btn btn-secondary ${markerMode ? 'active' : ''}`}
            aria-pressed={markerMode}
            onClick={() => setMarkerMode(!markerMode)}
            data-testid={TESTIDS.markerModeBtn}
          >
            {markerMode ? 'Click Map… (Cancel)' : 'Pin on Map'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowForm((v) => !v)}
            data-testid={TESTIDS.quickMarkerBtn}
          >
            + Add Marker
          </button>
        </div>
      )}

      {formOpen && !isReadOnly && (
        <form className="marker-form" onSubmit={handleSubmit}>
          <div className="muted" style={{ fontSize: 11 }}>
            Coords:{' '}
            {(pendingMarker?.latitude ?? selectedDronePos?.latitude ?? 18.5204).toFixed(5)},{' '}
            {(pendingMarker?.longitude ?? selectedDronePos?.longitude ?? 73.8567).toFixed(5)}
          </div>
          <input
            type="text"
            required
            placeholder="Marker label (e.g. Fuel tank leak)"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            data-testid={TESTIDS.markerLabelInput}
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as MarkerKind)}
            data-testid={TESTIDS.markerKindSelect}
            aria-label="Marker type"
          >
            <option value="hazard">Hazard</option>
            <option value="fire">Fire</option>
            <option value="staging">Staging</option>
            <option value="medical">Medical</option>
            <option value="note">Note</option>
          </select>
          <input
            type="text"
            placeholder="Optional note…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            data-testid={TESTIDS.markerNoteInput}
          />
          <div className="marker-form-btns">
            <button type="submit" className="btn btn-primary" data-testid={TESTIDS.markerSubmitBtn}>
              Save Marker
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setShowForm(false);
                setPendingMarker(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <ul className="markers-list" data-testid={TESTIDS.markersList} aria-label="Shared map markers">
        {incident.markers.map((m) => (
          <li key={m.id} className={`marker-row kind-${m.kind}`} data-marker-id={m.id} data-marker-label={m.label}>
            <div className="marker-main">
              <div className="marker-title">
                <span className={`kind-badge kind-${m.kind}`}>{m.kind}</span>
                <strong>{m.label}</strong>
              </div>
              {m.note && <div className="muted marker-note">{m.note}</div>}
              <div className="muted marker-meta">
                By {m.authorName} · {m.latitude.toFixed(4)}, {m.longitude.toFixed(4)}
              </div>
            </div>
            <div className="marker-row-btns">
              <button type="button" className="btn-xs" onClick={() => panMapTo(m.latitude, m.longitude)}>
                View
              </button>
              {!isReadOnly && (
                <button type="button" className="btn-xs btn-xs-danger" onClick={() => void deleteMarker(m.id)} aria-label={`Delete ${m.label}`}>
                  ×
                </button>
              )}
            </div>
          </li>
        ))}
        {incident.markers.length === 0 && <li className="muted empty-hint">No markers placed yet.</li>}
      </ul>
    </section>
  );
}
