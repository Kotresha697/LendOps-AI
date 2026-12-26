import React, { useEffect, useState } from "react";
import { Redirect, Route, Switch, Link, NavLink, useHistory, useLocation } from "react-router-dom";
import {
  PanelLeft, Bell, ChevronRight, ChevronDown, Menu, Moon, Sun, X, LogOut, Sparkles,
  Bot, Terminal, UserRound, Settings, ShieldCheck, TriangleAlert
} from "lucide-react";
import { sections, destinations } from "./routes";
import api, { ADMIN_USER_KEY, clearAdminAuth, isAdminAuthed } from "./api";
import WorkspaceProvider, { useWorkspace } from "./Workspace";
import AdminLoginPage from "./page/AdminLoginPage";
import ReportPage from "./page/ReportPage";

function useAlerts(active) {
  const [alerts, setAlerts] = useState(null);
  useEffect(() => {
    let disposed = false, sequence = 0;
    async function refresh() {
      const request = ++sequence;
      try {
        const { data } = await api.get("/api/admin/system/incidents");
        if (disposed || request !== sequence) return;
        setAlerts(data.filter(i => !["resolved", "closed"].includes(i.status?.toLowerCase()))
          .sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen)));
      } catch {
        if (!disposed && request === sequence) setAlerts(false);
      }
    }
    refresh();
    const interval = window.setInterval(refresh, 60000);
    window.addEventListener("lendops:incidents", refresh);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.removeEventListener("lendops:incidents", refresh);
    };
  }, [active]);
  return alerts;
}

function Notifications({ alerts }) {
  return <div className="lo-popover lo-feed">
    <strong>Incident notifications</strong>
    {alerts === null ? <p>Checking for incidents...</p> : alerts === false ? <p>Notifications unavailable.</p> :
      !alerts.length ? <p>No active incidents.</p> :
      alerts.slice(0, 6).map(item => <Link key={item.incidentId} to={"/incidents?incidentId=" + encodeURIComponent(item.incidentId)}>
        <TriangleAlert size={16}/><span><b>{item.service} &middot; {item.severity}</b>
        <small>{item.description}</small><small>{new Date(item.lastSeen).toLocaleString()}</small></span>
      </Link>)}
    <Link to="/incidents">All incidents <ChevronRight size={15}/></Link>
  </div>;
}

function Shell({ dark, switchTheme }) {
  const history = useHistory();
  const { pathname, search } = useLocation();
  const { openAgent } = useWorkspace();
  const [collapsed, collapse] = useState(() => localStorage.getItem("lo.compact") === "yes");
  const [mobile, showNav] = useState(false);
  const [menu, setMenu] = useState("");
  const alerts = useAlerts(menu === "alerts");
  const section = sections.find(s => s.pages.some(([path]) => path === pathname));
  const pageName = destinations.find(([path]) => path === pathname)?.[1] || "Application record";
  const username = JSON.parse(localStorage.getItem(ADMIN_USER_KEY) || "{}")?.username || "Administrator";
  const compact = () => {
    collapse(!collapsed);
    localStorage.setItem("lo.compact", collapsed ? "no" : "yes");
  };
  const logout = () => {
    clearAdminAuth();
    history.replace("/admin-login");
  };
  const toggle = name => setMenu(current => current === name ? "" : name);
  useEffect(() => {
    setMenu(""); showNav(false);
    window.scrollTo(0, 0);
    document.title = pageName + " | LendOps AI";
  }, [pathname, search, pageName]);
  useEffect(() => {
    const escape = e => {
      if (e.key === "Escape") { setMenu(""); showNav(false); }
    };
    const outside = e => { if (!e.target.closest(".lo-tools")) setMenu(""); };
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
    };
  }, []);

  return <div className={"lo-shell" + (collapsed ? " lo-compact" : "") + (mobile ? " lo-drawer" : "")}>
    {mobile && <button aria-label="Dismiss navigation" className="lo-curtain" onClick={() => showNav(false)}/>}
    <aside className="lo-sidebar">
      <div className="lo-brand"><img alt="" src="/mark.svg"/><span>LendOps <b>AI</b></span>
        <button className="lo-ico lo-small" aria-label="Close navigation" onClick={() => showNav(false)}><X size={20}/></button>
      </div>
      <nav aria-label="Main navigation" onClick={() => showNav(false)}>
        {sections.map(({title, pages}) => <section key={title}>
          <h2>{title}</h2>
          {pages.map(([path, name, Icon]) => <NavLink key={path} to={path} title={name}
            isActive={match => !!match || (path === "/all-report" && pathname.startsWith("/report/"))}>
            <Icon size={18}/><span>{name}</span>
            {path === "/incidents" && alerts?.length > 0 && <b>{alerts.length}</b>}
          </NavLink>)}
        </section>)}
        <button title="Logout" onClick={logout}><LogOut size={18}/><span>Logout</span></button>
      </nav>
    </aside>
    <div className="lo-stage">
      <header className="lo-bar">
        <button className="lo-ico lo-small" aria-label="Open navigation" onClick={() => showNav(true)}><Menu size={21}/></button>
        <button className="lo-ico lo-wide" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={compact}><PanelLeft size={19}/></button>
        <nav className="lo-crumb" aria-label="Breadcrumb">
          <Link to={section?.pages[0][0] || "/all-report"}>{section?.title || "Loan Applications"}</Link>
          <ChevronRight size={14}/><strong>{pageName}</strong>
        </nav>
        <div className="lo-tools">
          <button className="lo-launch" aria-label="AI assistants" aria-expanded={menu === "agents"} onClick={() => toggle("agents")}>
            <Sparkles size={17}/><span>AI assistants</span><ChevronDown size={14}/>
          </button>
          <button className="lo-ico lo-theme" aria-label={dark ? "Light theme" : "Dark theme"} onClick={() => { switchTheme(); setMenu(""); }}>
            {dark ? <Sun size={19}/> : <Moon size={19}/>}
          </button>
          <button className="lo-ico" aria-label="Notifications" aria-expanded={menu === "alerts"} onClick={() => toggle("alerts")}>
            <Bell size={19}/>{alerts?.length > 0 && <i/>}
          </button>
          <button className="lo-who" aria-label="Profile menu" aria-expanded={menu === "user"} onClick={() => toggle("user")}>
            <span>{username.slice(0, 2).toUpperCase()}</span>
            <div>{username}<small>Bank administrator</small></div><ChevronDown size={15}/>
          </button>
          {menu === "agents" && <div className="lo-popover lo-agents">
            <strong>Open assistant</strong>
            {[[Bot, "loan", "AI Loan Assistant"], [Terminal, "sre", "SRE AI Assistant"]].map(([Icon, kind, name]) =>
              <button key={kind} onClick={() => { setMenu(""); openAgent(kind); }}><Icon size={18}/>{name}</button>)}
          </div>}
          {menu === "alerts" && <Notifications alerts={alerts}/>}
          {menu === "user" && <div className="lo-popover">
            <strong>{username}</strong>
            <Link to="/profile"><UserRound size={16}/>User Profile</Link>
            <Link to="/settings"><Settings size={16}/>Settings</Link>
            <button onClick={logout}><LogOut size={16}/>Logout</button>
          </div>}
        </div>
      </header>
      <div className="lo-main">
        <Switch>
          {destinations.map(([path, , , Page]) => Page && <Route key={path} exact path={path} component={Page}/>)}
          <Route exact path="/report/:reportId" component={ReportPage}/>
          <Route exact path="/profile">
            <h1>User Profile</h1>
            <section className="lo-card lo-info"><ShieldCheck size={28}/><h2>{username}</h2>
              <p>Bank administrator</p><p>Access includes loan decisions, read-only AI tools, system metrics and incident management.</p>
              <button className="lo-btn" onClick={logout}><LogOut size={16}/>Logout</button>
            </section>
          </Route>
          <Route exact path="/settings">
            <h1>Settings</h1>
            <section className="lo-card lo-info"><h2>Appearance</h2><p>Preferences are saved in this browser.</p>
              <label><input type="checkbox" checked={dark} onChange={switchTheme}/> Dark theme</label>
              <label><input type="checkbox" checked={collapsed} onChange={compact}/> Compact desktop sidebar</label>
            </section>
          </Route>
          <Redirect to="/overview"/>
        </Switch>
      </div>
    </div>
  </div>;
}

export default function App() {
  const [dark, setDark] = useState(() => localStorage.getItem("lo.theme") === "dark");
  useEffect(() => {
    const theme = dark ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("lo.theme", theme);
  }, [dark]);
  return <Switch>
    <Route exact path={["/", "/admin-login"]} render={() => isAdminAuthed() ? <Redirect to="/overview"/> : <AdminLoginPage/>}/>
    <Route render={() => isAdminAuthed()
      ? <WorkspaceProvider><Shell dark={dark} switchTheme={() => setDark(!dark)}/></WorkspaceProvider>
      : <Redirect to="/admin-login"/>}/>
  </Switch>;
}
