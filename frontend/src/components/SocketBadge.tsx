import { useEffect, useState } from 'react';
import { socketClient, type SocketStatus } from '../socket/socket-client';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';

export function SocketBadge() {
  const [status, setStatus] = useState<SocketStatus>(socketClient.status);
  const setSocketConnected = useTelemetryStore((s) => s.setSocketConnected);

  useEffect(() => {
    setSocketConnected(socketClient.status === 'connected');
    return socketClient.onStatus((next) => {
      setStatus(next);
      setSocketConnected(next === 'connected');
    });
  }, [setSocketConnected]);

  return (
    <span data-testid={TESTIDS.socketStatus} className={`badge badge-${status}`} role="status" aria-live="polite">
      socket {status}
    </span>
  );
}
