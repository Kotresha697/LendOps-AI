"""Offline regression tests for the Gemini REST boundary and JWT checks."""
import secrets
from unittest.mock import Mock

import jwt
import pytest
import requests
from fastapi import HTTPException

from backend import auth, main
from backend.observability import RuntimeMonitor


@pytest.fixture
def provider(monkeypatch):
    monkeypatch.setattr(main, "GEMINI_API_KEY", secrets.token_urlsafe())
    monkeypatch.setattr(main, "runtime_monitor", RuntimeMonitor())
    monkeypatch.setattr(main, "_cooldown_until", 0)
    post = Mock()
    monkeypatch.setattr(main.requests, "post", post)
    return post


@pytest.mark.parametrize("status,message,diagnostic,expected", [
    (404, "This model is no longer available to new users", "no longer available", 503),
    (400, "API key not valid", "key rejected", 503),
    (400, "Bad schema", "Invalid Gemini request", 502),
    (403, "Restricted", "access denied", 503),
    (429, "Limit exceeded", "quota", 503),
    (503, "Busy", "unavailable", 503),
])
def test_upstream_errors(provider, caplog, status, message, diagnostic, expected):
    response = provider.return_value
    response.status_code = status
    response.json.return_value = {"error": {"message": message + " " + main.GEMINI_API_KEY}}
    with pytest.raises(HTTPException) as error:
        main._gemini_request({})
    assert error.value.status_code == expected
    assert f"HTTP {status}" in caplog.text
    assert diagnostic in caplog.text
    assert main.GEMINI_API_KEY not in caplog.text + error.value.detail + str(main.runtime_monitor.incidents())
    assert "params" not in provider.call_args.kwargs
    assert provider.call_args.kwargs["headers"]["x-goog-api-key"] == main.GEMINI_API_KEY


def test_timeout_and_invalid_json(provider):
    provider.side_effect = requests.Timeout()
    with pytest.raises(HTTPException) as error:
        main._gemini_request({})
    assert error.value.status_code == 504
    provider.side_effect = None
    provider.return_value.status_code = 200
    provider.return_value.json.side_effect = ValueError()
    with pytest.raises(HTTPException) as error:
        main._gemini_request({})
    assert error.value.status_code == 502


@pytest.mark.parametrize("data", [None, {}, {"candidates": []}, {"candidates": [None]},
    {"candidates": [{"finishReason": "MAX_TOKENS", "content": {"parts": [{"text": "partial"}]}}]}])
def test_no_partial_or_malformed_answers(provider, data):
    with pytest.raises(HTTPException) as error:
        main._model_turn(data)
    assert error.value.status_code == 502


def test_parallel_tool_responses_keep_order_and_signatures(provider, monkeypatch):
    calls = [{"name": "get_application_statistics", "args": {}, "id": str(i)} for i in range(2)]
    turn = {"role": "model", "parts": [
        {"functionCall": calls[0], "thoughtSignature": "opaque"},
        {"functionCall": calls[1]},
    ]}
    provider.return_value.status_code = 200
    provider.return_value.json.side_effect = [
        {"candidates": [{"content": turn}]},
        {"candidates": [{"content": {"parts": [{"thought": True, "text": "hidden"}, {"text": "done"}]}}]},
    ]
    monkeypatch.setattr(main, "execute_tool", Mock(return_value={"totalApplications": 0}))
    monkeypatch.setattr(main, "_audit_assistant_tool", Mock())
    result = main.loan_assistant_chat(main.LoanAssistantRequest(message="Count loans"), {"sub": "test"})
    assert result["answer"] == "done"
    contents = provider.call_args.kwargs["json"]["contents"]
    assert contents[-2] == turn
    assert [p["functionResponse"]["id"] for p in contents[-1]["parts"]] == ["0", "1"]


@pytest.mark.parametrize("expiration", [None, 1, []])
def test_missing_expired_or_malformed_expiration(expiration):
    claims = {"sub": "test", "role": "admin"}
    if expiration is not None:
        claims["exp"] = expiration
    token = jwt.encode(claims, auth.SECRET_KEY, algorithm=auth.ALGORITHM)
    with pytest.raises(HTTPException) as error:
        auth.decode_access_token(token)
    assert error.value.status_code == 401
