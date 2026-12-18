'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DashboardData } from '../lib/dataset';
import type { Filters } from '../lib/usage';
import { count, dayLabel, number, rate, spend } from './format';
import Trend from './trend';

export default function Dashboard({ initial }: { initial: DashboardData }) {
  const [dashboard, setDashboard] = useState(initial);
  const [draft, setDraft] = useState(initial.filters);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('overview');
  const [status, setStatus] = useState<{ message: string; error: boolean } | null>(null);
  const currentRequest = useRef<AbortController | null>(null);
  const serviceSelect = useRef<HTMLSelectElement>(null);
  const { meta, filters, summary, daily, services, attention, rows } = dashboard;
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
        <div className="snapshot"><span>DATASET SNAPSHOT</span><strong>{dayLabel(meta.from)}–{dayLabel(meta.to)}, {meta.to.slice(0, 4)}</strong></div>
      </aside>
      <main id="overview">
        <header className="page-heading">
          <div><h1>Service overview</h1><p>Monitor traffic, reliability, and spend across your services.</p></div>
          <div className="snapshot-badge"><i /> Historical data</div>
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
          <button type="submit" className="apply">Apply filters</button>
          <button type="button" className="plain" id="reset" onClick={() => {
            setDraft(initial.filters);
            setQuery('');
            void load(initial.filters);
          }}>Reset</button>
        </form>
        {status && <p className={`status ${status.error ? 'error' : ''}`} role="status">{status.message}</p>}

        <div id="results" aria-busy={Boolean(status && !status.error)}>
          <section className="metrics" aria-label="Key metrics">
            <article>
              <div className="metric-name"><span className="metric-icon mint" aria-hidden="true">↗</span> Total requests</div>
              <strong id="requests">{rows.length ? number.format(summary.requests) : '—'}</strong>
              <p>{count(services.length, 'service')} · {count(daily.length, 'day')} with data</p>
            </article>
            <article>
              <div className="metric-name"><span className="metric-icon amber" aria-hidden="true">!</span> Error rate</div>
              <strong id="error-rate">{rate(summary.errorRate)}</strong>
              <p>{rows.length ? `${count(summary.errors, 'failed request')} in range` : 'No requests in range'}</p>
            </article>
            <article>
              <div className="metric-name"><span className="metric-icon blue" aria-hidden="true">$</span> Recorded spend</div>
              <strong id="cost">{spend(summary.cost)}</strong>
              <p>{summary.missingCosts ? `USD · ${count(summary.missingCosts, 'cost entry', 'cost entries')} excluded` : 'USD in selected range'}</p>
            </article>
          </section>

          <section className={`attention ${alert ? '' : 'neutral'}`} aria-labelledby="attention-title">
            <span className="attention-icon" aria-hidden="true">↗</span>
            <div>
              <h2 id="attention-title">{alert ? 'Needs attention' : 'Reliability check'}</h2>
              <p id="attention-copy">{alert ? <>
                {alert.service} rose from {rate(alert.previousRate)} to {rate(alert.latestRate)} in the latest week
                {' '}(+{(alert.change * 100).toFixed(2)} pp).
                {attention.alerts.length > 1 && ` Additional services flagged: ${attention.alerts.slice(1).map(item => item.service).join(', ')}.`}
              </> : attention.comparable
                ? 'No comparable service rose by 0.25 percentage points or more week over week.'
                : 'Select a range ending with two complete weeks of service data to check for rising errors.'}</p>
            </div>
            {alert && !filters.service && <button type="button" className="attention-button" id="inspect"
              onClick={() => applyService(alert.service)}>Inspect {alert.service}</button>}
          </section>

          <Trend daily={daily} filters={filters} />

          <section className="panel" id="services" aria-labelledby="services-title">
            <div className="panel-heading">
              <div><h2 id="services-title">Service breakdown</h2><p>Ordered by highest error rate.</p></div>
              <label><span className="sr-only">Search services or regions</span>
                <input type="search" id="search" className="w-full sm:w-auto" placeholder="Search service or region"
                  value={query} onChange={event => setQuery(event.target.value)} />
              </label>
            </div>
            <div className="table-scroll"><table>
              <thead><tr><th scope="col">Service</th><th scope="col">Region</th><th scope="col">Requests</th><th scope="col">Error rate</th><th scope="col">Recorded spend</th></tr></thead>
              <tbody id="service-rows">
                {matching.map(service => <tr key={service.name}>
                  <td>{filters.service === service.name ? service.name : <button type="button" className="service-name"
                    onClick={() => applyService(service.name)}>{service.name}</button>}</td>
                  <td>{service.regions.join(', ')}</td><td>{number.format(service.requests)}</td>
                  <td>{rate(service.errorRate)}</td><td>{spend(service.cost)}</td>
                </tr>)}
                {!matching.length && <tr><td className="empty-row" colSpan={5}>
                  {term && services.length ? 'No services match your search.' : 'No services in this date range.'}
                </td></tr>}
              </tbody>
            </table></div>
          </section>

          <section className="panel quality" id="data" aria-labelledby="data-title">
            <h2 id="data-title">Data quality</h2>
            <p>Source file · {count(meta.quality.duplicates, 'duplicate')} removed · {count(meta.quality.normalizedServices, 'service name')} normalized
              {' · '}{count(meta.quality.missingLatency, 'missing latency value')} · {count(meta.quality.excludedCosts, 'invalid or missing cost')} excluded
              {meta.quality.invalidRows > 0 && ` · ${count(meta.quality.invalidRows, 'invalid row')} skipped`}</p>
            <p>Blank latency values stay unknown. Spend excludes invalid or missing costs, while those rows still count toward traffic and reliability.</p>
          </section>
        </div>
      </main>
    </div>
  );
}
