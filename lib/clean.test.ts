import { describe, expect, it } from 'vitest';
import source from '../data/service-usage.json';
import { cleanUsage, type UsageRow } from './clean';
import { buildDashboard } from './usage';

const sample: UsageRow = {
  date: '2026-10-02',
  service: 'Payments-API',
  region: 'ap-south-1',
  requests: 100,
  errors: 3,
  p95_ms: 100,
  cost_usd: 12.40,
};

describe('cleanUsage', () => {
  it('removes exact duplicates, preserves distinct source rows, and sorts by date', () => {
    const earlier = { ...sample, date: '2026-10-01' };
    const differentCase = { ...sample, service: 'payments-api' };
    const input = Object.freeze([Object.freeze(sample), { ...sample }, differentCase, earlier]);
    const { rows, dataNotes } = cleanUsage(input);

    expect(rows).toEqual([earlier, sample, differentCase].map(row => ({ ...row, service: 'payments-api' })));
    expect(dataNotes).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'duplicates', count: 1 }),
      expect.objectContaining({ code: 'normalizedServices', count: 2 }),
    ]));
    expect(input[0].service).toBe('Payments-API');
  });

  it('preserves null latency and distinguishes it from a reported zero', () => {
    const { rows, dataNotes } = cleanUsage([
      { ...sample, p95_ms: null },
      { ...sample, p95_ms: 0 },
    ]);

    expect(rows.map(row => row.p95_ms)).toEqual([null, 0]);
    expect(dataNotes.find(note => note.code === 'missingLatency')?.count).toBe(1);
  });

  it('excludes negative cost from totals while retaining traffic', () => {
    const { rows, dataNotes } = cleanUsage([
      sample,
      { ...sample, requests: 80, errors: 2, cost_usd: -2.50 },
    ]);
    const { summary } = buildDashboard(rows, { service: 'payments-api', from: sample.date, to: sample.date });

    expect(rows.map(row => row.cost_usd)).toEqual([12.40, null]);
    expect(summary).toMatchObject({ cost: 12.40, missingCosts: 1, requests: 180, errors: 5 });
    expect(dataNotes.find(note => note.code === 'excludedCosts')?.count).toBe(1);
  });

  it('flags the suspected October 19 label and retains the row under its normalized name', () => {
    const { rows, dataNotes } = cleanUsage(source);
    const suspect = rows.find(row => row.date === '2026-10-19' && row.requests === 588035);

    expect(suspect?.service).toBe('payments-api');
    expect(dataNotes.find(note => note.code === 'suspectedMislabels')).toMatchObject({
      count: 1,
      label: expect.stringContaining('2026-10-19'),
      detail: expect.stringContaining('web-gateway'),
    });
  });
});
