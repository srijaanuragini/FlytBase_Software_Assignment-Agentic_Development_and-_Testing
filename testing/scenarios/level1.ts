import type { Browser } from 'playwright';
import type { ScenarioResult } from '../assertions/result.js';
import { APP_URL, apiJson, createIncidentViaUi, openUserSession } from '../browser/session.js';

interface IncidentListResp {
  incidents: Array<{ id: string; name: string; status: string }>;
}
interface IncidentDetailResp {
  id: string;
  name: string;
  status: string;
  participants: Array<{ id: string; name: string; role: string; presence: string }>;
}

export async function runLevel1(browser: Browser, runId: string, evidenceDir: string): Promise<ScenarioResult[]> {
  const results: ScenarioResult[] = [];

  // 1. Visual & Responsive UI Rendering
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir, { width: 1440, height: 900 });
    const steps: string[] = ['Open application at 1440x900', 'Verify lobby renders cleanly', 'Resize to 768x1024 responsive layout'];
    try {
      await s.page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await s.page.getByTestId('incident-lobby').waitFor({ state: 'visible', timeout: 15000 });
      await s.page.getByTestId('socket-status').waitFor({ state: 'visible', timeout: 10000 });
      const desktopBox = await s.page.getByTestId('incident-lobby').boundingBox();
      await s.page.setViewportSize({ width: 768, height: 1024 });
      await s.page.waitForTimeout(250);
      const mobileOverflow = await s.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 16);
      const fatalErrors = s.consoleErrors.filter((e) => !e.includes('favicon'));
      const shot = await s.captureScreenshot('L1-UI-Render');

      const ok = Boolean(desktopBox) && !mobileOverflow && fatalErrors.length === 0;
      results.push({
        id: 'L1-UI-Render',
        scenario: 'Visual & responsive UI rendering',
        level: 1,
        category: 'Visual & Responsive UI',
        status: ok ? 'PASS' : fatalErrors.length > 0 ? 'FAIL' : 'WARNING',
        severity: fatalErrors.length > 0 ? 'HIGH' : 'MEDIUM',
        durationMs: Date.now() - started,
        expected: 'Incident lobby renders at desktop and narrow viewports without overflow or console errors',
        actual: ok
          ? 'Rendered cleanly at 1440x900 and 768x1024 with zero console errors'
          : `Overflow=${mobileOverflow}, consoleErrors=${fatalErrors.length}`,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: fatalErrors,
          networkErrors: s.networkErrors,
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      const shot = await s.captureScreenshot('L1-UI-Render-err');
      results.push({
        id: 'L1-UI-Render',
        scenario: 'Visual & responsive UI rendering',
        level: 1,
        category: 'Visual & Responsive UI',
        status: 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'Application renders cleanly',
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

  // 2. Rapid double-click Join protection
  {
    const started = Date.now();
    const sA = await openUserSession(browser, evidenceDir);
    const sB = await openUserSession(browser, evidenceDir);
    const incName = `QA-Join-${runId}`;
    const steps = [
      `Create incident "${incName}" from Session A`,
      'Open Session B in the lobby',
      'Rapidly double-click Join button',
      'Check People tab for duplicate participant entries',
    ];
    try {
      await createIncidentViaUi(sA.page, incName, 'Commander A');
      const { data: list } = await apiJson<IncidentListResp>('/api/incidents');
      const inc = list.incidents.find((i) => i.name === incName);
      if (!inc) throw new Error('Created incident not found via API');

      await sB.page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await sB.page.getByTestId(`join-incident-${inc.id}`).waitFor({ state: 'visible', timeout: 15000 });
      await sB.page.getByTestId('join-name-input').fill('Rapid Responder');
      const joinBtn = sB.page.getByTestId(`join-incident-${inc.id}`);

      // Fire rapid double-click via real mouse interaction (fallback to two immediate DOM clicks if detached/disabled mid-way)
      await joinBtn.click({ clickCount: 2, delay: 20 }).catch(async () => {
        /* second click blocked by disabled button is expected healthy behavior */
      });
      // Give any queued second request time to complete
      await sB.page.waitForTimeout(700);

      const { data: detail } = await apiJson<IncidentDetailResp>(`/api/incidents/${inc.id}`);
      const matches = detail.participants.filter((p) => p.name === 'Rapid Responder');
      const dupCount = matches.length;

      // Navigate Session A to People tab for visual evidence
      await sA.page.getByRole('button', { name: /People/i }).click();
      await sA.page.waitForTimeout(250);
      const uiRows = await sA.page.locator('[data-participant-name="Rapid Responder"]').count();
      const ok = dupCount === 1 && uiRows === 1;
      const shot = await sA.captureScreenshot('L1-DoubleClick-Join');

      results.push({
        id: 'L1-DoubleClick-Join',
        scenario: 'Duplicate participation guard on rapid double-click Join',
        level: 1,
        category: 'Functional UI',
        status: ok ? 'PASS' : 'FAIL',
        severity: 'HIGH',
        durationMs: Date.now() - started,
        expected: 'Rapidly double-clicking Join adds the responder exactly once',
        actual: ok
          ? 'Participant "Rapid Responder" appears exactly once (API=1, UI=1)'
          : `Duplicate participation detected: API=${dupCount}, UI=${uiRows} entries for "Rapid Responder"`,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: [...sA.consoleErrors, ...sB.consoleErrors],
          networkErrors: [...sA.networkErrors, ...sB.networkErrors],
          apiSnapshot: { participants: detail.participants },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      const shot = await sB.captureScreenshot('L1-DoubleClick-Join-err');
      results.push({
        id: 'L1-DoubleClick-Join',
        scenario: 'Duplicate participation guard on rapid double-click Join',
        level: 1,
        category: 'Functional UI',
        status: 'FAIL',
        severity: 'HIGH',
        durationMs: Date.now() - started,
        expected: 'Join works without duplicates',
        actual: (e as Error).message,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: [...sA.consoleErrors, ...sB.consoleErrors],
          networkErrors: [...sA.networkErrors, ...sB.networkErrors],
          reproduction_steps: steps,
        },
      });
    } finally {
      await sA.close();
      await sB.close();
    }
  }

  // 3. Complete E2E User Journey
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir);
    const incName = `QA-E2E-${runId}`;
    const steps = [
      'Create incident',
      'Inspect Drone 1 telemetry',
      'Send group chat message',
      'Add shared map marker',
      'Leave incident and confirm return to lobby',
    ];
    try {
      await createIncidentViaUi(s.page, incName, 'E2E Commander');
      await s.page.getByTestId('device-row-drone-1').waitFor({ state: 'visible', timeout: 10000 });
      await s.page.getByTestId('device-row-drone-1').click();
      await s.page.getByTestId('telemetry-drone-id').waitFor({ state: 'visible', timeout: 5000 });

      await s.page.getByTestId('chat-input').fill('E2E status check OK');
      await s.page.getByTestId('chat-send-btn').click();
      await s.page.getByText('E2E status check OK').waitFor({ state: 'visible', timeout: 5000 });

      await s.page.getByRole('button', { name: /Markers/i }).click();
      await s.page.getByTestId('quick-marker-btn').click();
      await s.page.getByTestId('marker-label-input').fill('Staging Point Alpha');
      await s.page.getByTestId('marker-submit-btn').click();
      await s.page.getByText('Staging Point Alpha').waitFor({ state: 'visible', timeout: 5000 });

      await s.page.getByTestId('leave-incident-btn').click();
      await s.page.getByTestId('incident-lobby').waitFor({ state: 'visible', timeout: 5000 });

      const shot = await s.captureScreenshot('L1-E2E-Workflow');
      results.push({
        id: 'L1-E2E-Workflow',
        scenario: 'Complete user journey (create → drone → chat → marker → leave)',
        level: 1,
        category: 'End-to-End Workflow',
        status: 'PASS',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'All workflow steps complete seamlessly and return cleanly to lobby on leave',
        actual: 'Completed all 5 journey steps with expected UI feedback',
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      const shot = await s.captureScreenshot('L1-E2E-Workflow-err');
      results.push({
        id: 'L1-E2E-Workflow',
        scenario: 'Complete user journey (create → drone → chat → marker → leave)',
        level: 1,
        category: 'End-to-End Workflow',
        status: 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'All workflow steps complete seamlessly',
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

  // 4. End Incident status truthfulness (no false success!)
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir);
    const incName = `QA-End-${runId}`;
    const steps = [
      `Create incident "${incName}" as Commander`,
      'Click End Incident',
      'Verify confirmation toast, UI status badge, and API status all report "ended"',
    ];
    try {
      await createIncidentViaUi(s.page, incName, 'Commander End');
      const { data: list } = await apiJson<IncidentListResp>('/api/incidents');
      const inc = list.incidents.find((i) => i.name === incName);
      if (!inc) throw new Error('Incident missing from API');

      await s.page.getByTestId('end-incident-btn').click();
      await s.page.getByTestId('notice-toast').waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
      const toastText = (await s.page.getByTestId('notice-toast').textContent().catch(() => '')) ?? '';
      await s.page.waitForTimeout(350);

      const uiStatus = (await s.page.getByTestId('active-incident-status').getAttribute('data-status')) ?? '';
      const { data: detail } = await apiJson<IncidentDetailResp>(`/api/incidents/${inc.id}`);
      const ok = uiStatus === 'ended' && detail.status === 'ended';
      const shot = await s.captureScreenshot('L1-End-Incident-Truth');

      results.push({
        id: 'L1-End-Incident-Truth',
        scenario: 'Incident status truthfulness after ending incident',
        level: 1,
        category: 'Functional UI',
        status: ok ? 'PASS' : 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'After ending an incident, both UI status badge and backend API status become "ended"',
        actual: ok
          ? 'Both UI status and backend API accurately show "ended"'
          : `False success detected! Toast="${toastText.trim()}", UI status="${uiStatus}", API status="${detail.status}"`,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          apiSnapshot: { id: detail.id, status: detail.status, toastText },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      const shot = await s.captureScreenshot('L1-End-Incident-Truth-err');
      results.push({
        id: 'L1-End-Incident-Truth',
        scenario: 'Incident status truthfulness after ending incident',
        level: 1,
        category: 'Functional UI',
        status: 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'Incident ends cleanly with truthful status',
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
