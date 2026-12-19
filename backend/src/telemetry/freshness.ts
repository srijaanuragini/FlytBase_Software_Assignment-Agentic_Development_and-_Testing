import { DEFAULT_FRESHNESS_THRESHOLDS, type FreshnessState, type FreshnessThresholds } from '@cockpit/protocol';

export function readFreshnessThresholds(env: NodeJS.ProcessEnv = process.env): FreshnessThresholds {
  const num = (key: string, fallback: number) => {
    const val = Number(env[key]);
    return Number.isFinite(val) && val > 0 ? val : fallback;
  };
  return {
    delayedMs: num('FRESHNESS_DELAYED_MS', DEFAULT_FRESHNESS_THRESHOLDS.delayedMs),
    staleMs: num('FRESHNESS_STALE_MS', DEFAULT_FRESHNESS_THRESHOLDS.staleMs),
    disconnectedMs: num('FRESHNESS_DISCONNECTED_MS', DEFAULT_FRESHNESS_THRESHOLDS.disconnectedMs),
  };
}

export function evaluateFreshness(
  lastUpdatedMs: number | undefined,
  nowMs: number,
  thresholds: FreshnessThresholds,
  connected = true,
): FreshnessState {
  if (!connected || !lastUpdatedMs || lastUpdatedMs <= 0) return 'disconnected';
  const age = Math.max(0, nowMs - lastUpdatedMs);
  if (age >= thresholds.disconnectedMs) return 'disconnected';
  if (age >= thresholds.staleMs) return 'stale';
  if (age >= thresholds.delayedMs) return 'delayed';
  return 'fresh';
}
