import React,{useEffect,useState} from "react";
import {Link} from "react-router-dom";
import api from "../../api";
import FullReport from "./FullReport";

export default function ReportPage({match}) {
  const {reportId} = match.params;
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  useEffect(()=>{
    let active=true;
    setData(null);
    setError("");
    api.get("/api/admin/analysis/"+encodeURIComponent(reportId)).then(res=>{
      if(active) setData(res.data);
    }).catch(e=>{
      if(active) setError(e.response?.status===404?"Application not found.":"Unable to load this record. Try again shortly.");
    });
    return ()=>{ active=false; };
  },[reportId]);
  if(error) return <div role="alert" className="lo-error">{error} <Link to="/all-report">Back to applications</Link></div>;
  return data?.userId===reportId ? <FullReport key={reportId} record={data}/> : <div role="status" className="bk-skeleton">Loading assessment...</div>;
}
