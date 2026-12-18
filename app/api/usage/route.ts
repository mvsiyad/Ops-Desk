import type { NextRequest } from 'next/server';
import { getUsage, meta } from '../../../lib/dataset';
import { isDate } from '../../../lib/usage';

export function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const from = searchParams.get('from') ?? meta.from;
  const to = searchParams.get('to') ?? meta.to;
  const service = searchParams.get('service')?.trim().toLowerCase() ?? '';

  if (!isDate(from) || !isDate(to) || from > to) {
    return Response.json({ error: 'Enter a valid date range in YYYY-MM-DD order.' }, { status: 400 });
  }
  if (service && !meta.services.includes(service)) {
    return Response.json({ error: 'Select a service from the dataset.' }, { status: 400 });
  }
  return Response.json(getUsage({ service, from, to }));
}
