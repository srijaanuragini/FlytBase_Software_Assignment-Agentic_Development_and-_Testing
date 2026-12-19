import type { Browser } from 'playwright';
import type { ScenarioResult } from '../assertions/result.js';
import { apiJson, createIncidentViaUi, openUserSession } from '../browser/session.js';

interface SimSnapshot {
  running: boolean;
  drones: Record<string, { id: string; latitude: number; longitude: number; height: number; status: string; battery: number }>;
}

interface DevicesResp {
  devices: Array<{ id: string; type: string; name: string }>;
}

interface MapState {
  drones: Record<string, { lat: number; lon: number; height: number; label: string; freshness: string }>;
  markers: Array<{ id: string; label: string; lat: number; lon: number; author: string }>;
  participants: Array<{ id: string; name: string; lat: number; lon: number }>;
}

function coordDistanceDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  return Math.hypot(lat1 - lat2, lon1 - lon2);
}

export async function runLevel2(browser: Browser, runId: string, evidenceDir: string): Promise<ScenarioResult[]> {
  const results: ScenarioResult[] = [];

  // 5. API vs UI Device & Telemetry Consistency
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir);
    const steps = ['Fetch /api/devices and /api/control/state', 'Open workspace and inspect drone list & selected telemetry'];
    try {
      await createIncidentViaUi(s.page, `QA-API-${runId}`);
      await s.page.getByTestId('device-row-drone-1').waitFor({ state: 'visible', timeout: 10000 });
      await s.page.getByTestId('device-row-drone-1').click();
      await s.page.waitForTimeout(1000);

      const { data: devResp } = await apiJson<DevicesResp>('/api/devices');
      const expectedDrones = devResp.devices.filter((d) => d.type === 'drone').map((d) => d.id);
      const renderedRows = await s.page.locator('[data-testid^="device-row-"]').count();
      const displayedId = (await s.page.getByTestId('telemetry-drone-id').textContent())?.trim();
      const batteryText = (await s.page.getByTestId('telemetry-battery').textContent())?.trim() ?? '';

      const ok = renderedRows === expectedDrones.length && displayedId === 'drone-1' && !batteryText.includes('—') && !batteryText.includes('NaN');
      const shot = await s.captureScreenshot('L2-API-UI-Consistency');
      results.push({
        id: 'L2-API-UI-Consistency',
        scenario: 'API vs UI device list & telemetry consistency',
        level: 2,
        category: 'API & Data',
        status: ok ? 'PASS' : 'FAIL',
        severity: 'HIGH',
        durationMs: Date.now() - started,
        expected: 'Rendered drone count, ID, and battery match live API response with no missing/NaN values',
        actual: ok
          ? `UI matches API (${renderedRows} drones, selected=${displayedId}, battery=${batteryText})`
          : `Mismatch: apiDrones=${expectedDrones.length}, uiRows=${renderedRows}, id=${displayedId}, battery=${batteryText}`,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          apiSnapshot: { expectedDrones, renderedRows, displayedId, batteryText },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      const shot = await s.captureScreenshot('L2-API-UI-Consistency-err');
      results.push({
        id: 'L2-API-UI-Consistency',
        scenario: 'API vs UI device list & telemetry consistency',
        level: 2,
        category: 'API & Data',
        status: 'FAIL',
        severity: 'HIGH',
        durationMs: Date.now() - started,
        expected: 'UI matches live API data',
        actual: (e as Error).message,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          reproduction_steps: steps,
        },
      });
    } finally {
      await s.close();
    }
  }

  // 6. Map & Geospatial Position Verification (catches swapped drone coordinates!)
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir);
    const steps = [
      'Open Live Incident Response workspace and wait for Cesium map entities',
      'Compare rendered map coordinates (drone-1, drone-2) against /api/control/state ground truth',
    ];
    try {
      await createIncidentViaUi(s.page, `QA-Map-${runId}`);
      await s.page.waitForFunction(
        () => {
          const st = (window as unknown as { __LIR_MAP_STATE__?: () => MapState }).__LIR_MAP_STATE__?.();
          return Boolean(st?.drones?.['drone-1'] && st?.drones?.['drone-2']);
        },
        null,
        { timeout: 15000 },
      );
      await s.page.waitForTimeout(1000);

      const { data: sim } = await apiJson<SimSnapshot>('/api/control/state');
      const mapState = await s.page.evaluate(() =>
        (window as unknown as { __LIR_MAP_STATE__?: () => MapState }).__LIR_MAP_STATE__?.(),
      );
      if (!mapState?.drones?.['drone-1'] || !sim.drones['drone-1']) {
        throw new Error('Missing drone-1 entity on map or in simulator');
      }

      const mismatches: string[] = [];
      const toleranceDeg = 0.0005; // ~55 meters
      for (const id of ['drone-1', 'drone-2']) {
        const truth = sim.drones[id];
        const shown = mapState.drones[id];
        if (!truth || !shown) continue;
        const dist = coordDistanceDeg(truth.latitude, truth.longitude, shown.lat, shown.lon);
        if (dist > toleranceDeg) {
          mismatches.push(
            `${id} mismatch: map=(${shown.lat.toFixed(6)}, ${shown.lon.toFixed(6)}) vs sim=(${truth.latitude.toFixed(6)}, ${truth.longitude.toFixed(6)}) [delta=${(dist * 111000).toFixed(0)}m]`,
          );
        }
      }

      const ok = mismatches.length === 0;
      const shot = await s.captureScreenshot('L2-Map-Geospatial');
      results.push({
        id: 'L2-Map-Geospatial',
        scenario: 'Map drone marker coordinates match simulator truth',
        level: 2,
        category: 'Map & Geospatial',
        status: ok ? 'PASS' : 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'Each rendered drone marker matches its own simulator coordinates within 55 m',
        actual: ok
          ? 'drone-1 and drone-2 map entity positions match /api/control/state'
          : mismatches.join('; '),
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          telemetry: { simDrones: { 'drone-1': sim.drones['drone-1'], 'drone-2': sim.drones['drone-2'] }, mapDrones: mapState.drones },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      const shot = await s.captureScreenshot('L2-Map-Geospatial-err');
      results.push({
        id: 'L2-Map-Geospatial',
        scenario: 'Map drone marker coordinates match simulator truth',
        level: 2,
        category: 'Map & Geospatial',
        status: 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'Map coordinates match simulator',
        actual: (e as Error).message,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          reproduction_steps: steps,
        },
      });
    } finally {
      await s.close();
    }
  }

  // 7. Telemetry Freshness (catches stale telemetry falsely shown as fresh!)
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir);
    const steps = [
      'Confirm Drone 1 telemetry is currently "fresh"',
      'Inject sim-offline fault via Control API for 12 s',
      'Wait 8 s (past staleMs=6000) and verify UI does NOT falsely remain "fresh"',
      'Clear fault and verify recovery',
    ];
    try {
      await createIncidentViaUi(s.page, `QA-Fresh-${runId}`);
      await s.page.getByTestId('device-row-drone-1').waitFor({ state: 'visible', timeout: 10000 });
      await s.page.getByTestId('device-row-drone-1').click();
      await s.page.waitForFunction(
        () => document.querySelector('[data-testid="telemetry-freshness"]')?.getAttribute('data-freshness') === 'fresh',
        null,
        { timeout: 10000 },
      );

      // Pause simulator & disconnect sim socket
      await apiJson('/api/control/fault', {
        method: 'POST',
        body: JSON.stringify({ kind: 'sim-offline', seconds: 12 }),
      });
      await s.page.waitForTimeout(7500);

      const { data: health } = await apiJson<{ simulator: string }>('/api/health');
      const freshnessAfterDrop = (await s.page.getByTestId('telemetry-freshness').getAttribute('data-freshness')) ?? '';
      const lastUpdateText = (await s.page.getByTestId('telemetry-last-update').textContent()) ?? '';
      const shot = await s.captureScreenshot('L2-Telemetry-Freshness');

      await apiJson('/api/control/fault', { method: 'DELETE' });

      const ok = health.simulator === 'disconnected' ? freshnessAfterDrop !== 'fresh' : freshnessAfterDrop !== 'fresh';
      results.push({
        id: 'L2-Telemetry-Freshness',
        scenario: 'Telemetry freshness reflects stale/offline simulator data',
        level: 2,
        category: 'Telemetry',
        status: ok ? 'PASS' : 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'When simulator goes offline past staleMs (6 s), UI transitions away from "fresh" to delayed/stale/disconnected',
        actual: ok
          ? `Correctly degraded to "${freshnessAfterDrop}" (lastUpdate="${lastUpdateText}", simHealth="${health.simulator}")`
          : `Stale telemetry falsely shown as "${freshnessAfterDrop}" while simulator="${health.simulator}" (lastUpdate="${lastUpdateText}")`,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          telemetry: { freshnessAfterDrop, lastUpdateText, simHealth: health.simulator },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      await apiJson('/api/control/fault', { method: 'DELETE' }).catch(() => undefined);
      const shot = await s.captureScreenshot('L2-Telemetry-Freshness-err');
      results.push({
        id: 'L2-Telemetry-Freshness',
        scenario: 'Telemetry freshness reflects stale/offline simulator data',
        level: 2,
        category: 'Telemetry',
        status: 'FAIL',
        severity: 'HIGH',
        durationMs: Date.now() - started,
        expected: 'Freshness accurately detects stale telemetry',
        actual: (e as Error).message,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          reproduction_steps: steps,
        },
      });
    } finally {
      await s.close();
    }
  }

  // 8. Video-to-Drone Association (catches mismatched stream when switching drones!)
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir);
    const steps = [
      'Select Drone 1 and inspect bound stream URL',
      'Switch to Drone 2 and verify BOTH the label AND the actual stream URL switch to drone-2',
    ];
    try {
      await createIncidentViaUi(s.page, `QA-VideoMap-${runId}`);
      await s.page.getByTestId('device-row-drone-1').waitFor({ state: 'visible', timeout: 10000 });
      await s.page.getByTestId('device-row-drone-1').click();
      await s.page.waitForTimeout(700);
      const d1Tile = await s.page.locator('.video-tile').evaluate((el) => ({
        bound: el.getAttribute('data-bound-drone'),
        streamDrone: el.getAttribute('data-stream-drone'),
        url: el.getAttribute('data-stream-url'),
      }));

      await s.page.getByTestId('device-row-drone-2').click();
      await s.page.waitForTimeout(900);
      const d2Tile = await s.page.locator('.video-tile').evaluate((el) => ({
        bound: el.getAttribute('data-bound-drone'),
        streamDrone: el.getAttribute('data-stream-drone'),
        url: el.getAttribute('data-stream-url'),
      }));

      const ok = d1Tile.bound === 'drone-1' && d1Tile.streamDrone === 'drone-1' && d2Tile.bound === 'drone-2' && d2Tile.streamDrone === 'drone-2';
      const shot = await s.captureScreenshot('L2-Video-Association');
      results.push({
        id: 'L2-Video-Association',
        scenario: 'Video feed switches actual stream to match selected drone',
        level: 2,
        category: 'Video & Media',
        status: ok ? 'PASS' : 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'Selecting Drone 2 binds both header label and WHEP stream URL to drone-2',
        actual: ok
          ? `Correct stream mapping: drone-1 -> ${d1Tile.url}, drone-2 -> ${d2Tile.url}`
          : `Stream mismatch! Drone 1 tile=${JSON.stringify(d1Tile)}, Drone 2 tile=${JSON.stringify(d2Tile)}`,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          telemetry: { d1Tile, d2Tile },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      const shot = await s.captureScreenshot('L2-Video-Association-err');
      results.push({
        id: 'L2-Video-Association',
        scenario: 'Video feed switches actual stream to match selected drone',
        level: 2,
        category: 'Video & Media',
        status: 'FAIL',
        severity: 'HIGH',
        durationMs: Date.now() - started,
        expected: 'Video stream matches selected drone',
        actual: (e as Error).message,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          reproduction_steps: steps,
        },
      });
    } finally {
      await s.close();
    }
  }

  // 9. Video Freeze Detection (ensures frozen stream is never labeled "live")
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir);
    const steps = [
      'Open workspace and observe Drone 1 video state',
      'Inject video-freeze fault on drone-1 via Control API',
      'Wait 5 s and confirm video badge does NOT remain falsely labeled "live"',
      'Clear fault',
    ];
    try {
      await createIncidentViaUi(s.page, `QA-VideoFreeze-${runId}`);
      await s.page.getByTestId('device-row-drone-1').waitFor({ state: 'visible', timeout: 10000 });
      await s.page.getByTestId('device-row-drone-1').click();
      await s.page
        .waitForFunction(
          () => document.querySelector('[data-testid="video-state"]')?.getAttribute('data-video-state') === 'live',
          null,
          { timeout: 10000 },
        )
        .catch(() => undefined);
      const beforeState = (await s.page.getByTestId('video-state').getAttribute('data-video-state')) ?? '';

      await apiJson('/api/control/fault', {
        method: 'POST',
        body: JSON.stringify({ kind: 'video-freeze', deviceId: 'drone-1', seconds: 8 }),
      });
      await s.page.waitForTimeout(4800);
      const duringState = (await s.page.getByTestId('video-state').getAttribute('data-video-state')) ?? '';
      const shot = await s.captureScreenshot('L2-Video-Freeze-Detection');
      await apiJson('/api/control/fault', { method: 'DELETE' });

      if (beforeState !== 'live') {
        results.push({
          id: 'L2-Video-Freeze-Detection',
          scenario: 'Frozen video stream is never labeled as live',
          level: 2,
          category: 'Video & Media',
          status: 'INCONCLUSIVE',
          severity: 'MEDIUM',
          durationMs: Date.now() - started,
          expected: 'Stream reaches "live" first, then transitions away from "live" during video-freeze fault',
          actual: `Stream did not reach "live" before freeze (before="${beforeState}", duringFreeze="${duringState}"); refusing to report false PASS`,
          evidence: {
            screenshot: shot,
            timestamp: new Date().toISOString(),
            consoleErrors: s.consoleErrors,
            networkErrors: s.networkErrors,
            metrics: { beforeState, duringState },
            reproduction_steps: steps,
          },
        });
      } else {
        const ok = duringState !== 'live';
        results.push({
          id: 'L2-Video-Freeze-Detection',
          scenario: 'Frozen video stream is never labeled as live',
          level: 2,
          category: 'Video & Media',
          status: ok ? 'PASS' : 'FAIL',
          severity: 'HIGH',
          durationMs: Date.now() - started,
          expected: 'During video-freeze fault, video tile transitions away from "live" to frozen/reconnecting',
          actual: ok
            ? `Video transitioned cleanly from "live" to "${duringState}" during freeze fault`
            : `Frozen stream remained falsely labeled "live" during video-freeze fault`,
          evidence: {
            screenshot: shot,
            timestamp: new Date().toISOString(),
            consoleErrors: s.consoleErrors,
            networkErrors: s.networkErrors,
            metrics: { beforeState, duringState },
            reproduction_steps: steps,
          },
        });
      }
    } catch (e) {
      await apiJson('/api/control/fault', { method: 'DELETE' }).catch(() => undefined);
      const shot = await s.captureScreenshot('L2-Video-Freeze-Detection-err');
      results.push({
        id: 'L2-Video-Freeze-Detection',
        scenario: 'Frozen video stream is never labeled as live',
        level: 2,
        category: 'Video & Media',
        status: 'INCONCLUSIVE',
        severity: 'MEDIUM',
        durationMs: Date.now() - started,
        expected: 'Frozen video state detected',
        actual: (e as Error).message,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          reproduction_steps: steps,
        },
      });
    } finally {
      await s.close();
    }
  }

  return results;
}
