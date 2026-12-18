// Minimal raw Chrome DevTools Protocol client: launches one headful Chrome with an isolated
// profile and talks CDP over its WebSocket directly (no Puppeteer/Playwright dependency).
// One browser + one page are reused for every request in a harvest run (see dashboard-session.ts).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ChromeLaunchOptions {
  executable?: string;
  windowSize?: string;
  extraArgs?: string[];
  launchTimeoutMs?: number;
}

export interface CdpEvent {
  method: string;
  params: Record<string, any>;
  sessionId?: string;
}

interface PendingCommand {
  method: string;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Locate Chrome/Chromium. CHROME_BIN wins; otherwise look for common binaries on PATH. */
export function findChromeExecutable(): string {
  const candidates = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].filter(
    (c): c is string => Boolean(c && c.trim()),
  );
  for (const candidate of candidates) {
    if (candidate.includes('/')) {
      if (existsSync(candidate)) return candidate;
      continue;
    }
    const found = spawnSync('which', [candidate], { encoding: 'utf8' }).stdout?.trim();
    if (found) return found;
  }
  throw new Error(
    'Chrome/Chromium not found. Install Google Chrome or point CHROME_BIN at an executable. ' +
      'The harvest needs a headful browser (headless Chrome is blocked by data.inaproc.id); on a machine without a display, run under xvfb-run.',
  );
}

export class CdpConnection {
  private readonly ws: WebSocket;
  private nextId = 0;
  private readonly pending = new Map<number, PendingCommand>();
  private readonly listeners = new Set<(event: CdpEvent) => void>();
  private closed = false;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event) => {
      let message: Record<string, any>;
      try {
        message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
      } catch {
        return;
      }
      if (typeof message.id === 'number') {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error) {
          pending.reject(new Error(`CDP ${pending.method}: ${message.error.message ?? JSON.stringify(message.error)}`));
        } else {
          pending.resolve(message.result);
        }
        return;
      }
      if (typeof message.method === 'string') {
        const cdpEvent: CdpEvent = {
          method: message.method,
          params: (message.params ?? {}) as Record<string, any>,
          ...(typeof message.sessionId === 'string' ? { sessionId: message.sessionId } : {}),
        };
        for (const listener of this.listeners) {
          try {
            listener(cdpEvent);
          } catch (err) {
            console.warn(`CDP listener error on ${cdpEvent.method}: ${(err as Error).message}`);
          }
        }
      }
    });
    const failAll = (reason: string) => {
      if (this.closed) return;
      this.closed = true;
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error(`CDP connection closed: ${reason}`));
      }
      this.pending.clear();
    };
    ws.addEventListener('close', () => failAll('websocket closed'));
    ws.addEventListener('error', () => failAll('websocket error'));
  }

  static async connect(wsUrl: string, timeoutMs = 15_000): Promise<CdpConnection> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out connecting to Chrome CDP at ${wsUrl}`)), timeoutMs);
      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error(`could not connect to Chrome CDP at ${wsUrl}`));
        },
        { once: true },
      );
    });
    return new CdpConnection(ws);
  }

  get isClosed(): boolean {
    return this.closed;
  }

  onEvent(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  send<T = Record<string, any>>(method: string, params: Record<string, unknown> = {}, sessionId?: string, timeoutMs = 15_000): Promise<T> {
    if (this.closed) return Promise.reject(new Error('CDP connection is closed'));
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout after ${timeoutMs}ms: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { method, resolve: resolve as (value: unknown) => void, reject, timer });
      const message: Record<string, unknown> = { id, method, params };
      if (sessionId) message.sessionId = sessionId;
      try {
        this.ws.send(JSON.stringify(message));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err as Error);
      }
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      /* already closed */
    }
  }
}

export class CdpPage {
  readonly sessionId: string;
  readonly targetId: string;
  private readonly connection: CdpConnection;

  constructor(connection: CdpConnection, sessionId: string, targetId: string) {
    this.connection = connection;
    this.sessionId = sessionId;
    this.targetId = targetId;
  }

  static async create(connection: CdpConnection): Promise<CdpPage> {
    const { targetId } = await connection.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await connection.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
    const page = new CdpPage(connection, sessionId, targetId);
    await page.send('Page.enable');
    await page.send('Network.enable');
    await page.send('Runtime.enable');
    return page;
  }

  onEvent(listener: (event: CdpEvent) => void): () => void {
    return this.connection.onEvent((event) => {
      if (event.sessionId === this.sessionId) listener(event);
    });
  }

  send<T = Record<string, any>>(method: string, params: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<T> {
    return this.connection.send<T>(method, params, this.sessionId, timeoutMs);
  }

  isAlive(): boolean {
    return !this.connection.isClosed;
  }

  async evaluate<T = unknown>(expression: string, opts: { awaitPromise?: boolean; timeoutMs?: number } = {}): Promise<T> {
    const result = await this.send<{ result?: { value?: T }; exceptionDetails?: Record<string, any> }>(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: opts.awaitPromise ?? false },
      opts.timeoutMs ?? 10_000,
    );
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      const message = details.exception?.description ?? details.text ?? JSON.stringify(details);
      throw new Error(`page script error: ${String(message).slice(0, 400)}`);
    }
    return result.result?.value as T;
  }

  async navigate(url: string, timeoutMs = 20_000): Promise<void> {
    const result = await this.send<{ errorText?: string }>('Page.navigate', { url }, timeoutMs);
    if (result.errorText) throw new Error(`navigation failed (${url}): ${result.errorText}`);
  }

  async setBlockedUrls(patterns: string[]): Promise<void> {
    await this.send('Network.setBlockedURLs', { urls: patterns });
  }

  async close(): Promise<void> {
    await this.connection.send('Target.closeTarget', { targetId: this.targetId }).catch(() => {});
  }
}

export interface LaunchedChrome {
  connection: CdpConnection;
  close: () => Promise<void>;
  userDataDir: string;
}

/**
 * Launch one headful Chrome with a throw-away profile and connect its browser-level CDP WebSocket.
 * Headful is deliberate: data.inaproc.id rejects headless clients at its Cloudflare edge.
 */
export async function launchChrome(options: ChromeLaunchOptions = {}): Promise<LaunchedChrome> {
  const executable = options.executable ?? findChromeExecutable();
  const userDataDir = await mkdtemp(join(tmpdir(), 'prism-harvest-chrome-'));
  const chromeArgs = [
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-extensions',
    '--disable-default-apps',
    '--disable-features=Translate,MediaRouter,OptimizationHints',
    '--mute-audio',
    `--window-size=${options.windowSize ?? '1500,1000'}`,
    ...(options.extraArgs ?? []),
    // Extra flags from the environment, e.g. CHROME_EXTRA_ARGS=--no-sandbox for the harvester
    // container (Chromium's sandbox needs privileges a non-root container user does not have).
    ...(process.env.CHROME_EXTRA_ARGS ?? '').split(/\s+/).filter(Boolean),
    'about:blank',
  ];

  let command = executable;
  let args = chromeArgs;
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    const xvfb = spawnSync('which', ['xvfb-run'], { encoding: 'utf8' }).stdout?.trim();
    if (!xvfb) {
      await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
      throw new Error(
        'No display is available for headful Chrome. Run the harvest under xvfb-run (e.g. xvfb-run -a node src/cli.ts run inaproc:harvest ...) or set DISPLAY.',
      );
    }
    command = xvfb;
    args = ['-a', '-s', '-screen 0 1500x1000x24', executable, ...chromeArgs];
  }

  let child: ChildProcess;
  try {
    child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  } catch (err) {
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    throw new Error(`could not start Chrome (${command}): ${(err as Error).message}`);
  }
  let stderrTail = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-4000);
  });
  let spawnError: Error | null = null;
  child.on('error', (err) => {
    spawnError = err;
  });

  let cleaned = false;
  const killGroup = (signal: NodeJS.Signals) => {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, signal);
    } catch {
      try {
        child.kill(signal);
      } catch {
        /* already gone */
      }
    }
  };
  const cleanupSync = () => {
    if (cleaned) return;
    cleaned = true;
    killGroup('SIGKILL');
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  };
  process.once('exit', cleanupSync);

  const close = async () => {
    if (cleaned) return;
    cleaned = true;
    connection?.close();
    killGroup('SIGTERM');
    await sleep(250);
    killGroup('SIGKILL');
    process.removeListener('exit', cleanupSync);
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  };

  let connection: CdpConnection | null = null;
  try {
    const portFile = join(userDataDir, 'DevToolsActivePort');
    const deadline = Date.now() + (options.launchTimeoutMs ?? 20_000);
    let lines: string[] | null = null;
    while (Date.now() < deadline) {
      const launchError = spawnError as Error | null;
      if (launchError) throw new Error(`could not start Chrome: ${launchError.message}`);
      if (child.exitCode !== null) {
        throw new Error(`Chrome exited early (code ${child.exitCode}). ${stderrTail.trim().slice(-500)}`);
      }
      try {
        const text = (await readFile(portFile, 'utf8')).trim();
        const parts = text.split(/\r?\n/);
        if (parts.length >= 2 && parts[0] && parts[1]) {
          lines = parts;
          break;
        }
      } catch {
        /* not written yet */
      }
      await sleep(100);
    }
    if (!lines) throw new Error(`Chrome did not open its DevTools port in time. ${stderrTail.trim().slice(-500)}`);
    const port = Number(lines[0]);
    if (!Number.isInteger(port) || port <= 0) throw new Error('Chrome wrote an invalid DevTools port');
    connection = await CdpConnection.connect(`ws://127.0.0.1:${port}${lines[1]}`, 15_000);
    const conn = connection;
    return {
      connection: conn,
      close: async () => {
        await close();
      },
      userDataDir,
    };
  } catch (err) {
    await close();
    throw err;
  }
}
