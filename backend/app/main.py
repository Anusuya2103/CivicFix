import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from . import db
from .agent import run_agent
from .tools import check_status, execute_tool, file_complaint

load_dotenv(Path(__file__).resolve().parents[1] / ".env")


class RequestModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AgentRequest(RequestModel):
    issue: str = Field(min_length=8, max_length=1200)
    user_id: str = Field(default="demo-citizen", min_length=1, max_length=80)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    photo_data_url: str | None = Field(default=None, max_length=8_000_000)


class ApprovalRequest(RequestModel):
    approved: bool
    user_id: str = Field(default="demo-citizen", min_length=1, max_length=80)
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


class EscalationApproval(RequestModel):
    approved: bool


app = FastAPI(title="CivicFix API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("FRONTEND_ORIGIN", "http://localhost:5173"), "http://localhost:4173"],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.on_event("startup")
def startup() -> None:
    db.initialize()


@app.get("/api/health")
def health() -> dict[str, str]:
    vision_model = os.getenv("LLM_VISION_MODEL", "gpt-4o-mini")
    configured = bool(os.getenv("LLM_API_KEY"))
    return {
        "status": "ok",
        "llm_configured": str(configured).lower(),
        "vision_configured": str(configured).lower(),
        "vision_model": vision_model,
        "provider": os.getenv("LLM_PROVIDER", "openai-compatible"),
    }


@app.get("/api/departments")
def departments() -> list[dict[str, Any]]:
    return db.load_departments()


@app.get("/api/complaints")
def complaints(user_id: str | None = None) -> list[dict[str, Any]]:
    return db.list_complaints(user_id)


@app.post("/api/agent/stream")
def agent_stream(request: AgentRequest) -> StreamingResponse:
    def generate() -> Any:
        try:
            for event in run_agent(request.issue, request.user_id, request.latitude, request.longitude, request.photo_data_url):
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        except ValueError as error:
            yield f"data: {json.dumps({'phase': 'error', 'action': str(error), 'status': 'error'}, ensure_ascii=False)}\n\n"
        except Exception:
            yield f"data: {json.dumps({'phase': 'error', 'action': 'Could not prepare the report. Please retry.', 'status': 'error'}, ensure_ascii=False)}\n\n"
    return StreamingResponse(generate(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/complaints")
def submit_approved_complaint(request: ApprovalRequest) -> dict[str, Any]:
    if not request.approved:
        raise HTTPException(status_code=403, detail="Human approval is required")
    try:
        return file_complaint(**request.model_dump())
    except Exception as error:
        raise HTTPException(status_code=400, detail="Could not submit this complaint.") from error


@app.get("/api/complaints/{ticket_id}")
def complaint_status(ticket_id: str) -> dict[str, Any]:
    status = check_status(ticket_id)
    if not status["found"]:
        raise HTTPException(status_code=404, detail="Ticket not found")
    result = next(item for item in db.list_complaints() if item["ticket_id"] == ticket_id)
    return result


@app.post("/api/complaints/{ticket_id}/escalate")
def approve_escalation(ticket_id: str, approval: EscalationApproval) -> dict[str, Any]:
    if not approval.approved:
        raise HTTPException(status_code=403, detail="Human approval is required")
    result = execute_tool("escalate", {"ticket_id": ticket_id, "approved": approval.approved})
    if not result["found"]:
        raise HTTPException(status_code=404, detail="Ticket not found")
    if not result.get("breached"):
        raise HTTPException(status_code=409, detail="The SLA has not been breached")
    return result


@app.post("/api/demo/simulate-seven-days")
def simulate_seven_days() -> dict[str, Any]:
    with db.connect() as connection:
        connection.execute("UPDATE complaints SET created_at=? WHERE status NOT IN ('resolved','escalated')", ((datetime.now(timezone.utc) - timedelta(days=8)).isoformat(),))
        rows = connection.execute("SELECT ticket_id FROM complaints WHERE status NOT IN ('resolved','escalated')").fetchall()
    return {"simulated": True, "pending_escalation": len(rows)}