import source from '../data/service-usage.json';
import { cleanUsage } from './clean';
import { buildDashboard, type Filters } from './usage';

const { rows, quality, dataNotes } = cleanUsage(source);
const first = rows[0];
const last = rows.at(-1);
if (!first || !last) throw new Error('The usage file contains no usable rows.');

export const meta = {
  from: first.date,
  to: last.date,
  services: [...new Set(rows.map(row => row.service))].sort(),
  quality,
  dataNotes,
};

export function getUsage(filters: Filters) {
  return { meta, filters, ...buildDashboard(rows, filters) };
}

export type DashboardData = ReturnType<typeof getUsage>;
