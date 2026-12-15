// The result of one load run: what k6 measured outside, what the probe measured inside the
// server, and the setting it ran in, as JSON and as the Markdown table of docs/load-test.md.
// Pure functions, run.ts feeds them.
import type { Sample } from './probe.js';

export const ENDPOINTS = [
  'GET /api/auth/me',
  'GET /api/palette',
  'GET /api/canvas/size',
  'GET /api/canvas',
  'GET /api/cooldown',
  'POST /api/pixels',
] as const;

// One metric of k6's --summary-export file: a trend has avg, med, p(95)…, a rate value
// (with passes and fails), a counter count and rate
export type K6Metric = Record<string, number | Record<string, unknown>>;
export interface K6Summary {
  metrics: Record<string, K6Metric | undefined>;
}

export interface Latency {
  count: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  // Share of answers that were not 2xx/3xx
  failed: number;
}

export interface ServerStats {
  samples: number;
  // Event loop delay: the worst 99th percentile of a second, and the worst single delay
  lagP99: number;
  lagMax: number;
  // CPU of the process, % of one core
  cpuAvg: number;
  cpuMax: number;
  rssMax: number;
  heapMax: number;
  // The most memory outside the V8 heap (external), in Buffers alone, and queued for the
  // WebSocket clients, summed over them (each client counts the batch it shares with the others)
  externalMax: number;
  arrayBuffersMax: number;
  wsBufferedMax: number;
  wsMemoryMax: number;
  // The database with its WAL at the first and the last sample
  dbFirst: number;
  dbLast: number;
}

export interface StressStep {
  rate: number;
  // Placed per second (iterations of the step / its length); below rate when k6 dropped some
  achieved: number;
  latency: Latency;
  dropped: number;
  server: ServerStats;
}

export interface LiveStats {
  opened: number;
  failedToOpen: number;
  closedEarly: number;
  events: number;
  missed: number;
  delivery: Omit<Latency, 'failed'>;
  // live --poll: the users whose socket was refused and who polled GET /api/events (MP-163)
  polled?: PollStats;
}

export interface PollStats {
  // Users served by polling (their first poll was answered), and all users served either way
  users: number;
  served: number;
  notServed: number;
  // Polls answered other than 200
  failed: number;
  events: number;
  // The age of the newest event of an answer, and the bound on the oldest (see mifplace.js)
  delivery: Omit<Latency, 'failed'>;
  oldest: { p95: number; max: number };
}

export interface SpikeStats {
  // From the moment of the spike until a user had the whole page (the last one: max)
  pageLoad: Omit<Latency, 'failed'>;
  // Requests without any answer: refused or reset connections
  networkErrors: number;
}

// One start of the server: how it built the canvas in memory (BootResult of backend/src/boot.ts)
// The answers other than the expected one (mifplace.js, unexpected_answers): by status (0 is
// no answer at all), by the app's error code, and how many were not the app's JSON (a page of
// Cloudflare or Caddy). Statuses outside the script's list are counted as other.
export interface UnexpectedAnswers {
  total: number;
  byStatus: Record<string, number>;
  other: number;
  byCode: Record<string, number>;
  notFromApp: number;
}

export interface StartStats {
  canvasLoadMs: number;
  // The last event of the canvas, where the live stream starts
  lastEventId: number;
  // The last event of the saved canvas it started from; null: it replayed the whole log
  canvasSavedUpTo: number | null;
  // Events read from the log on top of the saved canvas, or all of them
  canvasReplayedEvents: number;
}

// "from the whole log, 1000000 events, in 240 ms" or "from the canvas saved at event 1000000
// and 0 events after it in 1 ms"
export function describeStart(
  start: Partial<StartStats> & Pick<StartStats, 'canvasLoadMs' | 'lastEventId'>
): string {
  // A start from the saved canvas takes well under a millisecond: one decimal below 10 ms
  const ms = `${start.canvasLoadMs < 10 ? round(start.canvasLoadMs) : Math.round(start.canvasLoadMs)} ms`;
  if (start.canvasSavedUpTo === undefined || start.canvasSavedUpTo === null) {
    return `canvas from the whole log, ${start.canvasReplayedEvents ?? start.lastEventId} events, in ${ms}`;
  }
  return `canvas from the one saved at event ${start.canvasSavedUpTo} and ${start.canvasReplayedEvents ?? 0} events after it in ${ms}`;
}

export interface Result {
  scenario: string;
  date: string;
  settings: Record<string, string | number | boolean>;
  machine: Record<string, string | number>;
  // Building the canvas in memory at start; restart: the second start of the startup
  // scenario, on the same database, from the canvas the first one saved (MP-166)
  startup?: StartStats & { restart?: StartStats };
  snapshot?: { bytes: number; gzipBytes: number; zstdBytes?: number; ms: number };
  // k6 exit code: 0 all thresholds met, 99 some crossed
  k6Exit?: number;
  endpoints: Partial<Record<(typeof ENDPOINTS)[number], Latency>>;
  spike?: SpikeStats;
  live?: LiveStats;
  unexpected?: UnexpectedAnswers;
  stress?: StressStep[];
  server: ServerStats;
}

const num = (value: unknown): number => (typeof value === 'number' ? value : 0);
const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

function trend(metric: K6Metric | undefined) {
  return {
    p50: round(num(metric?.med)),
    p95: round(num(metric?.['p(95)'])),
    p99: round(num(metric?.['p(99)'])),
    max: round(num(metric?.max)),
  };
}

// Latency of the requests with one tag (name:… or scenario:…), undefined if there were none
export function latencyOf(summary: K6Summary, tag: string): Latency | undefined {
  const count = num(summary.metrics[`http_reqs{${tag}}`]?.count);
  if (count === 0) return undefined;
  return {
    count,
    ...trend(summary.metrics[`http_req_duration{${tag}}`]),
    failed: round(num(summary.metrics[`http_req_failed{${tag}}`]?.value), 4),
  };
}

export function endpointsOf(summary: K6Summary): Result['endpoints'] {
  const endpoints: Result['endpoints'] = {};
  for (const name of ENDPOINTS) {
    const latency = latencyOf(summary, `name:${name}`);
    if (latency) endpoints[name] = latency;
  }
  return endpoints;
}

export function unexpectedOf(summary: K6Summary): UnexpectedAnswers | undefined {
  const all = summary.metrics.unexpected_answers;
  if (!all) return undefined;
  const byStatus: Record<string, number> = {};
  const byCode: Record<string, number> = {};
  for (const [key, metric] of Object.entries(summary.metrics)) {
    const count = num(metric?.count);
    if (count === 0) continue;
    const status = /^unexpected_answers\{status:(\d+)\}$/.exec(key)?.[1];
    if (status !== undefined) byStatus[status] = count;
    const code = /^unexpected_answers\{code:([a-z_]+)\}$/.exec(key)?.[1];
    if (code !== undefined) byCode[code] = count;
  }
  const total = num(all.count);
  const listed = Object.values(byStatus).reduce((a, b) => a + b, 0);
  return {
    total,
    byStatus,
    other: Math.max(0, total - listed),
    byCode,
    notFromApp: num(summary.metrics['unexpected_answers{from:elsewhere}']?.count),
  };
}

// "429 ×139 (code cooldown ×139), 503 ×9, not from the app 9", or none
export function describeUnexpected(u: UnexpectedAnswers): string {
  if (u.total === 0) return 'none';
  const parts = Object.entries(u.byStatus)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([status, count]) => `${status === '0' ? 'no answer' : status} ×${count}`);
  if (u.other > 0) parts.push(`other ×${u.other}`);
  const codes = Object.entries(u.byCode).map(([code, count]) => `${code} ×${count}`);
  return [
    `${u.total}: ${parts.join(', ')}`,
    ...(codes.length > 0 ? [`the app's codes ${codes.join(', ')}`] : []),
    `not from the app ${u.notFromApp}`,
  ].join('; ');
}

export function liveOf(summary: K6Summary): LiveStats | undefined {
  const opened = summary.metrics.ws_opened;
  if (!opened) return undefined;
  const delivery = summary.metrics.ws_delivery_ms;
  return {
    opened: num(opened.passes),
    failedToOpen: num(opened.fails),
    closedEarly: num(summary.metrics.ws_closed_early?.count),
    events: num(summary.metrics.ws_events?.count),
    missed: num(summary.metrics.ws_events_missed?.count),
    delivery: { count: num(summary.metrics.ws_events?.count), ...trend(delivery) },
    ...(summary.metrics.live_served ? { polled: pollOf(summary) } : {}),
  };
}

function pollOf(summary: K6Summary): PollStats {
  const served = summary.metrics.live_served;
  return {
    users: num(summary.metrics.poll_users?.count),
    served: num(served?.passes),
    notServed: num(served?.fails),
    failed: num(summary.metrics.poll_failed?.count),
    events: num(summary.metrics.poll_events?.count),
    delivery: {
      count: num(summary.metrics.poll_events?.count),
      ...trend(summary.metrics.poll_delivery_ms),
    },
    oldest: {
      p95: round(num(summary.metrics.poll_oldest_ms?.['p(95)'])),
      max: round(num(summary.metrics.poll_oldest_ms?.max)),
    },
  };
}

export function spikeOf(summary: K6Summary): SpikeStats | undefined {
  const pageLoad = summary.metrics.page_load_ms;
  if (!pageLoad) return undefined;
  return {
    pageLoad: { count: num(summary.metrics['iterations']?.count), ...trend(pageLoad) },
    networkErrors: num(summary.metrics.network_errors?.count),
  };
}

export function serverStats(samples: readonly Sample[]): ServerStats {
  const max = (pick: (s: Sample) => number) => samples.reduce((m, s) => Math.max(m, pick(s)), 0);
  const cpuSum = samples.reduce((sum, s) => sum + s.cpu, 0);
  return {
    samples: samples.length,
    lagP99: max((s) => s.lagP99),
    lagMax: max((s) => s.lagMax),
    cpuAvg: samples.length === 0 ? 0 : round(cpuSum / samples.length),
    cpuMax: max((s) => s.cpu),
    rssMax: max((s) => s.rss),
    heapMax: max((s) => s.heapUsed),
    externalMax: max((s) => s.external),
    arrayBuffersMax: max((s) => s.arrayBuffers),
    wsBufferedMax: max((s) => s.wsBuffered),
    wsMemoryMax: max((s) => s.wsMemory),
    dbFirst: samples[0]?.dbBytes ?? 0,
    dbLast: samples[samples.length - 1]?.dbBytes ?? 0,
  };
}

// The samples taken while a step ran: [start, start + length), with k6's start in Unix ms
export function samplesBetween(samples: readonly Sample[], from: number, to: number): Sample[] {
  return samples.filter((s) => s.t > from && s.t <= to);
}

export function stressOf(
  summary: K6Summary,
  samples: readonly Sample[],
  steps: readonly number[],
  stepS: number,
  k6Start: number
): StressStep[] {
  return steps.map((rate, i) => {
    const tag = `scenario:stress_${rate}`;
    const from = k6Start + i * stepS * 1000;
    return {
      rate,
      achieved: round(num(summary.metrics[`iterations{${tag}}`]?.count) / stepS),
      latency: latencyOf(summary, tag) ?? { count: 0, p50: 0, p95: 0, p99: 0, max: 0, failed: 0 },
      dropped: num(summary.metrics[`dropped_iterations{${tag}}`]?.count),
      server: serverStats(samplesBetween(samples, from, from + stepS * 1000)),
    };
  });
}

const mb = (bytes: number) => `${round(bytes / 1024 / 1024)} MiB`;
const kb = (bytes: number) => `${round(bytes / 1024)} KiB`;
// A number of MiB for a table cell
const mib = (bytes: number) => Math.round(bytes / 1024 / 1024);
const pct = (share: number) => `${round(share * 100, 2)} %`;

function table(head: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

export function renderMarkdown(result: Result): string {
  const out: string[] = [];
  const settings = Object.entries(result.settings)
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');
  const machine = Object.entries(result.machine)
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');
  out.push(`### ${result.scenario}, ${result.date}`, '', `Settings: ${settings}.`, '');
  out.push(`Machine: ${machine}.`, '');
  if (result.k6Exit !== undefined) {
    out.push(
      `Thresholds: ${result.k6Exit === 0 ? 'all met' : `crossed (k6 exit ${result.k6Exit})`}.`,
      ''
    );
  }

  const endpoints = Object.entries(result.endpoints);
  if (endpoints.length > 0) {
    out.push(
      table(
        ['Request', 'Count', 'p50 ms', 'p95 ms', 'p99 ms', 'max ms', 'Failed'],
        endpoints.map(([name, l]) => [name, l.count, l.p50, l.p95, l.p99, l.max, pct(l.failed)])
      ),
      ''
    );
  }

  if (result.spike) {
    const p = result.spike.pageLoad;
    out.push(
      table(
        ['Pages', 'Whole page p50 ms', 'p95 ms', 'p99 ms', 'last ms', 'No answer'],
        [[p.count, p.p50, p.p95, p.p99, p.max, result.spike.networkErrors]]
      ),
      ''
    );
  }

  if (result.live) {
    const l = result.live;
    out.push(
      table(
        [
          'Sockets open',
          'Not opened',
          'Closed early',
          'Events received',
          'Missed',
          'Delivery p50 ms',
          'p95 ms',
          'p99 ms',
          'max ms',
        ],
        [
          [
            l.opened,
            l.failedToOpen,
            l.closedEarly,
            l.events,
            l.missed,
            l.delivery.p50,
            l.delivery.p95,
            l.delivery.p99,
            l.delivery.max,
          ],
        ]
      ),
      ''
    );
    if (l.polled) {
      const p = l.polled;
      out.push(
        table(
          [
            'Served (socket or polls)',
            'Not served',
            'Polling users',
            'Polls failed',
            'Events polled',
            'Newest event p50 ms',
            'p95 ms',
            'p99 ms',
            'max ms',
            'Oldest event p95 at most ms',
            'max ms',
          ],
          [
            [
              p.served,
              p.notServed,
              p.users,
              p.failed,
              p.events,
              p.delivery.p50,
              p.delivery.p95,
              p.delivery.p99,
              p.delivery.max,
              p.oldest.p95,
              p.oldest.max,
            ],
          ]
        ),
        ''
      );
    }
  }

  if (result.stress) {
    out.push(
      table(
        [
          'Asked px/s',
          'Placed px/s',
          'p50 ms',
          'p95 ms',
          'p99 ms',
          'Failed',
          'Dropped',
          'CPU avg %',
          'Loop lag p99 ms',
          'RSS MiB',
          'Buffers MiB',
          'WS queued MiB',
          'WS memory MiB',
        ],
        result.stress.map((s) => [
          s.rate,
          s.achieved,
          s.latency.p50,
          s.latency.p95,
          s.latency.p99,
          pct(s.latency.failed),
          s.dropped,
          s.server.cpuAvg,
          s.server.lagP99,
          mib(s.server.rssMax),
          mib(s.server.arrayBuffersMax),
          mib(s.server.wsBufferedMax),
          mib(s.server.wsMemoryMax),
        ])
      ),
      ''
    );
  }

  const s = result.server;
  const facts: string[] = [];
  if (result.unexpected) facts.push(`unexpected answers: ${describeUnexpected(result.unexpected)}`);
  if (result.startup) {
    facts.push(`start: ${describeStart(result.startup)}`);
    if (result.startup.restart) facts.push(`restart: ${describeStart(result.startup.restart)}`);
  }
  if (result.snapshot) {
    const z =
      result.snapshot.zstdBytes === undefined ? '' : `, ${kb(result.snapshot.zstdBytes)} zstd`;
    facts.push(
      `snapshot ${kb(result.snapshot.bytes)} (${kb(result.snapshot.gzipBytes)} gzip${z}), served in ${round(result.snapshot.ms)} ms when idle`
    );
  }
  facts.push(
    `server CPU ${s.cpuAvg} % avg, ${s.cpuMax} % max of one core`,
    `event loop lag p99 ≤ ${s.lagP99} ms, max ${s.lagMax} ms`,
    `memory RSS ≤ ${mb(s.rssMax)}, heap ≤ ${mb(s.heapMax)}, external ≤ ${mb(s.externalMax)} (Buffers ${mb(s.arrayBuffersMax)}), queued for WebSockets ≤ ${mb(s.wsBufferedMax)} summed over the clients, ≤ ${mb(s.wsMemoryMax)} in memory`,
    `database ${mb(s.dbFirst)} → ${mb(s.dbLast)} (with WAL)`
  );
  out.push(...facts.map((f) => `- ${f}`), '');
  return out.join('\n');
}
