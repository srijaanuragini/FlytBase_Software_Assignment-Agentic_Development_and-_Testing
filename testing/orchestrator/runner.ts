import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RunReport, ScenarioResult } from '../assertions/result.js';
import { launchBrowser, resetSimulatorState } from '../browser/session.js';
import { runLevel1 } from '../scenarios/level1.js';
import { runLevel2 } from '../scenarios/level2.js';
import { runLevel3 } from '../scenarios/level3.js';

const EVIDENCE_ROOT = join(process.cwd(), 'evidence');
const REPORTS_ROOT = join(process.cwd(), 'reports');
const HISTORY_FILE = join(REPORTS_ROOT, 'history.json');

export class TestOrchestrator {
  private running = false;
  private currentPhase = 'idle';
  private history: RunReport[] = [];

  constructor() {
    mkdirSync(EVIDENCE_ROOT, { recursive: true });
    mkdirSync(REPORTS_ROOT, { recursive: true });
    this.history = this.loadHistory();
  }

  private loadHistory(): RunReport[] {
    try {
      const raw = readFileSync(HISTORY_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveHistory(): void {
    const trimmed = this.history.slice(0, 30);
    this.history = trimmed;
    writeFileSync(HISTORY_FILE, JSON.stringify(trimmed, null, 2), 'utf-8');
  }

  getStatus() {
    return {
      running: this.running,
      currentPhase: this.currentPhase,
      latestReport: this.history[0] ?? null,
      historyCount: this.history.length,
    };
  }

  getHistory(): RunReport[] {
    return this.history;
  }

  getReport(runId: string): RunReport | undefined {
    return this.history.find((r) => r.runId === runId);
  }

  async runSuite(levels: number[] = [1, 2, 3]): Promise<RunReport> {
    if (this.running) {
      throw new Error('A test run is already in progress');
    }
    const validLevels = [...new Set(levels.filter((l) => l === 1 || l === 2 || l === 3))].sort();
    if (validLevels.length === 0) throw new Error('Select at least one level (1, 2, or 3)');

    this.running = true;
    const startedAt = new Date();
    const runId = `run-${startedAt.toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
    const evidenceDir = join(EVIDENCE_ROOT, runId);
    mkdirSync(evidenceDir, { recursive: true });

    const allResults: ScenarioResult[] = [];
    let browser;

    try {
      this.currentPhase = 'Preparing simulator state…';
      await resetSimulatorState();

      this.currentPhase = 'Launching Chromium…';
      browser = await launchBrowser();

      if (validLevels.includes(1)) {
        this.currentPhase = 'Running Level 1 (UI & Functional Workflows)…';
        allResults.push(...(await runLevel1(browser, runId, evidenceDir)));
      }
      if (validLevels.includes(2)) {
        this.currentPhase = 'Running Level 2 (API, Map, Telemetry & Video)…';
        allResults.push(...(await runLevel2(browser, runId, evidenceDir)));
      }
      if (validLevels.includes(3)) {
        this.currentPhase = 'Running Level 3 (Multi-User, Recovery, Audit, RBAC, Perf)…';
        allResults.push(...(await runLevel3(browser, runId, evidenceDir)));
      }
    } finally {
      await browser?.close().catch(() => undefined);
      await resetSimulatorState().catch(() => undefined);
      this.running = false;
      this.currentPhase = 'idle';
    }

    const finishedAt = new Date();
    const passed = allResults.filter((r) => r.status === 'PASS').length;
    const failed = allResults.filter((r) => r.status === 'FAIL').length;
    const warnings = allResults.filter((r) => r.status === 'WARNING').length;
    const inconclusive = allResults.filter((r) => r.status === 'INCONCLUSIVE').length;
    const criticalFailures = allResults.filter((r) => r.status === 'FAIL' && r.severity === 'CRITICAL').length;

    const health: RunReport['health'] = failed > 0 ? 'UNHEALTHY' : warnings > 0 || inconclusive > 0 ? 'DEGRADED' : 'HEALTHY';

    const report: RunReport = {
      runId,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      selectedLevels: validLevels,
      health,
      summary: {
        total: allResults.length,
        passed,
        failed,
        warnings,
        inconclusive,
        criticalFailures,
      },
      results: allResults,
    };

    writeFileSync(join(evidenceDir, 'report.json'), JSON.stringify(report, null, 2), 'utf-8');
    this.history.unshift(report);
    this.saveHistory();
    return report;
  }
}
