import React, { useEffect, useState } from "react";
import { useHistory } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";
import api, { setAdminSession, USER_PORTAL_URL } from "../../api";
import "./login.css";

export default function AdminLoginPage() {
  const history = useHistory();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  useEffect(() => { document.title = "Sign in | LendOps AI"; }, []);

  async function login(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const fields = new FormData(event.currentTarget);
    try {
      const {data} = await api.post("/api/auth/admin/login", {
        username: fields.get("username").trim(), password: fields.get("password")
      });
      setAdminSession(data.accessToken, data.admin);
      history.replace("/overview");
    } catch (err) {
      setError(err.response?.status === 401 ? "Check your username and password and try again." :
        "The sign-in service is unavailable. Try again shortly.");
      setBusy(false);
    }
  }

  return <main className="lo-signin">
    <section>
      <div className="lo-intro">
        <div className="lo-brand"><img alt="" src="/mark.svg"/><span>LendOps <b>AI</b></span></div>
        <div><small>Banking operations</small><h2>One workspace for lending and reliability.</h2>
          <p>Review applications, examine risk factors and investigate service incidents.</p></div>
        <span><ShieldCheck size={18}/> Authorised bank employees only</span>
      </div>
      <form onSubmit={login}>
        <LockKeyhole size={24}/>
        <h1>Administrator sign in</h1>
        <p>Use your bank account credentials.</p>
        {error && <div role="alert" className="lo-error">{error}</div>}
        <label htmlFor="username">Username</label>
        <input id="username" name="username" autoComplete="username" required/>
        <label htmlFor="password">Password</label>
        <div className="lo-pass">
          <input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required/>
          <button type="button" className="lo-ico" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}>
            {show ? <EyeOff size={17}/> : <Eye size={17}/>}
          </button>
        </div>
        <button className="lo-btn lo-primary" disabled={busy}>{busy ? "Signing in..." : "Sign in"}<ArrowRight size={17}/></button>
        <a href={USER_PORTAL_URL}>Go to borrower portal <ArrowUpRight size={15}/></a>
      </form>
    </section>
  </main>;
}
