import React, { useState } from "react";
import { Switch, Route, Redirect, useHistory } from "react-router-dom";

import "./App.css";
import "./UserPortal.css";
import Form from "./Form";
import ConfirmationScreen from "./ConfirmationScreen";
import ClientAuth from "./ClientAuth";
import ClientDashboard from "./ClientDashboard";
import NavBar from "./NavBar";
import { getClientToken, clearClientAuth } from "./api";

function PublicHome({ onApply }) {
  return (
    <section className="borrow-home">
      <div className="borrow-intro">
        <p className="eyebrow">MSME lending</p>
        <h1>Business funding,<br/>step by step.</h1>
        <p>Apply for a business loan, review your submission and track the bank’s decision in one place.</p>
        <button onClick={onApply}>Start an application <span aria-hidden="true">→</span></button>
        <small>Already applied? <a href="/login">Track your application</a></small>
      </div>
      <aside className="borrow-guide">
        <p className="eyebrow">Application guide</p>
        <h2>What to expect</h2>
        <ol>
          <li><strong>Set up your profile</strong><p>Use your name, mobile number and email address.</p></li>
          <li><strong>Share your business details</strong><p>Have your monthly revenue, transaction figures and loan amount ready.</p></li>
          <li><strong>Follow the review</strong><p>A bank employee reviews your request. Check your dashboard for updates.</p></li>
        </ol>
      </aside>
    </section>
  );
}

function hasToken() {
  return typeof localStorage !== "undefined" && getClientToken() ? true : false;
}

export default function App() {
  const history = useHistory();
  const [authed, setAuthed] = useState(hasToken());

  const handleLoginSuccess = () => {
    setAuthed(true);
    history.replace("/");
  };

  const handleLogout = () => {
    clearClientAuth();
    setAuthed(false);
    history.push("/login");
  };

  return (

      <div className="user-portal">
        <NavBar authed={authed} onLogout={handleLogout} />
        <main>
          <Switch>
            {/* Public: login / register. If already signed in, go to dashboard. */}
            <Route
              path="/login"
              render={() =>
                authed ? <Redirect to="/" /> : <ClientAuth onLoginSuccess={handleLoginSuccess} />
              }
            />

            {/* Protected: new loan application form. */}
            <Route
              path="/apply"
              render={() =>
                authed ? (
                  <div style={{ textAlign: "center", padding: "28px 16px" }}>
                    <Form onSubmitSuccess={() => history.push("/")} />
                  </div>
                ) : (
                  <PublicHome onApply={() => history.push("/login")} />
                )
              }
            />

            {/* Protected: legacy Setu consent confirmation screen. */}
            <Route
              path="/confirmscreen/:userId"
              render={(props) =>
                authed ? (
                  <div style={{ textAlign: "center", padding: "28px 16px" }}>
                    <ConfirmationScreen userId={props.match.params.userId} />
                  </div>
                ) : (
                  <Redirect to="/login" />
                )
              }
            />

            {/* Public: Home page with role entry points. Or dashboard if authenticated. */}
            <Route
              exact
              path="/"
              render={() =>
                authed ? (
                  <ClientDashboard
                    onNewApplication={() => history.push("/apply")}
                    onLogout={handleLogout}
                  />
                ) : (
                  <PublicHome onApply={() => history.push("/login")} />
                )
              }
            />

            {/* Anything else: send to the right place based on auth state. */}
            <Route render={() => <Redirect to={authed ? "/" : "/login"} />} />
          </Switch>
        </main>
      </div>

  );
}
