import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';

export const APP_URL = process.env.APP_URL ?? 'http://localhost:4010';
export const API_URL = process.env.API_URL ?? 'http://localhost:4000';

export interface InstrumentedPage {
  context: BrowserContext;
  page: Page;
  consoleErrors: string[];
  networkErrors: string[];
  captureScreenshot: (name: string) => Promise<string | undefined>;
  close: () => Promise<void>;
}

export async function launchBrowser(): Promise<Browser> {
  return chromium.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
}

export async function openUserSession(
  browser: Browser,
  evidenceDir: string,
  viewport = { width: 1440, height: 900 },
): Promise<InstrumentedPage> {
  mkdirSync(evidenceDir, { recursive: true });
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const networkErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore noisy external map tile fetch issues when offline/rate-limited
      if (text.includes('google.com/vt') || text.includes('openstreetmap.org') || text.includes('cesium.com')) return;
      consoleErrors.push(text.slice(0, 300));
    }
  });
  page.on('pageerror', (err) => {
    consoleErrors.push(`pageerror: ${err.message.slice(0, 300)}`);
  });
  page.on('requestfailed', (req) => {
    const url = req.url();
    if (url.includes('google.com/vt') || url.includes('openstreetmap.org') || url.includes('cesium.com')) return;
    if (url.includes('/whep')) return; // WHEP retries are expected during fault injection
    networkErrors.push(`${req.method()} ${url} -> ${req.failure()?.errorText ?? 'failed'}`);
  });

  const captureScreenshot = async (name: string): Promise<string | undefined> => {
    try {
      const safe = name.replace(/[^a-zA-Z0-9_-]/g, '_');
      const file = `${safe}.png`;
      await page.screenshot({ path: join(evidenceDir, file), fullPage: false, timeout: 10000 });
      return file;
    } catch {
      return undefined;
    }
  };

  const close = async () => {
    await context.close().catch(() => undefined);
  };

  return { context, page, consoleErrors, networkErrors, captureScreenshot, close };
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<{ status: number; data: T }> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data: data as T };
}

export async function createIncidentViaUi(page: Page, name: string, creatorName = 'Cmdr Test'): Promise<void> {
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.getByTestId('incident-lobby').waitFor({ state: 'visible', timeout: 15000 });
  await page.getByTestId('incident-name-input').fill(name);
  await page.getByTestId('incident-desc-input').fill('Automated QA verification incident');
  await page.getByTestId('creator-name-input').fill(creatorName);
  await page.getByTestId('creator-role-select').selectOption('commander');
  await page.getByTestId('create-incident-btn').click();
  await page.getByTestId('active-incident-name').waitFor({ state: 'visible', timeout: 10000 });
}

export async function resetSimulatorState(): Promise<void> {
  await apiJson('/api/control/fault', { method: 'DELETE' }).catch(() => undefined);
  await apiJson('/api/control/sim', { method: 'POST', body: JSON.stringify({ action: 'reset' }) }).catch(() => undefined);
  await apiJson('/api/control/sim', { method: 'POST', body: JSON.stringify({ action: 'start', speed: 3 }) }).catch(() => undefined);
  await apiJson('/api/control/video', { method: 'POST', body: JSON.stringify({ action: 'start' }) }).catch(() => undefined);
}
