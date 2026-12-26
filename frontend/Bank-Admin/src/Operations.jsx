import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Link, useLocation, useHistory } from 'react-router-dom';
import {
  Activity, ArrowDown, ArrowUp, ArrowUpDown, ArrowRight, Bot, ChevronLeft,
  ChevronRight, Database, Download, FileText, Globe, Landmark, MapPin, RefreshCw,
  Search, Server, Sparkles, X
} from 'lucide-react';
import api from './api';
import { useWorkspace, InvestigationReport } from './Workspace';
import './Operations.css';

const endpoint = '/api/admin/system/';
const pages = {health:'System health', performance:'API performance', incidents:'Incident management', investigations:'Investigation reports'};
const services = {
  fastapi:['FastAPI',Server,'Application server'],
  mongodb:['MongoDB',Database,'Database connection'],
  gemini:['Gemini',Bot,'AI provider'],
  geoapify:['Geoapify',MapPin,'Location services'],
  phonepePulse:['PhonePe Pulse',Globe,'Regional payment data'],
  setu:['Setu',Landmark,'Account aggregation']
};
const labels = {available:'Operational', healthy:'Operational', stale:'Stale data', not_configured:'Not configured', configured_unverified:'Unknown'};
const statuses = ['open','investigating','acknowledged','resolved','closed'];
const severities = ['critical','high','medium','low'];
const isActive = row => !['resolved','closed'].includes(row.status);
const display = value => labels[value] || String(value || 'unknown').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const serviceName = key => key === 'phonepe_pulse' ? 'PhonePe Pulse' : services[key]?.[0] || display(key);
const dateTime = value => value ? new Date(value).toLocaleString('en-GB',{day:'2-digit',month:'short', year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}) : 'Unknown';
const number = n => Number.isFinite(n) ? n.toLocaleString('en-IN',{maximumFractionDigits:1}) : '—';
const pageSize = 10;

function Badge({value}) {
  return <span className={'op-badge op-' + (value || 'unknown')}>{display(value)}</span>;
}

function Totals({items}) {
  return <dl className="op-totals">{items.map(([label,value,tone]) =>
    <div key={label}><dt>{label}</dt><dd className={tone}>{value}</dd></div>
  )}</dl>;
}

function IncidentsSummary({rows}) {
  const count = fn => number(rows.filter(fn).length);
  return <Totals items={[
    ['Open', count(r => r.status === 'open')],
    ['Investigating', count(r => r.status === 'investigating')],
    ['Active critical', count(r => isActive(r) && r.severity === 'critical'),'op-danger'],
    ['Active high', count(r => isActive(r) && r.severity === 'high'),'op-warning'],
    ['Resolved', count(r => r.status === 'resolved')]
  ]}/>;
}

function Health({health}) {
  return <section className="op-box">
    <div className="op-row">
      <h2>Service availability <Badge value={health.status}/></h2>
      <span>Checked {dateTime(health.checkedAt)}</span>
    </div>
    <div className="op-services">{Object.entries(services).map(([key,[label,Icon,caption]]) => {
      const s = health.services[key] || (key === 'phonepePulse' && health.services.phonepe_pulse) || {};
      return <article key={key}>
        <div className="op-row"><strong><Icon size={17}/>{label}</strong><Badge value={s.status}/></div>
        <span>{s.dataThrough ? 'Snapshot through '+s.dataThrough : s.status === 'configured_unverified' ? 'Configured, awaiting verification' : caption}</span>
      </article>;
    })}</div>
  </section>;
}

function Metrics({metrics, detailed}) {
  const [filter,setFilter] = useState('');
  const [order,setOrder] = useState('requests');
  const {totals:t, routes} = metrics;
  const list = Object.entries(routes);
  const avg = t.averageDurationMs ?? list.reduce((a,[,r]) => a+r.requests*r.averageDurationMs,0)/t.requests;
  const max = Math.max(1,...list.map(([,r]) => r.requests));
  const shown = list.filter(([route]) => route.toLowerCase().includes(filter.toLowerCase())).sort((a,b) => b[1][order]-a[1][order]);
  return <section className="op-box">
    <div className="op-row"><h2>Request telemetry</h2>{detailed ? <span>Since process start</span> :
      <Link to="/performance">API performance <ArrowRight size={15}/></Link>}</div>
    <Totals items={[
      ['Requests',number(t.requests)], ['Successful',number(t.successful),'op-positive'],
      ['Failed (4xx/5xx)',number(t.failed),'op-danger'], ['Slow',number(t.slowRequests)],
      ['Average latency',t.requests ? number(avg)+' ms':'—'],
      ['Error rate',t.requests ? (100*t.failed/t.requests).toFixed(2)+'%':'—']
    ]}/>
    {detailed && <>
      <div className="op-controls">
        <label className="op-search"><Search size={16}/><input aria-label="Search endpoints" type="search" placeholder="Search by endpoint" value={filter} onChange={e=>setFilter(e.target.value)}/></label>
        <select aria-label="Order endpoints" value={order} onChange={e=>setOrder(e.target.value)}>
          <option value="requests">Most requests</option><option value="failed">Most failures</option>
          <option value="slowRequests">Most slow requests</option><option value="averageDurationMs">Highest latency</option>
        </select>
      </div>
      {shown.length ? <div className="op-scroll"><table>
        <thead><tr>{['Endpoint','Requests','Successful','Failed','Slow','Avg ms','Error rate'].map(x=><th key={x}>{x}</th>)}</tr></thead>
        <tbody>{shown.map(([route,r]) => <tr key={route}>
          <td><code>{route}</code></td>
          <td><div className="op-track"><i style={{width: (100*r.requests/max)+'%'}}/></div>{number(r.requests)}</td>
          <td>{number(r.successful)}</td><td className={r.failed?'op-danger':''}>{number(r.failed)}</td>
          <td>{number(r.slowRequests)}</td><td>{number(r.averageDurationMs)}</td>
          <td>{r.requests ? (100*r.failed/r.requests).toFixed(2)+'%':'—'}</td>
        </tr>)}</tbody>
      </table></div> : <p className="op-empty">{filter ? 'No endpoints match your search.' : 'No requests measured yet. Refresh after using the portal.'}</p>}
    </>}
  </section>;
}

function Detail({item,close,refresh,actions}) {
  const dialog = useRef(null);
  const [status,setStatus] = useState(item.status);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const {toast} = useWorkspace();
  useEffect(()=>{
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  },[]);
  useEffect(()=>setStatus(item.status),[item.status]);
  async function save(){
    setSaving(true);
    setError('');
    try {
      await api.patch(endpoint+'incidents/'+item.incidentId+'/status',{status});
      await refresh();
      window.dispatchEvent(new Event('lendops:incidents'));
      toast('Incident status updated');
    } catch (e) {
      setError('Status change failed. Refresh and try again.');
    } finally {setSaving(false);}
  }
  return <dialog className="op-drawer" ref={dialog} onCancel={close} aria-labelledby="op-detail-title"
    onClick={e=>{if(e.target===dialog.current) close();}}>
    <div>
      <div className="op-row"><h2 id="op-detail-title">Incident details</h2><button aria-label="Close incident" onClick={close}><X size={18}/></button></div>
      <div className="op-meta"><Badge value={item.severity}/><Badge value={item.status}/></div>
      <h3>{item.description}</h3>
      <dl className="op-facts">{[
        ['Incident ID',item.incidentId],['Service',serviceName(item.service)],['Endpoint',item.route || 'Not recorded'],
        ['Category',display(item.category)],['Occurrences',number(item.occurrences)],['First detected',dateTime(item.firstSeen)],['Last detected',dateTime(item.lastSeen)]
      ].map(([name,value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <div className="op-meta"><select aria-label="Incident status" value={status} onChange={e=>setStatus(e.target.value)} disabled={saving}>
        {statuses.map(s=><option key={s} value={s}>{display(s)}</option>)}
      </select><button onClick={save} disabled={saving || status===item.status}>{saving?'Saving…':'Save status'}</button></div>
      {error && <p role="alert">{error}</p>}
      {!!item.logs?.length && <details><summary>Recent observations ({item.logs.length})</summary>
        {item.logs.map((log,i)=><div className="op-log" key={i}>{typeof log==='string' ? log : Object.entries(log).map(([k,v])=>
          <div key={k}><b>{display(k.replace(/([A-Z])/g,' $1'))}</b> {typeof v === 'object' ? JSON.stringify(v) : String(v)}</div>)}</div>)}
      </details>}
      {actions(item,true)}
      {item.investigation && <InvestigationReport report={item.investigation}/>}
    </div>
  </dialog>;
}

const columns = [['incidentId','Incident ID'],['service','Service'],['description','Description'],['severity','Severity'],['status','Status'],['occurrences','Count'],['firstSeen','First detected'],['lastSeen','Last detected']];
const blank = {query:'',severity:'',service:'',status:'',from:'',to:''};

function Incidents({rows,reports,refresh}) {
  const [filters,setFilters] = useState(blank);
  const [sort,setSort] = useState({key:'lastSeen',dir:-1});
  const [page,setPage] = useState(1);
  const [downloading,setDownloading] = useState('');
  const {openAgent,toast} = useWorkspace();
  const location = useLocation();
  const history = useHistory();
  const params = new URLSearchParams(location.search);
  const id = params.get('id') || params.get('incidentId');
  const selected = rows.find(r=>r.incidentId===id);
  const close = () => history.replace(location.pathname);
  const show = row => history.replace(location.pathname+'?id='+encodeURIComponent(row.incidentId));
  const subset = reports ? rows.filter(r=>r.investigation) : rows;
  const matches = subset.filter(r=>{
    const haystack = [r.incidentId,serviceName(r.service),r.description,r.category,r.route].join(' ').toLowerCase();
    return haystack.includes(filters.query.trim().toLowerCase()) &&
      ['severity','status','service'].every(key=>!filters[key] || r[key]===filters[key]) &&
      (!filters.from || new Date(r.firstSeen) >= new Date(filters.from+'T00:00:00')) &&
      (!filters.to || new Date(r.firstSeen) <= new Date(filters.to+'T23:59:59.999'));
  }).sort((a,b)=>{
    const key=sort.key;
    if(key==='severity') return sort.dir*(severities.indexOf(a[key])-severities.indexOf(b[key]));
    return sort.dir*String(a[key]).localeCompare(String(b[key]),undefined,{numeric:true});
  });
  const total = Math.max(1, Math.ceil(matches.length/pageSize));
  const current = Math.min(page,total);
  const filter = (key,value)=>{setFilters({...filters,[key]:value});setPage(1);};
  const updateSort = key=>{setSort({key,dir:sort.key===key?-sort.dir:1});setPage(1);};
  const download = async row=>{
    setDownloading(row.incidentId);
    try {
      const response = await api.get(endpoint+'incidents/'+row.incidentId+'/report.pdf',{responseType:'blob'});
      const link=document.createElement('a');
      link.href=URL.createObjectURL(response.data);
      link.download='LendOps-incident-'+row.incidentId+'.pdf';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),15000);
    } catch (e) {toast('PDF unavailable. Refresh the incident and retry.');}
    finally {setDownloading('');}
  };
  const actions = (row,full=false) => <div className="op-actions">
    {!full && <button title="View details" aria-label="View details" onClick={()=>show(row)}><FileText size={16}/></button>}
    <button title="Investigate with AI" aria-label="Investigate with AI" className={full?'op-primary':''}
      onClick={()=>{if(full)close();openAgent('sre',row.incidentId);}}>
      <Sparkles size={16}/>{full && 'Investigate with AI'}</button>
    <button title="Download PDF" aria-label="Download PDF" disabled={!!downloading} onClick={()=>download(row)}>
      <Download size={16}/>{full && (downloading ? 'Downloading…':'Download PDF')}</button>
  </div>;
  return <>
    {!reports && <section className="op-box"><IncidentsSummary rows={rows}/></section>}
    <section className="op-box">
      <div className="op-controls">
        <label className="op-search"><Search size={16}/><input type="search" aria-label="Search incidents" placeholder="Search ID, service or description" value={filters.query} onChange={e=>filter('query',e.target.value)}/></label>
        {Object.entries({severity:severities,service:[...new Set(subset.map(r=>r.service))],status:statuses}).map(([key,values])=>
          <select aria-label={'Filter by '+key} key={key} value={filters[key]} onChange={e=>filter(key,e.target.value)}>
            <option value="">{({severity:'All severities',service:'All services',status:'All statuses'})[key]}</option>
            {values.map(v=><option key={v} value={v}>{key==='service'?serviceName(v):display(v)}</option>)}
          </select>)}
        {['from','to'].map(key=><label key={key}>{display(key)} <input type="date" aria-label={'First detected '+key} value={filters[key]} onChange={e=>filter(key,e.target.value)}/></label>)}
        <button onClick={()=>{setFilters(blank);setPage(1);}}>Reset</button>
      </div>
      {matches.length ? <>
        <div className="op-scroll"><table>
          <thead><tr>{columns.map(([key,label])=>{
            const Icon=sort.key===key?(sort.dir===1?ArrowUp:ArrowDown):ArrowUpDown;
            return <th key={key} aria-sort={sort.key===key?(sort.dir===1?'ascending':'descending'):'none'}><button onClick={()=>updateSort(key)}>{label}<Icon size={13}/></button></th>;
          })}<th>Actions</th></tr></thead>
          <tbody>{matches.slice((current-1)*pageSize,current*pageSize).map(row=>
            <tr key={row.incidentId}>
              <td><button className="op-id" title={row.incidentId} onClick={()=>show(row)}>{row.incidentId.slice(0,8)}</button></td>
              <td>{serviceName(row.service)}</td>
              <td className="op-desc">{row.description}{reports && <small>{dateTime(row.investigation.generatedAt)}</small>}</td>
              <td><Badge value={row.severity}/></td><td><Badge value={row.status}/></td><td>{number(row.occurrences)}</td>
              <td>{dateTime(row.firstSeen)}</td><td>{dateTime(row.lastSeen)}</td><td>{actions(row)}</td>
            </tr>)}</tbody>
        </table></div>
        <div className="op-row"><span>{matches.length} {matches.length===1?'result':'results'} · Page {current} of {total}</span>
          <div className="op-meta"><button aria-label="Previous page" disabled={current<=1} onClick={()=>setPage(current-1)}><ChevronLeft size={16}/></button>
            <button aria-label="Next page" disabled={current>=total} onClick={()=>setPage(current+1)}><ChevronRight size={16}/></button></div>
        </div>
      </> : <div className="op-empty"><Activity size={26}/><h2>{subset.length ? 'No matching incidents' : reports ? 'No investigations yet' : 'No incidents recorded'}</h2>
        {subset.length ? 'Try a different search or reset the filters.' : reports ? <Link to="/incidents">Choose an incident to investigate <ArrowRight size={14}/></Link> : 'Grouped events will appear here when monitoring detects a problem.'}
      </div>}
    </section>
    {selected && <Detail key={selected.incidentId} item={selected} close={close} refresh={refresh} actions={actions}/>}
    {id && !selected && <p role="alert">Incident no longer available. <button onClick={close}>Dismiss</button></p>}
  </>;
}

export default function Operations({view}) {
  const [data,setData]=useState({});
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(true);
  const seq=useRef(0);
  const refresh=useCallback(async()=>{
    const key=++seq.current;
    setBusy(true);
    const sources=view==='health'?['health','metrics','incidents']:[view==='performance'?'metrics':'incidents'];
    const result={};
    const missing=[];
    await Promise.all(sources.map(async source=>{
      try {result[source]=(await api.get(endpoint+source)).data;}
      catch(e){missing.push(source);}
    }));
    if(key!==seq.current)return;
    setError(missing.length?'Could not load '+missing.join(', ')+'. Refresh to try again.':'');
    setData(result);
    setBusy(false);
  },[view]);
  useEffect(()=>{
    const sequence = seq;
    setData({});
    refresh();
    const onReport=()=>{refresh();window.dispatchEvent(new Event('lendops:incidents'));};
    window.addEventListener('lendops:investigated',onReport);
    return ()=>{sequence.current++;window.removeEventListener('lendops:investigated',onReport);};
  },[refresh]);
  return <div className="op-root">
    <div className="op-row op-title"><div><h1>{pages[view]}</h1>
      <span>{view==='investigations'?'Latest investigation per incident. Select an ID to open the report.':view==='incidents'?'Grouped events by service, endpoint and category. Filter by first detection date.':'Request metrics cover the current backend process.'}</span></div>
      <button disabled={busy} onClick={refresh}><RefreshCw size={15}/>{busy?'Checking…':'Refresh'}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {busy && !Object.keys(data).length && <div className="op-loading" role="status" aria-label="Loading operational data"><div/><div/></div>}
    {view==='health' && data.health && <Health health={data.health}/>}
    {data.metrics && <Metrics metrics={data.metrics} detailed={view==='performance'}/>}
    {view==='health' && data.incidents && <section className="op-box">
      <div className="op-row"><h2>Incident activity</h2><Link to="/incidents">Manage incidents <ArrowRight size={15}/></Link></div>
      <IncidentsSummary rows={data.incidents}/>
    </section>}
    {['incidents','investigations'].includes(view) && data.incidents && <Incidents key={view} rows={data.incidents} reports={view==='investigations'} refresh={refresh}/>}
  </div>;
}
