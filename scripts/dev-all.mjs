import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = path.join(root, 'IOTREX');
const isWindows = process.platform === 'win32';
const npm = isWindows ? 'npm.cmd' : 'npm';
const uvicorn = path.join(app, 'ai-workers', '.venv', isWindows ? 'Scripts/uvicorn.exe' : 'bin/uvicorn');

const services = [
  {
    name: 'IOTREX Web (:5173)',
    port: 5173,
    cwd: app,
    cmd: npm,
    args: ['run', 'dev'],
    requires: path.join(app, 'node_modules'),
    setup: 'npm --prefix IOTREX ci',
  },
  {
    name: 'IOTREX API (:4000)',
    port: 4000,
    cwd: path.join(app, 'server'),
    cmd: npm,
    args: ['run', 'dev'],
    // The web app proxies /api to this port, so a PORT set in the shell must not change it.
    env: { PORT: '4000' },
    requires: path.join(app, 'server', 'node_modules'),
    setup: 'npm --prefix IOTREX/server ci',
  },
  {
    name: 'AI Workers (:8000)',
    port: 8000,
    cwd: path.join(app, 'ai-workers'),
    cmd: uvicorn,
    args: ['app.main:app', '--host', '127.0.0.1', '--port', '8000'],
    env: { HF_HUB_DISABLE_XET: '1' },
    requires: uvicorn,
    setup: 'cd IOTREX/ai-workers && python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt',
  },
];

/** True when some program already listens on the port, for example a copy started in another terminal. */
const answers = (host, port) =>
  new Promise((resolve) => {
    const socket = connect({ host, port });
    const finish = (busy) => {
      socket.destroy();
      resolve(busy);
    };
    socket.setTimeout(1000, () => finish(false));
    socket.on('connect', () => finish(true));
    socket.on('error', () => finish(false));
  });
const isPortBusy = async (port) => (await Promise.all([answers('127.0.0.1', port), answers('::1', port)])).includes(true);

const children = [];
let shuttingDown = false;

for (const svc of services) {
  // One missing dependency must not stop the other services.
  if (!existsSync(svc.requires)) {
    console.warn(`[${svc.name}] skipped: not installed yet. Run: ${svc.setup}`);
    continue;
  }
  if (await isPortBusy(svc.port)) {
    console.warn(`[${svc.name}] not started: port ${svc.port} is already in use, probably by a copy that is still running.`);
    continue;
  }
  const child = spawn(svc.cmd, svc.args, {
    cwd: svc.cwd,
    env: { ...process.env, ...(svc.env || {}) },
    stdio: 'inherit',
    shell: isWindows && svc.cmd === npm,
  });
  child.on('error', (err) => console.error(`[${svc.name}] could not start: ${err.message}`));
  child.on('exit', (code) => {
    if (code && !shuttingDown) console.error(`[${svc.name}] exited with code ${code}`);
  });
  children.push(child);
}

function shutdown() {
  shuttingDown = true;
  for (const child of children) child.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
if (children.length > 0) console.log('\n[IOTREX] Starting services -> open http://localhost:5173/\n');
else console.log('\n[IOTREX] Nothing new to start. If IOTREX is already running, open http://localhost:5173/\n');
