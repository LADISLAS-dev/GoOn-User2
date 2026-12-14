# GoOn monitoring

This folder contains a Grafana dashboard and Prometheus alert rules for the GoOn API.

## Metrics endpoint

The API exposes Prometheus text at:

```text
GET /metrics
```

If `METRICS_TOKEN` is set, send it as a bearer token:

```text
Authorization: Bearer <METRICS_TOKEN>
```

The endpoint is skipped by the API rate limiter. It contains no user identifiers.

### Prometheus scrape config

```yaml
scrape_configs:
  - job_name: goon-api
    scheme: https
    metrics_path: /metrics
    bearer_token: "<METRICS_TOKEN>"
    static_configs:
      - targets: ["goon-user.onrender.com"]
```

If `METRICS_TOKEN` is empty, remove `bearer_token`.

### Readiness probe

The alerts use a blackbox exporter for `/health/ready`. Add this job:

```yaml
scrape_configs:
  - job_name: goon-api-readiness
    metrics_path: /probe
    params:
      module: [http_2xx]
    static_configs:
      - targets: ["https://goon-user.onrender.com/health/ready"]
    relabel_configs:
      - source_labels: [__address__]
        target_label: __param_target
      - source_labels: [__param_target]
        target_label: instance
      - target_label: __address__
        replacement: blackbox-exporter:9115
```

## Dashboard

1. Open Grafana.
2. Go to **Dashboards → Import**.
3. Upload `monitoring/grafana-dashboard.json`.
4. Select the Prometheus data source.

The dashboard has 9 panels:

- request rate by route;
- 5xx error rate;
- in-flight requests;
- p50, p95 and p99 latency;
- server errors by route;
- process memory;
- background worker status;
- process uptime;
- scrape target health.

## Alerts

Load `monitoring/alerts.yml` in Prometheus:

```yaml
rule_files:
  - /etc/prometheus/alerts/goon.yml
```

Check the file before reload:

```bash
promtool check rules monitoring/alerts.yml
```

| Alert | Meaning | First action |
| --- | --- | --- |
| `GoOnApiDown` | Prometheus cannot scrape the API. | Check Render status and `/health/live`. |
| `GoOnReadinessFailing` | `/health/ready` fails. | Check MongoDB and worker status. |
| `GoOnHigh5xxRate` | More than 5% of responses are 5xx. | Search logs by `requestId`; check the last deploy. |
| `GoOnHighLatencyP95` | p95 is above 2 seconds. | Check slow query logs and provider latency. |
| `GoOnWorkerDown` | A worker reports `0`. | Check worker logs and restart the service. |
| `GoOnHighMemory` | RSS is above 1.5 GB. | Check leaks, uploads and caches. |
| `GoOnMongoDisconnected` | Readiness fails because MongoDB is unavailable. | Check Atlas status and connection limits. |

`GoOnMongoDisconnected` uses the readiness probe because the API does not export a dedicated MongoDB gauge. Both readiness alerts can fire together during a database outage.

## Limits

- Metrics are in memory. They reset when the process restarts.
- There is no tracing backend. Use `x-request-id` in structured logs for request correlation.
- There are no MongoDB pool, queue, or per-user metrics.
- The rate limiter is in memory per instance. It is not a distributed quota.
- Worker status is set at startup. A crashed worker does not update the gauge by itself.
- The dashboard uses `job="goon-api"`. Change the job name if your scrape config uses another name.
