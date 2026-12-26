import React, { useState } from "react";
import api from "./api";

// An external return URL alone cannot confirm a bank decision or consent.
export default function ConfirmationScreen({ userId }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function confirm() {
    setBusy(true);
    setError(false);
    try {
      await api.get("/api/client/application/" + encodeURIComponent(userId));
      window.location.assign("/#applications");
    } catch (e) {
      setError(true);
      setBusy(false);
    }
  }
  return <section className="client-auth-card">
    <h1>Check your application</h1>
    <p>Open your dashboard to view the status recorded by the bank. Contact the bank if your consent is still pending.</p>
    {error && <p role="alert">We couldn’t verify your application. Check that you’re signed in with the correct account.</p>}
    <button disabled={busy} onClick={confirm}>{busy ? "Checking…" : "View my applications"}</button>
  </section>;
}
