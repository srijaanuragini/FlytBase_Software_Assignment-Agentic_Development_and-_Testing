import { useEffect, useState } from 'react';
import { getDeviceFreshness, useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';

const WIND_DIRS = ['N/A', 'calm', 'N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

const KNOWN_KEYS: Record<string, Set<string>> = {
  heartbeat: new Set(['connected', 'system_time', 'device_heartbeat_timestamp']),
  global_position: new Set(['position', 'speed', 'home_position', 'timestamp']),
  attitude: new Set(['roll', 'pitch', 'yaw']),
  battery: new Set(['percent', 'voltage', 'temperature', 'remaining_flight_time']),
  flight_status: new Set(['flight_status', 'mode', 'in_air', 'armed']),
  video: new Set(['enabled', 'url']),
};

function fmt(v: number | undefined, unit: string, digits = 1): string {
  return typeof v !== 'number' || Number.isNaN(v) ? '—' : `${v.toFixed(digits)} ${unit}`;
}

function fmtCoord(v: number | undefined): string {
  return typeof v !== 'number' || Number.isNaN(v) ? '—' : v.toFixed(6);
}

function windLabel(dir: number | undefined): string {
  if (dir === undefined) return '';
  return WIND_DIRS[dir + 1] ?? '';
}

function formatAge(ageMs: number | null): string {
  if (ageMs === null) return 'never';
  if (ageMs < 1000) return `${ageMs} ms ago`;
  return `${(ageMs / 1000).toFixed(1)} s ago`;
}

function extractExtraFields(drone: Record<string, unknown> | undefined): Array<{ key: string; value: string }> {
  if (!drone) return [];
  const extras: Array<{ key: string; value: string }> = [];
  for (const [attr, raw] of Object.entries(drone)) {
    if (!raw || typeof raw !== 'object') {
      if (raw !== undefined) extras.push({ key: attr, value: String(raw) });
      continue;
    }
    const known = KNOWN_KEYS[attr];
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (!known || !known.has(k)) {
        const display = typeof v === 'object' ? JSON.stringify(v) : String(v ?? '—');
        extras.push({ key: `${attr}.${k}`, value: display });
      }
    }
  }
  return extras;
}

export function TelemetryPanel() {
  const selected = useTelemetryStore((s) => s.selectedDeviceId);
  const devices = useTelemetryStore((s) => s.devices);
  const data = useTelemetryStore((s) => s.data);
  const lastUpdated = useTelemetryStore((s) => s.lastUpdated);
  const thresholds = useTelemetryStore((s) => s.thresholds);
  const socketConnected = useTelemetryStore((s) => s.socketConnected);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  const device = devices.find((d) => d.id === selected);
  const droneId = device?.type === 'drone' ? device.id : device?.droneId;
  const dockId = device?.type === 'dock' ? device.id : device?.dockId;
  const drone = droneId ? data[droneId] : undefined;
  const dock = dockId ? data[dockId]?.dock : undefined;
  const pos = drone?.global_position;
  const wind = dock?.weather?.wind;
  const status = drone?.flight_status?.flight_status ?? 'unknown';
  const fresh = droneId
    ? getDeviceFreshness({ lastUpdated, thresholds, socketConnected }, droneId, now)
    : { status: 'disconnected' as const, ageMs: null, lastUpdateMs: null };

  const rows: Array<{ label: string; value: string; testid: string }> = [
    { label: 'Drone ID', value: droneId ?? '—', testid: TESTIDS.telemetryDroneId },
    { label: 'Battery', value: fmt(drone?.battery?.percent, '%', 0), testid: TESTIDS.telemetryBattery },
    { label: 'Voltage', value: fmt(drone?.battery?.voltage, 'V', 2), testid: 'telemetry-voltage' },
    { label: 'Battery temp', value: fmt(drone?.battery?.temperature, '°C', 0), testid: 'telemetry-battery-temp' },
    { label: 'Altitude RLT', value: fmt(pos?.position?.height, 'm'), testid: TESTIDS.telemetryAltRlt },
    { label: 'Altitude AGL', value: fmt(pos?.position?.height, 'm'), testid: TESTIDS.telemetryAltAgl },
    { label: 'Altitude ASL', value: fmt(pos?.position?.elevation, 'm'), testid: TESTIDS.telemetryAltAsl },
    { label: 'H-Speed', value: fmt(pos?.speed?.horizontal, 'm/s'), testid: TESTIDS.telemetryHSpeed },
    { label: 'V-Speed', value: fmt(pos?.speed?.vertical, 'm/s'), testid: TESTIDS.telemetryVSpeed },
    { label: 'Heading', value: fmt(drone?.attitude?.yaw, '°', 0), testid: TESTIDS.telemetryHeading },
    { label: 'Latitude', value: fmtCoord(pos?.position?.latitude), testid: 'telemetry-lat' },
    { label: 'Longitude', value: fmtCoord(pos?.position?.longitude), testid: 'telemetry-lon' },
    { label: 'GPS Sats', value: fmt(pos?.position?.gps_satellites, '', 0).trim(), testid: 'telemetry-sats' },
    {
      label: 'Wind',
      value: wind ? `${windLabel(wind.direction)} ${wind.speed.toFixed(1)} m/s` : '—',
      testid: TESTIDS.telemetryWind,
    },
    { label: 'Dist. from home', value: fmt(pos?.home_position?.distance, 'm', 0), testid: TESTIDS.telemetryHomeDistance },
    { label: 'Last update', value: formatAge(fresh.ageMs), testid: TESTIDS.telemetryLastUpdate },
  ];

  const extraFields = extractExtraFields(drone);

  return (
    <section className="panel">
      <h2 className="panel-title">
        <span>Telemetry{device ? ` · ${device.name}` : ''}</span>
        <div style={{ display: 'flex', gap: 5 }}>
          <span
            data-testid={TESTIDS.telemetryFreshness}
            data-freshness={fresh.status}
            className={`pill pill-fresh-${fresh.status}`}
          >
            {fresh.status}
          </span>
          <span data-testid={TESTIDS.statusFlight} className={`pill pill-${status}`}>
            {status}
          </span>
        </div>
      </h2>
      <dl className="telemetry">
        {rows.map((r) => (
          <div key={r.testid} className="telemetry-row">
            <dt>{r.label}</dt>
            <dd data-testid={r.testid}>{r.value}</dd>
          </div>
        ))}
      </dl>
      {extraFields.length > 0 && (
        <div className="extra-fields" data-testid={TESTIDS.telemetryExtraFields}>
          <div className="extra-title">Additional Telemetry Fields</div>
          <dl className="telemetry">
            {extraFields.map((f) => (
              <div key={f.key} className="telemetry-row">
                <dt>{f.key}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
