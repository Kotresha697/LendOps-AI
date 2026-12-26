import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Files, CircleCheck, Clock3, IndianRupee, ArrowRight, Download, RefreshCw, Search, ShieldAlert } from "lucide-react";
import api from "../../api";
import { useWorkspace } from "../../Workspace";
import "./index.css";

const labels = ["Pending", "Approved", "Under Review", "Rejected"];
const statusColors = ["#df9836","#119486","#597ac4","#d2525e","#8da1b5"];
const riskColors = ["#119486","#df9836","#d2525e","#8da1b5"];
const titles = {overview:"Portfolio overview", applications:"Loan applications", risk:"Risk assessment", reports:"Assessment reports", analytics:"Business analytics"};
const present = n => n !== null && n !== undefined && n !== "" && Number.isFinite(Number(n));
export const money = n => present(n) ? "\u20b9" + Number(n).toLocaleString("en-IN") : "\u2014";
export const date = d => d && Number.isFinite(Date.parse(d)) ? new Date(d).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"}) : "—";
export const Status = ({code}) => <span className={"bk-status bk-status-" + code}>{labels[code] || "Unknown"}</span>;

export function DownloadReport({id}) {
  const [busy,setBusy] = useState(false);
  const {toast} = useWorkspace();
  async function download() {
    setBusy(true);
    try {
      const {data} = await api.get("/api/admin/applications/" + encodeURIComponent(id) + "/report.pdf",{responseType:"blob"});
      if (!data.type.includes("pdf")) throw Error();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(data);
      a.download = "LendOps-assessment-" + id + ".pdf";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href),30000);
    } catch {toast("Unable to download the assessment. Please try again.");}
    finally {setBusy(false);}
  }
  return <button className="lo-btn" onClick={download} disabled={busy}><Download size={15}/>{busy ? "Preparing..." : "Download PDF"}</button>;
}

function Distribution({title, groups, colors}) {
  const total = groups.reduce((sum,[,n]) => sum+n,0);
  let offset = 0;
  const segments = groups.map(([label,n],i) => {
    const start = offset;
    offset += 100*n/total;
    return <circle key={label} cx="50" cy="50" r="42" fill="none" pathLength="100" strokeWidth="11"
      stroke={colors[i]} strokeDasharray={100*n/total + " 100"} strokeDashoffset={-start}/>;
  });
  return <section className="lo-card">
    <h2>{title}</h2>
    <div className="bk-breakdown">
      <div className="bk-ring"><svg aria-hidden="true" viewBox="0 0 100 100">{segments}</svg>
        <strong>{total}<small>Applications</small></strong>
      </div>
      <div>{groups.map(([label,n],i) => <div className="bk-line" key={label}>
        <i style={{background:colors[i]}}/>{label}<b>{n}</b>
      </div>)}</div>
    </div>
  </section>;
}

function sum(rows,field) {
  const values = rows.map(r=>r[field]).filter(present);
  return values.length ? values.reduce((s,n)=>s+Number(n),0) : null;
}
function average(rows,field) {
  const values = rows.filter(r=>present(r[field]));
  return values.length ? Math.round(sum(values,field)/values.length) : null;
}
function Analytics({rows}) {
  const sectors = Array.from(new Set(rows.map(r=>r.sector)));
  const top = rows.slice().sort((a,b)=>b.amountApplied-a.amountApplied).slice(0,12);
  const max = Math.max(1,...top.map(r=>Number(r.amountApplied)||0),...top.map(r=>Number(r.amountApproved)||0));
  return <div className="bk-grid">
    <section className="lo-card"><h2>Sector distribution</h2>
      {sectors.map(s => {
        const count = rows.filter(r=>r.sector===s).length;
        return <div className="bk-bars" key={s}><strong>{s}<span>{count}</span></strong>
          <div><i style={{width:100*count/rows.length+"%"}}/></div></div>;
      })}
    </section>
    <section className="lo-card"><h2>Requested vs approved</h2><p>Up to 12 largest requests</p>
      {top.map(r => <div className="bk-bars" key={r.userId}>
        <Link to={"/report/"+r.userId}>{r.businessName || r.userId}</Link>
        {["amountApplied","amountApproved"].map((key,i)=><React.Fragment key={key}>
          <strong>{i?"Approved":"Requested"}<span>{money(r[key])}</span></strong>
          <div><i style={{width:Math.max(0,100*r[key]/max)+"%",background:i?"#109285":"#597ac4"}}/></div>
        </React.Fragment>)}
      </div>)}
    </section>
  </div>;
}

function Applications({rows,view}) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState({});
  const [sort, setSort] = useState("applicationDate-desc");
  const [page,setPage] = useState(0);
  const [key,direction] = sort.split("-");
  const preview = view==="overview";
  const limit = preview ? 5 : 15;
  const filtered = rows.filter(r =>
    [r.name,r.businessName,r.userId,r.mobileNumber].some(v=>String(v??"").toLowerCase().includes(query.toLowerCase().trim())) &&
    Object.entries(filters).every(([k,v])=>!v || r[k]===v));
  const value = r => key==="applicationDate" ? Date.parse(r[key]) : Number(r[key]);
  filtered.sort((a,b) => (direction==="asc"?1:-1) * (key==="name" ?
    String(a.name||"").localeCompare(String(b.name||"")) : value(a)-value(b)));
  const current = Math.min(page,Math.max(0,Math.ceil(filtered.length/limit)-1));
  return <section className="lo-card bk-table">
    <div className="bk-row"><h2>{preview?"Recent applications":"Applications"} <small>{filtered.length}</small></h2>
      {preview && <Link to="/all-report">View all <ArrowRight size={15}/></Link>}
    </div>
    {!preview && <div className="bk-filter" onChange={()=>setPage(0)}>
      <label><Search size={16}/><input type="search" aria-label="Search applications" placeholder="Applicant, business, ID or mobile" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      {[["status","Status"],["risk","Risk"],["sector","Sector"],["businessState","State"],["businessDistrict","District"]].map(([k,name]) =>
        <select key={k} aria-label={name} value={filters[k]||""} onChange={e=>setFilters({...filters,[k]:e.target.value})}>
          <option value="">{name}</option>
          {Array.from(new Set(rows.map(r=>r[k]).filter(Boolean))).sort().map(v=><option key={v}>{v}</option>)}
        </select>)}
      <select aria-label="Sort applications" value={sort} onChange={e=>setSort(e.target.value)}>
        {Object.entries({applicationDate:["Newest","Oldest"],name:["Name Z–A","Name A–Z"],amountApplied:["Largest request","Smallest request"],amountApproved:["Highest approved","Lowest approved"],bizfizScore:["Highest score","Lowest score"]}).map(([k,pair])=>pair.map((v,i)=>
          <option key={v} value={k+(i?"-asc":"-desc")}>{v}</option>))}
      </select>
    </div>}
    {!filtered.length ? <p role="status">No matching applications. Try changing your filters.</p> :
      <div className="bk-scroll"><table><thead><tr>
        {["Applicant","Business","Requested","Risk score","Status","Submitted","Action"].map(h=><th key={h}>{h}</th>)}
      </tr></thead><tbody>
        {filtered.slice(current*limit,current*limit+limit).map(r=><tr key={r.userId}>
          <td data-label="Applicant"><b>{r.name || "—"}</b><small title={r.userId}>{preview ? "#"+r.userId.slice(-8) : r.userId}</small>{!preview && <small>{r.mobileNumber}</small>}</td>
          <td data-label="Business">{r.businessName || "—"}<small>{r.sector}</small>{!preview && <small>{[r.businessDistrict,r.businessState].filter(Boolean).join(", ")}</small>}</td>
          <td data-label="Requested">{money(r.amountApplied)}</td>
          <td data-label="Risk score"><b>{r.bizfizScore ?? "—"}</b><small>{r.risk}</small></td>
          <td data-label="Status"><Status code={r.applicationStatus}/></td>
          <td data-label="Submitted">{date(r.applicationDate)}</td>
          <td data-label="Action"><Link to={"/report/"+r.userId}>Review <ArrowRight size={14}/></Link>
            {view==="reports" && <DownloadReport id={r.userId}/>}</td>
        </tr>)}
      </tbody></table></div>}
    {!preview && filtered.length>limit && <div className="bk-row">
      <button className="lo-btn" disabled={!current} onClick={()=>setPage(current-1)}>Previous</button>
      Page {current+1} of {Math.ceil(filtered.length/limit)}
      <button className="lo-btn" disabled={(current+1)*limit>=filtered.length} onClick={()=>setPage(current+1)}>Next</button>
    </div>}
  </section>;
}

export default function Portfolio({view}) {
  const [rows,setRows] = useState(null);
  const [update,refresh] = useState(0);
  const {toast} = useWorkspace();
  useEffect(()=>{
    let active = true;
    setRows(null);
    api.get("/api/admin/applications").then(({data})=>{
      if (!active) return;
      setRows(data.map(r=>({...r,sector:r.businessSector || r.typeOfBusiness || "Unknown",risk:r.riskCategory || "Unscored",status:labels[r.applicationStatus] || "Unknown"})));
      if(update) toast("Applications refreshed");
    }).catch(()=>{if(active) setRows(false);});
    return ()=>{ active=false; };
  },[update,toast]);
  const approved = rows ? rows.filter(r=>r.applicationStatus===1) : [];
  const groups = (field,names) => [...names,...new Set(rows.map(r=>r[field]).filter(n=>!names.includes(n)))].map(n=>[n,rows.filter(r=>r[field]===n).length]);
  return <main className="bk">
    <div className="bk-row"><div><h1>{titles[view]}</h1>
      <p>{{overview:"Loan activity and risk across all applications.",applications:"Search and review submitted applications.",risk:"Inspect stored scores and the evidence behind each assessment.",analytics:"Compare demand, sector mix and approved amounts.",reports:"Open an assessment or download the latest report."}[view]}</p></div>
      <button className="lo-btn" disabled={rows===null} onClick={()=>refresh(update+1)}><RefreshCw size={15}/>Refresh</button>
    </div>
    {rows===null ? <div className="bk-skeleton" role="status">Loading applications...</div> :
      rows===false ? <div role="alert" className="lo-error">Unable to load applications. Use Refresh to retry.</div> :
      !rows.length ? <section className="lo-card"><h2>No applications yet</h2><p>Loan requests will appear here once submitted.</p></section> :
      <>
        {["overview","analytics","risk"].includes(view) && <div className="bk-metrics">
          {(view==="analytics" ? [[IndianRupee,"Avg. requested",money(average(rows,"amountApplied"))],[CircleCheck,"Avg. approved",money(average(approved,"amountApproved"))],[Files,"Total requested",money(sum(rows,"amountApplied"))],[IndianRupee,"Total approved",money(sum(approved,"amountApproved")??0)]] :
            [[Files,"Total applications",rows.length],[Clock3,"Awaiting decision",rows.filter(r=>[0,2].includes(r.applicationStatus)).length],
            view==="risk" ? [ShieldAlert,"High risk",rows.filter(r=>r.risk==="High").length] : [IndianRupee,"Total requested",money(sum(rows,"amountApplied"))],
            [ShieldAlert,"Average score",average(rows,"bizfizScore")??"—"]]).map(([Icon,label,n])=>
              <div className="lo-card" key={label}><Icon size={20}/><span>{label}</span><strong>{n}</strong></div>)}
        </div>}
        {["overview","risk"].includes(view) && <div className="bk-grid">
          <Distribution title="Application status" groups={groups("status",labels)} colors={statusColors}/>
          <Distribution title="Risk distribution" groups={groups("risk",["Low","Moderate","High"])} colors={riskColors}/>
        </div>}
        {view==="analytics"?<Analytics rows={rows}/>:<Applications rows={rows} view={view}/>}
      </>}
  </main>;
}
