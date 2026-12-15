// The backend for the load test: the real server (backend/src/boot.ts, built: backend/dist)
// with the accounts of accounts.ts instead of Clerk, and a probe that measures what the process
// uses. run.ts starts it here or in Docker; on the VM it runs in the container of
// tools/load/remote/up.sh. Not meant to be started by hand (docs/load-test.md).
//
// What it measured goes out two ways:
// - stdout, for run.ts when it started the server: lines starting with "@load " holding JSON,
//   one "startup" when the server listens, then a "sample" (probe.ts) every second;
// - with LOAD_PROBE_PORT, over HTTP on that port, for run.ts --target: GET /__load/startup,
//   GET /__load/samples?since=<Unix ms> and GET /__load/time.
// The rest of stdout is the server's own log.
//
// With LOAD_SEED=<users>,<events>,<width>x<height> it first seeds DB_PATH if there is no such
// file (seed.ts), so a container needs nothing but the image.
//
// Anyone who can reach it is whoever they say (Authorization: Bearer load-<n>), so it refuses
// to start unless MIFPLACE_LOAD_TEST=1, which only run.ts and up.sh set.
import * as fs from 'node:fs';
import * as http from 'node:http';
import { MIGRATIONS_DIR, loadMigrations, migrate, openDb } from '@mifplace/db';
import { startServer } from 'backend/boot';
import { loadClerk } from './accounts.js';
import { startProbe, type Sample } from './probe.js';
import { parseSeed, seedLoadDb } from './seed.js';

if (process.env.MIFPLACE_LOAD_TEST !== '1') {
  console.error(
    'This is the load-test server, which lets anybody in. Start it with "npm run load" (docs/load-test.md).'
  );
  process.exit(1);
}

const report = (type: string, data: object) =>
  console.log(`@load ${JSON.stringify({ type, ...data })}`);

const dbPath = process.env.DB_PATH;
if (!dbPath) throw new Error('DB_PATH is not set');

if (process.env.LOAD_SEED && !fs.existsSync(dbPath)) {
  const options = parseSeed(process.env.LOAD_SEED);
  console.log(`Seeding ${dbPath}: ${options.users} users, ${options.events} events…`);
  seedLoadDb(dbPath, options);
}

// Pending migrations first, as the production image does before the server (Dockerfile CMD),
// so a template seeded with an older schema still works
const db = openDb(dbPath);
try {
  migrate(db, loadMigrations(MIGRATIONS_DIR));
} finally {
  db.close();
}

const { liveStats, ...started } = await startServer({ clerk: loadClerk() });
const startup = {
  ...started,
  node: `${process.version} ${process.platform}-${process.arch}`,
  // Its own limit of sockets, when set (up.sh --ws-limit): the run on the VM records it
  ...(process.env.WS_MAX_CONNECTIONS ? { wsLimit: Number(process.env.WS_MAX_CONNECTIONS) } : {}),
};
report('startup', startup);

// An hour of samples is more than any scenario takes
const KEEP = 3600;
const samples: Sample[] = [];
startProbe(
  dbPath,
  (sample) => {
    samples.push(sample);
    if (samples.length > KEEP) samples.shift();
    report('sample', sample);
  },
  1000,
  () => liveStats()
);

const probePort = Number(process.env.LOAD_PROBE_PORT);
if (probePort) {
  http
    .createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://probe');
      const send = (body: unknown) => {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(body));
      };
      if (url.pathname === '/__load/startup') return send(startup);
      // Its clock, for comparing the samples' times with the test machine's
      if (url.pathname === '/__load/time') return send({ now: Date.now() });
      if (url.pathname === '/__load/samples') {
        const since = Number(url.searchParams.get('since') ?? 0);
        return send(samples.filter((s) => s.t > since));
      }
      res.statusCode = 404;
      res.end();
    })
    .listen(probePort, process.env.HOST ?? '127.0.0.1')
    // The probe must not keep the process alive when the server shuts down
    .unref();
}
