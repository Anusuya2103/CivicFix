import base64
import json
import math
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from . import db


class StrictArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")


class IssueArgs(StrictArgs):
    issue: str = Field(min_length=8, max_length=1200)
    photo_data_url: str | None = Field(default=None, max_length=8_000_000)


class LocationArgs(StrictArgs):
    issue: str = Field(min_length=1, max_length=1200)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class DepartmentArgs(StrictArgs):
    issue: str = Field(min_length=1, max_length=1200)


class DuplicateArgs(StrictArgs):
    issue: str = Field(min_length=1, max_length=1200)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class PriorityArgs(StrictArgs):
    severity: str = Field(pattern="^(low|medium|high|critical)$")
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    report_count: int = Field(default=1, ge=1, le=10000)


class DraftArgs(StrictArgs):
    issue: str = Field(min_length=8, max_length=1200)
    department: str = Field(min_length=1, max_length=120)
    address: str = Field(default="Location to be confirmed", max_length=220)


class FileArgs(StrictArgs):
    approved: bool = False
    user_id: str = Field(min_length=1, max_length=80)
    issue: str = Field(min_length=8, max_length=1200)
    issue_ta: str = Field(default="", max_length=1600)
    department_id: str = Field(min_length=1, max_length=50)
    department: str = Field(min_length=1, max_length=120)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    address: str = Field(default="", max_length=220)
    severity: str = Field(default="medium", pattern="^(low|medium|high|critical)$")
    priority: int = Field(default=50, ge=0, le=100)
    sla_hours: int = Field(default=72, ge=1, le=720)


class TicketArgs(StrictArgs):
    ticket_id: str = Field(min_length=6, max_length=24)


class EscalationArgs(TicketArgs):
    approved: bool = False


TOOL_MODELS: dict[str, type[StrictArgs]] = {
    "analyze_photo": IssueArgs,
    "get_location": LocationArgs,
    "find_department": DepartmentArgs,
    "check_duplicates": DuplicateArgs,
    "score_priority": PriorityArgs,
    "draft_complaint": DraftArgs,
    "file_complaint": FileArgs,
    "check_status": TicketArgs,
    "escalate": EscalationArgs,
}


def _distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371
    a = math.sin(math.radians(lat2 - lat1) / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return radius * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _similarity(left: str, right: str) -> float:
    words_a, words_b = set(re.findall(r"\w+", left.lower())), set(re.findall(r"\w+", right.lower()))
    return len(words_a & words_b) / max(1, len(words_a | words_b))


def _nearby_sensitive_sites(latitude: float | None, longitude: float | None) -> list[dict[str, str]]:
    if latitude is None or longitude is None:
        return []
    path = Path(__file__).resolve().parents[1] / "data" / "sensitive_sites.json"
    sites = json.loads(path.read_text(encoding="utf-8"))
    nearby = []
    for site in sites:
        distance = _distance_km(latitude, longitude, site["latitude"], site["longitude"])
        if distance <= 0.5:
            nearby.append({"type": site["type"], "label": site["label"], "distance_km": round(distance, 2)})
    return nearby


def analyze_photo(issue: str, photo_data_url: str | None) -> dict[str, Any]:
    if not photo_data_url:
        text = issue.lower()
        severity = "critical" if any(word in text for word in ("exposed wire", "collapsed", "fire", "open manhole")) else "medium"
        return {"issue_type": "inferred from description", "severity": severity, "hazards": [], "source": "text fallback"}
    api_key = os.getenv("LLM_API_KEY")
    if not api_key:
        return {"issue_type": "photo received", "severity": "medium", "hazards": [], "source": "vision unavailable; human review required"}
    if not photo_data_url.startswith(("data:image/jpeg;", "data:image/png;", "data:image/webp;", "data:image/gif;")):
        raise ValueError("Photo analysis requires a JPEG, PNG, WEBP, or GIF data URL.")
    client = _client()
    model = os.getenv("LLM_VISION_MODEL", "gpt-4o-mini")
    response = client.chat.completions.create(
        model=model,
        messages=[
            {"role": "system", "content": "Inspect civic issue photos only. Return JSON with issue_type, severity (low/medium/high/critical), hazards (array). Do not identify people."},
                {"role": "user", "content": [{"type": "text", "text": issue}, {"type": "image_url", "image_url": {"url": photo_data_url}}]},
        ],
        response_format={"type": "json_object"},
    )
    result = json.loads(response.choices[0].message.content or "{}")
    if not isinstance(result.get("issue_type"), str) or result.get("severity") not in {"low", "medium", "high", "critical"}:
        raise ValueError("Vision model returned an invalid issue type or severity.")
    if not isinstance(result.get("hazards", []), list):
        raise ValueError("Vision model returned invalid hazards.")
    result["source"] = "vision model"
    result["model"] = model
    return result


def get_location(issue: str, latitude: float | None, longitude: float | None) -> dict[str, Any]:
    if latitude is not None and longitude is not None:
        return {"latitude": latitude, "longitude": longitude, "address": "Map pin location", "source": "map pin"}
    coordinate = re.search(r"(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)", issue)
    if coordinate:
        return {"latitude": float(coordinate.group(1)), "longitude": float(coordinate.group(2)), "address": "Coordinates from report", "source": "user text"}
    return {"latitude": None, "longitude": None, "address": "Location to be confirmed", "source": "not provided"}


def find_department(issue: str) -> dict[str, Any]:
    normalized = issue.lower()
    departments = db.load_departments()
    lighting_signals = ("streetlight", "street light", "lamp", "light pole", "public lights")
    scored = []
    for department in departments:
        score = sum(term.lower() in normalized for term in department["keywords"])
        if department["id"] == "streetlights" and any(signal in normalized for signal in lighting_signals):
            score += 2
        scored.append((score, department))
    score, department = max(scored, key=lambda item: item[0])
    if score == 0:
        department = next(d for d in departments if d["id"] == "roads")
    return {"id": department["id"], "name": department["name"], "name_ta": department["name_ta"], "sla_hours": department["sla_hours"], "rules": department["rules"], "contact": department["contact"]}


def check_duplicates(issue: str, latitude: float | None, longitude: float | None) -> dict[str, Any]:
    matches = []
    for complaint in db.list_complaints():
        if complaint["status"] == "draft":
            continue
        text_score = _similarity(issue, complaint["issue"])
        distance = None
        if latitude is not None and longitude is not None and complaint["latitude"] is not None and complaint["longitude"] is not None:
            distance = _distance_km(latitude, longitude, complaint["latitude"], complaint["longitude"])
        if text_score >= 0.35 and (distance is None or distance <= 0.3):
            matches.append({"ticket_id": complaint["ticket_id"], "distance_km": round(distance, 3) if distance is not None else None, "text_similarity": round(text_score, 2), "report_count": complaint["report_count"]})
    return {"matches": matches[:5], "merge_as_upvote": bool(matches)}


def score_priority(severity: str, latitude: float | None, longitude: float | None, report_count: int) -> dict[str, Any]:
    nearby = _nearby_sensitive_sites(latitude, longitude)
    score = {"low": 20, "medium": 42, "high": 68, "critical": 86}[severity]
    score += min(12, max(0, report_count - 1) * 2) + (12 if nearby else 0)
    score = min(100, score)
    return {"score": score, "label": "Urgent" if score >= 75 else "High" if score >= 55 else "Normal", "factors": [severity, f"{report_count} report(s)"] + (["sensitive site nearby"] if nearby else []), "nearby_sensitive_sites": nearby}


def draft_complaint(issue: str, department: str, address: str) -> dict[str, str]:
    english = f"To {department},\n\nI am writing to report the following civic issue: {issue.strip()}\n\nLocation: {address}\n\nPlease inspect this issue and take appropriate action within the applicable service timeline. Kindly share an update once work is assigned.\n\nRegards,\nA concerned resident"
    tamil = f"பெறுநர்: {department}\n\nபின்வரும் பொதுப் பிரச்சினையைத் தெரிவிக்கிறேன்: {issue.strip()}\n\nஇடம்: {address}\n\nஇந்தப் பிரச்சினையை ஆய்வு செய்து, நிர்ணயிக்கப்பட்ட காலக்கெடுவிற்குள் உரிய நடவடிக்கை எடுக்குமாறு கேட்டுக்கொள்கிறேன். நடவடிக்கை ஒதுக்கப்பட்டதும் தகவல் தெரிவிக்கவும்.\n\nநன்றி,\nஒரு குடியிருப்பாளர்"
    return {"english": english, "tamil": tamil}


def file_complaint(**values: Any) -> dict[str, Any]:
    if not values.pop("approved", False):
        raise ValueError("Human approval is required before filing.")
    duplicate = check_duplicates(values["issue"], values.get("latitude"), values.get("longitude"))
    if duplicate["matches"]:
        matched_ticket = duplicate["matches"][0]["ticket_id"]
        with db.connect() as connection:
            connection.execute("UPDATE complaints SET report_count=report_count+1, updated_at=? WHERE ticket_id=?", (db.now_iso(), matched_ticket))
            row = connection.execute("SELECT * FROM complaints WHERE ticket_id=?", (matched_ticket,)).fetchone()
        db.add_event(row["id"], row["status"], "A nearby matching report was added as a community upvote.")
        return {"ticket_id": matched_ticket, "status": row["status"], "merged": True}
    ticket = f"CF-{uuid.uuid4().hex[:8].upper()}"
    now = db.now_iso()
    with db.connect() as connection:
        cursor = connection.execute(
            """INSERT INTO complaints (ticket_id,user_id,issue,issue_ta,department_id,department,status,priority,severity,latitude,longitude,address,sla_hours,created_at,updated_at)
            VALUES (?,?,?,?,?,?, 'filed', ?,?,?,?,?,?,?,?)""",
            (ticket, values["user_id"], values["issue"], values["issue_ta"], values["department_id"], values["department"], values["priority"], values["severity"], values["latitude"], values["longitude"], values["address"], values["sla_hours"], now, now),
        )
        complaint_id = cursor.lastrowid
    db.add_event(complaint_id, "filed", "Complaint submitted to the mock department portal.")
    db.add_event(complaint_id, "assigned", f"Routed to {values['department']}.")
    return {"ticket_id": ticket, "status": "filed", "merged": False}


def check_status(ticket_id: str) -> dict[str, Any]:
    with db.connect() as connection:
        row = connection.execute("SELECT * FROM complaints WHERE ticket_id=?", (ticket_id,)).fetchone()
    if not row:
        return {"ticket_id": ticket_id, "found": False, "status": "unknown"}
    return {"ticket_id": ticket_id, "found": True, "status": row["status"], "sla_hours": row["sla_hours"], "updated_at": row["updated_at"]}


def escalate(ticket_id: str, approved: bool = False) -> dict[str, Any]:
    if not approved:
        raise ValueError("Human approval is required before escalation.")
    with db.connect() as connection:
        row = connection.execute("SELECT * FROM complaints WHERE ticket_id=?", (ticket_id,)).fetchone()
        if not row:
            return {"ticket_id": ticket_id, "found": False}
        deadline = datetime.fromisoformat(row["created_at"]) + timedelta(hours=row["sla_hours"])
        if datetime.now(timezone.utc) < deadline:
            return {"ticket_id": ticket_id, "found": True, "status": row["status"], "breached": False}
        connection.execute("UPDATE complaints SET status='escalated', updated_at=? WHERE ticket_id=?", (db.now_iso(), ticket_id))
    db.add_event(row["id"], "escalated", "The SLA was breached. The complaint was escalated for review.")
    return {"ticket_id": ticket_id, "found": True, "status": "escalated", "breached": True}


TOOL_FUNCTIONS = {
    "analyze_photo": analyze_photo,
    "get_location": get_location,
    "find_department": find_department,
    "check_duplicates": check_duplicates,
    "score_priority": score_priority,
    "draft_complaint": draft_complaint,
    "file_complaint": file_complaint,
    "check_status": check_status,
    "escalate": escalate,
}


def execute_tool(name: str, raw_arguments: str | dict[str, Any]) -> dict[str, Any]:
    if name not in TOOL_MODELS:
        raise ValueError(f"Unknown tool: {name}")
    arguments = json.loads(raw_arguments) if isinstance(raw_arguments, str) else raw_arguments
    validated = TOOL_MODELS[name].model_validate(arguments)
    return TOOL_FUNCTIONS[name](**validated.model_dump())


def tool_schemas() -> list[dict[str, Any]]:
    descriptions = {
        "analyze_photo": "Classify civic issue from description and optional photo; report severity and visible hazards.",
        "get_location": "Resolve a user-provided map pin or coordinates in report text.",
        "find_department": "Retrieve the best-matching department, local rules, and SLA from local data.",
        "check_duplicates": "Find nearby similar filed complaints to merge a submission as an upvote.",
        "score_priority": "Score a report using severity, nearby sensitive sites, and report count.",
        "draft_complaint": "Draft an editable formal complaint in English and Tamil.",
        "file_complaint": "Submit an approved complaint to the mock department portal.",
        "check_status": "Check a previously filed ticket status.",
        "escalate": "Mark a complaint escalated after its SLA is breached; human approval is still required.",
    }
    schemas = []
    for name, model in TOOL_MODELS.items():
        parameters = model.model_json_schema()
        if name == "analyze_photo":
            parameters["properties"].pop("photo_data_url", None)
        schemas.append({"type": "function", "function": {"name": name, "description": descriptions[name], "parameters": parameters}})
    return schemas


def _client() -> Any:
    provider = os.getenv("LLM_PROVIDER", "openai-compatible").lower()
    if provider not in {"openai", "openai-compatible", "gemini"}:
        raise ValueError("LLM_PROVIDER must be 'openai', 'openai-compatible', or 'gemini'.")
    from openai import OpenAI

    api_key = os.getenv("GEMINI_API_KEY") or os.getenv("LLM_API_KEY")
    if not api_key:
        raise ValueError("Set GEMINI_API_KEY or LLM_API_KEY for the configured provider.")
    options: dict[str, Any] = {"api_key": api_key}
    base_url = os.getenv("LLM_BASE_URL")
    if provider == "gemini" and not base_url:
        base_url = "https://generativelanguage.googleapis.com/v1beta/openai/"
    if base_url:
        options["base_url"] = base_url
    return OpenAI(**options)