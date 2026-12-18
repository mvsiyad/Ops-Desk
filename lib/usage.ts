import type { UsageRow } from './clean';

const DAY = 86_400_000;
export type Filters = { service: string; from: string; to: string };
type Alert = {
  service: string;
  previousRate: number;
  latestRate: number;
  previousAvgP95Ms: number | null;
  latestAvgP95Ms: number | null;
  change: number;
};

function summarize(rows: UsageRow[]) {
  let requests = 0;
  let errors = 0;
  let cents = 0;
  let costRows = 0;
  let p95Total = 0;
  let p95Count = 0;
  for (const row of rows) {
    requests += row.requests;
    errors += row.errors;
    if (row.p95_ms !== null) {
      p95Total += row.p95_ms;
      p95Count++;
    }
    if (row.cost_usd !== null) {
      cents += Math.round(row.cost_usd * 100);
      costRows++;
    }
  }
  return {
    requests, errors, errorRate: requests ? errors / requests : null,
    avgP95Ms: p95Count ? p95Total / p95Count : null,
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

function findRisingErrors(rows: UsageRow[], selectedService: string) {
  // The cleaned snapshot is date-sorted. Anchor both weeks before filtering.
  const latestWeekEnd = rows.at(-1)?.date;
  if (!latestWeekEnd) return { comparable: 0, alerts: [] };
  const end = Date.parse(latestWeekEnd);
  const daysBeforeEnd = (days: number) => new Date(end - days * DAY).toISOString().slice(0, 10);
  const previousWeekEnd = daysBeforeEnd(7);
  const start = daysBeforeEnd(13);
  const comparisonRows = rows.filter(row =>
    row.date >= start && (!selectedService || row.service === selectedService)
  );
  let comparable = 0;
  const alerts: Alert[] = [];
  for (const [service, entries] of groupBy(comparisonRows, 'service')) {
    const previous = entries.filter(row => row.date <= previousWeekEnd);
    const latest = entries.filter(row => row.date > previousWeekEnd);
    if ([previous, latest].some(week => new Set(week.map(row => row.date)).size < 7)) continue;
    const { errorRate: previousRate, avgP95Ms: previousAvgP95Ms } = summarize(previous);
    const { errorRate: latestRate, avgP95Ms: latestAvgP95Ms } = summarize(latest);
    if (previousRate === null || latestRate === null) continue;
    comparable++;
    const change = latestRate - previousRate;
    if (change >= 0.0025) {
      alerts.push({ service, previousRate, latestRate, previousAvgP95Ms, latestAvgP95Ms, change });
    }
  }
  return { comparable, previousWeekEnd, latestWeekEnd, alerts: alerts.sort((a, b) => b.change - a.change) };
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
    attention: findRisingErrors(rows, service),
    rows: selected
  };
}
