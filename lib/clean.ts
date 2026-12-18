export type UsageRow = {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number | null;
};

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function cleanUsage(input: readonly UsageRow[]) {
  const rows: UsageRow[] = [];
  const seen = new Set<string>();
  const quality = {
    duplicates: 0, normalizedServices: 0, missingLatency: 0,
    excludedCosts: 0, invalidRows: 0, suspectedMislabels: 0,
  };
  let hasOctober19Variant = false;

  for (const row of input) {
    if (!row || !isDate(row.date) || typeof row.service !== 'string' || !row.service.trim() ||
        typeof row.region !== 'string' || !row.region.trim() ||
        !Number.isSafeInteger(row.requests) || row.requests < 0 ||
        !Number.isSafeInteger(row.errors) || row.errors < 0 || row.errors > row.requests) {
      quality.invalidRows++;
      continue;
    }
    const { date, region, requests, errors, p95_ms, cost_usd } = row;
    const signature = JSON.stringify([date, row.service, region, requests, errors, String(p95_ms), String(cost_usd)]);
    if (seen.has(signature)) {
      quality.duplicates++;
      continue;
    }
    seen.add(signature);

    const service = row.service.trim().toLowerCase();
    const latency = p95_ms !== null && Number.isFinite(p95_ms) && p95_ms >= 0 ? p95_ms : null;
    const cost = cost_usd !== null && Number.isFinite(cost_usd) && cost_usd >= 0 ? cost_usd : null;
    if (service !== row.service) quality.normalizedServices++;
    if (latency === null) quality.missingLatency++;
    if (cost === null) quality.excludedCosts++;
    if (date === '2026-10-19' && row.service === 'Payments-API' && region === 'ap-south-1') {
      hasOctober19Variant = true;
    }
    rows.push({ date, service, region, requests, errors, p95_ms: latency, cost_usd: cost });
  }

  const oct19 = rows.filter(row => row.date === '2026-10-19');
  const paymentsRows = oct19.filter(row => row.service === 'payments-api' && row.region === 'ap-south-1');
  if (hasOctober19Variant && paymentsRows.length > 1 && !oct19.some(row => row.service === 'web-gateway')) {
    quality.suspectedMislabels = 1;
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));

  const dataNotes = [
    { code: 'duplicates', count: quality.duplicates, label: 'Exact duplicate rows removed' },
    { code: 'normalizedServices', count: quality.normalizedServices, label: 'Service names normalized' },
    { code: 'missingLatency', count: quality.missingLatency, label: 'Unknown p95 latency values kept as null' },
    { code: 'excludedCosts', count: quality.excludedCosts, label: 'Invalid or missing cost entries excluded from totals' },
    { code: 'invalidRows', count: quality.invalidRows, label: 'Invalid usage rows skipped' },
    {
      code: 'suspectedMislabels',
      count: quality.suspectedMislabels,
      label: 'Suspected mislabeled rows on 2026-10-19',
      detail: quality.suspectedMislabels
        ? 'Two rows are labeled payments-api after normalization, and web-gateway is missing that day. The higher-traffic row may belong to web-gateway. Its normalized payments-api label is retained pending confirmation.'
        : undefined,
    },
  ];
  return { rows, quality, dataNotes };
}
