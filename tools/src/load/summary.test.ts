import { describe, expect, test } from 'vitest';
import type { Sample } from './probe.js';
import {
  describeStart,
  endpointsOf,
  latencyOf,
  liveOf,
  renderMarkdown,
  samplesBetween,
  serverStats,
  spikeOf,
  stressOf,
  unexpectedOf,
  describeUnexpected,
  type K6Summary,
  type Result,
} from './summary.js';

const trend = (med: number, p95: number, p99: number, max: number) => ({
  avg: med,
  min: 0,
  med,
  'p(95)': p95,
  'p(99)': p99,
  max,
});

const SUMMARY: K6Summary = {
  metrics: {
    'http_reqs{name:POST /api/pixels}': { count: 100, rate: 33 },
    'http_req_duration{name:POST /api/pixels}': trend(0.71, 1.14, 1.83, 19.7),
    'http_req_failed{name:POST /api/pixels}': { passes: 1, fails: 99, value: 0.01 },
    'http_reqs{name:GET /api/canvas}': { count: 0, rate: 0 },
    'http_reqs{scenario:stress_50}': { count: 1500, rate: 50 },
    'http_req_duration{scenario:stress_50}': trend(0.5, 1, 2, 3),
    'http_req_failed{scenario:stress_50}': { passes: 0, fails: 1500, value: 0 },
    'iterations{scenario:stress_50}': { count: 1500, rate: 50 },
    'dropped_iterations{scenario:stress_50}': { count: 0, rate: 0 },
    'iterations{scenario:stress_100}': { count: 2700, rate: 90 },
    'dropped_iterations{scenario:stress_100}': { count: 300, rate: 10 },
    ws_opened: { passes: 1998, fails: 2, value: 0.999 },
    ws_events: { count: 5000, rate: 1 },
    ws_events_missed: { count: 0, rate: 0 },
    ws_closed_early: { count: 1, rate: 0 },
    ws_delivery_ms: trend(26, 46, 53, 61),
    page_load_ms: trend(730, 760, 763, 763),
    network_errors: { count: 3, rate: 1 },
    iterations: { count: 2000, rate: 1 },
  },
};

const sample = (t: number, extra: Partial<Sample> = {}): Sample => ({
  t,
  lagP50: 0,
  lagP99: 1,
  lagMax: 2,
  cpu: 10,
  rss: 100,
  heapUsed: 50,
  external: 20,
  arrayBuffers: 10,
  wsBuffered: 0,
  wsMemory: 0,
  dbBytes: 1000,
  ...extra,
});

describe('latencyOf and endpointsOf', () => {
  test('the requests of one tag, rounded', () => {
    expect(latencyOf(SUMMARY, 'name:POST /api/pixels')).toEqual({
      count: 100,
      p50: 0.7,
      p95: 1.1,
      p99: 1.8,
      max: 19.7,
      failed: 0.01,
    });
  });

  test('only the endpoints that were asked', () => {
    expect(Object.keys(endpointsOf(SUMMARY))).toEqual(['POST /api/pixels']);
  });
});

describe('liveOf and spikeOf', () => {
  test('the sockets and what they received', () => {
    expect(liveOf(SUMMARY)).toEqual({
      opened: 1998,
      failedToOpen: 2,
      closedEarly: 1,
      events: 5000,
      missed: 0,
      delivery: { count: 5000, p50: 26, p95: 46, p99: 53, max: 61 },
    });
    expect(spikeOf(SUMMARY)).toEqual({
      pageLoad: { count: 2000, p50: 730, p95: 760, p99: 763, max: 763 },
      networkErrors: 3,
    });
  });

  test('the users who polled when their socket was refused (live --poll)', () => {
    const polled = liveOf({
      metrics: {
        ...SUMMARY.metrics,
        live_served: { passes: 1999, fails: 1, value: 0.9995 },
        poll_users: { count: 529, rate: 1 },
        poll_failed: { count: 3, rate: 0 },
        poll_events: { count: 9000, rate: 30 },
        poll_delivery_ms: trend(310, 640, 900, 1200),
        poll_oldest_ms: trend(3000, 4700, 4900, 5210.4),
      },
    })?.polled;
    expect(polled).toEqual({
      users: 529,
      served: 1999,
      notServed: 1,
      failed: 3,
      events: 9000,
      delivery: { count: 9000, p50: 310, p95: 640, p99: 900, max: 1200 },
      oldest: { p95: 4700, max: 5210.4 },
    });
    expect(liveOf(SUMMARY)?.polled).toBeUndefined();
  });

  test('nothing for a scenario without them', () => {
    expect(liveOf({ metrics: {} })).toBeUndefined();
    expect(spikeOf({ metrics: {} })).toBeUndefined();
  });
});

describe('serverStats', () => {
  test('the worst second and the average CPU', () => {
    const stats = serverStats([
      sample(1, { cpu: 20, lagP99: 5, dbBytes: 1000 }),
      sample(2, { cpu: 40, lagMax: 30, rss: 300, wsBuffered: 4096, wsMemory: 512, dbBytes: 2000 }),
    ]);
    expect(stats).toEqual({
      samples: 2,
      lagP99: 5,
      lagMax: 30,
      cpuAvg: 30,
      cpuMax: 40,
      rssMax: 300,
      heapMax: 50,
      externalMax: 20,
      arrayBuffersMax: 10,
      wsBufferedMax: 4096,
      wsMemoryMax: 512,
      dbFirst: 1000,
      dbLast: 2000,
    });
  });

  test('zeros without samples', () => {
    expect(serverStats([]).cpuAvg).toBe(0);
    expect(serverStats([]).dbLast).toBe(0);
  });
});

describe('stressOf', () => {
  test('every step with the samples taken while it ran', () => {
    const samples = [sample(1000), sample(31_000, { cpu: 50 }), sample(32_000, { cpu: 90 })];
    expect(samplesBetween(samples, 0, 30_000)).toEqual([samples[0]]);
    const [first, second] = stressOf(SUMMARY, samples, [50, 100], 30, 0);
    expect(first).toMatchObject({ rate: 50, achieved: 50, dropped: 0 });
    expect(first.latency.p95).toBe(1);
    expect(first.server.cpuAvg).toBe(10);
    // A step k6 could not keep up with: fewer placed than asked, no requests counted
    expect(second).toMatchObject({ rate: 100, achieved: 90, dropped: 300 });
    expect(second.latency.count).toBe(0);
    expect(second.server.cpuAvg).toBe(70);
  });
});

describe('renderMarkdown', () => {
  test('the tables of every part a run has', () => {
    const result: Result = {
      scenario: 'live',
      date: '2026-12-13 21:00 UTC',
      settings: { users: 2000, share: 1 },
      machine: { cpu: 'Test CPU', cores: 1 },
      startup: {
        canvasLoadMs: 192.4,
        lastEventId: 1_000_000,
        canvasSavedUpTo: null,
        canvasReplayedEvents: 1_000_000,
      },
      snapshot: { bytes: 39_000, gzipBytes: 11_500, zstdBytes: 12_000, ms: 2.5 },
      k6Exit: 99,
      endpoints: endpointsOf(SUMMARY),
      spike: spikeOf(SUMMARY),
      live: liveOf(SUMMARY),
      stress: stressOf(SUMMARY, [], [50], 30, 0),
      server: serverStats([sample(1, { rss: 200 * 1024 * 1024, wsBuffered: 3 * 1024 * 1024 })]),
    };
    const markdown = renderMarkdown(result);
    expect(markdown).toContain('### live, 2026-12-13 21:00 UTC');
    expect(markdown).toContain('Settings: users 2000, share 1.');
    expect(markdown).toContain('Thresholds: crossed (k6 exit 99).');
    expect(markdown).toContain('| POST /api/pixels | 100 | 0.7 | 1.1 | 1.8 | 19.7 | 1 % |');
    expect(markdown).toContain('| 2000 | 730 | 760 | 763 | 763 | 3 |');
    expect(markdown).toContain('| 1998 | 2 | 1 | 5000 | 0 | 26 | 46 | 53 | 61 |');
    expect(markdown).toContain('| 50 | 50 | 0.5 | 1 | 2 | 0 % | 0 |');
    expect(markdown).toContain('start: canvas from the whole log, 1000000 events, in 192 ms');
    expect(markdown).not.toContain('restart:');
    expect(markdown).toContain('snapshot 38.1 KiB (11.2 KiB gzip, 11.7 KiB zstd)');
    expect(markdown).toContain('memory RSS ≤ 200 MiB');
    expect(markdown).toContain('queued for WebSockets ≤ 3 MiB summed over the clients');
    expect(markdown).toContain('| RSS MiB | Buffers MiB | WS queued MiB | WS memory MiB |');
  });

  test('startup: the start on the whole log and the restart from the saved canvas', () => {
    const markdown = renderMarkdown({
      scenario: 'startup',
      date: 'd',
      settings: {},
      machine: {},
      endpoints: {},
      server: serverStats([]),
      startup: {
        canvasLoadMs: 2412.6,
        lastEventId: 10_000_000,
        canvasSavedUpTo: null,
        canvasReplayedEvents: 10_000_000,
        restart: {
          canvasLoadMs: 1.4,
          lastEventId: 10_000_000,
          canvasSavedUpTo: 10_000_000,
          canvasReplayedEvents: 0,
        },
      },
    });
    expect(markdown).toContain('- start: canvas from the whole log, 10000000 events, in 2413 ms');
    expect(markdown).toContain(
      '- restart: canvas from the one saved at event 10000000 and 0 events after it in 1.4 ms'
    );
  });

  test('describeStart of a server that reports only the old fields', () => {
    expect(describeStart({ canvasLoadMs: 240, lastEventId: 1_000_000 })).toBe(
      'canvas from the whole log, 1000000 events, in 240 ms'
    );
  });

  test('thresholds that were met, and a run without k6', () => {
    const base = { scenario: 'startup', date: 'd', settings: {}, machine: {}, endpoints: {} };
    const server = serverStats([]);
    expect(renderMarkdown({ ...base, k6Exit: 0, server })).toContain('Thresholds: all met.');
    expect(renderMarkdown({ ...base, server })).not.toContain('Thresholds');
  });
});

describe('unexpectedOf', () => {
  test('the unexpected answers by status and code, the unlisted ones as other', () => {
    const u = unexpectedOf({
      metrics: {
        unexpected_answers: { count: 150, rate: 1 },
        'unexpected_answers{status:429}': { count: 139, rate: 1 },
        'unexpected_answers{status:503}': { count: 9, rate: 0 },
        'unexpected_answers{status:500}': { count: 0, rate: 0 },
        'unexpected_answers{code:cooldown}': { count: 139, rate: 1 },
        'unexpected_answers{code:locked}': { count: 0, rate: 0 },
        'unexpected_answers{from:elsewhere}': { count: 9, rate: 0 },
      },
    });
    expect(u).toEqual({
      total: 150,
      byStatus: { '429': 139, '503': 9 },
      other: 2,
      byCode: { cooldown: 139 },
      notFromApp: 9,
    });
    expect(describeUnexpected(u!)).toBe(
      "150: 429 ×139, 503 ×9, other ×2; the app's codes cooldown ×139; not from the app 9"
    );
  });

  test('none, and nothing for a summary from before the metric', () => {
    const none = unexpectedOf({ metrics: { unexpected_answers: { count: 0, rate: 0 } } });
    expect(describeUnexpected(none!)).toBe('none');
    expect(unexpectedOf({ metrics: {} })).toBeUndefined();
  });

  test('no answer at all is status 0', () => {
    const u = unexpectedOf({
      metrics: {
        unexpected_answers: { count: 3, rate: 0 },
        'unexpected_answers{status:0}': { count: 3, rate: 0 },
      },
    });
    expect(describeUnexpected(u!)).toBe('3: no answer ×3; not from the app 0');
  });
});
