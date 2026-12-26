import React, {useRef,useState} from "react";
import {Link, useHistory} from "react-router-dom";
import {ArrowLeft,Trash2} from "lucide-react";
import api from "../../api";
import {useWorkspace} from "../../Workspace";
import {Status, date, money, DownloadReport} from "../AllRequestPage";
import "./FullReport.css";

function Fields({title,fields}) {
  return <section className="lo-card">
    <h2>{title}</h2>
    <dl className="bk-fields">{Object.entries(fields).map(([name,value])=>
      <div key={name}><dt>{name}</dt><dd>{value === "" ? "—" : value ?? "—"}</dd></div>)}</dl>
  </section>;
}

const actions = {approve:"Approve",review:"Under review",reject:"Reject",delete:"Delete application"};
function Decision({record}) {
  const {toast} = useWorkspace();
  const history = useHistory();
  const dialog = useRef(null);
  const [action,setAction] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  function initiate(name) {
    setAction(name);
    setError("");
    dialog.current.showModal();
  }
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if(action==="delete") await api.delete("/api/admin/application/"+record.userId);
      else await api.post("/api/admin/update-status",{
        userId:record.userId,status:action,approvedAmount:action==="approve"?Number(event.currentTarget.elements.amount.value):0,
      });
      toast(action==="delete" ? "Application deleted." : "Decision saved.");
      history.push("/all-report");
    } catch(e) {
      const detail = e.response?.data?.detail;
      setError(typeof detail==="string" ? detail : "The change could not be saved. Please try again.");
      setBusy(false);
    }
  }
  return <section className="lo-card">
    <h2>Bank review</h2>
    <p>Verify the supporting records before recording a decision. Only authorised employees may take these actions.</p>
    <div className="bk-actions">
      {Object.entries(actions).map(([key,label])=>
        <button type="button" className={"lo-btn "+(key==="approve"?"lo-primary":key==="review"?"":"bk-danger")}
          key={key} onClick={()=>initiate(key)}>{key==="delete" && <Trash2 size={15}/>}{label}</button>)}
    </div>
    <dialog className="bk-dialog" ref={dialog} aria-labelledby="bk-confirm" onCancel={e=>{if(busy)e.preventDefault();}}>
      <form onSubmit={save}>
        <h2 id="bk-confirm">{actions[action]}</h2>
        <p>{record.application.businessName} · {record.userId}</p>
        {action==="approve" ? <label>Approved amount in INR
          <input name="amount" type="number" min="1" max={record.requestedAmount} required step="1"
            defaultValue={record.allowedCredit||""}/></label> :
          <p>{action==="delete" ? "Permanently delete this application and its linked assessment? This cannot be undone." :
            "This replaces the current status and clears any previous approval amount. Continue?"}</p>}
        {error && <div className="lo-error" role="alert">{error}</div>}
        <div className="bk-actions">
          <button type="button" disabled={busy} className="lo-btn" onClick={()=>dialog.current.close()}>Cancel</button>
          <button className="lo-btn lo-primary" disabled={busy}>{busy?"Saving...":"Confirm "+actions[action]}</button>
        </div>
      </form>
    </dialog>
  </section>;
}

function Factors({title,items}) {
  return <section className="lo-card"><h2>{title}</h2>
    {items?.length?<ul>{items.map((item,i)=><li key={i}>{item}</li>)}</ul>:<p>No factors recorded.</p>}
  </section>;
}

export default function FullReport({record}) {
  const a = record.application;
  const status = <Status code={record.applicationStatus}/>;
  return <main className="bk">
    <Link to="/all-report"><ArrowLeft size={16}/>Loan applications</Link>
    <div className="bk-row">
      <div><h1>{a.businessName || a.name || "Application record"}</h1><p>Application ID · {record.userId}</p></div>
      <DownloadReport id={record.userId}/>
    </div>
    <div className="bk-grid">
      <Fields title="Application overview" fields={{
        Applicant:a.name, Phone:a.mobileNumber, Email:a.email, Submitted:date(a.applicationDate||a.createdAt),
        Status:status,"Loan purpose":a.purposeOfLoan||a.loanPurpose,
        Requested:money(record.requestedAmount), Approved:money(record.amountApproved),
        "Tenure (months)":a.tenureMonths,
      }}/>
      <Fields title="Business details" fields={{
        Business:a.businessName, Sector:a.businessSector||a.typeOfBusiness, Category:a.businessCategory,
        "Years in business":a.yearsInBusiness, Address:a.businessAddress, District:a.businessDistrict,
        State:a.businessState, "PIN code":a.businessPinCode,
      }}/>
      <Fields title="Financial activity" fields={{
        "Monthly revenue":money(a.monthlyRevenue), "Monthly transactions":a.monthlyTransactionCount,
        "Average transaction":money(a.averageTransactionValue), "Digital payments (%)":a.digitalPaymentPercentage,
      }}/>
      <Fields title="Stored risk assessment" fields={{
        "LendOps AI score":record.bizfizScore==null ? null : record.bizfizScore+" / 100",
        Classification:record.riskCategory, "Engine recommendation":record.recommendation,
        "Eligible amount":money(record.eligibleAmount),
      }}/>
    </div>
    <section className="lo-card">
      <h2>Score breakdown</h2>
      {record.transactionalAnalysis?.length ? record.transactionalAnalysis.map(item=>
        <div className="bk-bars" key={item.name}>
          <strong>{item.name}<span>{item.value ?? "—"}</span></strong>
          <div><i style={{width:Math.max(0,Math.min(100,Number(item.value)||0))+"%"}}/></div>
        </div>):<p>No stored breakdown is available.</p>}
    </section>
    <div className="bk-grid">
      <Factors title="Positive factors" items={record.positiveFactors}/>
      <Factors title="Risk factors" items={record.riskFactors}/>
    </div>
    <section className="lo-card">
      <h2>Business indicators</h2>
      <p>Assessment-time evidence may include historical data. Verify current conditions before deciding.</p>
      {!record.indicators?.length ? <p>No indicators recorded.</p> : record.indicators.map((item,i)=>
        <details className="bk-indicator" key={i}>
          <summary>{item.name} · {item.rating ?? "Unrated"}</summary>
          <p>{item.remark || item.remarks || item.message}</p>
          <p>{String(item.source || "").replace(/\bbizfiz\b/gi, "LendOps AI")}</p>
          {item.competitionLevel && <p>Competition level · {item.competitionLevel}</p>}
          {item.districtRank > 0 && item.totalDistricts > 0 &&
            <p>District rank · {item.districtRank} of {item.totalDistricts}</p>}
          {["competitors","sectors","moreProsperousAreas","betterAreas"].filter(key=>item[key]).map(key=>
            <ul key={key}>{Object.entries(item[key]).map(([k,v])=><li key={k}>
              {!Array.isArray(item[key]) && k+" · "}{typeof v==="object"?Object.values(v||{}).join(", "):v}
            </li>)}</ul>)}
        </details>)}
    </section>
    <Decision record={record}/>
  </main>;
}
