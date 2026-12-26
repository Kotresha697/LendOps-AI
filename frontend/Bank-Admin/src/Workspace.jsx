import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link, useHistory, useLocation } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { normaliseTables } from "./normaliseTables";
import remarkGfm from "remark-gfm";
import {
  Activity, ArrowRight, ArrowUp, BookOpen, ChartColumn, CheckCircle2,
  Copy, Download, FileSearch, History, ListFilter, LoaderCircle,
  Maximize2, Minimize2, Plus, RotateCcw, ShieldCheck, Trash2, X
} from "lucide-react";
import adminApi from "./api";
import "./Workspace.css";

const agents = {
  loan: {
    title: "AI Loan Assistant", path: "/assistant", Icon: FileSearch,
    intro: "Review the loan portfolio",
    hint: "Explore applications, compare businesses and check the evidence behind stored risk scores.",
    placeholder: "Ask about a loan or paste an application ID…",
    questions: [
      [ListFilter, "Show pending loan applications"],
      [ChartColumn, "Summarise applications by status"],
      [FileSearch, "Explain the risk factors for the latest application"]
    ]
  },
  sre: {
    title: "SRE AI Assistant", path: "/sre-assistant", Icon: Activity,
    intro: "Investigate system reliability",
    hint: "Review measured performance and service availability, or investigate an incident using collected evidence.",
    placeholder: "Ask about services, latency or incidents…",
    questions: [
      [Activity, "Which endpoints are slowest?"],
      [ListFilter, "Summarise open incidents by severity"],
      [ShieldCheck, "Which services need attention?"]
    ]
  }
};

const Workspace = createContext(null);
export const useWorkspace = () => useContext(Workspace);
const newChat = () => ({ messages: [], draft: "", pending: false });
const label = name => name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
const money = amount => typeof amount === "number" ? amount.toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }) : "Unavailable";
const timestamp = value => value ? new Date(value).toLocaleString() : "Unknown";
const errorText = error => {
  const detail = error.response?.data?.detail;
  if (typeof detail === "string") return detail;
  return error.response?.status === 429 ? "Please wait before trying again." : "Could not retrieve a response. Check the connection and retry.";
};

// Never request remote assets, activate links or render HTML from model output.
const markdownComponents = {
  img: () => null,
  a: ({ children }) => <span>{children}</span>,
  table: ({ children }) => <div className="ws-scroll"><table>{children}</table></div>
};
export function Markdown({ children, text }) {
  const source = String(children ?? text ?? "").replace(/\\r\\n|\\n/g, "\n")
    .replace(/\\([*#_~|])/g, "$1").replace(/\\\x60/g, "\x60");
  return <div className="ws-md"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={markdownComponents}>{normaliseTables(source)}</ReactMarkdown></div>;
}

function Facts({ data }) {
  if (data == null) return <span>Unavailable</span>;
  if (Array.isArray(data)) return data.length
    ? <ul>{data.map((v, i) => <li key={i}><Facts data={v} /></li>)}</ul> : <span>None recorded</span>;
  if (typeof data !== "object") return <>{typeof data === "boolean" ? (data ? "Yes" : "No") : String(data)}</>;
  const rows = Object.entries(data).filter(([, value]) => value !== undefined);
  return rows.length ? <dl className="ws-facts">{rows.map(([name, value]) =>
    <div key={name}><dt>{label(name)}</dt><dd><Facts data={value} /></dd></div>)}</dl> : <span>None recorded</span>;
}

function Narrative({ title, items, ordered }) {
  const List = ordered ? "ol" : "ul";
  return <section><h4>{title}</h4>{Array.isArray(items) ? items.length
    ? <List>{items.map((line, i) => <li key={i}><Markdown>{line}</Markdown></li>)}</List>
    : <span>None recorded</span> : <Markdown>{items || "Unknown"}</Markdown>}</section>;
}

export function InvestigationReport({ report }) {
  const evidence = report.confirmedEvidence || {};
  const incident = evidence.incident || {};
  const analysis = report.analysis;
  const local = report.source === "monitor";
  const routes = evidence.apiMetrics?.routes || {};
  const related = (evidence.recentIncidents || []).filter(row => row.incidentId !== report.incidentId);
  return <div className="ws-report">
    <div className="ws-meta">{local ? "Monitoring summary · AI unavailable" : "AI investigation"} · {timestamp(report.generatedAt)}</div>
    <h3>Incident overview</h3>
    <Facts data={{ incidentId: report.incidentId, service: incident.service, severity: incident.severity,
      status: incident.status, endpoint: incident.route || "Unknown", firstDetected: timestamp(incident.firstSeen),
      occurrences: incident.occurrences }} />
    {incident.description && <p>{incident.description}</p>}
    <Narrative title="Executive summary" items={analysis?.executiveSummary || report.aiHypothesis} />
    <h4>Observed evidence</h4>
    {routes[incident.route] && <Facts data={routes[incident.route]} />}
    <details><summary>Request and error logs</summary><Facts data={evidence.logs || incident.logs || []} /></details>
    <details><summary>Service checks</summary><Facts data={evidence.serviceHealth} /></details>
    <details><summary>API performance</summary><Facts data={evidence.apiMetrics} /></details>
    <details><summary>Other recent incidents</summary><Facts data={related} /></details>
    <h3>Root cause analysis</h3>
    <Narrative title="Confirmed findings" items={report.confirmedFindings} />
    {analysis && <>
      <Narrative title="Probable causes" items={analysis.probableCauses} />
      {analysis.confidence && <Narrative title="Confidence" items={analysis.confidence} />}
      <Narrative title="Unknowns" items={analysis.unknowns} />
      <Narrative title="Business impact" items={analysis.businessImpact} />
      <Narrative title="Recovery priorities" ordered items={analysis.recovery} />
      <Narrative title="Prevention" items={analysis.prevention} />
    </>}
    <p className="ws-note">Investigation status · <strong>{analysis?.status || "unknown"}</strong>. {local
      ? "This summary uses monitoring records only." : "Verify AI hypotheses against logs before taking action."}</p>
  </div>;
}

function RecordLink({ id, children }) {
  const { close } = useWorkspace();
  return /^[0-9a-f]{24}$/i.test(id) ? <Link className="ws-link" to={"/report/" + id} onClick={close}>
    {children || "Open application"} <ArrowRight size={14} /></Link> : null;
}

function Applications({ result }) {
  const rows = result.applications;
  if (!rows.length) return <p>No matching applications found.</p>;
  return <>
    <div className="ws-meta">Showing {rows.length} of {result.count ?? result.requestedCount ?? rows.length}</div>
    <div className="ws-scroll"><table><thead><tr>{["Application", "Sector", "Requested", "Status", "Score", "Risk"].map(key =>
      <th key={key}>{key}</th>)}</tr></thead><tbody>{rows.map((r, i) =>
        <tr key={i}><td><RecordLink id={r.applicationId}>{r.applicantName || r.businessName || r.applicationId}</RecordLink>
          <small>{r.applicationId}</small></td><td>{r.businessSector || "—"}</td><td>{money(r.requestedAmount)}</td>
          <td>{r.applicationStatus}</td><td>{r.riskScore ?? "—"}</td><td>{r.riskCategory || "—"}</td></tr>
    )}</tbody></table></div>
  </>;
}

function LoanEvidence({ result }) {
  if (!result) return null;
  if (result.found === false) return <p>Application not found.</p>;
  if (Array.isArray(result.applications)) return <Applications result={result} />;
  if (result.totalApplications != null) return <Facts data={{
    applications: result.totalApplications, requested: money(result.totalRequestedAmount), ...result.byStatus,
    since: result.periodStart || "All recorded dates" }} />;
  const row = result.application || result;
  if (!row.applicationId) return <Facts data={result} />;
  const risk = result.assessment || row;
  const indicators = result.businessIndicators || row;
  const docs = result.application ? result.missingDocuments : row;
  const duplicates = result.application ? result.potentialDuplicates : row;
  return <>
    <Facts data={{ applicationId: row.applicationId, applicant: row.applicantName, business: row.businessName,
      category: row.businessSector, district: row.businessDistrict,
      requested: "requestedAmount" in row ? money(row.requestedAmount) : undefined, status: row.applicationStatus }} />
    {row.availableBusinessDetails && <details><summary>Business information</summary><Facts data={row.availableBusinessDetails} /></details>}
    {(risk.assessmentAvailable === false || "riskScore" in risk) && <>
      <h4>Risk assessment</h4>
      {risk.assessmentAvailable === false ? <p>No assessment on file.</p> :
        <Facts data={{ storedScore: risk.riskScore ?? null, classification: risk.riskCategory ?? null, ...risk.scoreBreakdown }} />}
    </>}
    {indicators.indicatorsAvailable === false && <p>No stored indicators.</p>}
    {indicators.indicators?.map((value, i) => <details key={i}><summary>{value.name || "Indicator " + (i + 1)}</summary><Facts data={value} /></details>)}
    {indicators.regionalIntelligence && <details><summary>Regional evidence</summary><Facts data={indicators.regionalIntelligence} /></details>}
    {risk.dataFreshness && <>
      <h4>Review summary</h4>
      <Facts data={{ positiveFactors: risk.positiveFactors, riskFactors: risk.riskFactors, limitations: risk.dataFreshness }} />
      <details><summary>Source availability</summary><Facts data={risk.sourceAvailability} /></details>
    </>}
    {docs?.documentCheckAvailable === false && <p>{docs.reason}</p>}
    {docs?.documentCheckAvailable && <Facts data={{ missingDocuments: docs.missingDocuments }} />}
    {duplicates?.potentialDuplicates && <Facts data={{ potentialDuplicates: duplicates.potentialDuplicates,
      humanVerificationRequired: duplicates.humanVerificationRequired }} />}
    <RecordLink id={row.applicationId} />
  </>;
}

function Sources({ evidence, kind }) {
  if (!Array.isArray(evidence)) return evidence ? <details className="ws-evidence"><summary>Supporting evidence</summary><Facts data={evidence} /></details> : null;
  return evidence.map((entry, i) => <details className="ws-evidence" key={i} open={kind === "loan" && i === 0}>
    <summary>{entry.tool ? label(entry.tool.replace(/^get_/, "")) : "Supporting evidence"}</summary>
    {kind === "loan" ? <LoanEvidence result={entry.result} /> : <Facts data={entry.result ?? entry} />}
  </details>);
}

function Reply({ item, kind }) {
  const { toast } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const output = useRef();
  async function download() {
    setBusy(true);
    try {
      const { data } = await adminApi.get("/api/admin/reports/" + encodeURIComponent(item.reportId) + ".pdf", { responseType: "blob" });
      if (data.type !== "application/pdf") throw new Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(data);
      link.download = "LendOps-" + kind + "-" + item.reportId + ".pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      toast("PDF downloaded");
    } catch {
      toast("PDF unavailable. Refresh the report and retry.");
    } finally { setBusy(false); }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(output.current.innerText);
      toast("Response copied");
    } catch {
      toast("Clipboard access unavailable. Select the response to copy it.");
    }
  }
  return <article className="ws-reply">
    <div ref={output.current}>{item.report ? <InvestigationReport report={item.report} /> : <>
      <Markdown>{item.content}</Markdown><Sources evidence={item.evidence} kind={kind} />
    </>}</div>
    <div className="ws-actions">
      <button type="button" onClick={copy}><Copy size={14} />Copy response</button>
      {item.reportId && <button type="button" onClick={download} disabled={busy}><Download size={14} />{busy ? "Preparing…" : "Download PDF"}</button>}
    </div>
  </article>;
}

function Toast({ notice }) {
  return notice ? <div className="ws-toast" role="status"><CheckCircle2 size={16} />{notice}</div> : null;
}

function Drawer({ kind, notice, close }) {
  const ref = useRef();
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog aria-label={agents[kind].title} ref={ref} className="ws-drawer" onCancel={close}
    onClick={e => { if (e.target === ref.current) close(); }}>
    <Assistant kind={kind} drawer />
    <Toast notice={notice} />
  </dialog>;
}

export default function WorkspaceProvider({ children }) {
  const [threads, setThreads] = useState(() => ({ loan: [newChat()], sre: [newChat()] }));
  const [drawer, setDrawer] = useState(null);
  const [notice, setNotice] = useState("");
  const timer = useRef();
  const active = useRef({});
  const location = useLocation();
  const history = useHistory();
  const toast = useCallback(message => {
    clearTimeout(timer.current);
    setNotice(message);
    timer.current = setTimeout(() => setNotice(""), 4000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const close = useCallback(() => setDrawer(null), []);
  const update = (kind, fn) => setThreads(prev => ({ ...prev, [kind]: fn(prev[kind]) }));
  const edit = (kind, fields) => update(kind, ([chat, ...rest]) => [{ ...chat, ...fields }, ...rest]);
  const start = (kind, chat = newChat()) => update(kind, list =>
    [chat, ...list.filter(c => c.messages.length || c.draft)].slice(0, 12));

  async function send(kind, value, incidentId, retry = false) {
    const current = threads[kind][0];
    const message = value.trim();
    if (!message || active.current[kind]) return;
    active.current[kind] = true;
    const previous = incidentId && !retry ? [] : current.messages;
    const messages = [...previous, { role: "user", content: message }];
    const changes = { draft: "", pending: true, failure: null, messages, incidentId: incidentId || current.incidentId };
    if (incidentId && !retry) start(kind, changes);
    else edit(kind, changes);
    try {
      const payload = { message, history: previous.slice(-8).map(({ role, content }) => ({ role, content: content.slice(0, 2000) })) };
      if (kind === "sre" && current.incidentId) payload.incidentId = current.incidentId;
      const { data } = incidentId
        ? await adminApi.post("/api/admin/system/incidents/" + encodeURIComponent(incidentId) + "/investigate")
        : await adminApi.post(kind === "loan" ? "/api/admin/assistant/chat" : "/api/admin/system/chat", payload);
      const report = incidentId ? data : data.report;
      const content = data.answer || report?.analysis?.executiveSummary || report?.aiHypothesis;
      if (typeof content !== "string" || !content.trim()) throw new Error();
      edit(kind, { pending: false, messages: [...messages, {
        role: "assistant", content, report, evidence: data.evidence, reportId: data.reportId || report?.reportId
      }] });
      if (report?.incidentId) window.dispatchEvent(new Event("lendops:investigated"));
    } catch (err) {
      edit(kind, { pending: false, messages: previous, failure: { error: errorText(err), message, incidentId } });
    } finally {
      active.current[kind] = false;
    }
  }

  function openAgent(kind, incidentId) {
    if (!agents[kind]) return;
    setDrawer(kind);
    if (kind === "sre" && typeof incidentId === "string" && incidentId) {
      if (active.current.sre) toast("An investigation is already in progress.");
      else send(kind, "Investigate incident " + incidentId, incidentId);
    }
  }

  function expand(kind) {
    close();
    if (location.pathname !== agents[kind].path) history.push(agents[kind].path, { fromWorkspace: location.pathname + location.search });
  }

  function minimise(kind) {
    const previous = location.state?.fromWorkspace;
    history.push(previous || (kind === "loan" ? "/all-report" : "/system-health"));
    setDrawer(kind);
  }

  return <Workspace.Provider value={{ threads, send, start, update, edit, openAgent, close, expand, minimise, toast }}>
    {children}
    {drawer ? <Drawer kind={drawer} key={drawer} close={close} notice={notice} /> : <Toast notice={notice} />}
  </Workspace.Provider>;
}

function Action({ title, Icon, ...props }) {
  return <button type="button" aria-label={title} title={title} {...props}><Icon size={17} /></button>;
}

export function Assistant({ kind, drawer = false }) {
  const { send, threads, edit, update, start, close, expand, minimise } = useWorkspace();
  const [showHistory, setShowHistory] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const list = threads[kind];
  const { messages, pending, draft, failure, incidentId } = list[0];
  const { title, Icon, intro, hint, questions, placeholder } = agents[kind];
  const log = useRef();
  const latest = useRef();
  useEffect(() => {
    const panel = log.current;
    if (!panel) return;
    const reply = latest.current;
    panel.scrollTop = reply ? reply.offsetTop - 16 : panel.scrollHeight;
  }, [messages, pending, showHistory, failure]);
  useEffect(() => { setShowHistory(false); setConfirm(false); }, [kind, pending]);
  const submit = () => send(kind, draft);
  return <section className="ws-agent" aria-label={title}>
    <div className="ws-toolbar">
      <div className="ws-title"><Icon size={22} /><strong>{title}</strong></div>
      <Action title="New conversation" Icon={Plus} disabled={pending} onClick={() => {
        start(kind); setShowHistory(false); setConfirm(false);
      }} />
      <Action title="Conversation history" Icon={History} disabled={pending} aria-expanded={showHistory}
        onClick={() => { setConfirm(false); setShowHistory(!showHistory); }} />
      <Action title="Clear conversation" Icon={Trash2} disabled={pending || (!messages.length && !draft && !failure)}
        onClick={() => { setConfirm(true); setShowHistory(false); }} />
      {drawer ? <>
        <Action title="Expand workspace" Icon={Maximize2} onClick={() => expand(kind)} />
        <Action title="Minimise assistant" Icon={X} onClick={close} />
      </> : <Action title="Minimise assistant" Icon={Minimize2} onClick={() => minimise(kind)} />}
    </div>
    {confirm && <div className="ws-confirm" role="alert">
      Clear this conversation?
      <button type="button" onClick={() => { update(kind, ([first, ...rest]) => [newChat(), ...rest]); setConfirm(false); }}>Clear</button>
      <button type="button" onClick={() => setConfirm(false)}>Cancel</button>
    </div>}
    {showHistory ? <div className="ws-log"><div className="ws-history">
      <h3>Conversation history</h3>
      <p>Up to 12 conversations in this session. Leaving the session clears these messages.</p>
      {list.map((chat, i) => <button key={i} type="button" onClick={() => {
        update(kind, chats => [chat, ...chats.filter(c => c !== chat)]); setShowHistory(false);
      }}><BookOpen size={16} /><span>{chat.messages[0]?.content || chat.draft || "New conversation"}</span>
        {!i && <small>Current</small>}</button>)}
    </div></div> : <div className="ws-log" ref={log} aria-live="polite">
      {!messages.length && !failure && <div className="ws-start">
        <div className="ws-emblem"><Icon size={31} /></div>
        <h2>{intro}</h2><p>{hint}</p>
        <div className="ws-prompts">{questions.map(([Symbol, prompt]) =>
          <button key={prompt} type="button" onClick={() => send(kind, prompt)}><Symbol size={18} />
            <span>{prompt}</span><ArrowRight size={16} /></button>)}</div>
        {kind === "sre" && <Link className="ws-link" onClick={close} to="/incidents">Choose an incident to investigate <ArrowRight size={15} /></Link>}
      </div>}
      <div className="ws-transcript">
        {messages.map((item, i) => item.role === "user" ? <p key={i} className="ws-user">{item.content}</p>
          : <div key={i} ref={i === messages.length - 1 && !failure ? latest : null}><Reply item={item} kind={kind} /></div>)}
        {pending && <p className="ws-progress" role="status"><LoaderCircle size={17} />
          {kind === "loan" ? "Checking loan records…" : "Investigating system evidence…"}</p>}
        {failure && <>
          <p className="ws-user">{failure.message}</p>
          <div className="ws-error" role="alert">{failure.error}
            <button type="button" onClick={() => send(kind, failure.message, failure.incidentId, true)}>
              <RotateCcw size={14} />Retry</button>
          </div></>}
      </div>
    </div>}
    <div className="ws-footer">
      <form onSubmit={e => { e.preventDefault(); submit(); }}>
        <textarea aria-label={"Message " + title} rows="2" placeholder={placeholder} maxLength={2000}
          disabled={pending} value={draft}
          onChange={e => edit(kind, { draft: e.target.value })}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
          }} />
        <button type="submit" aria-label="Send message" disabled={pending || !draft.trim()}><ArrowUp size={19} /></button>
      </form>
      <small><ShieldCheck size={14} />{kind === "loan"
        ? "Read only. Use application IDs and keep personal details private. Bankers make final decisions."
        : "Read only. Verify hypotheses before acting." + (incidentId ? " Incident " + incidentId : "")}</small>
    </div>
  </section>;
}
