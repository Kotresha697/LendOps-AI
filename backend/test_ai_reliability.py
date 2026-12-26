import os
import sys
import unittest
from unittest.mock import patch

from bson.objectid import ObjectId
from fastapi import HTTPException

_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _PROJECT_ROOT not in sys.path:
    sys.path.insert(0, _PROJECT_ROOT)

from backend import assistant_tools
from backend import auth
from backend import main
from backend.observability import RuntimeMonitor
from backend.test_phase2_auth_api import FakeDB


class AssistantToolTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeDB()
        self.first_id = ObjectId()
        self.second_id = ObjectId()
        self.db["borrowers"].insert_one({
            "_id": self.first_id,
            "name": "Synthetic Applicant",
            "mobileNumber": "9000000001",
            "panNumber": "ABCDE1234F",
            "email": "private@example.test",
            "businessName": "Synthetic Retail",
            "businessSector": "retail",
            "businessDistrict": "Bengaluru",
            "businessState": "Karnataka",
            "amountApplied": 600000,
            "applicationStatus": 0,
            "createdAt": ObjectId().generation_time,
        })
        self.db["borrowers"].insert_one({
            "_id": self.second_id,
            "mobileNumber": "9000000001",
            "panNumber": "ABCDE1234F",
            "businessName": "Second Synthetic Retail",
            "businessSector": "retail",
            "businessDistrict": "Bengaluru",
            "businessState": "Karnataka",
            "amountApplied": 250000,
            "applicationStatus": 1,
        })
        self.db["analyses"].insert_one({
            "userid": str(self.first_id),
            "bizfizScore": 72.5,
            "riskCategory": "Moderate",
            "recommendation": "Conditionally Approved",
            "scoreBreakdown": {
                "locationStrength": 70,
                "sectorTrend": 80,
                "regionalPaymentActivity": 60,
                "merchantFinancials": 75,
                "digitalAdoption": 72.5,
            },
            "indicators": [{"name": "Competition Score", "source": "Geoapify unavailable"}],
        })

    def test_details_return_stored_score_without_personal_identifiers(self):
        details = assistant_tools.get_application_details(self.db, str(self.first_id))
        assessment = assistant_tools.get_risk_assessment(self.db, str(self.first_id))

        self.assertEqual(details["riskScore"], 72.5)
        self.assertEqual(assessment["scoreBreakdown"]["digitalAdoption"], 72.5)
        self.assertEqual(
            assessment["dataFreshness"]["phonePePulse"],
            "Historical dataset snapshot (2021); not real-time.",
        )
        self.assertEqual(
            assessment["sourceAvailability"]["phonePeDistrictTransactions"],
            "unavailable",
        )
        self.assertEqual(
            assessment["sourceAvailability"]["geoapifyCompetition"],
            "unavailable",
        )
        self.assertNotIn("mobileNumber", details)
        self.assertNotIn("email", details)
        self.assertNotIn("panNumber", details)

    def test_search_filters_and_duplicate_detection_use_actual_records(self):
        result = assistant_tools.search_loan_applications(
            self.db,
            status="Pending",
            location="Bengaluru",
            minimum_amount=500000,
        )
        duplicates = assistant_tools.detect_duplicate_applications(self.db, str(self.first_id))

        self.assertEqual(result["count"], 1)
        self.assertEqual(result["applications"][0]["applicationId"], str(self.first_id))
        self.assertEqual(len(duplicates["potentialDuplicates"]), 1)
        self.assertTrue(duplicates["humanVerificationRequired"])

    def test_invalid_ids_and_unsupported_document_requirements_are_explicit(self):
        with self.assertRaises(ValueError):
            assistant_tools.get_application_details(self.db, "not-an-id")
        result = assistant_tools.check_missing_documents(self.db, str(self.first_id))
        self.assertFalse(result["documentCheckAvailable"])
        self.assertIn("does not define", result["reason"])

    def test_statistics_are_computed_from_records(self):
        result = assistant_tools.get_application_statistics(self.db)
        self.assertEqual(result["totalApplications"], 2)
        self.assertEqual(result["byStatus"]["Pending"], 1)
        self.assertEqual(result["byStatus"]["Approved"], 1)
        self.assertEqual(result["totalRequestedAmount"], 850000)

    def test_audit_record_does_not_store_free_text_query(self):
        with patch.object(main, "db", self.db):
            main._audit_assistant_tool(
                "admin-id",
                "search_loan_applications",
                {"query": "PAN ABCDE1234F", "location": "Bengaluru"},
                True,
            )
        record = self.db["ai_tool_audit"].find_one({"toolName": "search_loan_applications"})
        self.assertNotIn("query", record)
        self.assertNotIn("location", record)
        self.assertEqual(record["applicationIds"], [])

    def test_unconfigured_gemini_returns_explicit_service_error(self):
        with patch.object(main, "GEMINI_API_KEY", ""):
            with self.assertRaises(HTTPException) as error:
                main.loan_assistant_chat(
                    main.LoanAssistantRequest(message="Show pending applications"),
                    current_user={"sub": "admin-id", "role": "admin"},
                )
        self.assertEqual(error.exception.status_code, 503)

    def test_native_function_call_uses_allowlisted_data_and_returns_evidence(self):
        tool_call = {
            "candidates": [{
                "content": {
                    "role": "model",
                    "parts": [{
                        "functionCall": {
                            "name": "get_risk_assessment",
                            "args": {"application_id": str(self.first_id)},
                        }
                    }],
                }
            }]
        }
        final_answer = {
            "candidates": [{
                "content": {
                    "parts": [{"text": "The stored BizFiz score is 72.5."}]
                }
            }]
        }
        with patch.object(main, "db", self.db), patch.object(
            main, "GEMINI_API_KEY", "test-key"
        ), patch.object(
            main, "_gemini_request", side_effect=[tool_call, final_answer]
        ) as gemini:
            result = main.loan_assistant_chat(
                main.LoanAssistantRequest(message="Explain this stored score."),
                current_user={"sub": "assistant-test-admin", "role": "admin"},
            )

        self.assertIn("72.5", result["answer"])
        self.assertEqual(result["evidence"][0]["result"]["riskScore"], 72.5)
        self.assertEqual(gemini.call_count, 2)
        self.assertIn("get_risk_assessment", [
            item["toolName"] for item in self.db["ai_tool_audit"].find()
        ])

    def test_assistant_and_operations_routes_require_admin_role(self):
        protected_paths = {
            "/api/admin/assistant/chat",
            "/api/admin/system/health",
            "/api/admin/system/metrics",
            "/api/admin/system/incidents",
            "/api/admin/system/incidents/{incident_id}/investigate",
            "/all",
            "/getdatasession",
            "/userinfo",
            "/updateuser",
        }
        for route in main.app.routes:
            if getattr(route, "path", None) in protected_paths:
                calls = {
                    dependency.call
                    for dependency in route.dependant.dependencies
                    if getattr(dependency, "call", None) is not None
                }
                self.assertIn(auth.get_admin_user, calls, route.path)
        legacy_submission = next(
            route for route in main.app.routes
            if getattr(route, "path", None) == "/addborrower"
        )
        self.assertIn(
            auth.get_client_user,
            {
                dependency.call
                for dependency in legacy_submission.dependant.dependencies
                if getattr(dependency, "call", None) is not None
            },
        )

    def test_incident_investigation_fetches_confirmed_evidence_with_function_calling(self):
        incident = main.runtime_monitor.record_incident(
            "synthetic-service", "Synthetic service failure", "medium"
        )
        tool_response = {
            "candidates": [{
                "content": {
                    "role": "model",
                    "parts": [{
                        "functionCall": {
                            "name": "get_incident_evidence",
                            "args": {"incident_id": incident["incidentId"]},
                        }
                    }],
                }
            }]
        }
        final_response = {
            "candidates": [{
                "content": {
                    "parts": [{"text": main.json.dumps({
                            "executiveSummary":"Investigate upstream availability.",
                            "probableCauses":["Upstream unavailable."], "unknowns":["Cause"],
                            "businessImpact":"Unknown", "recovery":["Verify service."],
                            "prevention":[], "status":"suspected"
                        })}]
                }
            }]
        }
        fake_health = {"status": "degraded", "services": {"synthetic": {"status": "unavailable"}}}
        with patch.object(main, "db", self.db), patch.object(
            main, "_probe_services", return_value=fake_health
        ), patch.object(
            main, "_gemini_request", side_effect=[tool_response, final_response]
        ) as gemini:
            report = main.investigate_incident(
                incident["incidentId"],
                current_user={"sub": "incident-test-admin", "role": "admin"},
            )

        self.assertIn("Hypothesis", report["aiHypothesis"])
        self.assertEqual(
            report["confirmedEvidence"]["serviceHealth"],
            fake_health,
        )
        self.assertEqual(gemini.call_count, 2)


class RuntimeMonitorTests(unittest.TestCase):
    def test_metrics_and_incidents_are_measured_and_deduplicated(self):
        monitor = RuntimeMonitor()
        monitor.record_request("/api/admin/applications", 200, 12, 100)
        monitor.record_request("/api/admin/applications", 500, 140, 100)
        first = monitor.record_incident("mongodb", "Database ping failed", "high")
        repeated = monitor.record_incident("mongodb", "Database ping failed", "high")

        metrics = monitor.metrics()
        self.assertEqual(metrics["totals"]["requests"], 2)
        self.assertEqual(metrics["totals"]["failed"], 1)
        self.assertEqual(metrics["routes"]["/api/admin/applications"]["slowRequests"], 1)
        self.assertEqual(first["incidentId"], repeated["incidentId"])
        self.assertEqual(repeated["occurrences"], 2)

    def test_ai_rate_limit_is_per_principal(self):
        monitor = RuntimeMonitor()
        self.assertTrue(monitor.allow_ai_request("admin-a", 30))
        self.assertFalse(monitor.allow_ai_request("admin-a", 30))
        self.assertTrue(monitor.allow_ai_request("admin-b", 30))


if __name__ == "__main__":
    unittest.main()
