import { useEffect, useRef, useState } from 'react';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';
import { playWhep, type WhepState } from './whep';

function extractStreamDroneId(url: string | null | undefined): string {
  if (!url) return '';
  const match = url.match(/\/([^/]+)\/whep(?:\?|$)/);
  return match ? match[1] : '';
}

export function VideoTile() {
  const selected = useTelemetryStore((s) => s.selectedDeviceId);
  const devices = useTelemetryStore((s) => s.devices);
  const device = devices.find((d) => d.id === selected);
  const droneId = device?.type === 'drone' ? device.id : device?.droneId;
  const video = useTelemetryStore((s) => (droneId ? s.data[droneId]?.video : undefined));
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<WhepState>('connecting');

  const enabled = video?.enabled === true && !!video.url;
  const streamUrl = enabled ? video.url : null;
  const streamDroneId = extractStreamDroneId(streamUrl);

  useEffect(() => {
    const el = videoRef.current;
    if (!enabled || !el || !streamUrl) return;
    setState('connecting');
    return playWhep(streamUrl, el, setState);
  }, [enabled, streamUrl]);

  const label = !enabled ? 'off' : state === 'playing' ? 'live' : state;

  return (
    <div
      className="video-tile"
      data-bound-drone={droneId ?? ''}
      data-stream-drone={streamDroneId}
      data-stream-url={streamUrl ?? ''}
    >
      <div className="video-header">
        <span>
          FPV {device?.name ? `· ${device.name}` : ''}
          <span className="video-meta-id" data-testid={TESTIDS.videoBoundDrone}>
            {droneId ? ` (${droneId})` : ''}
          </span>
        </span>
        <span
          className={`muted video-state video-state-${label}`}
          data-testid={TESTIDS.videoState}
          data-video-state={label}
        >
          {label}
        </span>
      </div>
      {enabled ? (
        <video
          data-testid={TESTIDS.videoPlayer}
          data-state={state}
          data-stream-url={streamUrl ?? ''}
          data-stream-drone={streamDroneId}
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="video-player"
        />
      ) : (
        <div className="video-placeholder" data-testid={TESTIDS.videoPlayer} data-state="off">
          Video off
        </div>
      )}
      <div className="video-footer" data-testid={TESTIDS.videoStreamUrl}>
        {streamUrl ? `Stream: ${streamUrl}` : 'No active stream'}
      </div>
    </div>
  );
}
