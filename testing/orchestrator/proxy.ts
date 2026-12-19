import net from 'node:net';

interface ForwardRule {
  listenPort: number;
  targetHost: string;
  targetPort: number;
  label: string;
}

/**
 * Starts lightweight localhost TCP forwarders inside the IncidentGuard container so
 * Playwright Chromium can browse http://localhost:4010 and hit the app's exact
 * browser config URLs (localhost:4000, localhost:8889, localhost:8189) inside Docker.
 */
export function startLocalProxy(rules: ForwardRule[]): Promise<void> {
  if (process.env.DISABLE_LOCAL_PROXY === 'true') return Promise.resolve();

  return Promise.all(
    rules.map(
      (rule) =>
        new Promise<void>((resolve) => {
          const server = net.createServer((client) => {
            const upstream = net.connect({ host: rule.targetHost, port: rule.targetPort });
            client.pipe(upstream);
            upstream.pipe(client);
            client.on('error', () => upstream.destroy());
            upstream.on('error', () => client.destroy());
          });
          server.on('error', (err) => {
            console.warn(`[proxy] skipping ${rule.label} (${err.message})`);
            resolve();
          });
          server.listen(rule.listenPort, '127.0.0.1', () => {
            console.log(`[proxy] 127.0.0.1:${rule.listenPort} -> ${rule.targetHost}:${rule.targetPort} (${rule.label})`);
            resolve();
          });
        }),
    ),
  ).then(() => undefined);
}
