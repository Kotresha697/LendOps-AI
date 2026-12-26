import os
import sys
import unittest
from unittest.mock import patch

from pydantic import ValidationError

_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _PROJECT_ROOT not in sys.path:
    sys.path.insert(0, _PROJECT_ROOT)

from backend import main
from backend.test_phase2_auth_api import FakeDB


class ApplicationInputTests(unittest.TestCase):
    def setUp(self):
        self.fake_db = FakeDB()
        self.application = main.BorrowerModel(
            name="Synthetic Applicant",
            mobileNumber="9000000000",
            businessAddress="Synthetic Street",
            businessState="Karnataka",
            businessDistrict="Bengaluru",
            businessPinCode="560001",
            businessName="Synthetic Business",
            businessSector="retail",
            amountApplied=150000,
            monthlyRevenue=25000,
            digitalPaymentPercentage=60,
        )

    def test_submit_stores_real_input_and_authenticated_owner(self):
        with patch.object(main, "db", self.fake_db), patch.object(
            main,
            "calculate_bizfiz_score",
            return_value={
                "bizfizScore": 70,
                "riskCategory": "Moderate",
                "recommendation": "Conditionally Approved",
                "scoreBreakdown": {},
                "indicators": [],
            },
        ):
            result = main.submit_borrower_application(
                self.application,
                current_user={"sub": "synthetic-client", "role": "client"},
            )

        stored = self.fake_db["borrowers"].find_one({"clientId": "synthetic-client"})
        self.assertEqual(stored["amountApplied"], 150000)
        self.assertEqual(stored["monthlyRevenue"], 25000)
        self.assertEqual(stored["applicationStatus"], 0)
        self.assertEqual(stored["clientId"], "synthetic-client")
        self.assertEqual(result["userId"], str(stored["_id"]))
        self.assertNotIn("bizfizScore", result)

    def test_invalid_financial_input_is_rejected(self):
        payload = self.application.dict()
        payload["amountApplied"] = 0
        with self.assertRaises(ValidationError):
            main.BorrowerModel(**payload)

        payload = self.application.dict()
        payload["digitalPaymentPercentage"] = 101
        with self.assertRaises(ValidationError):
            main.BorrowerModel(**payload)


if __name__ == "__main__":
    unittest.main()
