// The load scenarios of MP-66 for k6 (https://k6.io), started by `npm run load -- <scenario>`
// (tools/src/load/run.ts, docs/load-test.md). Run against the load server, which takes
// `Authorization: Bearer load-<n>` as user n instead of a Clerk session.
//
//   steady  every active user loads the page once, then places one pixel per PERIOD_S seconds
//   spike   every user loads the page at the same moment (after a deploy)
//   live    every user keeps the WebSocket open while the active ones place pixels; with
//           POLL=1 a user whose socket is refused polls GET /api/events instead (MP-163)
//   stress  pixels without a cooldown, in steps of a growing rate, to find the first limit
//
// Settings come as -e NAME=value (run.ts passes them): BASE_URL, SCENARIO, USERS, SHARE,
// DURATION, STEPS, STEP_S, WS (stress with the sockets of live), SOCKETS, WS_PER_VU,
// DELIVERY_P95_MS, SPIKE_COLD, POLL.
import http from 'k6/http';
import exec from 'k6/execution';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { setTimeout } from 'k6/timers';
import { WebSocket } from 'k6/websockets';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:3100';
const SCENARIO = __ENV.SCENARIO || 'steady';
const USERS = Number(__ENV.USERS || 2000);
// The share of the users who place pixels (1 = everybody, all the time)
const SHARE = Number(__ENV.SHARE || 1);
const ACTIVE = Math.max(1, Math.round(USERS * SHARE));
const DURATION = __ENV.DURATION || '3m';
// One pixel per user per this many seconds: just above the cooldown of 60 s, so that the
// scheduling jitter of k6 does not make a placement come a moment too early (2000 users: 32.8
// pixels a second)
const PERIOD_S = 61;
// stress: the rates in pixels a second, each held for STEP_S seconds
const STEPS = (__ENV.STEPS || '50,100,200,400,800,1600').split(',').map(Number);
const STEP_S = Number(__ENV.STEP_S || 30);
// spike: 1 lets every user open the TCP connection at the moment of the spike too. By default
// the connections are opened first, spread over a few seconds, and all the pages load at the
// same moment: in production Caddy accepts the browsers' connections (deploy/Caddyfile) and
// reaches the backend through connections of its own, so a burst of new TCP connections is
// Caddy's to take, not the backend's (docs/load-test.md)
const SPIKE_COLD = __ENV.SPIKE_COLD === '1';
const SPIKE_CONNECT_S = 3;
// Within the 5 s an idle keep-alive connection stays open on the server (Node's default)
const SPIKE_AT_S = SPIKE_CONNECT_S + 1;
// live: delivery p95 must stay under this (NFR-1: 5 s; MP-88 asks 1 s of 50 connections)
const DELIVERY_P95_MS = Number(__ENV.DELIVERY_P95_MS || 5000);
// live, stress --ws: how many users hold the WebSocket open (WS_MAX_CONNECTIONS is 2000)
const SOCKETS = Math.min(USERS, Number(__ENV.SOCKETS || USERS));
// live: WebSockets opened by one k6 VU (a VU with one socket each would cost k6 more memory)
const WS_PER_VU = Number(__ENV.WS_PER_VU || 20);
// live: the pixels start once the sockets are open
const WS_RAMP_S = 20;
// live: a user whose socket is refused polls GET /api/events instead, as the page does after
// three refusals (frontend/src/live.ts), every half to all of POLL_MS (its DEFAULT_POLL_MS)
const POLL = __ENV.POLL === '1';
const POLL_MS = 4000;

const ENDPOINTS = [
  'GET /api/events',
  'GET /api/auth/me',
  'GET /api/palette',
  'GET /api/canvas/size',
  'GET /api/canvas',
  'GET /api/cooldown',
  'POST /api/pixels',
];

// Delay from storing a pixel (its timestamp in the log) to a page receiving it, measured on
// the last event of each batch: earlier events of a batch waited up to WS_BATCH_MS longer
// spike: from the moment of the spike until this user had everything the page asks for
const pageLoad = new Trend('page_load_ms', true);
const wsDelivery = new Trend('ws_delivery_ms', true);
// The server's clock minus this machine's (run.ts measures it; 0 when they share the clock):
// the timestamps of events are the server's
const CLOCK_OFFSET_MS = Number(__ENV.CLOCK_OFFSET_MS || 0);
// Requests without any answer (status 0): the connection was refused or reset
const networkErrors = new Counter('network_errors');
// Answers other than the expected one, tagged with their status, the app's error code (the
// "code" of its JSON body, e.g. cooldown) and from:elsewhere when the body is not the app's
// JSON (a page of Cloudflare or Caddy). Only the tags listed here get a line in the summary
// (a threshold on each, see thresholds()); summary.ts counts the rest as other.
const unexpected = new Counter('unexpected_answers');
const UNEXPECTED_STATUSES = [
  0, 400, 401, 403, 404, 408, 409, 413, 423, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524,
];
const APP_CODES = [
  'banned',
  'cooldown',
  'forbidden',
  'forbidden_origin',
  'history_changed',
  'internal',
  'invalid_request',
  'locked',
  'request_id_reused',
  'unauthenticated',
];
const wsEvents = new Counter('ws_events');
// Events a page did not get: a hole between two batches it received
const wsMissed = new Counter('ws_events_missed');
const wsOpened = new Rate('ws_opened');
// A socket the server closed before the end of the test
const wsClosedEarly = new Counter('ws_closed_early');
// live with POLL=1: every user gets the updates, by socket or by polling
const liveServed = new Rate('live_served');
// The users that poll (their first poll was answered) and the polls without a 200
const pollUsers = new Counter('poll_users');
const pollFailed = new Counter('poll_failed');
const pollEvents = new Counter('poll_events');
// The age of the newest event of an answer, and the time since the previous poll was asked:
// every event of the answer went out to the sockets after that (or at most one batch, 100 ms,
// before), so it bounds the wait of the oldest from above
const pollDelivery = new Trend('poll_delivery_ms', true);
const pollOldest = new Trend('poll_oldest_ms', true);

function durationSeconds(text) {
  const match = /^(\d+)(s|m)$/.exec(text);
  if (!match) throw new Error(`DURATION must be like 90s or 3m, not ${text}`);
  return Number(match[1]) * (match[2] === 'm' ? 60 : 1);
}

// stress with WS=1: the steps run while every user has the page open
const STRESS_WS = SCENARIO === 'stress' && __ENV.WS === '1';
// When the placing starts: once the sockets are open, if there are any
const PLACING_AT_S = SCENARIO === 'live' || STRESS_WS ? WS_RAMP_S : 0;

// How long the placing lasts: the sockets stay open for it
function placingSeconds() {
  return SCENARIO === 'stress' ? STEPS.length * STEP_S : durationSeconds(DURATION);
}

function sockets() {
  return {
    executor: 'per-vu-iterations',
    exec: 'live',
    vus: Math.ceil(SOCKETS / WS_PER_VU),
    iterations: 1,
    maxDuration: `${placingSeconds() + WS_RAMP_S + 60}s`,
  };
}

function scenarios() {
  const steady = (extra = {}) => ({
    executor: 'constant-arrival-rate',
    exec: 'steady',
    rate: ACTIVE,
    timeUnit: `${PERIOD_S}s`,
    duration: DURATION,
    preAllocatedVUs: 50,
    maxVUs: 1000,
    ...extra,
  });
  switch (SCENARIO) {
    case 'steady':
      return { steady: steady() };
    case 'spike':
      return {
        spike: {
          executor: 'per-vu-iterations',
          exec: 'spike',
          vus: USERS,
          iterations: 1,
          maxDuration: '3m',
        },
      };
    case 'live':
      return { live: sockets(), steady: steady({ startTime: `${PLACING_AT_S}s` }) };
    case 'stress':
      return Object.fromEntries([
        ...(STRESS_WS ? [['live', sockets()]] : []),
        ...STEPS.map((rate, i) => [
          `stress_${rate}`,
          {
            executor: 'constant-arrival-rate',
            exec: 'stress',
            rate,
            timeUnit: '1s',
            duration: `${STEP_S}s`,
            startTime: `${PLACING_AT_S + i * STEP_S}s`,
            preAllocatedVUs: Math.min(200, rate),
            maxVUs: 2000,
          },
        ]),
      ]);
    default:
      throw new Error(`Unknown SCENARIO ${SCENARIO}`);
  }
}

function thresholds() {
  // A threshold on a tag is also what makes k6 report that tag on its own in the summary
  const t = {};
  for (const name of ENDPOINTS) {
    t[`http_req_duration{name:${name}}`] = ['max>=0'];
    t[`http_req_failed{name:${name}}`] = ['rate>=0'];
    t[`http_reqs{name:${name}}`] = ['count>=0'];
  }
  t.unexpected_answers = ['count>=0'];
  for (const status of UNEXPECTED_STATUSES)
    t[`unexpected_answers{status:${status}}`] = ['count>=0'];
  for (const code of APP_CODES) t[`unexpected_answers{code:${code}}`] = ['count>=0'];
  t['unexpected_answers{from:elsewhere}'] = ['count>=0'];
  if (SCENARIO === 'steady' || SCENARIO === 'live') {
    // The acceptance criteria of MP-66
    t['http_req_duration{name:POST /api/pixels}'] = ['p(95)<100'];
    t['http_req_failed{name:POST /api/pixels}'] = ['rate==0'];
  }
  if (SCENARIO === 'spike') {
    t.page_load_ms = ['max>=0'];
    t.network_errors = ['count>=0'];
  }
  if (SCENARIO === 'live' && POLL) {
    // Cloudflare refuses sockets above about 1400 from one address: those users poll instead
    t.ws_opened = ['rate>=0'];
    t.live_served = ['rate==1'];
    t.poll_users = ['count>=0'];
    t.poll_failed = ['count>=0'];
    t.poll_events = ['count>=0'];
    t.poll_delivery_ms = [`p(95)<${DELIVERY_P95_MS}`];
    t.poll_oldest_ms = ['max>=0'];
    t.ws_events_missed = ['count==0'];
    t.ws_delivery_ms = [`p(95)<${DELIVERY_P95_MS}`];
  } else if (SCENARIO === 'live' || STRESS_WS) {
    t.ws_opened = ['rate==1'];
    t.ws_events_missed = ['count==0'];
    // NFR-1: a pixel is seen by the others within 5 s (p95)
    t.ws_delivery_ms = [`p(95)<${DELIVERY_P95_MS}`];
  }
  if (SCENARIO === 'stress') {
    for (const rate of STEPS) {
      t[`http_req_duration{scenario:stress_${rate}}`] = ['max>=0'];
      t[`http_req_failed{scenario:stress_${rate}}`] = ['rate>=0'];
      t[`http_reqs{scenario:stress_${rate}}`] = ['count>=0'];
      t[`iterations{scenario:stress_${rate}}`] = ['count>=0'];
      t[`dropped_iterations{scenario:stress_${rate}}`] = ['count>=0'];
    }
  }
  return t;
}

export const options = {
  scenarios: scenarios(),
  thresholds: thresholds(),
  summaryTrendStats: ['avg', 'min', 'med', 'p(95)', 'p(99)', 'max'],
  // Only the sizes count, not the bodies: 2000 copies of the canvas would fill k6's memory
  discardResponseBodies: true,
  userAgent: 'mifplace-load/1.0 (k6)',
};

// Every user comes from one address, as a lecture hall behind one campus NAT and as Cloudflare
// sees the run on the VM: the signed-in requests count per user, not per IP (MP-167). The
// server trusts X-Forwarded-For from the runner (TRUST_PROXY), as it trusts Caddy.
const CLIENT_IP = '10.0.0.1';

function headers(n) {
  return {
    Authorization: `Bearer load-${n}`,
    'X-Forwarded-For': CLIENT_IP,
    Origin: BASE,
    // As a browser: through Caddy the snapshot comes compressed (k6 asks for nothing by itself)
    'Accept-Encoding': 'gzip, deflate, br, zstd',
  };
}

let errorsShown = 0;

// The checks of one answer; a request without an answer is counted and its error shown
// (the first few of each VU)
function expect(response, label, status) {
  if (response.status === 0) {
    networkErrors.add(1);
    if (errorsShown < 1 && exec.vu.idInTest % 100 === 1) {
      errorsShown += 1;
      console.warn(`${label}: no answer: ${response.error}`);
    }
  }
  check(response, { [`${label} ${status}`]: (r) => r.status === status });
  if (response.status !== status) unexpected.add(1, unexpectedTags(response));
}

// What an unexpected answer was: its status, the app's error code if the body was kept
// (responseType 'text') and is the app's JSON, and whether it came from elsewhere
function unexpectedTags(response) {
  const tags = { status: String(response.status) };
  if (response.status === 0) return tags;
  if (!/json/i.test(response.headers['Content-Type'] || '')) {
    tags.from = 'elsewhere';
    return tags;
  }
  if (typeof response.body === 'string') {
    try {
      const code = JSON.parse(response.body).code;
      if (typeof code === 'string') tags.code = code;
    } catch {
      // Not JSON after all: the status says enough
    }
  }
  return tags;
}

function get(n, path) {
  return {
    method: 'GET',
    url: `${BASE}${path}`,
    params: { headers: headers(n), tags: { name: `GET ${path}` } },
  };
}

// What the page asks when it opens (frontend/src/App.vue, CanvasPage.vue): who is signed
// in, then the palette, the size, the canvas and the cooldown, together as a browser does, or
// one after the other over the one connection the user has (parallel false)
function loadPage(n, parallel = true) {
  const me = http.get(`${BASE}/api/auth/me`, get(n, '/api/auth/me').params);
  expect(me, 'auth/me', 200);
  const requests = [
    get(n, '/api/palette'),
    get(n, '/api/canvas/size'),
    get(n, '/api/canvas'),
    get(n, '/api/cooldown'),
  ];
  const [palette, size, canvas, cooldown] = parallel
    ? http.batch(requests)
    : requests.map((r) => http.get(r.url, r.params));
  expect(palette, 'palette', 200);
  expect(size, 'size', 200);
  expect(canvas, 'canvas', 200);
  expect(cooldown, 'cooldown', 200);
}

let sequence = 0;

function placePixel(n, cells) {
  // A new id for every pixel, as the page sends (MP-71): 16 to 64 letters, digits, - or _
  sequence += 1;
  const requestId = `k6-${exec.vu.idInTest}-${sequence}-${Date.now()}`.padEnd(16, '0');
  const body = JSON.stringify({
    pos: Math.floor(Math.random() * cells),
    colorIndex: Math.floor(Math.random() * 8),
    requestId,
  });
  const response = http.post(`${BASE}/api/pixels`, body, {
    headers: { ...headers(n), 'Content-Type': 'application/json' },
    tags: { name: 'POST /api/pixels' },
    // The body says why a pixel was refused (code cooldown, locked, …): a few hundred bytes
    responseType: 'text',
  });
  expect(response, 'pixel', 201);
}

export function setup() {
  const size = http.get(`${BASE}/api/canvas/size`, {
    headers: headers(0),
    responseType: 'text',
  });
  if (size.status !== 200) throw new Error(`GET /api/canvas/size: ${size.status}`);
  const { width, height } = JSON.parse(size.body);
  // live with POLL=1: where the polls start (the page polls from its snapshot)
  let checkpoint;
  if (SCENARIO === 'live' && POLL) {
    const canvas = http.get(`${BASE}/api/canvas`, { headers: headers(0), responseType: 'text' });
    if (canvas.status !== 200) throw new Error(`GET /api/canvas: ${canvas.status}`);
    const { eventId, timestamp } = JSON.parse(canvas.body);
    checkpoint = { eventId, timestamp };
  }
  // When the test and the placing start, for the samples of each stress step (run.ts)
  console.log(`@k6start ${Date.now()} ${PLACING_AT_S * 1000}`);
  return { cells: width * height, checkpoint };
}

// Iteration i is user i mod ACTIVE: each active user comes once per PERIOD_S, and loads the
// page the first time
export function steady({ cells }) {
  const i = exec.scenario.iterationInTest;
  const n = i % ACTIVE;
  if (i < ACTIVE) loadPage(n);
  placePixel(n, cells);
}

export function spike() {
  const n = exec.scenario.iterationInTest;
  if (SPIKE_COLD) {
    const started = Date.now();
    loadPage(n);
    pageLoad.add(Date.now() - started);
    return;
  }
  // Connect, spread over SPIKE_CONNECT_S, then wait for the common moment
  sleep((n / USERS) * SPIKE_CONNECT_S);
  http.get(`${BASE}/health`, { tags: { name: 'connect' } });
  const at = exec.scenario.startTime + SPIKE_AT_S * 1000;
  sleep(Math.max(0, at - Date.now()) / 1000);
  loadPage(n, false);
  pageLoad.add(Date.now() - at);
}

// The cooldown is off for this one (run.ts): every user places as often as the step asks
export function stress({ cells }) {
  placePixel(exec.scenario.iterationInTest % USERS, cells);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// User n polls GET /api/events from the checkpoint until endAt, as the page does when its
// socket is refused (frontend/src/live.ts)
async function poll(n, from, endAt) {
  let checkpoint = from;
  let served = false;
  // When the last answered poll was asked
  let previousAt;
  while (Date.now() < endAt) {
    const askedAt = Date.now();
    const query = `afterEventId=${checkpoint.eventId}&afterTimestamp=${checkpoint.timestamp}`;
    const response = await http.asyncRequest('GET', `${BASE}/api/events?${query}`, null, {
      headers: headers(n),
      tags: { name: 'GET /api/events' },
      responseType: 'text',
    });
    expect(response, 'events', 200);
    if (response.status !== 200) {
      pollFailed.add(1);
      await wait(POLL_MS);
      continue;
    }
    if (!served) {
      served = true;
      liveServed.add(true);
      pollUsers.add(1);
    }
    const data = JSON.parse(response.body);
    if (data.type !== 'pixels') {
      // A reset: the page would load the snapshot again; here the checkpoint is too far behind
      console.warn(`events: ${data.type} for user ${n}`);
      break;
    }
    if (data.pixels.length > 0) {
      const now = Date.now() + CLOCK_OFFSET_MS;
      pollDelivery.add(now - data.timestamp);
      if (previousAt !== undefined) pollOldest.add(Date.now() - previousAt);
      pollEvents.add(data.pixels.length);
      const firstId = data.pixels[0][0];
      if (firstId > checkpoint.eventId + 1) wsMissed.add(firstId - checkpoint.eventId - 1);
      checkpoint = { eventId: data.eventId, timestamp: data.timestamp };
    }
    previousAt = askedAt;
    await wait(POLL_MS * (0.5 + Math.random() * 0.5));
  }
  if (!served) liveServed.add(false);
}

// WS_PER_VU users per VU, each with a socket open for the whole test. Ends when all are closed.
// With POLL=1 a user whose socket is refused polls instead, until the same end.
export function live({ checkpoint } = {}) {
  // One iteration per VU: its number in the scenario picks the users (VU ids count the VUs
  // of every scenario, so they would not start at 1 when other scenarios run too)
  const first = exec.scenario.iterationInTest * WS_PER_VU;
  const last = Math.min(SOCKETS, first + WS_PER_VU);
  const wsBase = BASE.replace(/^http/, 'ws');
  const openMs = (placingSeconds() + WS_RAMP_S + 10) * 1000;
  const endAt = exec.scenario.startTime + openMs;
  for (let n = first; n < last; n++) {
    let lastEventId;
    // connecting → open → closed, or connecting → closed when the server refused it
    let state = 'connecting';
    let ending = false;
    const socket = new WebSocket(`${wsBase}/api/ws`, null, { headers: headers(n) });
    socket.onopen = () => {
      state = 'open';
      wsOpened.add(true);
      if (POLL) liveServed.add(true);
      setTimeout(() => {
        ending = true;
        socket.close();
      }, openMs);
    };
    socket.onmessage = (message) => {
      const data = JSON.parse(message.data);
      if (data.type !== 'pixels') return;
      wsDelivery.add(Date.now() + CLOCK_OFFSET_MS - data.timestamp);
      wsEvents.add(data.pixels.length);
      const firstId = data.pixels[0][0];
      if (lastEventId !== undefined && firstId > lastEventId + 1) {
        wsMissed.add(firstId - lastEventId - 1);
      }
      lastEventId = data.eventId;
    };
    const closed = () => {
      if (state === 'connecting') {
        wsOpened.add(false);
        if (POLL) void poll(n, checkpoint, endAt);
      } else if (state === 'open' && !ending) wsClosedEarly.add(1);
      state = 'closed';
    };
    socket.onerror = closed;
    socket.onclose = closed;
  }
}
