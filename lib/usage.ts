const DAY = 86_400_000;

export type UsageRow = {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number | null;
};

export type Filters = { service: string; from: string; to: string };
type Alert = { service: string; previousRate: number; latestRate: number; change: number };

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function cleanUsage(input: UsageRow[]) {
  const rows: UsageRow[] = [];
  const seen = new Set<string>();
  const quality = { duplicates: 0, normalizedServices: 0, missingLatency: 0, excludedCosts: 0, invalidRows: 0 };

  for (const row of input) {
    if (!row || !isDate(row.date) || typeof row.service !== 'string' || !row.service.trim() ||
        typeof row.region !== 'string' || !row.region.trim() ||
        !Number.isSafeInteger(row.requests) || row.requests < 0 ||
        !Number.isSafeInteger(row.errors) || row.errors < 0 || row.errors > row.requests) {
      quality.invalidRows++;
      continue;
    }
    const { date, region, requests, errors, p95_ms, cost_usd } = row;
    const service = row.service.trim().toLowerCase();
    const signature = JSON.stringify([date, service, region, requests, errors, p95_ms, cost_usd]);
    if (seen.has(signature)) {
      quality.duplicates++;
      continue;
    }
    seen.add(signature);

    const latency = p95_ms !== null && Number.isFinite(p95_ms) && p95_ms >= 0 ? p95_ms : null;
    const cost = cost_usd !== null && Number.isFinite(cost_usd) && cost_usd >= 0 ? cost_usd : null;
    if (service !== row.service) quality.normalizedServices++;
    if (latency === null) quality.missingLatency++;
    if (cost === null) quality.excludedCosts++;
    rows.push({ date, service, region, requests, errors, p95_ms: latency, cost_usd: cost });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));
  return { rows, quality };
}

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
