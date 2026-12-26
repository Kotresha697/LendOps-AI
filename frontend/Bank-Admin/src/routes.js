import {LayoutDashboard, Files, ShieldCheck, ChartColumn, FileText, Bot, Terminal, HeartPulse, Activity, TriangleAlert, FileSearch, Settings, UserRound} from "lucide-react";
import Portfolio from "./page/AllRequestPage";
import Operations from "./Operations";
import { Assistant } from "./Workspace";

export const sections = [
  {title: "Banking Operations", pages: [
    ["/overview", "Overview", LayoutDashboard, () => <Portfolio view="overview"/>],
    ["/all-report", "Loan Applications", Files, () => <Portfolio view="applications"/>],
    ["/risk", "Risk Assessment", ShieldCheck, () => <Portfolio view="risk"/>],
    ["/analytics", "Business Analytics", ChartColumn, () => <Portfolio view="analytics"/>],
    ["/reports", "Reports", FileText, () => <Portfolio view="reports"/>],
  ]},
  {title: "AI Workspace", pages: [
    ["/assistant", "AI Loan Assistant", Bot, () => <Assistant kind="loan"/>],
    ["/sre-assistant", "SRE AI Assistant", Terminal, () => <Assistant kind="sre"/>],
  ]},
  {title: "System Operations", pages: [
    ["/system-health", "System Health", HeartPulse, () => <Operations view="health"/>],
    ["/performance", "API Performance", Activity, () => <Operations view="performance"/>],
    ["/incidents", "Incident Management", TriangleAlert, () => <Operations view="incidents"/>],
    ["/investigations", "Investigation Reports", FileSearch, () => <Operations view="investigations"/>],
  ]},
  {title: "Administration", pages: [
    ["/settings", "Settings", Settings], ["/profile", "User Profile", UserRound],
  ]},
];
export const destinations = sections.flatMap(section => section.pages);
