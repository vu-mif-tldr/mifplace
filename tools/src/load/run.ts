// One load run of MP-66 (docs/load-test.md): `npm run load -- <scenario> [options]` from the
// repository root, which builds the backend first.
//
// 1. Seeds the database once per set of options (data/load/template-*.db) and copies it
//    for the run, so every run starts from the same canvas.
// 2. Starts the load server (server.ts) on the built backend, here or in Docker with the CPU
//    and memory of the target VM (--docker). With --target it starts nothing: the load server
//    already runs there (tools/load/remote/up.sh), and its measurements come over HTTP.
// 3. Runs the scenario with k6 (tools/load/mifplace.js), then stops the server it started.
// 4. Writes data/load/results/<date>-<scenario>/ (result.json, result.md, k6.json, samples.json,
//    server.log) and prints the Markdown.
//
// Scenarios: steady, spike, live, stress (see mifplace.js) and startup (only the start and
// the snapshot, no k6: the server starts on the seeded log, which it replays whole, then stops
// and starts again on the same database, from the canvas it saved, MP-166). Options:
//   --users 2000         users in the database and in the scenario
//   --share 1            share of the users placing pixels (steady, live)
//   --duration 3m        length of steady and live
//   --delivery-p95 5000  live: the threshold of the WebSocket delivery p95, ms
//   --cold               spike: every user also opens its TCP connection in the spike
//   --ws                 stress: with every user's WebSocket open, as in live
//   --sockets <n>        live, stress --ws: only the first n users hold one (at most 2000 fit)
//   --poll               live: a user whose socket is refused polls GET /api/events (MP-163)
//   --ws-limit <n>       the server's WS_MAX_CONNECTIONS (2000): a lower one refuses sockets
//                        with 503 as Cloudflare does above about 1400, to try --poll locally
//   --steps 50,100,…     pixels a second of the stress steps, --step-s 30 seconds each
//   --events 1000000     events in the seeded log, --size 128x128 the canvas
//   --docker             the server in Docker, --cpus 1 --memory 1g
//   --target <url>       the load server already running there, e.g. https://load.vu.place;
//                        --machine describes its hardware for the result
//   --ip 4|6             k6 reaches the target only over IPv4 or only over IPv6 (MP-163:
//                        is Cloudflare's limit of WebSockets the same for an IPv6 address?)
//   --port 3100
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import * as zlib from 'node:zlib';
import { REPO_ROOT } from '@mifplace/db';
import { loadToken } from './accounts.js';
import type { Sample } from './probe.js';
import { fileBytes } from './probe.js';
import { seedLoadDb } from './seed.js';
import {
  endpointsOf,
  liveOf,
  unexpectedOf,
  renderMarkdown,
  describeStart,
  spikeOf,
  serverStats,
  type StartStats,
  stressOf,
  type K6Summary,
  type Result,
} from './summary.js';

const SCENARIOS = ['steady', 'spike', 'live', 'stress', 'startup'];
const TOOLS = path.join(REPO_ROOT, 'tools');
const LOAD_DIR = path.join(REPO_ROOT, 'data', 'load');
const K6_SCRIPT = path.join(TOOLS, 'load', 'mifplace.js');

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    users: { type: 'string', default: '2000' },
    share: { type: 'string', default: '1' },
    duration: { type: 'string', default: '3m' },
    'delivery-p95': { type: 'string', default: '5000' },
    steps: { type: 'string', default: '50,100,200,400,800,1600' },
    'step-s': { type: 'string', default: '30' },
    events: { type: 'string', default: '1000000' },
    size: { type: 'string', default: '128x128' },
    cold: { type: 'boolean', default: false },
    ws: { type: 'boolean', default: false },
    sockets: { type: 'string' },
    poll: { type: 'boolean', default: false },
    'ws-limit': { type: 'string' },
    docker: { type: 'boolean', default: false },
    cpus: { type: 'string', default: '1' },
    memory: { type: 'string', default: '1g' },
    target: { type: 'string' },
    machine: { type: 'string' },
    ip: { type: 'string' },
    port: { type: 'string', default: '3100' },
  },
});

const scenario = positionals[0];
if (!scenario || !SCENARIOS.includes(scenario)) {
  console.error(`Usage: npm run load -- <${SCENARIOS.join('|')}> [options], see docs/load-test.md`);
  process.exit(1);
}
const users = Number(opts.users);
const events = Number(opts.events);
const [width, height] = opts.size.split('x').map(Number);
const port = Number(opts.port);
const target = opts.target?.replace(/\/+$/, '');
// Image and container of --docker, one per port, so runs from other worktrees on other ports
// neither replace each other's image nor remove each other's container
const IMAGE = `mifplace-load-${port}`;
const base = target ?? `http://127.0.0.1:${port}`;
if (![users, events, width, height, port].every((n) => Number.isInteger(n) && n > 0)) {
  console.error('--users, --events, --size and --port must be positive whole numbers');
  process.exit(1);
}
if (target && !/^https?:\/\/[^/]+$/.test(target)) {
  console.error('--target is an origin such as https://load.vu.place');
  process.exit(1);
}
if (target && opts['ws-limit']) {
  console.error('--ws-limit sets the local server; on the VM it is up.sh --ws-limit');
  process.exit(1);
}
if (opts.ip !== undefined && opts.ip !== '4' && opts.ip !== '6') {
  console.error('--ip is 4 or 6');
  process.exit(1);
}
if (target && (opts.docker || scenario === 'stress')) {
  // stress turns the cooldown off, which a running server cannot do
  console.error('--target runs steady, spike, live and startup, without --docker');
  process.exit(1);
}

function k6Version(): string | undefined {
  const result = spawnSync('k6', ['version'], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim().split(' ').slice(0, 2).join(' ') : undefined;
}

const k6 = scenario === 'startup' ? 'not used' : k6Version();
if (!k6) {
  console.error(
    'k6 is not installed: brew install k6 (or see https://grafana.com/docs/k6/latest/set-up/install-k6/)'
  );
  process.exit(1);
}
if (!target && !opts.docker && !fs.existsSync(path.join(REPO_ROOT, 'backend', 'dist', 'boot.js'))) {
  console.error(
    'The backend is not built: run "npm run load" from the root, which builds it first'
  );
  process.exit(1);
}

const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const where = target ? '-remote' : opts.docker ? '-docker' : '';
const outDir = path.join(LOAD_DIR, 'results', `${stamp}-${scenario}${where}`);
fs.mkdirSync(outDir, { recursive: true });
const serverLog = fs.createWriteStream(path.join(outDir, 'server.log'));

// What server.ts reports: the BootResult of the backend and its Node
type Startup = Pick<StartStats, 'canvasLoadMs' | 'lastEventId'> &
  Partial<Pick<StartStats, 'canvasSavedUpTo' | 'canvasReplayedEvents'>> & {
    node?: string;
    // The load server's WS_MAX_CONNECTIONS, when it was set (up.sh --ws-limit on the VM)
    wsLimit?: number;
  };

// The load server of the run, wherever it runs
interface LoadServer {
  // Resolves once it answers /health and has reported its start
  ready(): Promise<Startup>;
  // Stops a server this run started and starts it again on the same database; resolves like
  // ready. Undefined for a server it did not start (--target).
  restart?(): Promise<Startup>;
  // The samples taken after this Unix ms (its own clock)
  samples(since: number): Promise<Sample[]>;
  // Its clock minus ours, ms (0 when it runs here)
  clockOffset(): Promise<number>;
  // Stops a server this run started; resolves with its exit code
  stop(): Promise<number | null>;
  // The database before the run, for when no sample was taken
  dbBytesBefore: number;
}

async function healthy(): Promise<boolean> {
  try {
    return (await fetch(`${base}/health`)).ok;
  } catch {
    return false;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A server started here or in Docker, which reports over its stdout
function startLocal(): LoadServer {
  const template = path.join(LOAD_DIR, `template-${width}x${height}-${users}u-${events}e.db`);
  if (!fs.existsSync(template)) {
    console.log(`Seeding ${path.relative(REPO_ROOT, template)}: ${users} users, ${events} events…`);
    const started = performance.now();
    seedLoadDb(`${template}.tmp`, { users, events, width, height });
    fs.renameSync(`${template}.tmp`, template);
    console.log(`Seeded in ${Math.round((performance.now() - started) / 1000)} s`);
  }

  const serverEnv: Record<string, string> = {
    MIFPLACE_LOAD_TEST: '1',
    NODE_ENV: 'production',
    PORT: String(port),
    // k6 sends every user from one address in X-Forwarded-For (mifplace.js), a lecture hall
    // behind one campus NAT, as Caddy passes it in production; from Docker the requests come
    // through its private network
    TRUST_PROXY: 'loopback, uniquelocal',
    // stress places without a cooldown; everything else runs with the one of production
    PIXEL_COOLDOWN_SECONDS: scenario === 'stress' ? '0' : '60',
    ALLOWED_EMAIL_DOMAINS: 'vu.lt',
    ...(opts['ws-limit'] ? { WS_MAX_CONNECTIONS: opts['ws-limit'] } : {}),
  };

  const runDb = path.join(LOAD_DIR, 'run.db');
  if (!opts.docker) {
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(runDb + suffix, { force: true });
    fs.copyFileSync(template, runDb);
  } else {
    console.log(`Building the Docker image ${IMAGE}…`);
    const build = spawnSync(
      'docker',
      ['build', '-q', '-t', IMAGE, '-f', path.join(TOOLS, 'load', 'Dockerfile'), REPO_ROOT],
      { stdio: ['ignore', 'ignore', 'inherit'] }
    );
    if (build.status !== 0) throw new Error('docker build failed');
    spawnSync('docker', ['rm', '-f', IMAGE], { stdio: 'ignore' });
  }

  // The first start creates the process or container, a restart starts it again: the same
  // database, the container's own file system kept between docker stop and docker start
  let started = false;
  function spawnServer(): ChildProcess {
    const first = !started;
    started = true;
    if (!opts.docker) {
      return spawn(process.execPath, ['--import', 'tsx', path.join(TOOLS, 'src/load/server.ts')], {
        cwd: TOOLS,
        env: { PATH: process.env.PATH ?? '', ...serverEnv, HOST: '127.0.0.1', DB_PATH: runDb },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    }
    if (!first)
      return spawn('docker', ['start', '-a', IMAGE], { stdio: ['ignore', 'pipe', 'pipe'] });
    const env = { ...serverEnv, HOST: '0.0.0.0', DB_PATH: '/tmp/run.db' };
    // The database goes into the container's own file system: WAL does not work on a bind
    // mount from macOS (configureDb in db/src/db.ts). Copied only on the first start. No --rm,
    // so a restart finds it; stop() removes the container.
    return spawn(
      'docker',
      [
        'run',
        '--name',
        IMAGE,
        `--cpus=${opts.cpus}`,
        `--memory=${opts.memory}`,
        '-p',
        `127.0.0.1:${port}:${port}`,
        '-v',
        `${LOAD_DIR}:/load:ro`,
        ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
        IMAGE,
        'sh',
        '-c',
        `[ -f /tmp/run.db ] || cp /load/${path.basename(template)} /tmp/run.db; exec node --import tsx src/load/server.ts`,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
  }

  const samples: Sample[] = [];
  let startup: Startup | undefined;
  let child: ChildProcess;
  let exited: Promise<number | null>;
  function attach(started: ChildProcess) {
    child = started;
    startup = undefined;
    exited = new Promise((resolve) => started.on('exit', (code) => resolve(code)));
    let lineBuffer = '';
    started.stdout!.on('data', (chunk: Buffer) => {
      lineBuffer += chunk.toString();
      let newline: number;
      while ((newline = lineBuffer.indexOf('\n')) >= 0) {
        const line = lineBuffer.slice(0, newline);
        lineBuffer = lineBuffer.slice(newline + 1);
        if (line.startsWith('@load ')) {
          const { type, ...data } = JSON.parse(line.slice(6));
          if (type === 'sample') samples.push(data as Sample);
          if (type === 'startup') startup = data as Startup;
        } else {
          serverLog.write(`${line}\n`);
        }
      }
    });
    started.stderr!.on('data', (chunk: Buffer) => {
      serverLog.write(chunk);
      process.stderr.write(`[server] ${chunk}`);
    });
  }
  attach(spawnServer());

  async function ready(): Promise<Startup> {
    const deadline = Date.now() + 300_000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`The server stopped (exit ${child.exitCode}), see ${outDir}/server.log`);
      }
      if (startup && (await healthy())) return startup;
      await sleep(200);
    }
    throw new Error('The server did not answer /health within 5 minutes');
  }

  // SIGTERM, as docker stop sends it: the server saves the canvas and closes the database
  async function halt(): Promise<number | null> {
    if (child.exitCode !== null) return child.exitCode;
    if (opts.docker) spawnSync('docker', ['stop', '-t', '20', IMAGE], { stdio: 'ignore' });
    else child.kill('SIGTERM');
    const timeout = setTimeout(() => child.kill('SIGKILL'), 30_000);
    const code = await exited;
    clearTimeout(timeout);
    return code;
  }

  return {
    dbBytesBefore: fileBytes(template),
    ready,
    async restart() {
      const code = await halt();
      if (code !== 0) throw new Error(`The server exited with ${code} before the restart`);
      serverLog.write('--- restart on the same database ---\n');
      attach(spawnServer());
      return ready();
    },
    async samples(since) {
      return samples.filter((s) => s.t > since);
    },
    async clockOffset() {
      return 0;
    },
    async stop() {
      const code = await halt();
      if (opts.docker) spawnSync('docker', ['rm', '-f', IMAGE], { stdio: 'ignore' });
      return code;
    },
  };
}

// The load server of tools/load/remote/up.sh: it runs on, and reports over HTTP (server.ts)
function attachRemote(): LoadServer {
  const get = async <T>(pathname: string): Promise<T> => {
    const response = await fetch(`${base}${pathname}`);
    if (!response.ok) throw new Error(`GET ${base}${pathname}: ${response.status}`);
    return (await response.json()) as T;
  };
  return {
    dbBytesBefore: 0,
    async ready() {
      if (!(await healthy())) throw new Error(`${base}/health does not answer`);
      return get<Startup>('/__load/startup');
    },
    samples: (since) => get<Sample[]>(`/__load/samples?since=${since}`),
    async clockOffset() {
      // Its clock against the middle of the request, the best of five
      let best = { rtt: Infinity, offset: 0 };
      for (let i = 0; i < 5; i++) {
        const before = Date.now();
        const { now } = await get<{ now: number }>('/__load/time');
        const after = Date.now();
        if (after - before < best.rtt) {
          best = { rtt: after - before, offset: now - (before + after) / 2 };
        }
      }
      return Math.round(best.offset);
    },
    async stop() {
      return null;
    },
  };
}

// The snapshot as the page gets it, and what Caddy's compression (deploy/Caddyfile) makes of it
async function measureSnapshot(): Promise<Result['snapshot']> {
  const started = performance.now();
  const response = await fetch(`${base}/api/canvas`, {
    headers: { Authorization: `Bearer ${loadToken(0)}` },
  });
  const body = Buffer.from(await response.arrayBuffer());
  const ms = performance.now() - started;
  if (!response.ok) throw new Error(`GET /api/canvas: ${response.status}`);
  const zstd = (zlib as { zstdCompressSync?: (b: Buffer) => Buffer }).zstdCompressSync;
  return {
    bytes: body.length,
    gzipBytes: zlib.gzipSync(body).length,
    ...(zstd ? { zstdBytes: zstd(body).length } : {}),
    ms,
  };
}

// clockOffset: the server's clock minus this machine's, for the delivery over WebSocket
function runK6(
  clockOffset: number
): Promise<{ code: number | null; k6Start: number; placingAt: number }> {
  const env: Record<string, string> = {
    CLOCK_OFFSET_MS: String(clockOffset),
    BASE_URL: base,
    SCENARIO: scenario,
    USERS: String(users),
    SHARE: opts.share,
    DURATION: opts.duration,
    DELIVERY_P95_MS: opts['delivery-p95'],
    STEPS: opts.steps,
    STEP_S: opts['step-s'],
    SPIKE_COLD: opts.cold ? '1' : '0',
    WS: opts.ws ? '1' : '0',
    SOCKETS: opts.sockets ?? String(users),
    POLL: opts.poll ? '1' : '0',
  };
  const child = spawn(
    'k6',
    [
      'run',
      '--quiet',
      '--no-usage-report',
      '--summary-export',
      path.join(outDir, 'k6.json'),
      ...(opts.ip ? ['--dns', `policy=onlyIPv${opts.ip}`] : []),
      ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
      K6_SCRIPT,
    ],
    { stdio: ['ignore', 'inherit', 'pipe'] }
  );
  let k6Start = Date.now();
  let placingAt = k6Start;
  child.stderr.on('data', (chunk: Buffer) => {
    const text = chunk.toString();
    const match = /@k6start (\d+) (\d+)/.exec(text);
    if (match) {
      k6Start = Number(match[1]);
      placingAt = k6Start + Number(match[2]);
    }
    process.stderr.write(text);
  });
  return new Promise((resolve) =>
    child.on('exit', (code) => resolve({ code, k6Start, placingAt }))
  );
}

// What the result keeps of a start. A server built before MP-166 reports neither field.
function startOf(start: Startup): StartStats {
  return {
    canvasLoadMs: start.canvasLoadMs,
    lastEventId: start.lastEventId,
    canvasSavedUpTo: start.canvasSavedUpTo ?? null,
    canvasReplayedEvents: start.canvasReplayedEvents ?? start.lastEventId,
  };
}

const server = target ? attachRemote() : startLocal();
process.on('SIGINT', () => {
  void server.stop().then(() => process.exit(130));
});

let result: Result | undefined;
let samples: Sample[] = [];
try {
  let startup = await server.ready();
  console.log(`Server up: ${describeStart(startup)}`);
  // startup: the second start, from the canvas the first one saved (MP-166)
  let firstStart: Startup | undefined;
  if (scenario === 'startup' && server.restart) {
    firstStart = startup;
    startup = await server.restart();
    console.log(`Server up again: ${describeStart(startup)}`);
  }
  const clockOffset = await server.clockOffset();
  const snapshot = await measureSnapshot();
  const quietFrom = Date.now();

  let k6Exit: number | undefined;
  let summary: K6Summary = { metrics: {} };
  let k6Start = 0;
  let placingAt = 0;
  // A few quiet samples first, to see the server idle
  await sleep(3000);
  if (scenario !== 'startup') {
    const run = await runK6(clockOffset);
    k6Exit = run.code ?? undefined;
    k6Start = run.k6Start;
    placingAt = run.placingAt;
    const file = path.join(outDir, 'k6.json');
    if (fs.existsSync(file)) summary = JSON.parse(fs.readFileSync(file, 'utf8')) as K6Summary;
  }
  // The samples on our clock, so they line up with k6's times
  samples = (await server.samples(quietFrom + clockOffset - 3000)).map((s) => ({
    ...s,
    t: s.t - clockOffset,
  }));
  const serverExit = await server.stop();
  if (serverExit !== 0 && serverExit !== null) {
    console.error(
      `The server exited with ${serverExit}${serverExit === 137 ? ' (killed: out of memory?)' : ''}`
    );
  }

  const steps = opts.steps.split(',').map(Number);
  const cpu = os.cpus()[0];
  const here = `${cpu?.model ?? 'unknown'}, ${os.cpus().length} cores, ${Math.round(os.totalmem() / 1024 ** 3)} GB, ${os.type()} ${os.release()}`;
  result = {
    scenario,
    date: `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    settings: {
      users,
      ...(scenario === 'steady' || scenario === 'live'
        ? { share: Number(opts.share), duration: opts.duration }
        : {}),
      ...(scenario === 'live' && opts.sockets ? { sockets: Number(opts.sockets) } : {}),
      ...(scenario === 'live' && opts.poll ? { poll: 'GET /api/events when refused' } : {}),
      ...(opts['ws-limit'] ? { wsLimit: Number(opts['ws-limit']) } : {}),
      ...(target && startup.wsLimit !== undefined ? { wsLimit: startup.wsLimit } : {}),
      ...(opts.ip ? { ip: `IPv${opts.ip} only` } : {}),
      ...(scenario === 'spike'
        ? { connections: opts.cold ? 'opened in the spike' : 'opened before' }
        : {}),
      ...(scenario === 'stress'
        ? {
            steps: opts.steps,
            stepSeconds: Number(opts['step-s']),
            sockets: opts.ws ? Math.min(users, Number(opts.sockets ?? users)) : 0,
          }
        : {}),
      ...(target ? {} : { events, canvas: opts.size }),
      server: target
        ? `${target} (Cloudflare, Caddy, the VM)`
        : opts.docker
          ? `Docker, ${opts.cpus} CPU, ${opts.memory}`
          : 'local process',
      ...(target ? { clockOffsetMs: clockOffset } : {}),
    },
    machine: target
      ? {
          server: opts.machine ?? 'not described (--machine)',
          node: startup.node ?? 'unknown',
          k6: `${k6} on ${here}`,
        }
      : {
          cpu: cpu?.model ?? 'unknown',
          cores: os.cpus().length,
          memory: `${Math.round(os.totalmem() / 1024 ** 3)} GB`,
          os: `${os.type()} ${os.release()}`,
          node: startup.node ?? 'unknown',
          k6,
        },
    startup: {
      ...startOf(firstStart ?? startup),
      ...(firstStart ? { restart: startOf(startup) } : {}),
    },
    snapshot,
    k6Exit,
    endpoints: endpointsOf(summary),
    spike: spikeOf(summary),
    live: liveOf(summary),
    unexpected: unexpectedOf(summary),
    stress:
      scenario === 'stress'
        ? stressOf(summary, samples, steps, Number(opts['step-s']), placingAt)
        : undefined,
    server: serverStats(samples.filter((s) => k6Start === 0 || s.t > k6Start)),
  };
  if (result.server.dbFirst === 0) result.server.dbFirst = server.dbBytesBefore;
} catch (error) {
  console.error((error as Error).message);
  await server.stop();
  process.exitCode = 1;
} finally {
  serverLog.end();
}

if (result) {
  fs.writeFileSync(path.join(outDir, 'samples.json'), JSON.stringify(samples));
  fs.writeFileSync(path.join(outDir, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  const markdown = renderMarkdown(result);
  fs.writeFileSync(path.join(outDir, 'result.md'), markdown);
  console.log(`\n${markdown}\nSaved in ${path.relative(REPO_ROOT, outDir)}`);
  if (result.k6Exit) process.exitCode = result.k6Exit;
}
