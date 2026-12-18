# Ops Desk | Service usage dashboard

Ops Desk is a morning review dashboard for 30 days of usage across eight services. The default view covers October 1–30, 2026. It flags **search**, whose error rate rose from **0.84% to 2.70%** over the last two weeks of the snapshot.

## Run locally

Use Node.js 22 and run these commands from the repository root.

```sh
npm i
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Run `npm test` for the Vitest data-handling tests or `npm run build` to verify a production build.

Vercel uses the Node.js major version pinned in `package.json` and installs from the lockfile. Its install and build commands unset the `cache-dir` environment setting, which npm does not support.

## What the dashboard shows

- **Total requests** shows traffic volume. **Error rate** divides total errors by total requests, weighting days and services by their traffic. **Recorded spend** sums usable USD costs.
- The service and inclusive date filters update the whole dashboard. Search narrows the service table by service or region. Select a service from the table to filter the dashboard.
- The trend chart switches between error rate, requests, and spend. Its daily totals are also available as a table.
- The reliability check compares the final seven calendar days of the selected range with the seven days before them. A service needs observations on all 14 days and nonzero traffic in both weeks. An increase of at least 0.25 percentage points triggers a flag. The callout surfaces the largest increase first. The threshold is a dashboard heuristic.

## Data handling

The supplied JSON is preserved in `service-usage.json`. The app cleans it in memory before computing metrics. The Vitest suites sit alongside the cleanup and aggregation code in `lib/`.

| Input issue | Handling |
| --- | --- |
| One repeated payments row | Deduplicate rows with identical source fields before normalizing service names. |
| One `Payments-API` casing variant | Trim and lowercase service names before grouping or filtering. |
| Two missing p95 latency values | Keep them as `null` in the API. The dashboard focuses on traffic, reliability, and spend. |
| One negative search cost | Treat cost as unknown because the source does not identify it as a credit. Keep the row’s requests and errors, and show the excluded cost count alongside spend. |
| One suspected service mislabel on October 19 | Flag the higher-traffic `Payments-API` row because there is already a payments row and no `web-gateway` row that day. Retain the normalized `payments-api` label pending confirmation. |

The source contains 241 rows and the cleaned dataset contains 240. Dates are treated as UTC calendar days. Missing observations are left as gaps.

## API

`GET /api/usage` returns the available dates and services, filtered usage rows, daily and per-service totals, and the reliability check. The `meta.dataNotes` array reports counts for the full source file. Pass any combination of `service`, `from`, and `to`. Invalid filters return HTTP 400.

```text
/api/usage?service=search&from=2026-10-17&to=2026-10-30
```

The app uses Next.js App Router, TypeScript, and Tailwind CSS. Its same-origin route handler reads the bundled JSON. There are no external APIs, API keys, or database setup.
