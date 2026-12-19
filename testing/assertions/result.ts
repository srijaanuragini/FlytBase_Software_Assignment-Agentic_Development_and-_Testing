export type TestStatus = 'PASS' | 'FAIL' | 'WARNING' | 'INCONCLUSIVE';
export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface EvidenceBundle {
  screenshot?: string;
  timestamp: string;
  consoleErrors: string[];
  networkErrors: string[];
  apiSnapshot?: unknown;
  telemetry?: unknown;
  metrics?: Record<string, number | string>;
  reproduction_steps: string[];
}

export interface ScenarioResult {
  id: string;
  scenario: string;
  level: 1 | 2 | 3;
  category: string;
  status: TestStatus;
  severity: Severity;
  durationMs: number;
  expected: string;
  actual: string;
  evidence: EvidenceBundle;
}

export interface RunReport {
  runId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  selectedLevels: number[];
  health: 'HEALTHY' | 'UNHEALTHY' | 'DEGRADED';
  summary: {
    total: number;
    passed: number;
    failed: number;
    warnings: number;
    inconclusive: number;
    criticalFailures: number;
  };
  results: ScenarioResult[];
}
