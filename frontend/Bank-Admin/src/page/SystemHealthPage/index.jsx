import React, { useCallback, useEffect, useState } from "react";
import NavBar from "../../component/NavBar";
import Loading from "../../component/Loading";
import adminApi from "../../api";
import "../../page/AllRequestPage/index.css";

const displayStatus = (status) => (status || "unknown").replace(/_/g, " ");

function errorText(error) {
  const detail = error && error.response && error.response.data
    ? error.response.data.detail
    : null;
  return typeof detail === "string" ? detail : "Unable to load operational data.";
}

export default function SystemHealthPage() {
  const [health, setHealth] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [investigating, setInvestigating] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const results = await Promise.all([
        adminApi.get("/api/admin/system/health"),
        adminApi.get("/api/admin/system/metrics"),
        adminApi.get("/api/admin/system/incidents"),
      ]);
      setHealth(results[0].data);
      setMetrics(results[1].data);
      setIncidents(results[2].data || []);
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const investigate = async (incidentId) => {
    setInvestigating(incidentId);
    setError("");
    try {
      const response = await adminApi.post(
        `/api/admin/system/incidents/${incidentId}/investigate`
      );
      setIncidents((items) => items.map((item) => (
        item.incidentId === incidentId
          ? { ...item, investigation: response.data }
          : item
      )));
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setInvestigating("");
    }
  };

  return (
    <>
      <NavBar title="LendOps AI : System Health" showBackIcon />
      <main className="request-list agent-page">
        <div className="admin-dashboard">
          <header className="admin-heading">
            <p>Observed service status and request telemetry</p>
            <h1>System Health</h1>
            <span>Metrics are collected by this backend process. Incident explanations are AI hypotheses, not confirmed causes.</span>
          </header>
          <div className="agent-toolbar">
            <span>{health ? `Overall: ${displayStatus(health.status)} · Checked ${health.checkedAt}` : ""}</span>
            <button type="button" className="agent-secondary-button" onClick={refresh} disabled={loading}>
              Refresh status
            </button>
          </div>
          {loading && !health ? <Loading /> : (
            <>
              {error && <div className="agent-error" role="alert">{error}</div>}
              <section>
                <h2>Service checks</h2>
                <div className="agent-status-grid">
                  {Object.entries((health && health.services) || {}).map(([name, service]) => (
                    <article className="admin-metric" key={name}>
                      <span>{name.replace(/([A-Z])/g, " $1")}</span>
                      <strong className={`service-${service.status}`}>{displayStatus(service.status)}</strong>
                      {service.dataThrough && <small>Snapshot through {service.dataThrough}</small>}
                    </article>
                  ))}
                </div>
              </section>
              <section>
                <h2>Request metrics <small>Process lifetime</small></h2>
                {metrics ? (
                  <>
                    <div className="admin-metrics">
                      {[
                        ["Requests", metrics.totals.requests],
                        ["Successful", metrics.totals.successful],
                        ["Failed (4xx/5xx)", metrics.totals.failed],
                        ["Slow", metrics.totals.slowRequests],
                      ].map(([label, value]) => (
                        <div className="admin-metric" key={label}>
                          <strong>{value}</strong><span>{label}</span>
                        </div>
                      ))}
                    </div>
                    <div className="applications-table-wrap agent-table">
                      <table className="applications-table">
                        <thead><tr><th>Endpoint</th><th>Requests</th><th>Failed</th><th>Slow</th><th>Avg ms</th></tr></thead>
                        <tbody>
                          {Object.entries(metrics.routes || {}).map(([route, data]) => (
                            <tr key={route}>
                              <td>{route}</td><td>{data.requests}</td><td>{data.failed}</td>
                              <td>{data.slowRequests}</td><td>{data.averageDurationMs}</td>
                            </tr>
                          ))}
                          {!Object.keys(metrics.routes || {}).length && (
                            <tr><td colSpan="5">No requests have been measured in this process yet.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : <p className="agent-muted">Metrics unavailable.</p>}
              </section>
              <section>
                <h2>Incident history <small>{incidents.length} open or repeated events</small></h2>
                {!incidents.length && <p className="agent-muted">No incidents recorded in this process.</p>}
                <div className="agent-incidents">
                  {incidents.map((incident) => (
                    <article className="agent-incident" key={incident.incidentId}>
                      <div className="agent-incident-header">
                        <div>
                          <strong>{incident.service} · {incident.severity}</strong>
                          <p>{incident.description}</p>
                          <small>{incident.firstSeen} · last seen {incident.lastSeen} · occurrences {incident.occurrences}</small>
                        </div>
                        <button
                          type="button"
                          className="agent-secondary-button"
                          disabled={investigating === incident.incidentId}
                          onClick={() => investigate(incident.incidentId)}
                        >
                          {investigating === incident.incidentId ? "Investigating…" : "Investigate with Gemini"}
                        </button>
                      </div>
                      {incident.investigation && (
                        <div className="agent-investigation">
                          <strong>AI-generated hypothesis — verify before acting</strong>
                          <pre>{incident.investigation.aiHypothesis}</pre>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      </main>
    </>
  );
}
