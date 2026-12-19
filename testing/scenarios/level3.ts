import type { Browser } from 'playwright';
import type { ScenarioResult } from '../assertions/result.js';
import { APP_URL, apiJson, createIncidentViaUi, openUserSession } from '../browser/session.js';

interface IncidentListResp {
  incidents: Array<{ id: string; name: string; status: string }>;
}

interface IncidentDetailResp {
  id: string;
  status: string;
  participants: Array<{ id: string; name: string; role: string; presence: string }>;
  messages: Array<{ id: string; channel: string; senderName: string; text: string }>;
  markers: Array<{ id: string; label: string; authorName: string }>;
  events: Array<{ id: string; seq: number; type: string; actorName: string; summary: string }>;
}

async function joinExistingViaUi(page: import('playwright').Page, incId: string, name: string, role = 'responder') {
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.getByTestId(`join-incident-${incId}`).waitFor({ state: 'visible', timeout: 15000 });
  await page.getByTestId('join-name-input').fill(name);
  await page.getByTestId('join-role-select').selectOption(role);
  await page.getByTestId(`join-incident-${incId}`).click();
  await page.getByTestId('active-incident-name').waitFor({ state: 'visible', timeout: 10000 });
}

export async function runLevel3(browser: Browser, runId: string, evidenceDir: string): Promise<ScenarioResult[]> {
  const results: ScenarioResult[] = [];

  // 10. Multi-user real-time synchronization (chat, DM, shared map marker)
  {
    const started = Date.now();
    const sA = await openUserSession(browser, evidenceDir);
    const sB = await openUserSession(browser, evidenceDir);
    const incName = `QA-Sync-${runId}`;
    const steps = [
      'Session A creates incident; Session B joins',
      'Session A sends a group message and measures delivery latency to Session B',
      'Session A places a shared map marker "Chemical Drum"',
      'Assert Session B receives the marker in real time without refresh',
    ];
    try {
      await createIncidentViaUi(sA.page, incName, 'Alpha Lead');
      const { data: list } = await apiJson<IncidentListResp>('/api/incidents');
      const inc = list.incidents.find((i) => i.name === incName);
      if (!inc) throw new Error('Incident missing');

      await joinExistingViaUi(sB.page, inc.id, 'Bravo Unit');
      const msgText = `Team rally ${runId}`;
      const sendTs = Date.now();
      await sA.page.getByTestId('chat-input').fill(msgText);
      await sA.page.getByTestId('chat-send-btn').click();
      await sB.page.getByText(msgText).waitFor({ state: 'visible', timeout: 6000 });
      const msgLatencyMs = Date.now() - sendTs;

      // Switch Session B to Markers tab to observe real-time marker broadcast
      await sB.page.getByRole('button', { name: /Markers/i }).click();
      await sA.page.getByRole('button', { name: /Markers/i }).click();
      await sA.page.getByTestId('quick-marker-btn').click();
      await sA.page.getByTestId('marker-label-input').fill('Chemical Drum');
      await sA.page.getByTestId('marker-submit-btn').click();

      let peerReceivedMarker = true;
      try {
        await sB.page.locator('[data-marker-label="Chemical Drum"]').waitFor({ state: 'visible', timeout: 4000 });
      } catch {
        peerReceivedMarker = false;
      }

      const shot = await sB.captureScreenshot('L3-MultiUser-Sync');
      results.push({
        id: 'L3-MultiUser-Sync',
        scenario: 'Real-time multi-user sync (chat + shared map markers)',
        level: 3,
        category: 'Real-Time & Multi-User',
        status: peerReceivedMarker ? 'PASS' : 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'Group messages and shared map markers placed by Session A synchronize live to Session B',
        actual: peerReceivedMarker
          ? `Chat synced in ${msgLatencyMs} ms; marker "Chemical Drum" appeared live on Session B`
          : `Chat synced (${msgLatencyMs} ms), but shared marker "Chemical Drum" did NOT synchronize to Session B`,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: [...sA.consoleErrors, ...sB.consoleErrors],
          networkErrors: [...sA.networkErrors, ...sB.networkErrors],
          metrics: { messageLatencyMs: msgLatencyMs, peerReceivedMarker: String(peerReceivedMarker) },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      const shot = await sB.captureScreenshot('L3-MultiUser-Sync-err');
      results.push({
        id: 'L3-MultiUser-Sync',
        scenario: 'Real-time multi-user sync (chat + shared map markers)',
        level: 3,
        category: 'Real-Time & Multi-User',
        status: 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'Multi-user sync succeeds',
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

  // 11. Network disconnection & recovery (catches duplicate messages/events on reconnect!)
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir);
    const incName = `QA-Reconnect-${runId}`;
    const steps = [
      'Create incident and send message "Before disconnect"',
      'Trigger socket-kick fault via Control API',
      'Wait for socket reconnection to settle',
      'Check chat and timeline for duplicate message/event entries',
    ];
    try {
      await createIncidentViaUi(s.page, incName, 'Net Tester');
      const uniqueText = `Before disconnect ${runId}`;
      await s.page.getByTestId('chat-input').fill(uniqueText);
      await s.page.getByTestId('chat-send-btn').click();
      await s.page.getByText(uniqueText).waitFor({ state: 'visible', timeout: 5000 });

      await apiJson('/api/control/fault', {
        method: 'POST',
        body: JSON.stringify({ kind: 'socket-kick' }),
      });

      // Wait for socket to reconnect and receive any post-reconnect replay
      await s.page.waitForFunction(
        () => document.querySelector('[data-testid="socket-status"]')?.textContent?.includes('connected'),
        null,
        { timeout: 10000 },
      );
      await s.page.waitForTimeout(1500);

      const occurrences = await s.page.getByText(uniqueText).count();
      const ok = occurrences === 1;
      const shot = await s.captureScreenshot('L3-Network-Recovery');
      results.push({
        id: 'L3-Network-Recovery',
        scenario: 'Socket disconnect & recovery without duplicate entries',
        level: 3,
        category: 'Network & Recovery',
        status: ok ? 'PASS' : 'FAIL',
        severity: 'HIGH',
        durationMs: Date.now() - started,
        expected: 'After socket kick and reconnect, existing chat messages appear exactly once',
        actual: ok
          ? `Recovered cleanly with zero duplicates ("${uniqueText}" count=1)`
          : `Duplicate message detected after reconnect! "${uniqueText}" appeared ${occurrences} times`,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          metrics: { messageOccurrences: occurrences },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      const shot = await s.captureScreenshot('L3-Network-Recovery-err');
      results.push({
        id: 'L3-Network-Recovery',
        scenario: 'Socket disconnect & recovery without duplicate entries',
        level: 3,
        category: 'Network & Recovery',
        status: 'FAIL',
        severity: 'HIGH',
        durationMs: Date.now() - started,
        expected: 'Socket recovers cleanly with no duplicates',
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

  // 12. Late Join, Refresh Persistence & Audit History Attribution
  {
    const started = Date.now();
    const sA = await openUserSession(browser, evidenceDir);
    const sB = await openUserSession(browser, evidenceDir);
    const incName = `QA-Audit-${runId}`;
    const steps = [
      'Session A ("Audit Cmdr") creates incident and places marker "Valve Shutoff"',
      'Session B ("Responder Lee") joins late, refreshes, and leaves',
      'Session A ends incident and inspects persisted audit history',
      'Verify marker_added exists with actor "Audit Cmdr" and participant_left attributes "Responder Lee"',
    ];
    try {
      await createIncidentViaUi(sA.page, incName, 'Audit Cmdr');
      const { data: list } = await apiJson<IncidentListResp>('/api/incidents');
      const inc = list.incidents.find((i) => i.name === incName);
      if (!inc) throw new Error('Incident missing');

      await sA.page.getByRole('button', { name: /Markers/i }).click();
      await sA.page.getByTestId('quick-marker-btn').click();
      await sA.page.getByTestId('marker-label-input').fill('Valve Shutoff');
      await sA.page.getByTestId('marker-submit-btn').click();
      await sA.page.getByText('Valve Shutoff').waitFor({ state: 'visible', timeout: 5000 });

      await joinExistingViaUi(sB.page, inc.id, 'Responder Lee');
      // Verify late join sees prior marker after refresh
      await sB.page.reload({ waitUntil: 'domcontentloaded' });
      await sB.page.getByTestId('active-incident-name').waitFor({ state: 'visible', timeout: 10000 });
      await sB.page.getByRole('button', { name: /Markers/i }).click();
      await sB.page.getByText('Valve Shutoff').waitFor({ state: 'visible', timeout: 5000 });

      await sB.page.getByTestId('leave-incident-btn').click();
      await sB.page.getByTestId('incident-lobby').waitFor({ state: 'visible', timeout: 5000 });

      await sA.page.getByTestId('end-incident-btn').click();
      await sA.page.waitForTimeout(400);
      await sA.page.getByRole('button', { name: /Timeline/i }).click();
      await sA.page.waitForTimeout(300);

      const { data: detail } = await apiJson<IncidentDetailResp>(`/api/incidents/${inc.id}`);
      const markerEvent = detail.events.find((e) => e.type === 'marker_added');
      const leaveEvent = detail.events.find((e) => e.type === 'participant_left');

      const issues: string[] = [];
      if (!markerEvent) issues.push('Missing marker_added audit event');
      else if (markerEvent.actorName !== 'Audit Cmdr') issues.push(`marker_added attributed to "${markerEvent.actorName}" instead of "Audit Cmdr"`);

      if (!leaveEvent) issues.push('Missing participant_left audit event');
      else if (leaveEvent.actorName !== 'Responder Lee') issues.push(`participant_left attributed to "${leaveEvent.actorName}" instead of "Responder Lee"`);

      const ok = issues.length === 0;
      const shot = await sA.captureScreenshot('L3-Late-Join-And-History');
      results.push({
        id: 'L3-Late-Join-And-History',
        scenario: 'Late join, refresh persistence & audit history attribution',
        level: 3,
        category: 'Audit & History',
        status: ok ? 'PASS' : 'FAIL',
        severity: 'HIGH',
        durationMs: Date.now() - started,
        expected: 'All marker and participant-leave events persist with accurate actor attribution',
        actual: ok ? 'Late join, refresh persistence, and audit history attribution all verified' : issues.join('; '),
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: [...sA.consoleErrors, ...sB.consoleErrors],
          networkErrors: [...sA.networkErrors, ...sB.networkErrors],
          apiSnapshot: { markerEvent, leaveEvent, totalEvents: detail.events.length },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      const shot = await sA.captureScreenshot('L3-Late-Join-And-History-err');
      results.push({
        id: 'L3-Late-Join-And-History',
        scenario: 'Late join, refresh persistence & audit history attribution',
        level: 3,
        category: 'Audit & History',
        status: 'FAIL',
        severity: 'HIGH',
        durationMs: Date.now() - started,
        expected: 'Audit history is complete and attributed accurately',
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

  // 13. Security & Role-Based Permissions (Observer read-only enforcement)
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir);
    const incName = `QA-RBAC-${runId}`;
    const steps = [
      'Create incident and join as Observer via API',
      'Attempt unauthorized POST /messages, POST /markers, and POST /end as Observer',
      'Verify all three return HTTP 403',
    ];
    try {
      const { data: created } = await apiJson<{ incident: IncidentDetailResp }>('/api/incidents', {
        method: 'POST',
        body: JSON.stringify({ name: incName, creatorName: 'RBAC Cmdr', sessionId: `rbac-c-${runId}`, creatorRole: 'commander' }),
      });
      const { data: joined } = await apiJson<{ participant: { id: string } }>(`/api/incidents/${created.incident.id}/join`, {
        method: 'POST',
        body: JSON.stringify({ name: 'Read Only Observer', role: 'observer', sessionId: `rbac-o-${runId}` }),
      });
      const obsId = joined.participant.id;

      const msgRes = await apiJson(`/api/incidents/${created.incident.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ participantId: obsId, channel: 'group', text: 'Should fail' }),
      });
      const mkrRes = await apiJson(`/api/incidents/${created.incident.id}/markers`, {
        method: 'POST',
        body: JSON.stringify({ participantId: obsId, kind: 'note', label: 'Forbidden', latitude: 18.52, longitude: 73.85 }),
      });
      const endRes = await apiJson(`/api/incidents/${created.incident.id}/end`, {
        method: 'POST',
        body: JSON.stringify({ participantId: obsId }),
      });

      const ok = msgRes.status === 403 && mkrRes.status === 403 && endRes.status === 403;
      results.push({
        id: 'L3-RBAC-Permissions',
        scenario: 'Role-based access control blocks unauthorized Observer actions',
        level: 3,
        category: 'Security & Permissions',
        status: ok ? 'PASS' : 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'Observer attempts to chat, place markers, or end incident are rejected with HTTP 403',
        actual: ok
          ? 'All unauthorized Observer mutations rejected with HTTP 403'
          : `RBAC leak! statuses: msg=${msgRes.status}, marker=${mkrRes.status}, end=${endRes.status}`,
        evidence: {
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          apiSnapshot: { msgStatus: msgRes.status, markerStatus: mkrRes.status, endStatus: endRes.status },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      results.push({
        id: 'L3-RBAC-Permissions',
        scenario: 'Role-based access control blocks unauthorized Observer actions',
        level: 3,
        category: 'Security & Permissions',
        status: 'FAIL',
        severity: 'CRITICAL',
        durationMs: Date.now() - started,
        expected: 'RBAC blocks unauthorized actions',
        actual: (e as Error).message,
        evidence: {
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

  // 14. Performance & Accessibility Baseline
  {
    const started = Date.now();
    const s = await openUserSession(browser, evidenceDir);
    const steps = ['Measure page load time and /api/health latency', 'Check ARIA landmarks and keyboard focusable controls'];
    try {
      const apiStart = Date.now();
      await apiJson('/api/health');
      const apiLatencyMs = Date.now() - apiStart;

      const navStart = Date.now();
      await s.page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await s.page.getByTestId('incident-lobby').waitFor({ state: 'visible', timeout: 15000 });
      const loadMs = Date.now() - navStart;

      const a11y = await s.page.evaluate(() => ({
        statusRegions: document.querySelectorAll('[role="status"]').length,
        dialogs: document.querySelectorAll('[role="dialog"]').length,
        labeledButtons: [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() || b.getAttribute('aria-label')).length,
        totalButtons: document.querySelectorAll('button').length,
      }));

      const shot = await s.captureScreenshot('L3-Perf-And-A11y');
      const perfOk = loadMs < 10000 && apiLatencyMs < 1500;
      const a11yOk = a11y.statusRegions >= 1 && a11y.labeledButtons === a11y.totalButtons;
      results.push({
        id: 'L3-Perf-And-A11y',
        scenario: 'Performance load budget & accessibility landmarks',
        level: 3,
        category: 'Performance & Accessibility',
        status: perfOk && a11yOk ? 'PASS' : 'WARNING',
        severity: 'MEDIUM',
        durationMs: Date.now() - started,
        expected: 'Page loads <10s, API <1.5s, live status landmarks present, all buttons labeled',
        actual: `load=${loadMs}ms, api=${apiLatencyMs}ms, statusRegions=${a11y.statusRegions}, labeledBtns=${a11y.labeledButtons}/${a11y.totalButtons}`,
        evidence: {
          screenshot: shot,
          timestamp: new Date().toISOString(),
          consoleErrors: s.consoleErrors,
          networkErrors: s.networkErrors,
          metrics: { loadMs, apiLatencyMs, ...a11y },
          reproduction_steps: steps,
        },
      });
    } catch (e) {
      results.push({
        id: 'L3-Perf-And-A11y',
        scenario: 'Performance load budget & accessibility landmarks',
        level: 3,
        category: 'Performance & Accessibility',
        status: 'WARNING',
        severity: 'LOW',
        durationMs: Date.now() - started,
        expected: 'Perf & A11y baseline succeeds',
        actual: (e as Error).message,
        evidence: {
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
