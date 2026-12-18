'use client';

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import type { DashboardData } from '../lib/dataset';
import type { Filters } from '../lib/usage';
import { count, dayLabel, latency, number, rate, spend } from './format';
import Trend from './trend';

function MetricBars({ values }: { values: (number | null)[] }) {
  const peak = Math.max(0, ...values.map(value => value ?? 0));
  return (
    <div className="metric-bars" aria-hidden="true">
      {values.map((value, index) => (
        <i key={index} style={{
          '--bar-height': peak && value ? `${(value / peak) * 100}%` : '0%',
          '--bar-delay': `${index * 12}ms`,
        } as CSSProperties} />
      ))}
    </div>
  );
}

export default function Dashboard({ initial }: { initial: DashboardData }) {
  const [dashboard, setDashboard] = useState(initial);
  const [draft, setDraft] = useState(initial.filters);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('overview');
  const [status, setStatus] = useState<{ message: string; error: boolean } | null>(null);
  const currentRequest = useRef<AbortController | null>(null);
  const serviceSelect = useRef<HTMLSelectElement>(null);
  const { meta, filters, summary, daily, services, attention, rows } = dashboard;
  const rangeKey = `${filters.service}:${filters.from}:${filters.to}`;
  const alert = attention.alerts[0];
  const term = query.trim().toLowerCase();
  const matching = services.filter(service =>
    service.name.includes(term) || service.regions.some(region => region.includes(term))
  );

  useEffect(() => {
    const updateSection = () => {
      const id = window.location.hash.slice(1);
      setSection(id === 'services' || id === 'data' ? id : 'overview');
    };
    updateSection();
    window.addEventListener('hashchange', updateSection);
    return () => window.removeEventListener('hashchange', updateSection);
  }, []);

  async function load(next: Filters) {
    currentRequest.current?.abort();
    const request = new AbortController();
    currentRequest.current = request;
    setStatus({ message: 'Loading usage…', error: false });

    try {
      const response = await fetch(`/api/usage?${new URLSearchParams(next)}`, { signal: request.signal });
      if (!response.ok) {
        const failure = await response.json() as { error: string };
        throw new Error(failure.error);
      }
      const data = await response.json() as DashboardData;
      if (request.signal.aborted) return;
      setDashboard(data);
      setStatus(null);
    } catch (error) {
      if (request.signal.aborted) return;
      const message = error instanceof TypeError || !(error instanceof Error)
        ? 'Could not reach the usage API. Apply filters to retry.'
        : error.message;
      setStatus({ message, error: true });
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void load(draft);
  }

  function applyService(service: string) {
    const next = { ...filters, service };
    setDraft(next);
    setQuery('');
    void load(next);
    document.getElementById('overview')?.scrollIntoView();
    serviceSelect.current?.focus({ preventScroll: true });
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" onClick={() => setSection('overview')}>
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span> Ops Desk
        </a>
        <nav aria-label="Dashboard">
          {[['overview', '◫', 'Overview'], ['services', '▤', 'Services'], ['data', '◎', 'Data quality']].map(([id, icon, label]) => (
            <a key={id} href={`#${id}`} className={`nav-link ${section === id ? 'active' : ''}`}
              aria-current={section === id ? 'location' : undefined} onClick={() => setSection(id)}>
              <span aria-hidden="true">{icon}</span> {label}
            </a>
          ))}
        </nav>
        <div className="snapshot"><span>Dataset snapshot</span><strong>{dayLabel(meta.from)}–{dayLabel(meta.to)}, {meta.to.slice(0, 4)}</strong></div>
      </aside>
      <main id="overview">
        <header className="page-heading">
          <div className="hero-art" aria-hidden="true"><i /><i /><i /></div>
          <div className="hero-copy">
            <div className="snapshot-badge"><i /> Historical data</div>
            <h1>Service overview<span>.</span></h1>
            <p>Monitor traffic, reliability, and spend across your services.</p>
          </div>
        </header>

        <form className="filters" onSubmit={submit}>
          <label>Service<select ref={serviceSelect} id="service" name="service" value={draft.service}
            onChange={event => setDraft({ ...draft, service: event.target.value })}>
            <option value="">All services</option>
            {meta.services.map(service => <option key={service} value={service}>{service}</option>)}
          </select></label>
          <div className="dates">
            <label>From<input id="from" name="from" type="date" required value={draft.from}
              onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
            <label>To<input id="to" name="to" type="date" required value={draft.to}
              onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
          </div>
          <button type="submit" className="apply">Apply filters <span aria-hidden="true">→</span></button>
          <button type="button" className="plain" id="reset" onClick={() => {
            setDraft(initial.filters);
            setQuery('');
            void load(initial.filters);
          }}>Reset</button>
        </form>
        {status && <p className={`status ${status.error ? 'error' : ''}`} role="status">{status.message}</p>}

        <div id="results" aria-busy={Boolean(status && !status.error)}>
          <section className="metrics" aria-label="Key metrics">
            <article className="metric-traffic">
              <div className="metric-name"><span className="metric-icon" aria-hidden="true">↗</span> Total requests</div>
              <strong id="requests"><span key={rangeKey}>{rows.length ? number.format(summary.requests) : '—'}</span></strong>
              <p>{count(services.length, 'service')} · {count(daily.length, 'day')} with data</p>
              <MetricBars key={rangeKey} values={daily.map(row => row.requests)} />
            </article>
            <article className="metric-errors">
              <div className="metric-name"><span className="metric-icon" aria-hidden="true">!</span> Error rate</div>
              <strong id="error-rate"><span key={rangeKey}>{rate(summary.errorRate, 3)}</span></strong>
              <p>{rows.length ? `${count(summary.errors, 'failed request')} in range` : 'No requests in range'}</p>
              <MetricBars key={rangeKey} values={daily.map(row => row.errorRate)} />
            </article>
            <article className="metric-spend">
              <div className="metric-name"><span className="metric-icon" aria-hidden="true">$</span> Recorded spend</div>
              <strong id="cost"><span key={rangeKey}>{spend(summary.cost)}</span></strong>
              <p>{summary.missingCosts ? `USD · ${count(summary.missingCosts, 'cost entry', 'cost entries')} excluded` : 'USD in selected range'}</p>
              <MetricBars key={rangeKey} values={daily.map(row => row.cost)} />
            </article>
          </section>

          <div className="analysis-grid">
            <section className={`attention ${alert ? '' : 'neutral'}`} aria-labelledby="attention-title">
              <div className="attention-heading">
                <span className="attention-icon" aria-hidden="true">{alert ? '↗' : '✓'}</span>
                <h2 id="attention-title">{alert ? 'Needs attention' : 'Reliability check'}</h2>
              </div>
              <div className="attention-content">
                {alert && <strong className="attention-service">{alert.service}</strong>}
                <p id="attention-copy">{alert ? <>
                  Error rate rose by <strong>{(alert.change * 100).toFixed(2)} percentage points</strong>.
                  {attention.alerts.length > 1 && ` Additional services flagged: ${attention.alerts.slice(1).map(item => item.service).join(', ')}.`}
                </> : attention.comparable
                  ? 'No comparable service rose by 0.25 percentage points or more in the last two weeks of the snapshot.'
                  : 'The snapshot needs two complete weeks of service data to compare error rates.'}</p>
              </div>
              {alert && attention.previousWeekEnd && attention.latestWeekEnd && <dl className="attention-compare" key={alert.service}>
                <div><dt>Weeks ending</dt><dd>{dayLabel(attention.previousWeekEnd)} → {dayLabel(attention.latestWeekEnd)}</dd></div>
                <div><dt>Error rate</dt><dd>{rate(alert.previousRate)} → <strong>{rate(alert.latestRate)}</strong></dd></div>
                <div><dt>Avg p95</dt><dd>{latency(alert.previousAvgP95Ms)} → <strong>{latency(alert.latestAvgP95Ms)}</strong></dd></div>
              </dl>}
              {alert && !filters.service && <button type="button" className="attention-button" id="inspect"
                onClick={() => applyService(alert.service)}>Inspect {alert.service} <span aria-hidden="true">↗</span></button>}
            </section>

            <Trend daily={daily} filters={filters} />
          </div>

          <section className="panel" id="services" aria-labelledby="services-title">
            <div className="panel-heading">
              <div><h2 id="services-title">Service breakdown</h2><p>Ordered by highest error rate.</p></div>
              <label><span className="sr-only">Search services or regions</span>
                <input type="search" id="search" className="w-full sm:w-auto" placeholder="Search service or region"
                  value={query} onChange={event => setQuery(event.target.value)} />
              </label>
            </div>
            <div className="table-scroll"><table>
              <thead><tr><th scope="col">Service</th><th scope="col">Region</th><th scope="col">Requests</th><th scope="col">Error rate</th><th scope="col">Avg p95</th><th scope="col">Recorded spend</th></tr></thead>
              <tbody id="service-rows">
                {matching.map(service => <tr key={service.name}>
                  <td>{filters.service === service.name ? service.name : <button type="button" className="service-name"
                    onClick={() => applyService(service.name)}>{service.name}</button>}</td>
                  <td>{service.regions.join(', ')}</td><td>{number.format(service.requests)}</td>
                  <td>{rate(service.errorRate)}</td><td>{latency(service.avgP95Ms)}</td><td>{spend(service.cost)}</td>
                </tr>)}
                {!matching.length && <tr><td className="empty-row" colSpan={6}>
                  {term && services.length ? 'No services match your search.' : 'No services in this date range.'}
                </td></tr>}
              </tbody>
            </table></div>
          </section>

          <section className="panel quality" id="data" aria-labelledby="data-title">
            <h2 id="data-title">Data quality</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {meta.dataNotes.filter(note => note.count > 0).map(note => <li key={note.code}>
                {note.label} ({note.count})
                {note.detail && <p>{note.detail}</p>}
              </li>)}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}
