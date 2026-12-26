"""Process-local telemetry. Route labels are FastAPI templates, never raw URLs."""
import os
import threading
import time
import uuid
from collections import defaultdict, deque
from contextvars import ContextVar
from datetime import datetime

request_context = ContextVar("monitor_request", default=None)


def setting(name, default):
    try:
        value = int(os.getenv(name, default))
        return value if value > 0 else default
    except ValueError:
        return default


def threshold(route):
    if route.endswith("/investigate"):
        return setting("INVESTIGATION_SLOW_MS", 30000)
    if route.endswith("/chat"):
        return setting("CHAT_SLOW_MS", 15000)
    if "/analysis/" in route or route.endswith(("/dashboard", "/metrics", "/health", ".pdf", "/submit")):
        return setting("ANALYTICS_SLOW_MS", 3000)
    return setting("SLOW_REQUEST_MS", 1500)


def timestamp():
    return datetime.utcnow().isoformat(timespec="milliseconds") + "Z"


class RuntimeMonitor:
    def __init__(self):
        self._lock = threading.RLock()
        self._metrics = defaultdict(lambda: dict(requests=0, successful=0, failed=0,
                                                  totalDurationMs=0.0, slowRequests=0))
        self._incidents = {}
        self._active = {}
        self._events = defaultdict(lambda: deque(maxlen=max(20, self.minimum)))
        self._last_ai_requests = {}
        self.minimum = setting("INCIDENT_MIN_EVENTS", 3)
        self.window = setting("INCIDENT_WINDOW_SECONDS", 120)

    def allow_ai_request(self, principal, interval_seconds):
        now = time.monotonic()
        with self._lock:
            if now - self._last_ai_requests.get(principal, float("-inf")) < interval_seconds:
                return False
            self._last_ai_requests[principal] = now
            return True

    def record_request(self, route, status_code, duration_ms, slow_ms, provider=None):
        with self._lock:
            item = self._metrics[route]
            item["thresholdMs"] = slow_ms
            item["requests"] += 1
            item["totalDurationMs"] += duration_ms
            item["successful" if status_code < 400 else "failed"] += 1
            slow = duration_ms >= slow_ms
            item["slowRequests"] += int(slow)
            if route.endswith("/investigate"):
                return
            if provider:
                service, category, message = "gemini", "generation", provider
            elif status_code >= 500:
                service, category, message = "fastapi", "server_error", "HTTP 5xx responses"
            elif slow and status_code < 400:
                service, category, message = "fastapi", "latency", f"Repeated latency above {slow_ms} ms"
            else:
                return
            self.record_incident(service, message, "medium" if category == "latency" else "high",
                                 route, category, status_code, duration_ms, repeated=not provider)

    def record_incident(self, service, description, severity, route=None, category=None,
                        status=None, duration=None, repeated=False):
        key = (service, route, category or description)
        with self._lock:
            now, stamp = time.monotonic(), timestamp()
            series = self._events[key]
            while series and now - series[0][0] > self.window:
                series.popleft()
            event = dict(timestamp=stamp, statusCode=status, durationMs=duration, message=description)
            series.append((now, event))
            item = self._incidents.get(self._active.get(key))
            if not item:
                if repeated and len(series) < self.minimum:
                    return None
                uid = str(uuid.uuid4())
                item = dict(incidentId=uid, service=service, description=description,
                            severity=severity, route=route, category=key[2], status="open",
                            occurrences=len(series), firstSeen=series[0][1]["timestamp"],
                            investigation=None, logs=[e for _, e in series][-10:])
                self._incidents[uid] = item
                self._active[key] = uid
            else:
                item["occurrences"] += 1
                item["logs"] = (item["logs"] + [event])[-10:]
            item.update(lastSeen=stamp, description=description)
            if len(series) >= 2 * self.minimum:
                item["severity"] = "high" if category == "latency" else "critical"
            return dict(item)

    def change_status(self, uid, status, audit):
        with self._lock:
            item = self._incidents.get(uid)
            if not item:
                return None
            if item["status"] == status:
                return dict(item)
            key = (item["service"], item["route"], item["category"])
            terminal = status in ("closed", "resolved")
            if not terminal and self._active.get(key, uid) != uid:
                raise ValueError("There is already a newer active incident.")
            audit(item["status"])
            item["status"] = status
            if terminal and self._active.get(key) == uid:
                del self._active[key]
                self._events.pop(key, None)
            elif not terminal:
                self._active[key] = uid
            return dict(item)

    def incidents(self):
        with self._lock:
            return [dict(item) for item in self._incidents.values()]

    def incident(self, incident_id):
        with self._lock:
            item = self._incidents.get(incident_id)
            return dict(item) if item else None

    def add_investigation(self, incident_id, investigation):
        with self._lock:
            item = self._incidents.get(incident_id)
            if item:
                item["investigation"] = investigation
                return dict(item)

    def metrics(self):
        with self._lock:
            routes = {}
            for route, item in self._metrics.items():
                snapshot = dict(item)
                snapshot["averageDurationMs"] = round(snapshot.pop("totalDurationMs") / item["requests"], 2)
                routes[route] = snapshot
            totals = {k: sum(row[k] for row in routes.values())
                      for k in ("requests", "successful", "failed", "slowRequests")}
            count = totals["requests"]
            totals["averageDurationMs"] = round(sum(r["totalDurationMs"] for r in self._metrics.values()) / count, 2) if count else 0
            totals["errorRate"] = round(100 * totals["failed"] / count, 2) if count else 0
            return {"totals": totals, "routes": routes}


runtime_monitor = RuntimeMonitor()
