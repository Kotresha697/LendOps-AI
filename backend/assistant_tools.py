"""Read-only, schema-constrained tools for the bank employee assistant."""

from datetime import date, datetime
from typing import Any, Dict, Iterable, Optional

from bson.objectid import ObjectId


STATUS_LABELS = {
    0: "Pending",
    1: "Approved",
    2: "Under Review",
    3: "Rejected",
}

_REQUIRED_DOCUMENTS = None


def _application_id(value: Any) -> ObjectId:
    if not isinstance(value, str) or not ObjectId.is_valid(value):
        raise ValueError("application_id must be a valid application ID.")
    return ObjectId(value)


def _date_value(value: Any) -> Optional[datetime]:
    if value in (None, ""):
        return None
    if not isinstance(value, str):
        raise ValueError("submitted_after must be an ISO date.")
    try:
        return datetime.combine(date.fromisoformat(value), datetime.min.time())
    except ValueError as exc:
        raise ValueError("submitted_after must be an ISO date (YYYY-MM-DD).") from exc


def _analysis_map(db: Any, applications: Iterable[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    ids = [str(item["_id"]) for item in applications]
    if not ids:
        return {}
    return {
        record.get("userid"): record
        for record in db["analyses"].find(
            {"userid": {"$in": ids}},
            {"_id": False},
        )
    }


def _safe_record(application: Dict[str, Any], analysis: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    analysis = analysis or {}
    created_at = application.get("createdAt") or application["_id"].generation_time
    return {
        "applicationId": str(application["_id"]),
        "businessName": application.get("businessName"),
        "businessSector": application.get("businessSector") or application.get("typeOfBusiness"),
        "businessDistrict": application.get("businessDistrict"),
        "businessState": application.get("businessState"),
        "requestedAmount": application.get("amountApplied"),
        "applicationStatus": STATUS_LABELS.get(application.get("applicationStatus"), "Unknown"),
        "submittedAt": created_at.isoformat() if hasattr(created_at, "isoformat") else None,
        "riskScore": analysis.get("bizfizScore"),
        "riskCategory": analysis.get("riskCategory"),
        "recommendation": analysis.get("recommendation"),
    }


def _borrower(db: Any, application_id: Any) -> Optional[Dict[str, Any]]:
    return db["borrowers"].find_one({"_id": _application_id(application_id)})


def get_application_details(db: Any, application_id: Any) -> Dict[str, Any]:
    application = _borrower(db, application_id)
    if not application:
        return {"found": False, "applicationId": application_id}
    analysis = db["analyses"].find_one({"userid": str(application["_id"])}, {"_id": False})
    result = _safe_record(application, analysis)
    result["availableBusinessDetails"] = {
        key: application.get(key)
        for key in (
            "yearsInBusiness",
            "monthlyRevenue",
            "monthlyTransactionCount",
            "averageTransactionValue",
            "digitalPaymentPercentage",
            "purposeOfLoan",
            "tenureMonths",
        )
        if application.get(key) is not None
    }
    return {"found": True, **result}


def search_loan_applications(
    db: Any,
    status: Optional[str] = None,
    sector: Optional[str] = None,
    location: Optional[str] = None,
    minimum_amount: Optional[float] = None,
    submitted_after: Optional[str] = None,
    query: Optional[str] = None,
    limit: int = 20,
) -> Dict[str, Any]:
    if status is not None and status not in STATUS_LABELS.values():
        raise ValueError("status must be Pending, Approved, Under Review, or Rejected.")
    if minimum_amount is not None and (
        isinstance(minimum_amount, bool) or float(minimum_amount) < 0
    ):
        raise ValueError("minimum_amount must be a non-negative number.")
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= 50:
        raise ValueError("limit must be an integer from 1 to 50.")

    cutoff = _date_value(submitted_after)
    applications = list(db["borrowers"].find())
    analyses = _analysis_map(db, applications)
    matching = []
    for application in applications:
        row = _safe_record(application, analyses.get(str(application["_id"])))
        if status and row["applicationStatus"] != status:
            continue
        if sector and str(row.get("businessSector") or "").casefold() != sector.casefold():
            continue
        if location and location.casefold() not in " ".join(
            str(row.get(key) or "") for key in ("businessDistrict", "businessState")
        ).casefold():
            continue
        amount = row.get("requestedAmount")
        if minimum_amount is not None and (
            amount is None or float(amount) < float(minimum_amount)
        ):
            continue
        if cutoff:
            submitted = application.get("createdAt") or application["_id"].generation_time
            if not isinstance(submitted, datetime) or submitted < cutoff:
                continue
        if query and query.casefold() not in " ".join(
            str(row.get(key) or "")
            for key in ("applicationId", "businessName", "businessSector", "businessDistrict", "businessState")
        ).casefold():
            continue
        matching.append(row)
    matching.sort(key=lambda row: row.get("submittedAt") or "", reverse=True)
    return {"count": len(matching), "applications": matching[:limit]}


def get_risk_assessment(db: Any, application_id: Any) -> Dict[str, Any]:
    application = _borrower(db, application_id)
    if not application:
        return {"found": False, "applicationId": application_id}
    analysis = db["analyses"].find_one({"userid": str(application["_id"])}, {"_id": False})
    if not analysis:
        return {"found": True, "applicationId": str(application["_id"]), "assessmentAvailable": False}
    intelligence = analysis.get("regionalIntelligence", {})
    transaction_stats = intelligence.get("districtTransactionStats", {})
    user_stats = intelligence.get("districtUserStats", {})
    sector_trend = intelligence.get("sectorGrowthTrend", {})
    competition = next(
        (
            indicator
            for indicator in analysis.get("indicators", [])
            if indicator.get("name") == "Competition Score"
        ),
        {},
    )
    competition_source = str(competition.get("source") or "").casefold()
    return {
        "found": True,
        "applicationId": str(application["_id"]),
        "assessmentAvailable": True,
        "riskScore": analysis.get("bizfizScore"),
        "riskCategory": analysis.get("riskCategory"),
        "recommendation": analysis.get("recommendation"),
        "scoreBreakdown": analysis.get("scoreBreakdown", {}),
        "positiveFactors": analysis.get("positiveFactors", []),
        "riskFactors": analysis.get("riskFactors", []),
        "dataFreshness": {
            "phonePePulse": "Historical dataset snapshot (2021); not real-time.",
            "geoapify": "Assessment-time source only; an observation timestamp is not stored.",
        },
        "sourceAvailability": {
            "phonePeDistrictTransactions": (
                "available" if transaction_stats.get("found") else "unavailable"
            ),
            "phonePeDistrictUsers": (
                "available" if user_stats.get("found") else "unavailable"
            ),
            "phonePeSectorTrend": (
                "available"
                if sector_trend.get("historicalMerchantVolume")
                else "unavailable"
            ),
            "geoapifyCompetition": (
                "unavailable"
                if "unavailable" in competition_source
                or "not configured" in str(competition.get("message") or "").casefold()
                else "available_at_assessment_time"
                if competition.get("competitorCount") is not None
                else "unknown"
            ),
            "geoapify": next(
                (
                    indicator.get("source")
                    for indicator in analysis.get("indicators", [])
                    if indicator.get("name") == "Competition Score"
                ),
                "Not available in stored assessment",
            ),
        },
        "decisionNotice": "Decision-support output only; an authorized employee makes all lending decisions.",
    }


def get_business_indicators(db: Any, application_id: Any) -> Dict[str, Any]:
    application = _borrower(db, application_id)
    if not application:
        return {"found": False, "applicationId": application_id}
    analysis = db["analyses"].find_one({"userid": str(application["_id"])}, {"_id": False})
    if not analysis:
        return {"found": True, "applicationId": str(application["_id"]), "indicatorsAvailable": False}
    return {
        "found": True,
        "applicationId": str(application["_id"]),
        "indicatorsAvailable": True,
        "indicators": analysis.get("indicators", []),
        "regionalIntelligence": analysis.get("regionalIntelligence", {}),
    }


def compare_applications(db: Any, application_ids: Any) -> Dict[str, Any]:
    if not isinstance(application_ids, list) or not 2 <= len(application_ids) <= 5:
        raise ValueError("application_ids must contain between 2 and 5 IDs.")
    rows = []
    for application_id in application_ids:
        application = _borrower(db, application_id)
        if application:
            analysis = db["analyses"].find_one({"userid": str(application["_id"])}, {"_id": False})
            rows.append(_safe_record(application, analysis))
    return {"requestedCount": len(application_ids), "foundCount": len(rows), "applications": rows}


def check_missing_documents(db: Any, application_id: Any) -> Dict[str, Any]:
    application = _borrower(db, application_id)
    if not application:
        return {"found": False, "applicationId": application_id}
    documents = application.get("uploadedDocuments")
    if documents is None or _REQUIRED_DOCUMENTS is None:
        return {
            "found": True,
            "applicationId": str(application["_id"]),
            "documentCheckAvailable": False,
            "reason": "The stored application schema does not define required-document rules.",
        }
    uploaded_names = {
        str(item.get("type") or item.get("name") or "").casefold()
        for item in documents
        if isinstance(item, dict)
    }
    missing = [name for name in _REQUIRED_DOCUMENTS if name.casefold() not in uploaded_names]
    return {
        "found": True,
        "applicationId": str(application["_id"]),
        "documentCheckAvailable": True,
        "missingDocuments": missing,
    }


def detect_duplicate_applications(db: Any, application_id: Any) -> Dict[str, Any]:
    application = _borrower(db, application_id)
    if not application:
        return {"found": False, "applicationId": application_id}
    matches = []
    for field in ("mobileNumber", "panNumber", "PAN"):
        value = application.get(field)
        if not value:
            continue
        for candidate in db["borrowers"].find({field: value}):
            if candidate["_id"] != application["_id"]:
                matches.append({
                    "applicationId": str(candidate["_id"]),
                    "matchingIdentifierType": "phone" if field == "mobileNumber" else "PAN",
                })
    deduplicated = {}
    for match in matches:
        candidate_id = match["applicationId"]
        record = deduplicated.setdefault(
            candidate_id,
            {"applicationId": candidate_id, "matchingIdentifierTypes": []},
        )
        if match["matchingIdentifierType"] not in record["matchingIdentifierTypes"]:
            record["matchingIdentifierTypes"].append(match["matchingIdentifierType"])
    return {
        "found": True,
        "applicationId": str(application["_id"]),
        "potentialDuplicates": list(deduplicated.values()),
        "humanVerificationRequired": bool(deduplicated),
    }


def get_application_statistics(db: Any, submitted_after: Optional[str] = None) -> Dict[str, Any]:
    cutoff = _date_value(submitted_after)
    applications = list(db["borrowers"].find())
    if cutoff:
        applications = [
            item for item in applications
            if isinstance(item.get("createdAt") or item["_id"].generation_time, datetime)
            and (item.get("createdAt") or item["_id"].generation_time) >= cutoff
        ]
    totals = {label: 0 for label in STATUS_LABELS.values()}
    requested_total = 0
    for application in applications:
        totals[STATUS_LABELS.get(application.get("applicationStatus"), "Unknown")] += 1
        requested_total += int(application.get("amountApplied") or 0)
    return {
        "totalApplications": len(applications),
        "byStatus": totals,
        "totalRequestedAmount": requested_total,
        "periodStart": cutoff.date().isoformat() if cutoff else None,
    }


def generate_assessment_report(db: Any, application_id: Any) -> Dict[str, Any]:
    details = get_application_details(db, application_id)
    if not details.get("found"):
        return details
    assessment = get_risk_assessment(db, application_id)
    indicators = get_business_indicators(db, application_id)
    return {
        "application": details,
        "assessment": assessment,
        "businessIndicators": indicators,
        "missingDocuments": check_missing_documents(db, application_id),
        "potentialDuplicates": detect_duplicate_applications(db, application_id),
    }


TOOL_FUNCTIONS = {
    "get_application_details": get_application_details,
    "search_loan_applications": search_loan_applications,
    "get_risk_assessment": get_risk_assessment,
    "get_business_indicators": get_business_indicators,
    "compare_applications": compare_applications,
    "check_missing_documents": check_missing_documents,
    "detect_duplicate_applications": detect_duplicate_applications,
    "get_application_statistics": get_application_statistics,
    "generate_assessment_report": generate_assessment_report,
}


def execute_tool(db: Any, name: str, arguments: Any) -> Dict[str, Any]:
    if name not in TOOL_FUNCTIONS:
        raise ValueError("Requested assistant tool is not allowed.")
    if not isinstance(arguments, dict):
        raise ValueError("Assistant tool arguments must be an object.")
    return TOOL_FUNCTIONS[name](db, **arguments)
