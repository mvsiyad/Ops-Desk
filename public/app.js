const el = id => document.getElementById(id);
const format = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayLabel = date => day.format(new Date(date));
const rate = value => value === null ? '—' : `${(value * 100).toFixed(2)}%`;
const spend = value => value === null ? '—' : dollars.format(value);
const count = (amount, singular, plural = `${singular}s`) => `${format.format(amount)} ${amount === 1 ? singular : plural}`;
const filters = el('filters');
const canvas = el('trend');
const context = canvas.getContext('2d');
const chartButtons = [...document.querySelectorAll('[data-metric]')];
const metrics = {
  errorRate: { name: 'Error rate', format: rate, tick: rate },
  requests: { name: 'Requests', format: value => format.format(value), tick: value => compact.format(value) },
  cost: { name: 'Recorded spend', format: spend, tick: value => `$${compact.format(value)}` }
};
let dashboard;
let latestRequest;
let activeMetric = 'errorRate';
let selectedPoint;
let chartPoints = [];

function showStatus(message, error = false) {
  const status = el('status');
  status.textContent = message;
  status.hidden = !message;
  status.classList.toggle('error', error);
}

async function load(params = new URLSearchParams()) {
  latestRequest?.abort();
  const request = new AbortController();
  latestRequest = request;
  showStatus('Loading usage…');
  el('results').setAttribute('aria-busy', 'true');
  try {
    const response = await fetch(`/api/usage?${params}`, { signal: request.signal });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error);
    dashboard = payload;
    renderDashboard();
    showStatus('');
  } catch (error) {
    if (request.signal.aborted) return;
    const message = error instanceof TypeError ? 'Could not reach the usage API. Apply filters to retry.' : error.message;
    showStatus(message, true);
  } finally {
    if (latestRequest === request) el('results').removeAttribute('aria-busy');
  }
}

function renderDashboard() {
  const { meta, filters: applied, summary, services, daily, attention, rows } = dashboard;
  if (el('service').options.length === 1) {
    for (const name of meta.services) el('service').add(new Option(name, name));
  }
  el('service').value = applied.service;
  el('from').value = applied.from;
  el('to').value = applied.to;
  el('snapshot-date').textContent = `${dayLabel(meta.from)}–${dayLabel(meta.to)}, ${meta.to.slice(0, 4)}`;
  el('results').hidden = false;

  el('requests').textContent = rows.length ? format.format(summary.requests) : '—';
  el('requests-note').textContent = `${count(services.length, 'service')} · ${count(daily.length, 'day')} with data`;
  el('error-rate').textContent = rate(summary.errorRate);
  el('error-note').textContent = rows.length ? `${count(summary.errors, 'failed request')} in range` : 'No requests in range';
  el('cost').textContent = spend(summary.cost);
  el('cost-note').textContent = summary.missingCosts
    ? `USD · ${count(summary.missingCosts, 'cost entry', 'cost entries')} excluded`
    : 'USD in selected range';

  const alert = attention.alerts[0];
  el('inspect').hidden = !alert || Boolean(applied.service);
  el('attention-title').textContent = alert ? 'Needs attention' : 'Reliability check';
  el('attention-title').closest('section').classList.toggle('neutral', !alert);
  if (alert) {
    const additional = attention.alerts.length - 1;
    el('attention-copy').textContent = `${alert.service} rose from ${rate(alert.previousRate)} to ${rate(alert.latestRate)} in the latest week (+${(alert.change * 100).toFixed(2)} pp).`
      + (additional ? ` ${count(additional, 'other service')} also crossed the threshold.` : '');
    el('inspect').textContent = `Inspect ${alert.service}`;
  } else {
    el('attention-copy').textContent = attention.comparable
      ? 'No comparable service rose by 0.25 percentage points or more week over week.'
      : 'Select a range ending with two complete weeks of service data to check for rising errors.';
  }

  el('chart-subtitle').textContent = `${dayLabel(applied.from)} – ${dayLabel(applied.to)} · ${applied.service || 'All services'}`;
  const quality = meta.quality;
  const notes = [
    `${count(quality.duplicates, 'duplicate')} removed`,
    `${count(quality.normalizedServices, 'service name')} normalized`,
    `${count(quality.missingLatency, 'missing latency value')}`,
    `${count(quality.excludedCosts, 'invalid or missing cost')} excluded`
  ];
  if (quality.invalidRows) notes.push(`${count(quality.invalidRows, 'invalid row')} skipped`);
  el('quality-summary').textContent = `Source file · ${notes.join(' · ')}`;
  renderRows(el('daily-rows'), daily.map(row => [
    dayLabel(row.date), format.format(row.requests), rate(row.errorRate), spend(row.cost)
  ]), 4, 'No data in this date range.');
  renderServices();
  selectedPoint = undefined;
  drawChart();
}

function renderRows(target, rows, columnCount, message) {
  target.replaceChildren();
  if (!rows.length) {
    const cell = target.insertRow().insertCell();
    cell.colSpan = columnCount;
    cell.className = 'empty-row';
    cell.textContent = message;
  }
  for (const columns of rows) {
    const row = target.insertRow();
    for (const item of columns) row.insertCell().append(item);
  }
}

function renderServices() {
  if (!dashboard) return;
  const query = el('search').value.trim().toLowerCase();
  const matches = dashboard.services.filter(service =>
    service.name.includes(query) || service.regions.some(region => region.includes(query))
  );
  renderRows(el('service-rows'), matches.map(service => {
    let name = service.name;
    if (dashboard.filters.service !== name) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'service-name';
      button.textContent = name;
      button.addEventListener('click', () => inspectService(service.name));
      name = button;
    }
    return [name, service.regions.join(', '), format.format(service.requests), rate(service.errorRate), spend(service.cost)];
  }), 5, query && dashboard.services.length ? 'No services match your search.' : 'No services in this date range.');
}

function inspectService(service) {
  const { from, to } = dashboard.filters;
  el('search').value = '';
  load(new URLSearchParams({ service, from, to }));
  el('overview').scrollIntoView();
  el('service').focus({ preventScroll: true });
}

function drawChart() {
  if (!dashboard) return;
  const chart = el('chart');
  const tooltip = el('chart-tooltip');
  const width = chart.clientWidth;
  const height = chart.clientHeight;
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  tooltip.hidden = true;

  const { from, to } = dashboard.filters;
  const metric = metrics[activeMetric];
  const series = dashboard.daily.filter(row => row[activeMetric] !== null);
  el('chart-empty').hidden = series.length > 0;
  canvas.setAttribute('aria-label', `${metric.name} by date. Daily values are available in the table below.`);
  chartPoints = [];
  if (!series.length) return;

  const left = 52;
  const right = width - 15;
  const top = 13;
  const bottom = height - 29;
  const start = Date.parse(from);
  const end = Date.parse(to);
  const position = date => start === end ? (left + right) / 2 : left + (right - left) * (date - start) / (end - start);
  const peak = Math.max(...series.map(row => row[activeMetric]));
  const minimumStep = activeMetric === 'errorRate' ? 0.0001 : 1;
  const rawStep = Math.max(peak / 4, minimumStep);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 2.5, 5, 10].find(value => value * magnitude >= rawStep) * magnitude;
  const axisMax = 4 * step;
  const y = value => bottom - (bottom - top) * value / axisMax;
  context.font = '11px system-ui';
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const value = tick * step;
    context.strokeStyle = '#e7ede6';
    context.beginPath();
    context.moveTo(left, y(value));
    context.lineTo(right, y(value));
    context.stroke();
    context.fillStyle = '#53665e';
    context.fillText(metric.tick(value), left - 8, y(value));
  }

  const DAY = 86_400_000;
  const dayCount = (end - start) / DAY;
  const intervals = Math.min(width < 480 ? 3 : 5, dayCount);
  for (let index = 0; index <= intervals; index++) {
    const date = start + (intervals ? Math.round(index * dayCount / intervals) : 0) * DAY;
    context.textAlign = index === 0 && intervals ? 'left' : index === intervals && intervals ? 'right' : 'center';
    context.fillText(dayLabel(date), position(date), bottom + 16);
  }

  const segments = [];
  for (const row of series) {
    const date = Date.parse(row.date);
    const point = { row, date, x: position(date), y: y(row[activeMetric]) };
    if (!chartPoints.length || date - chartPoints.at(-1).date > DAY) segments.push([]);
    segments.at(-1).push(point);
    chartPoints.push(point);
  }
  const fill = context.createLinearGradient(0, top, 0, bottom);
  fill.addColorStop(0, '#c1deca');
  fill.addColorStop(1, '#edf6ef');
  for (const segment of segments) {
    const first = segment[0];
    context.beginPath();
    context.moveTo(first.x, first.y);
    for (const point of segment.slice(1)) context.lineTo(point.x, point.y);
    context.strokeStyle = '#23805a';
    context.lineWidth = 2.5;
    context.lineJoin = 'round';
    context.stroke();
    context.lineWidth = 1;
    context.lineTo(segment.at(-1).x, bottom);
    context.lineTo(first.x, bottom);
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    if (segment.length === 1) drawPoint(first);
  }

  const active = chartPoints.find(point => point.row.date === selectedPoint);
  if (active) {
    drawPoint(active);
    tooltip.textContent = `${dayLabel(active.row.date)} · ${metric.format(active.row[activeMetric])}`;
    tooltip.hidden = false;
    tooltip.style.left = `${Math.max(0, Math.min(width - tooltip.offsetWidth, active.x - tooltip.offsetWidth / 2))}px`;
    tooltip.style.top = `${Math.max(0, active.y - tooltip.offsetHeight - 9)}px`;
  }
}

function drawPoint(point) {
  context.beginPath();
  context.arc(point.x, point.y, 4, 0, 2 * Math.PI);
  context.fillStyle = '#23805a';
  context.fill();
}

filters.addEventListener('submit', event => {
  event.preventDefault();
  load(new URLSearchParams(new FormData(filters)));
});
el('reset').addEventListener('click', () => {
  el('search').value = '';
  load();
});
el('inspect').addEventListener('click', () => inspectService(dashboard.attention.alerts[0].service));
el('search').addEventListener('input', renderServices);
chartButtons.forEach(button => button.addEventListener('click', () => {
  activeMetric = button.dataset.metric;
  selectedPoint = undefined;
  for (const control of chartButtons) control.setAttribute('aria-pressed', control === button);
  drawChart();
}));
canvas.addEventListener('pointermove', event => {
  const pointer = event.clientX - canvas.getBoundingClientRect().left;
  const closest = chartPoints.reduce((best, point) =>
    !best || Math.abs(pointer - point.x) < Math.abs(pointer - best.x) ? point : best, undefined);
  const date = closest?.row.date;
  if (date !== selectedPoint) {
    selectedPoint = date;
    drawChart();
  }
});
canvas.addEventListener('pointerleave', () => {
  selectedPoint = undefined;
  drawChart();
});
new ResizeObserver(drawChart).observe(el('chart'));
const nav = [...document.querySelectorAll('.nav-link')];
function syncNav() {
  const current = nav.find(link => link.hash === location.hash) || nav[0];
  for (const link of nav) {
    link.classList.toggle('active', link === current);
    if (link === current) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', syncNav);
syncNav();
load();
