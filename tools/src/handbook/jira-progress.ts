/* The Jira chart of the handbook: work items created and closed, day by day, over the sprints.

     npm run handbook:jira    writes docs/handbook/assets/jira-progress.svg from docs/handbook/sources/jira.json
                              and prints the numbers of the sprint table in chapters/project.md

   The data is a snapshot of project MP taken by hand from Jira (no network here): every work item
   with its type, status, dates and sprints, and the sprints of the board. Epics are left out: they
   group work, they are not work. Closed means resolved, done or not ("Won't fix" too). Days are
   Vilnius days. The chart takes the look of the book (theme/handbook.css) and is put into the page
   as it is, so its text is set in the book's fonts. */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface JiraSprint {
  name: string;
  start: string;
  /** The planned end */
  end: string;
  /** Null while the sprint is open */
  completed: string | null;
  goal: string;
}

export interface JiraIssue {
  key: string;
  type: string;
  status: string;
  created: string;
  resolved: string | null;
  sprints: string[];
}

export interface JiraSnapshot {
  project: string;
  /** The day the snapshot was taken, YYYY-MM-DD */
  taken: string;
  sprints: JiraSprint[];
  issues: JiraIssue[];
}

export interface SprintStats {
  name: string;
  /** Calendar days in Vilnius from the start to the close, or to the snapshot while open */
  days: number;
  /** The planned length, rounded to whole days */
  plannedDays: number;
  open: boolean;
  /** Work items that were in the sprint at any time */
  inSprint: number;
  /** Work items closed between the start and the close, in the sprint or not */
  closed: number;
  /** Of those, closed as anything but Done */
  dropped: number;
}

const DAY = 86_400_000;

/** The Vilnius day of a Jira timestamp, YYYY-MM-DD */
export function vilniusDay(timestamp: string): string {
  return new Date(timestamp).toLocaleDateString('sv-SE', { timeZone: 'Europe/Vilnius' });
}

export function workItems(snapshot: JiraSnapshot): JiraIssue[] {
  return snapshot.issues.filter((issue) => issue.type !== 'Epic');
}

/** Every day from `from` to `to`, both included */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

/** How many of `timestamps` fall on or before each day */
export function cumulative(timestamps: string[], days: string[]): number[] {
  const sorted = timestamps.map(vilniusDay).sort();
  let k = 0;
  return days.map((day) => {
    while (k < sorted.length && sorted[k] <= day) k++;
    return k;
  });
}

export function sprintStats(snapshot: JiraSnapshot): SprintStats[] {
  const items = workItems(snapshot);
  const takenEnd = Date.parse(`${snapshot.taken}T23:59:59+02:00`);
  return snapshot.sprints.map((sprint) => {
    const start = Date.parse(sprint.start);
    const stop = sprint.completed ? Date.parse(sprint.completed) : takenEnd;
    const closedIn = items.filter((issue) => {
      if (!issue.resolved) return false;
      const at = Date.parse(issue.resolved);
      return at >= start && at < stop;
    });
    return {
      name: sprint.name,
      days:
        (Date.parse(sprint.completed ? vilniusDay(sprint.completed) : snapshot.taken) -
          Date.parse(vilniusDay(sprint.start))) /
        DAY,
      plannedDays: Math.round((Date.parse(sprint.end) - start) / DAY),
      open: !sprint.completed,
      inSprint: items.filter((issue) => issue.sprints.includes(sprint.name)).length,
      closed: closedIn.length,
      dropped: closedIn.filter((issue) => issue.status !== 'Done').length,
    };
  });
}

const ink = '#2b0016';
const text = '#221c1f';
const muted = '#6b5f65';
const rule = '#e8dde2';
const tint = '#fbeef4';
const stage = '#7a003f';
const created = '#9a8f95';

export interface ChartOptions {
  from: string;
  /** The day of the launch, a dashed line */
  launch: string;
  /** A note on one day of the closed line */
  note?: { day: string; lines: string[] };
}

export function progressSvg(snapshot: JiraSnapshot, options: ChartOptions): string {
  const items = workItems(snapshot);
  const days = daysBetween(options.from, snapshot.taken);
  const made = cumulative(
    items.map((issue) => issue.created),
    days
  );
  const closed = cumulative(
    items.flatMap((issue) => (issue.resolved ? [issue.resolved] : [])),
    days
  );

  const [width, height] = [760, 330];
  const [left, right, top, bottom] = [44, 92, 34, 40];
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const yMax = Math.ceil((Math.max(...made) + 5) / 25) * 25;
  const index = (day: string) => (Date.parse(day) - Date.parse(days[0])) / DAY;
  const x = (day: string) => left + (plotW * index(day)) / (days.length - 1);
  const y = (value: number) => top + plotH * (1 - value / yMax);
  const f = (n: number) => n.toFixed(1);
  const step = (values: number[]) =>
    values
      .flatMap((value, i) => {
        const point = `${f(x(days[i]))},${f(y(value))}`;
        return i === 0 ? [point] : [`${f(x(days[i]))},${f(y(values[i - 1]))}`, point];
      })
      .join(' ');

  const parts: string[] = [];
  const clamp = (day: string) =>
    day < days[0] ? days[0] : day > days[days.length - 1] ? days[days.length - 1] : day;
  snapshot.sprints.forEach((sprint, i) => {
    const a = x(clamp(vilniusDay(sprint.start)));
    const b = x(clamp(sprint.completed ? vilniusDay(sprint.completed) : snapshot.taken));
    const number = /\d+/.exec(sprint.name)?.[0] ?? String(i);
    const label = b - a > 70 ? `Sprintas ${number}` : number;
    parts.push(
      `<rect x="${f(a)}" y="${top}" width="${f(b - a)}" height="${plotH}" fill="${i % 2 ? '#ffffff' : tint}"/>`,
      `<text x="${f((a + b) / 2)}" y="${top - 8}" text-anchor="middle" fill="${muted}">${label}</text>`
    );
  });
  for (let v = 0; v <= yMax; v += 25) {
    parts.push(
      `<line x1="${left}" x2="${left + plotW}" y1="${f(y(v))}" y2="${f(y(v))}" stroke="${rule}"/>`,
      `<text x="${left - 6}" y="${f(y(v) + 4)}" text-anchor="end" fill="${muted}">${v}</text>`
    );
  }
  // A tick every Monday
  for (const day of days.filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1)) {
    parts.push(
      `<line x1="${f(x(day))}" x2="${f(x(day))}" y1="${top + plotH}" y2="${top + plotH + 4}" stroke="${created}"/>`,
      `<text x="${f(x(day))}" y="${top + plotH + 16}" text-anchor="middle" fill="${muted}">${day.slice(5)}</text>`
    );
  }
  parts.push(
    `<line x1="${left}" x2="${left + plotW}" y1="${top + plotH}" y2="${top + plotH}" stroke="${created}"/>`
  );
  const launch = x(options.launch);
  parts.push(
    `<line x1="${f(launch)}" x2="${f(launch)}" y1="${top}" y2="${top + plotH}" stroke="${ink}" stroke-dasharray="3 3"/>`,
    `<text x="${f(launch - 4)}" y="${top + plotH - 8}" text-anchor="end" fill="${ink}">Paleidimas ${options.launch.slice(5)}</text>`
  );
  if (options.note) {
    const nx = x(options.note.day);
    const ny = y(closed[index(options.note.day)]);
    const ty = y(yMax * 0.2);
    parts.push(
      `<line x1="${f(nx)}" y1="${f(ny + 4)}" x2="${f(nx - 20)}" y2="${f(ty)}" stroke="${muted}"/>`,
      ...options.note.lines.map(
        (line, i) =>
          `<text x="${f(nx - 20)}" y="${f(ty + 14 * (i + 1))}" text-anchor="end" fill="${muted}">${line}</text>`
      )
    );
  }
  const end = x(days[days.length - 1]);
  parts.push(
    `<polyline points="${step(made)}" fill="none" stroke="${created}" stroke-width="2"/>`,
    `<polyline points="${step(closed)}" fill="none" stroke="${stage}" stroke-width="2"/>`,
    `<text x="${f(end + 6)}" y="${f(y(made[made.length - 1]) + 4)}" fill="${text}">Sukurta ${made[made.length - 1]}</text>`,
    `<text x="${f(end + 6)}" y="${f(y(closed[closed.length - 1]) + 4)}" fill="${text}">Uždaryta ${closed[closed.length - 1]}</text>`
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" class="chart" viewBox="0 0 ${width} ${height}" font-size="11" role="img" aria-label="Sukurtos ir uždarytos Jira užduotys">\n${parts.join('\n')}\n</svg>\n`;
}

const root = path.resolve(fileURLToPath(import.meta.url), '../../../..');

function main(): void {
  const bookDir = path.join(root, 'docs/handbook');
  const snapshot = JSON.parse(
    readFileSync(path.join(bookDir, 'sources/jira.json'), 'utf8')
  ) as JiraSnapshot;
  // The day Jira was tidied up after the sign-in was merged (#82): closed in a few minutes
  const tidyDay = '2026-11-27';
  const tidied = workItems(snapshot).filter(
    (issue) => issue.resolved && vilniusDay(issue.resolved) === tidyDay
  ).length;
  const svg = progressSvg(snapshot, {
    from: vilniusDay(snapshot.sprints[0].start),
    launch: '2026-12-12',
    note: {
      day: tidyDay,
      lines: [`${tidyDay.slice(5)}: ${tidied} užduočių uždaryta`, 'per kelias minutes'],
    },
  });
  const out = path.join(bookDir, 'assets/jira-progress.svg');
  writeFileSync(out, svg);
  console.log(`${path.relative(root, out)}: ${workItems(snapshot).length} work items`);
  console.table(sprintStats(snapshot));
  const noSprint = workItems(snapshot).filter((issue) => issue.sprints.length === 0);
  console.log(`In no sprint: ${noSprint.length}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
