import type { UsageRow } from './clean';

const DAY = 86_400_000;
export type Filters = { service: string; from: string; to: string };
type Alert = { service: string; previousRate: number; latestRate: number; change: number };

function summarize(rows: UsageRow[]) {
  let requests = 0;
  let errors = 0;
  let cents = 0;
  let costRows = 0;
  for (const row of rows) {
    requests += row.requests;
    errors += row.errors;
    if (row.cost_usd !== null) {
      cents += Math.round(row.cost_usd * 100);
      costRows++;
    }
  }
  return {
    requests, errors, errorRate: requests ? errors / requests : null,
    cost: costRows ? cents / 100 : null, missingCosts: rows.length - costRows
  };
}

function groupBy(rows: UsageRow[], key: 'date' | 'service') {
  const groups = new Map<string, UsageRow[]>();
  for (const row of rows) {
    const value = row[key];
    const group = groups.get(value);
    if (group) group.push(row);
    else groups.set(value, [row]);
  }
  return groups;
}

function findRisingErrors(groups: Map<string, UsageRow[]>, from: string, to: string) {
  const end = Date.parse(to);
  const start = end - 13 * DAY;
  if (start < Date.parse(from)) return { comparable: 0, alerts: [] };
  const boundary = end - 6 * DAY;
  let comparable = 0;
  const alerts: Alert[] = [];
  for (const [service, rows] of groups) {
    const previous = rows.filter(row => Date.parse(row.date) >= start && Date.parse(row.date) < boundary);
    const latest = rows.filter(row => Date.parse(row.date) >= boundary && Date.parse(row.date) <= end);
    if ([previous, latest].some(week => new Set(week.map(row => row.date)).size < 7)) continue;
    const previousRate = summarize(previous).errorRate;
    const latestRate = summarize(latest).errorRate;
    if (previousRate === null || latestRate === null) continue;
    comparable++;
    const change = latestRate - previousRate;
    if (change >= 0.0025) alerts.push({ service, previousRate, latestRate, change });
  }
  return { comparable, alerts: alerts.sort((a, b) => b.change - a.change) };
}

export function buildDashboard(rows: UsageRow[], { service, from, to }: Filters) {
  const selected = rows.filter(row => row.date >= from && row.date <= to && (!service || row.service === service));
  const groups = groupBy(selected, 'service');
  const services = [...groups].map(([name, entries]) => ({
    name,
    regions: [...new Set(entries.map(row => row.region))].sort(),
    ...summarize(entries)
  })).sort((a, b) => (b.errorRate ?? -1) - (a.errorRate ?? -1) || a.name.localeCompare(b.name));

  return {
    summary: summarize(selected),
    daily: [...groupBy(selected, 'date')].map(([date, entries]) => ({ date, ...summarize(entries) })),
    services,
    attention: findRisingErrors(groups, from, to),
    rows: selected
  };
}
