export const number = new Intl.NumberFormat('en-US');
export const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export const dayLabel = (date: string | number) => day.format(new Date(date));
export const rate = (value: number | null, decimals = 2) => value === null ? '—' : `${(value * 100).toFixed(decimals)}%`;
export const latency = (value: number | null) => value === null ? '—' : `${number.format(Math.round(value))} ms`;
export const spend = (value: number | null) => value === null ? '—' : dollars.format(value);
export const count = (amount: number, singular: string, plural = `${singular}s`) =>
  `${number.format(amount)} ${amount === 1 ? singular : plural}`;
