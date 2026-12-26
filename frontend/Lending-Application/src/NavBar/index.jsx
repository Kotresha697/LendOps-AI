import React, { useState, useEffect } from "react";
import "./index.css";

export const ADMIN_PORTAL_URL =
  (process.env.REACT_APP_ADMIN_PORTAL_URL || "").trim() || "http://localhost:3000";

export default function NavBar({ authed, onLogout }) {
  const [dark, setDark] = useState(localStorage.getItem("borrowerTheme") === "dark");
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const theme = dark ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("borrowerTheme", theme);
  }, [dark]);

  return (
    <nav className="borrow-nav" aria-label="Borrower navigation">
      <div>
        <a className="borrow-brand" href="/">
          <img src="/lendops.svg" alt="" width="35" height="35" />
          LendOps AI
        </a>
        <div className={"borrow-links" + (menu ? " visible" : "")}>
          {authed ? (
            <React.Fragment>
              <a href="/">Dashboard</a>
              <a href="/apply">Apply for a loan</a>
              <a href="/#applications">My applications</a>
              <button type="button" onClick={() => {setMenu(false);onLogout();}}>Log out</button>
            </React.Fragment>
          ) : (
            <React.Fragment>
              <a href="/login">Borrower sign in</a>
              <a href={ADMIN_PORTAL_URL}>Bank admin login ↗</a>
            </React.Fragment>
          )}
        </div>
        <button className="borrow-theme" aria-label={dark ? "Use light theme" : "Use dark theme"} onClick={() => setDark(!dark)}>{dark ? "☀" : "☾"}</button>
        <button className="borrow-menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>Menu</button>
      </div>
    </nav>
  );
}
