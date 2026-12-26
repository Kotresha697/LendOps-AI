import React, { useState } from "react";
import NavBar from "../../component/NavBar";
import adminApi from "../../api";
import "../../page/AllRequestPage/index.css";

const suggestedQuestions = [
  "Show all pending applications",
  "Show business loan applications above ₹5 lakh",
  "Retrieve application [24-character application ID]",
  "Compare applications [application ID 1] and [application ID 2]",
  "Explain the five risk indicators for application [ID]",
  "Show application statistics submitted this week",
];

function responseError(error) {
  const detail = error && error.response && error.response.data
    ? error.response.data.detail
    : null;
  return typeof detail === "string"
    ? detail
    : "The assistant request failed. Check the backend and try again.";
}

export default function BankerAssistant() {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const sendMessage = async (value) => {
    const message = (value || draft).trim();
    if (!message || loading) return;
    const previous = messages.slice(-8).map(({ role, content }) => ({ role, content }));
    setMessages((items) => [...items, { role: "user", content: message }]);
    setDraft("");
    setError("");
    setLoading(true);
    try {
      const response = await adminApi.post("/api/admin/assistant/chat", {
        message,
        history: previous,
      });
      setMessages((items) => [...items, {
        role: "assistant",
        content: response.data.answer,
        evidence: response.data.evidence || [],
      }]);
    } catch (requestError) {
      setError(responseError(requestError));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <NavBar title="LendOps AI : Banker Assistant" showBackIcon />
      <main className="request-list agent-page">
        <div className="admin-dashboard">
          <header className="admin-heading">
            <p>Read-only application tools</p>
            <h1>AI Loan Assistant</h1>
            <span>Ask about recorded applications, stored assessments, and actual portfolio statistics.</span>
          </header>
          <section className="agent-notice" role="note">
            The assistant cannot approve or reject loans. Scores and assessment details come from the existing
            assessment engine; missing or historical source data is identified explicitly. Use application IDs
            and avoid entering customer contact, identity, or account details.
          </section>
          {!messages.length && (
            <section className="agent-suggestions" aria-label="Suggested questions">
              <h2>Try a question</h2>
              <div>
                {suggestedQuestions.map((question) => (
                  <button
                    className="agent-suggestion"
                    key={question}
                    type="button"
                    onClick={() => sendMessage(question)}
                    disabled={loading}
                  >
                    {question}
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="agent-chat" aria-live="polite">
            {messages.map((item, index) => (
              <article className={`agent-message agent-${item.role}`} key={`${item.role}-${index}`}>
                <strong>{item.role === "user" ? "You" : "LendOps Assistant"}</strong>
                <p>{item.content}</p>
                {item.evidence && item.evidence.length > 0 && (
                  <div className="agent-evidence">
                    {item.evidence.map((entry, evidenceIndex) => (
                      <details key={`${entry.tool}-${evidenceIndex}`}>
                        <summary>Source: {entry.tool.replace(/_/g, " ")}</summary>
                        <pre>{JSON.stringify(entry.result, null, 2)}</pre>
                      </details>
                    ))}
                  </div>
                )}
              </article>
            ))}
            {loading && <div className="agent-loading" role="status">Retrieving verified records…</div>}
            {error && <div className="agent-error" role="alert">{error}</div>}
          </section>
          <form
            className="agent-composer"
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage();
            }}
          >
            <label htmlFor="assistant-message">Message</label>
            <textarea
              id="assistant-message"
              maxLength={2000}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Ask about applications, their stored risk factors, or portfolio totals…"
              rows={3}
              disabled={loading}
            />
            <button type="submit" disabled={loading || !draft.trim()}>
              {loading ? "Working…" : "Send"}
            </button>
          </form>
        </div>
      </main>
    </>
  );
}
