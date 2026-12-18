'use client';

import { useEffect, useRef, useState } from 'react';
import type { DashboardData } from '../lib/dataset';
import type { Filters } from '../lib/usage';
import { compact, dayLabel, latency, number, rate, spend } from './format';

const DAY = 86_400_000;
const metrics = {
  errorRate: { label: 'Error rate', name: 'Error rate', format: rate, tick: rate, tone: 'errors' },
  requests: { label: 'Requests', name: 'Requests', format: number.format, tick: compact.format, tone: 'traffic' },
  avgP95Ms: { label: 'Latency', name: 'Average p95 latency', format: latency, tick: latency, tone: 'latency' },
  cost: { label: 'Spend', name: 'Recorded spend', format: spend, tick: (value: number) => `$${compact.format(value)}`, tone: 'spend' },
};
type Metric = keyof typeof metrics;
type Daily = DashboardData['daily'];
type Point = { date: string; time: number; value: number; x: number; y: number };

function paint(canvas: HTMLCanvasElement, daily: Daily, filters: Filters, metric: Metric) {
  const context = canvas.getContext('2d');
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!context || !width || !height) return [];
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.scale(ratio, ratio);

  const observations = daily.flatMap(row => {
    const value = row[metric];
    return value === null ? [] : [{ date: row.date, value }];
  });
  if (!observations.length) return [];

  const left = metric === 'avgP95Ms' ? 64 : 52;
  const right = width - 15;
  const top = 13;
  const bottom = height - 29;
  const start = Date.parse(filters.from);
  const end = Date.parse(filters.to);
  const x = (time: number) => start === end ? (left + right) / 2 : left + (right - left) * (time - start) / (end - start);
  const peak = Math.max(...observations.map(row => row.value));
  const rawStep = Math.max(peak / 4, metric === 'errorRate' ? 0.0001 : 1);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = ([1, 2, 2.5, 5, 10].find(value => value * magnitude >= rawStep) ?? 10) * magnitude;
  const y = (value: number) => bottom - (bottom - top) * value / (4 * step);
  const series = metrics[metric];
  const palette = getComputedStyle(canvas);
  const color = palette.getPropertyValue('--metric-color').trim();

  context.font = '11px system-ui';
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const value = tick * step;
    context.strokeStyle = '#333132';
    context.setLineDash(tick ? [3, 4] : []);
    context.beginPath();
    context.moveTo(left, y(value));
    context.lineTo(right, y(value));
    context.stroke();
    context.fillStyle = '#a39d96';
    context.fillText(series.tick(value), left - 8, y(value));
  }
  context.setLineDash([]);

  const dayCount = (end - start) / DAY;
  const intervals = Math.min(width < 480 ? 3 : 5, dayCount);
  for (let index = 0; index <= intervals; index++) {
    const date = start + (intervals ? Math.round(index * dayCount / intervals) : 0) * DAY;
    context.textAlign = !intervals ? 'center' : index === 0 ? 'left' : index === intervals ? 'right' : 'center';
    context.fillText(dayLabel(date), x(date), bottom + 16);
  }

  const points = observations.map(row => {
    const time = Date.parse(row.date);
    return { ...row, time, x: x(time), y: y(row.value) };
  });
  const segments: Point[][] = [];
  for (const [index, point] of points.entries()) {
    if (index === 0 || point.time - points[index - 1].time > DAY) segments.push([]);
    segments[segments.length - 1].push(point);
  }
  const fill = context.createLinearGradient(0, top, 0, bottom);
  fill.addColorStop(0, palette.getPropertyValue('--metric-glow').trim());
  fill.addColorStop(1, '#14141400');
  for (const segment of segments) {
    const first = segment[0];
    const last = segment[segment.length - 1];
    context.beginPath();
    context.moveTo(first.x, bottom);
    for (const point of segment) context.lineTo(point.x, point.y);
    context.lineTo(last.x, bottom);
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    if (segment.length === 1) {
      context.beginPath();
      context.arc(first.x, first.y, 4, 0, 2 * Math.PI);
      context.fillStyle = color;
      context.fill();
    } else {
      context.beginPath();
      context.moveTo(first.x, first.y);
      for (const point of segment.slice(1)) context.lineTo(point.x, point.y);
      context.strokeStyle = color;
      context.lineWidth = 2.5;
      context.lineCap = 'round';
      context.lineJoin = 'round';
      context.stroke();
    }
  }
  return points;
}

export default function Trend({ daily, filters }: { daily: Daily; filters: Filters }) {
  const [metric, setMetric] = useState<Metric>('errorRate');
  const [point, setPoint] = useState<Point>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const points = useRef<Point[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      points.current = paint(canvas, daily, filters, metric);
      setPoint(undefined);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [daily, filters, metric]);

  return (
    <section className={`panel chart-panel metric-${metrics[metric].tone}`} aria-labelledby="trend-title">
      <div className="panel-heading">
        <div>
          <h2 id="trend-title">{metric === 'avgP95Ms' ? 'Daily avg p95 latency' : 'Daily trends'}</h2>
          <p>{dayLabel(filters.from)} – {dayLabel(filters.to)} · {filters.service || 'All services'}</p>
        </div>
        <div className="chart-tabs" role="group" aria-label="Chart metric">
          {(Object.keys(metrics) as Metric[]).map(key => <button key={key} type="button" data-metric={key}
            aria-pressed={key === metric} onClick={() => setMetric(key)}>{metrics[key].label}</button>)}
        </div>
      </div>
      <div className="chart">
        <canvas key={`${metric}:${filters.service}:${filters.from}:${filters.to}`} ref={canvasRef} role="img"
          aria-label={`${metrics[metric].name} by date. Daily values are available in the table below.`}
          onPointerMove={event => {
            const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
            const closest = points.current.reduce<Point | undefined>((best, item) =>
              !best || Math.abs(x - item.x) < Math.abs(x - best.x) ? item : best, undefined);
            setPoint(closest);
          }} onPointerLeave={() => setPoint(undefined)} />
        {point && <>
          <span className="chart-guide" style={{ left: point.x }} aria-hidden="true" />
          <span className="chart-point" style={{ left: point.x, top: point.y }} aria-hidden="true" />
          <div className="chart-tooltip" aria-hidden="true"
            style={{ left: `clamp(65px, ${point.x}px, calc(100% - 65px))`, top: Math.max(0, point.y - 34) }}>
            {dayLabel(point.date)} · {metrics[metric].format(point.value)}
          </div>
        </>}
        {!daily.some(row => row[metric] !== null) && <p className="chart-empty">No values in this range.</p>}
      </div>
      <details className="chart-data">
        <summary>View daily values</summary>
        <div className="table-scroll"><table>
          <thead><tr><th scope="col">Date</th><th scope="col">Requests</th><th scope="col">Error rate</th><th scope="col">Avg p95</th><th scope="col">Recorded spend</th></tr></thead>
          <tbody id="daily-rows">
            {daily.map(row => <tr key={row.date}>
              <td>{dayLabel(row.date)}</td><td>{number.format(row.requests)}</td><td>{rate(row.errorRate)}</td>
              <td>{latency(row.avgP95Ms)}</td><td>{spend(row.cost)}</td>
            </tr>)}
            {!daily.length && <tr><td className="empty-row" colSpan={5}>No data in this date range.</td></tr>}
          </tbody>
        </table></div>
      </details>
    </section>
  );
}
