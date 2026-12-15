import { describe, expect, it } from 'vitest';
import {
  cumulative,
  daysBetween,
  progressSvg,
  sprintStats,
  vilniusDay,
  type JiraSnapshot,
} from './jira-progress.js';

const snapshot: JiraSnapshot = {
  project: 'MP',
  taken: '2026-10-20',
  sprints: [
    {
      name: 'Sprint 0',
      start: '2026-10-02T10:00:00.000Z',
      end: '2026-10-09T10:00:00.000Z',
      completed: '2026-10-09T10:00:00.000Z',
      goal: '',
    },
    {
      name: 'SCRUM Sprint 1',
      start: '2026-10-09T10:00:00.000Z',
      end: '2026-10-16T10:00:00.000Z',
      completed: null,
      goal: 'Walking skeleton',
    },
  ],
  issues: [
    {
      key: 'MP-1',
      type: 'Epic',
      status: 'Done',
      created: '2026-10-02T12:00:00.000+0300',
      resolved: '2026-10-05T12:00:00.000+0300',
      sprints: [],
    },
    {
      key: 'MP-2',
      type: 'Task',
      status: 'Done',
      created: '2026-10-02T12:00:00.000+0300',
      resolved: '2026-10-05T12:00:00.000+0300',
      sprints: ['Sprint 0'],
    },
    {
      key: 'MP-3',
      type: 'Story',
      status: "Won't fix",
      created: '2026-10-03T12:00:00.000+0300',
      resolved: '2026-10-12T12:00:00.000+0300',
      sprints: ['Sprint 0', 'SCRUM Sprint 1'],
    },
    {
      key: 'MP-4',
      type: 'Bug',
      status: 'Done',
      created: '2026-10-10T12:00:00.000+0300',
      resolved: '2026-10-14T12:00:00.000+0300',
      sprints: [],
    },
    {
      key: 'MP-5',
      type: 'Task',
      status: 'To Do',
      created: '2026-10-11T12:00:00.000+0300',
      resolved: null,
      sprints: ['SCRUM Sprint 1'],
    },
  ],
};

describe('jira-progress', () => {
  it('takes the day in Vilnius, not in UTC', () => {
    expect(vilniusDay('2026-10-02T22:30:00.000Z')).toBe('2026-10-03');
    expect(vilniusDay('2026-12-01T21:59:00.000Z')).toBe('2026-12-01');
  });

  it('counts up to and including each day', () => {
    const days = daysBetween('2026-10-01', '2026-10-04');
    expect(days).toEqual(['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04']);
    expect(
      cumulative(['2026-10-03T08:00:00.000+0300', '2026-10-02T08:00:00.000+0300'], days)
    ).toEqual([0, 1, 2, 2]);
  });

  it('counts each sprint without the epics, open sprints up to the snapshot', () => {
    expect(sprintStats(snapshot)).toEqual([
      {
        name: 'Sprint 0',
        days: 7,
        plannedDays: 7,
        open: false,
        inSprint: 2,
        closed: 1,
        dropped: 0,
      },
      {
        name: 'SCRUM Sprint 1',
        days: 11,
        plannedDays: 7,
        open: true,
        inSprint: 2,
        closed: 2,
        dropped: 1,
      },
    ]);
  });

  it('draws both lines with their last values and the launch', () => {
    const svg = progressSvg(snapshot, {
      from: '2026-10-02',
      launch: '2026-10-15',
      note: { day: '2026-10-12', lines: ['a note'] },
    });
    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain('Sukurta 4');
    expect(svg).toContain('Uždaryta 3');
    expect(svg).toContain('Paleidimas 10-15');
    expect(svg).toContain('Sprintas 1');
    expect(svg).toContain('a note');
  });
});
