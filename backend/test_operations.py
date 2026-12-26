import pytest
from unittest.mock import Mock
from fastapi import HTTPException
from backend import main, reports, observability as obs
from backend.test_phase2_auth_api import FakeDB


def test_thresholds_and_incident_window(monkeypatch):
    for name in ("SLOW_REQUEST_MS","CHAT_SLOW_MS","INVESTIGATION_SLOW_MS","ANALYTICS_SLOW_MS"):
        monkeypatch.delenv(name, raising=False)
    assert [obs.threshold(k) for k in ("/all","/api/admin/analysis/{id}","/assistant/chat","/incidents/{id}/investigate")] == [1500,3000,15000,30000]
    monkeypatch.setenv("CHAT_SLOW_MS", "17000")
    assert obs.threshold("/assistant/chat") == 17000
    monitor = obs.RuntimeMonitor()
    monitor.minimum = 3
    now = [0]
    monkeypatch.setattr(obs.time, "monotonic", lambda: now[0])
    monitor.record_request("/all",200,1800,1500)
    now[0] += monitor.window+1
    for duration in [1801,1900]:
        monitor.record_request("/all",200,duration,1500)
    assert not monitor.incidents()
    monitor.record_request("/all",200,2100,1500)
    assert monitor.incidents()[0]["occurrences"] == 3
    assert monitor.metrics()["totals"]["slowRequests"] == 4


def test_correlated_events_status_and_audit(monkeypatch):
    monitor = obs.RuntimeMonitor()
    monkeypatch.setattr(main, "runtime_monitor", monitor)
    monkeypatch.setattr(main, "db", FakeDB())
    for i in range(4):
        monitor.record_request("/assistant/chat",503,440,15000,"Gemini HTTP 503: unavailable")
        monitor.record_request("/system/{id}/investigate",503,35000,30000,"Gemini unavailable")
    incident, = monitor.incidents()
    assert incident["occurrences"] == 4 and incident["service"] == "gemini"
    assert monitor.metrics()["totals"]["failed"] == 8
    uid = incident["incidentId"]
    main.change_status(uid, main.IncidentChange(status="resolved"), {"sub":"test"})
    assert main.db["incident_audit"].find_one({"incidentId":uid})["previous"] == "open"
    monitor.record_request("/assistant/chat",503,440,15000,"Gemini unavailable")
    assert len(monitor.incidents()) == 2


def test_provider_outage_and_invalid_report(monkeypatch):
    monitor = obs.RuntimeMonitor()
    monkeypatch.setattr(main,"runtime_monitor",monitor)
    monkeypatch.setattr(main,"db",FakeDB())
    monkeypatch.setattr(main,"_probe_services",lambda: {"services":{}})
    monkeypatch.setattr(main,"_gemini_request",Mock(side_effect=HTTPException(503)))
    item = monitor.record_incident("fastapi","HTTP 500","high","/dashboard")
    result = main.investigate_incident(item["incidentId"],{"sub":"test"})
    assert result["source"] == "monitor" and result["aiHypothesis"] == ""
    assert reports.pdf(reports.Investigation.parse_obj(result)).body.startswith(b"%PDF-")
    with pytest.raises(ValueError):
        reports.Analysis.parse_obj({"status":"confirmed"})
    with pytest.raises(HTTPException) as exc:
        main.investigate_incident(item["incidentId"],{"sub":"test"})
    assert exc.value.status_code == 429


def test_transient_and_rate_limit(monkeypatch):
    monkeypatch.setattr(main, "_cooldown_until", 0)
    monkeypatch.setattr(main,"GEMINI_API_KEY","fixture")
    monkeypatch.setattr(main.time,"sleep",Mock())
    post = Mock(side_effect=[Mock(status_code=503),Mock(status_code=200,json=lambda:{"ok":True}),
                             Mock(status_code=429,headers={"Retry-After":"10"})])
    monkeypatch.setattr(main.requests,"post",post)
    assert main._gemini_request({}) == {"ok":True}
    for _ in range(2):
        with pytest.raises(HTTPException):
            main._gemini_request({})
    assert post.call_count == 3


def test_report_access():
    uid = reports.snapshot("Loan assistant", {"summary":"Example"}, "reviewer")
    assert not reports.lookup(uid, "other")
    assert reports.lookup(uid, "reviewer")
    for route in main.app.routes:
        if route.path.endswith(".pdf") or "/api/admin/system/" in route.path:
            assert main.auth.get_admin_user in [d.call for d in route.dependant.dependencies]


def test_duplicate_inflight_rejected():
    with main._single_request("same"):
        with pytest.raises(HTTPException) as exc:
            with main._single_request("same"):
                pytest.fail("duplicate was admitted")
        assert exc.value.status_code == 429
    with main._single_request("same"):
        pass


def test_pdf_redaction(monkeypatch):
    import secrets
    secret = secrets.token_urlsafe()
    monkeypatch.setenv("ADMIN_PASSWORD", secret)
    assert secret not in reports.clean(secret)
    assert "**" not in reports.clean("## **Heading**")


def test_latency_rank_uses_duration_not_threshold():
    monitor = obs.RuntimeMonitor()
    monitor.record_request("/dashboard", 503, 3101, 3000)
    monitor.record_request("/assistant/chat", 200, 3559.78, 15000)
    table = main._latency_table(monitor.metrics())
    assert table.index("/assistant/chat") < table.index("/dashboard")
    assert "3559.78 | 1 | 0 | 15000" in table
