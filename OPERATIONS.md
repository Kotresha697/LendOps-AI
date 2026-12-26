# LendOps AI operations guide

Use the project .venv and a single Uvicorn worker. Start MongoDB before launching the backend. The bank portal uses port 3000, the borrower portal uses 5000, and the API uses 8000 by default. Restart Uvicorn after changing .env. The admin seed only creates a missing account. Changing ADMIN_PASSWORD does not reset an existing account.

## Incident policy

| Environment setting | Default | Applies to |
| --- | ---: | --- |
| SLOW_REQUEST_MS | 1500 | Standard routes |
| ANALYTICS_SLOW_MS | 3000 | Analysis, dashboard, health, metrics, submissions and PDFs |
| CHAT_SLOW_MS | 15000 | Loan and SRE chat |
| INVESTIGATION_SLOW_MS | 30000 | Investigations, measured without generating another incident |
| INCIDENT_WINDOW_SECONDS | 120 | Rolling observation window |
| INCIDENT_MIN_EVENTS | 3 | Slow responses or server failures before opening an incident |

Use positive integer values. Compare route counts, error frequencies and average duration under normal traffic before adjusting. A slow successful request remains a success. Failed requests include HTTP 4xx and 5xx. Only server failures trigger the repeated-error rule. Provider errors are correlated with their HTTP response and produce one service event. Health probe failures can open a service incident immediately. A status change writes the admin ID, time, previous and new status and incident ID to MongoDB incident_audit before updating the active incident. Resolving or closing an incident ends that group. A recurrence starts a new group.

## Storage and availability

Metrics, incident data, latest investigations, cooldown and request locks live in the running API process. They reset on restart or reload. Chat PDF snapshots are available to their originating admin for up to one hour, with a maximum of 100 snapshots per process. Download a report before a restart. MongoDB banking records and audit entries persist. Loan assessment PDFs read current stored values. The system does not infer missing document requirements or perform lending decisions.

A model metadata check does not guarantee generation access. Test both agents after changing GEMINI_MODEL. A rate limit or exhausted provider retries starts a temporary cooldown. A monitoring-only summary contains observations and generic checks. It is not a model diagnosis. Operations screens and manual incident status changes remain independent of model generation.

## Regression checks

Run from the repository root in PowerShell.

    .\.venv\Scripts\python.exe -m pytest backend --ignore=backend/test_api.py -q

The excluded legacy script sends mutating requests to a running server. Use it only with a disposable test database.
