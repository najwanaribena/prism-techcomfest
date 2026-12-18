// Raw CDP probe: open a public page in headless Chrome as a normal visitor,
// record network requests/responses and the rendered text.
// Usage: node cdp_probe.mjs <url> <outfile.json> [waitMs]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out, waitMs = '12000'] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(process.env.CDP_TMP || tmpdir(), 'chrome-profile-'));
const headful = process.env.HEADFUL === '1';
const chrome = spawn('google-chrome', [
  ...(headful ? [] : ['--headless=new']), `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1366,900',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === 'page');
  } catch { await sleep(200); }
}
if (!target) { console.error('no CDP target'); chrome.kill(); process.exit(1); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const reqs = new Map();
const send = (method, params = {}) => new Promise((resolve) => {
  const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params }));
});
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? { error: m.error }); pending.delete(m.id); return; }
  const p = m.params || {};
  if (m.method === 'Network.requestWillBeSent') {
    reqs.set(p.requestId, { url: p.request.url, method: p.request.method, type: p.type, postData: p.request.postData?.slice(0, 500) });
  } else if (m.method === 'Network.responseReceived') {
    const r = reqs.get(p.requestId) || { url: p.response.url };
    Object.assign(r, { status: p.response.status, mime: p.response.mimeType });
    reqs.set(p.requestId, r);
  }
});

await send('Network.enable');
await send('Page.enable');
await send('Page.navigate', { url });
// Wait up to waitMs. In headful mode a human may need to complete a Cloudflare check
// in the visible window; we never interact with the challenge ourselves.
const deadline = Date.now() + Number(waitMs);
let blocked = true;
while (Date.now() < deadline) {
  await sleep(3000);
  const t = await send('Runtime.evaluate', { expression: 'document.title + " " + (document.body ? document.body.innerText.slice(0, 400) : "")', returnByValue: true });
  const v = t.result?.value || '';
  blocked = /Just a moment|Akses Ditolak|security verification/i.test(v);
  const okApi = [...reqs.values()].some((r) => (r.type === 'XHR' || r.type === 'Fetch') && r.status === 200 && /dashboard-api/.test(r.url));
  if (!blocked && okApi) { await sleep(4000); break; }
}

// Capture bodies of XHR/fetch JSON responses (truncated) for audit evidence.
const api = [];
for (const [rid, r] of reqs) {
  if ((r.type === 'XHR' || r.type === 'Fetch') && r.status) {
    const b = await send('Network.getResponseBody', { requestId: rid });
    api.push({ ...r, body: (b.body || '').slice(0, Number(process.env.BODY_MAX || 1500)) });
  }
}
const txt = await send('Runtime.evaluate', { expression: 'document.body ? document.body.innerText : ""', returnByValue: true });
const cookies = await send('Network.getCookies');
writeFileSync(out, JSON.stringify({
  url, finalTitle: (await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true })).result?.value,
  text: (txt.result?.value || '').slice(0, 8000),
  cookieNames: (cookies.cookies || []).map((c) => `${c.domain}:${c.name}`),
  api,
  allRequests: [...reqs.values()].map((r) => `${r.status ?? '-'} ${r.type ?? ''} ${r.method ?? ''} ${r.url}`.slice(0, 250)),
}, null, 1));
ws.close(); chrome.kill('SIGTERM');
console.log('saved', out, 'requests', reqs.size, 'api', api.length);
process.exit(0);
