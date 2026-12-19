import { useEffect, useState } from 'react';
import type { DeviceInfo } from '@cockpit/protocol';
import { getDeviceFreshness, useTelemetryStore } from '../store/telemetry.store';
import { deviceRowTestId } from '../testids';

/** One row per drone, with its dock folded in and live freshness state. */
export function DeviceList() {
  const devices = useTelemetryStore((s) => s.devices);
  const selected = useTelemetryStore((s) => s.selectedDeviceId);
  const select = useTelemetryStore((s) => s.select);
  const panTo = useTelemetryStore((s) => s.panTo);
  const data = useTelemetryStore((s) => s.data);
  const lastUpdated = useTelemetryStore((s) => s.lastUpdated);
  const thresholds = useTelemetryStore((s) => s.thresholds);
  const socketConnected = useTelemetryStore((s) => s.socketConnected);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  const docks = new Map<string, DeviceInfo>(devices.filter((d) => d.type === 'dock').map((d) => [d.id, d]));
  const drones = devices.filter((d) => d.type === 'drone');

  return (
    <section className="panel">
      <h2 className="panel-title">
        <span>Devices</span>
        <span className="muted" style={{ fontSize: 11 }}>{drones.length} active</span>
      </h2>
      <ul className="device-list" role="listbox" aria-label="Drones">
        {drones.map((drone) => {
          const dock = drone.dockId ? docks.get(drone.dockId) : undefined;
          const dd = data[drone.id];
          const dockData = dock ? data[dock.id] : undefined;
          const flight = dd?.flight_status?.flight_status;
          const dockStatus = dockData?.dock?.status;
          const fresh = getDeviceFreshness({ lastUpdated, thresholds, socketConnected }, drone.id, now);
          return (
            <li key={drone.id}>
              <button
                type="button"
                role="option"
                aria-selected={selected === drone.id}
                data-testid={deviceRowTestId(drone.id)}
                data-freshness={fresh.status}
                className={`device-row ${selected === drone.id ? 'selected' : ''}`}
                onClick={() => {
                  select(drone.id);
                  panTo(drone.id);
                }}
              >
                <div className="device-main">
                  <span className="device-name">{drone.name}</span>
                  {dock && <span className="device-sub">{dock.name}</span>}
                </div>
                <div className="device-pills">
                  <span className={`pill pill-fresh-${fresh.status}`}>{fresh.status}</span>
                  {dock && <span className={`pill pill-${dockStatus ?? 'unknown'}`}>dock {dockStatus ?? '—'}</span>}
                  <span className={`pill pill-${flight ?? 'unknown'}`}>{flight ?? '—'}</span>
                </div>
              </button>
            </li>
          );
        })}
        {drones.length === 0 && <li className="muted">No drones yet — add one from the control dashboard</li>}
      </ul>
    </section>
  );
}
