import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanUsage, buildDashboard, isDate } from './lib/usage';
import source from './service-usage.json';

test('cleans the supplied snapshot while preserving usable fields', () => {
  const { rows, quality } = cleanUsage(source);
  assert.equal(rows.length, 240);
  assert.equal(new Set(rows.map(row => row.service)).size, 8);
  assert.deepEqual(quality, {
    duplicates: 1, normalizedServices: 1, missingLatency: 2, excludedCosts: 1, invalidRows: 0
  });
  const search = rows.find(row => row.service === 'search' && row.date === '2026-10-09');
  assert.ok(search);
  assert.equal(search.cost_usd, null);
  assert.equal(search.requests, 273809);
  assert.equal(search.errors, 1695);
  const media = rows.find(row => row.service === 'media-resize' && row.date === '2026-10-05');
  assert.ok(media);
  assert.equal(media.p95_ms, null);
});

test('uses inclusive filters and weights the error rate by requests', () => {
  const { rows } = cleanUsage(source);
  const report = buildDashboard(rows, { service: 'search', from: '2026-10-08', to: '2026-10-09' });
  assert.deepEqual(report.daily.map(row => row.date), ['2026-10-08', '2026-10-09']);
  assert.ok(report.rows.every(row => row.service === 'search'));
  const [first, second] = report.rows;
  assert.equal(report.summary.errorRate, (first.errors + second.errors) / (first.requests + second.requests));
  assert.equal(report.summary.cost, first.cost_usd);
  assert.equal(report.summary.missingCosts, 1);
  assert.deepEqual(report.attention, { comparable: 0, alerts: [] });
});

test('flags search using two complete weeks and ignores an incomplete comparison', () => {
  const { rows } = cleanUsage(source);
  const filters = { service: 'search', from: '2026-10-17', to: '2026-10-30' };
  const { attention } = buildDashboard(rows, filters);
  assert.equal(attention.comparable, 1);
  assert.equal(attention.alerts[0].service, 'search');
  assert.equal((attention.alerts[0].change * 100).toFixed(2), '1.85');
  const incomplete = rows.filter(row => row.service !== 'search' || row.date !== '2026-10-17');
  assert.equal(buildDashboard(incomplete, filters).attention.comparable, 0);
});

test('returns unknown cost and error rate for a range without observations', () => {
  const result = buildDashboard([], { service: '', from: '2026-10-17', to: '2026-10-30' });
  assert.deepEqual(result.summary, { requests: 0, errors: 0, errorRate: null, cost: null, missingCosts: 0 });
  assert.deepEqual(result.daily, []);
  assert.equal(isDate('2026-02-30'), false);
  assert.equal(isDate('2024-02-29'), true);
});
