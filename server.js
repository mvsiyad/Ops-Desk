const http = require('node:http');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { cleanUsage, buildDashboard, isDate } = require('./usage');

const { rows, quality } = cleanUsage(require('./service-usage.json'));
if (!rows.length) throw new Error('The usage file contains no usable rows.');
const meta = {
  from: rows[0].date,
  to: rows.at(-1).date,
  services: [...new Set(rows.map(row => row.service))].sort(),
  quality
};
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']]
].map(([path, [file, type]]) => [path, {
  body: readFileSync(join(__dirname, 'public', file)),
  type: `${type}; charset=utf-8`
}]));

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return json(res, 405, { error: 'Use GET for this endpoint.' });
  }
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  if (pathname === '/api/usage') {
    const from = searchParams.get('from') ?? meta.from;
    const to = searchParams.get('to') ?? meta.to;
    const service = searchParams.get('service')?.trim().toLowerCase() ?? '';
    if (!isDate(from) || !isDate(to) || from > to) {
      return json(res, 400, { error: 'Enter a valid date range in YYYY-MM-DD order.' });
    }
    if (service && !meta.services.includes(service)) {
      return json(res, 400, { error: 'Select a service from the dataset.' });
    }
    const filters = { service, from, to };
    return json(res, 200, { meta, filters, ...buildDashboard(rows, filters) });
  }
  const asset = assets.get(pathname);
  if (!asset) return json(res, 404, { error: 'Page not found.' });
  res.writeHead(200, { 'Content-Type': asset.type, 'X-Content-Type-Options': 'nosniff' });
  res.end(asset.body);
});

const port = Number(process.env.PORT ?? 3000);
server.listen(port, '127.0.0.1', () => {
  console.log(`Service dashboard at http://127.0.0.1:${server.address().port}`);
});
