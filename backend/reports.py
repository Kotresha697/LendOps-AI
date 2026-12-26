"""Validated report snapshots and admin-only PDF rendering."""
import io
import os
import re
import time
import uuid
import threading
from collections import OrderedDict
from typing import Literal, List
from xml.sax.saxutils import escape

from fastapi import Response
from pydantic import BaseModel, constr, conlist, Field
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer

from .observability import timestamp

Sentence = constr(strict=True, strip_whitespace=True, min_length=1, max_length=700)
Steps = conlist(Sentence, max_items=6)


class Analysis(BaseModel):
    executiveSummary: Sentence
    probableCauses: Steps
    unknowns: Steps
    businessImpact: Sentence
    recovery: conlist(Sentence, min_items=1, max_items=6)
    prevention: Steps
    status: Literal["suspected", "unknown"]

    class Config:
        extra = "forbid"


class Investigation(BaseModel):
    incidentId: str
    confirmedEvidence: dict
    confirmedFindings: List[str]
    analysis: Analysis
    source: Literal["gemini", "monitor"]
    aiHypothesis: str
    generatedAt: str = Field(default_factory=timestamp)
    reportId: str = Field(default_factory=lambda: str(uuid.uuid4()))


class Snapshot(BaseModel):
    title: Literal["Loan assessment", "Loan assistant", "System operations"]
    evidence: dict
    generatedAt: str = Field(default_factory=timestamp)
    reportId: str = Field(default_factory=lambda: str(uuid.uuid4()))


_lock = threading.Lock()
_cache = OrderedDict()


def snapshot(title, evidence, owner):
    doc = Snapshot(title=title, evidence=evidence)
    with _lock:
        now = time.monotonic()
        while _cache and (len(_cache) >= 100 or next(iter(_cache.values()))[0] < now):
            _cache.popitem(last=False)
        _cache[doc.reportId] = (now + 3600, owner, doc)
    return doc.reportId


def lookup(uid, owner):
    with _lock:
        row = _cache.get(uid)
        if row and row[1] == owner and row[0] > time.monotonic():
            return row[2]


def clean(text):
    text = str(text).replace(chr(0x20b9), "INR ").replace("BizFiz", "LendOps AI")
    for name in ("GEMINI_API_KEY", "GEOAPIFY_API_KEY", "JWT_SECRET", "ADMIN_PASSWORD",
                 "MONGODB_URL", "SETU_CLIENT_SECRET"):
        value = os.getenv(name)
        if value:
            text = text.replace(value, "[redacted]")
    text = re.sub(r"(?i)(?:password|secret|api.?key|bearer|token)\s*[:=]?\s*\S+", "[redacted]", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"(?m)^\s*(?:#+|[-*>])\s*|[*\x60#]|_{2,}|\||\\(?=\W)", "", text)
    text = re.sub(r"(?i)https?://\S+|[\w.+-]+@[\w.-]+|AIza[\w-]+|eyJ\S+|\b\d{10,}\b|[A-Z]{5}\d{4}[A-Z]\b", "[redacted]", text)
    text = re.sub(r"(?m)^\s*(?:[-: ]{3,})\s*$", "", text)
    return escape(" ".join(text.split())) or "Unavailable"


def label(name):
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", str(name).replace("_", " ")).capitalize()


def rows(data, prefix=""):
    if isinstance(data, (list, dict)):
        if not data:
            yield prefix, "None recorded"
        for k, v in (data.items() if isinstance(data, dict) else enumerate(data, 1)):
            if re.search("password|secret|token|api.?key|mobile|email|aadhaar|panNumber|accountNumber|applicantName", str(k), re.I):
                continue
            yield from rows(v, (prefix + " / " if prefix else "") + label(k))
    else:
        yield prefix, "Unavailable" if data is None else str(data)


def pdf(doc):
    out = io.BytesIO()
    incident = isinstance(doc, Investigation)
    title = "Incident investigation" if incident else doc.title
    page = SimpleDocTemplate(out, pagesize=A4, leftMargin=44, rightMargin=44,
                             topMargin=70, bottomMargin=62, title=title, author="LendOps AI")
    teal, ink = "#00685F", "#112A42"

    def chrome(canvas, document):
        canvas.saveState()
        canvas.setFillColor(colors.HexColor(ink))
        canvas.rect(0, 792, A4[0], 50, fill=1, stroke=0)
        canvas.setFillColor(colors.white)
        canvas.setFont("Helvetica-Bold", 14)
        canvas.drawString(44, 811, "LendOps AI")
        canvas.setFont("Helvetica", 9)
        canvas.drawRightString(551, 811, "CONFIDENTIAL    /    BANK OPERATIONS")
        canvas.setFillColor(colors.HexColor(ink))
        canvas.drawString(44, 30, "Internal review only    /    Verify against source records")
        canvas.drawRightString(551, 30, "Page %d" % document.page)
        canvas.restoreState()

    def para(value, size=9, bold=False, color=ink, keep=False):
        return Paragraph(clean(value), ParagraphStyle("copy", fontName="Helvetica-Bold" if bold else "Helvetica",
                         fontSize=size, leading=size+4, textColor=colors.HexColor(color), keepWithNext=keep))

    story = [para(title, 22, True), Spacer(1, 7), para("Generated (UTC)   " + doc.generatedAt)]
    def section(heading, data):
        story.extend([Spacer(1, 12), para(heading, 13, True, teal, True)])
        if isinstance(data, str):
            story.append(para(data, 10))
            return
        grid = [[para("Observation", 9, True), para("Recorded detail", 9, True)]]
        for key, value in rows(data):
            for pos in range(0, max(1, len(value)), 600):
                grid.append([para(key or "Detail", 9, True), para(value[pos:pos+600])])
        story.append(Table(grid, colWidths=[190, 302], repeatRows=1, splitInRow=1, style=TableStyle([
            ("BACKGROUND",(0,0),(-1,0),colors.HexColor("#D6EBE7")),
            ("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F2F6F9")]),
            ("VALIGN",(0,0),(-1,-1),"TOP"), ("TOPPADDING",(0,0),(-1,-1),5),
            ("BOTTOMPADDING",(0,0),(-1,-1),5)])))

    if incident:
        a, e = doc.analysis, doc.confirmedEvidence
        section("Incident overview", {k:v for k,v in e["incident"].items() if k != "logs"})
        section("Executive summary", a.executiveSummary)
        section("Observed evidence", {"events": e["logs"], "services": e["serviceHealth"]["services"],
                                     "routeMetrics": e["apiMetrics"]["routes"].get(e["incident"]["route"], {}),
                                     "relatedIncidents": [x["incidentId"] for x in e["recentIncidents"]]})
        section("Root cause analysis", {"confirmed":doc.confirmedFindings,"possibleCauses":a.probableCauses,
                                         "unknowns":a.unknowns,"investigationStatus":a.status})
        section("Business impact", a.businessImpact)
        section("Recovery priorities", a.recovery)
        section("Prevention", a.prevention)
        section("Review notice", "AI hypotheses require independent verification. No actions were executed."
                if doc.source == "gemini" else "Monitoring summary only. No AI diagnosis was generated.")
    else:
        for key, value in doc.evidence.items():
            section(label(key), value)
        if title.startswith("Loan"):
            section("Human verification", "Verify supporting documents and data freshness. Only an authorised bank employee may approve or reject a loan.")
        else:
            section("Review notice", "Verify any AI interpretation against the recorded observations.")
    page.build(story, onFirstPage=chrome, onLaterPages=chrome)
    return Response(out.getvalue(), media_type="application/pdf", headers={
        "Content-Disposition": 'attachment; filename="LendOps-' + doc.reportId + '.pdf"',
        "Cache-Control":"private, no-store"})
