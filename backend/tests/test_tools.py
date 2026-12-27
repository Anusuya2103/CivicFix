import json
from types import SimpleNamespace

import pytest

from app import db
from app.agent import run_agent, sanitize_issue
from app.tools import analyze_photo, execute_tool, find_department, score_priority, tool_schemas


def test_department_retrieval_routes_common_issues():
    assert find_department("Deep pothole by the bus stop")['id'] == 'roads'
    assert find_department("Water pipe leaking into the road")['id'] == 'water'
    assert find_department("Garbage collection was missed")['id'] == 'sanitation'
    assert find_department("Streetlight is broken")['id'] == 'streetlights'
    assert find_department("Playground equipment is damaged")['id'] == 'parks'
    assert find_department("Traffic signal is stuck")['id'] == 'traffic'


def test_tool_arguments_are_strictly_validated():
    with pytest.raises(ValueError):
        execute_tool("not_a_tool", {})
    with pytest.raises(Exception):
        execute_tool("score_priority", {"severity": "urgent", "unexpected": True})


def test_priority_increases_with_severity_and_reports():
    normal = score_priority("medium", None, None, 1)
    urgent = score_priority("critical", 13.0418, 80.2337, 8)
    assert urgent["score"] > normal["score"]
    assert urgent["score"] == 100
    assert urgent["nearby_sensitive_sites"][0]["type"] == "school"


def test_complaint_draft_contains_english_and_tamil():
    draft = execute_tool("draft_complaint", {"issue": "Pothole on Main Road", "department": "Roads & Infrastructure", "address": "T Nagar"})
    assert "Pothole on Main Road" in draft["english"]
    assert "பெறுநர்" in draft["tamil"]


def test_guardrails_redact_contact_and_reject_abuse():
    sanitized, notices = sanitize_issue("Water leak near bus stop, call 9876543210")
    assert "9876543210" not in sanitized
    assert notices
    with pytest.raises(ValueError, match="abusive"):
        sanitize_issue("This idiot broke the streetlight")


def test_vision_payload_is_not_requested_from_the_model():
    schema = next(item["function"]["parameters"] for item in tool_schemas() if item["function"]["name"] == "analyze_photo")
    assert "photo_data_url" not in schema["properties"]


def test_vision_sends_raster_data_url_to_configured_vision_model(monkeypatch):
    from app import tools

    captured = {}

    class ChatCompletions:
        def create(self, **kwargs):
            captured.update(kwargs)
            message = SimpleNamespace(content=json.dumps({"issue_type": "pothole", "severity": "high", "hazards": ["road hazard"]}))
            return SimpleNamespace(choices=[SimpleNamespace(message=message)])

    client = SimpleNamespace(chat=SimpleNamespace(completions=ChatCompletions()))
    monkeypatch.setattr(tools, "_client", lambda: client)
    monkeypatch.setenv("LLM_API_KEY", "test-key")
    monkeypatch.setenv("LLM_MODEL", "gpt-4o-mini")
    monkeypatch.setenv("LLM_VISION_MODEL", "gpt-4.1-mini")
    photo = "data:image/jpeg;base64,ZmFrZS1waG90bw=="

    result = analyze_photo("Pothole near school", photo)

    assert result["issue_type"] == "pothole"
    assert result["severity"] == "high"
    assert result["model"] == "gpt-4.1-mini"
    assert captured["model"] == "gpt-4.1-mini"
    image = captured["messages"][1]["content"][1]
    assert image["type"] == "image_url"
    assert image["image_url"]["url"] == photo


def test_gemini_client_uses_official_openai_compatibility_endpoint(monkeypatch):
    from app import tools

    created = {}

    class FakeOpenAI:
        def __init__(self, **kwargs):
            created.update(kwargs)

    monkeypatch.setattr("openai.OpenAI", FakeOpenAI)
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("LLM_API_KEY", "local-test-key")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("LLM_BASE_URL", raising=False)

    tools._client()

    assert created["base_url"] == "https://generativelanguage.googleapis.com/v1beta/openai/"
    assert created["api_key"] == "local-test-key"


def test_vision_rejects_svg_data_urls(monkeypatch):
    monkeypatch.setenv("LLM_API_KEY", "test-key")
    with pytest.raises(ValueError, match="requires a JPEG"):
        analyze_photo("Pothole by school", "data:image/svg+xml;base64,PHN2Zz4=")


def test_photo_agent_turn_uses_vision_model(monkeypatch):
    from app import agent

    captured = {}

    class Message:
        content = "Review the attached civic issue photo."
        tool_calls = None

        @staticmethod
        def model_dump(exclude_none=True):
            return {"role": "assistant", "content": Message.content}

    class ChatCompletions:
        def create(self, **kwargs):
            captured.update(kwargs)
            return SimpleNamespace(choices=[SimpleNamespace(message=Message())])

    client = SimpleNamespace(chat=SimpleNamespace(completions=ChatCompletions()))
    monkeypatch.setattr(agent, "_client", lambda: client)
    monkeypatch.setenv("LLM_API_KEY", "test-key")
    monkeypatch.setenv("LLM_MODEL", "text-only-model")
    monkeypatch.setenv("LLM_VISION_MODEL", "gpt-4o-mini")

    list(agent.run_agent("Pothole near school", "test-user", photo_data_url="data:image/jpeg;base64,ZmFrZQ=="))

    assert captured["model"] == "gpt-4o-mini"
    user_parts = captured["messages"][1]["content"]
    assert user_parts[1]["type"] == "image_url"
    assert user_parts[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_fallback_streams_plan_act_observe_and_never_files(monkeypatch, tmp_path):
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "civicfix.db"))
    db.initialize()
    events = list(run_agent("Deep pothole near the school bus stop", "test-user", 13.04, 80.23))
    tools = [event["tool"] for event in events if event["tool"]]
    assert tools == ["analyze_photo", "get_location", "find_department", "check_duplicates", "score_priority", "draft_complaint"]
    assert events[-1]["phase"] == "done"
    assert "file_complaint" not in tools
    assert events[-1]["result"]["needs_approval"] is True


def test_mock_portal_files_only_when_called_explicitly(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "civicfix.db"))
    db.initialize()
    values = {
        "user_id": "test-user", "issue": "Broken streetlight by bus stop", "issue_ta": "",
        "department_id": "streetlights", "department": "Street Lighting & Electrical",
        "address": "T Nagar", "severity": "medium", "priority": 42, "sla_hours": 72,
    }
    with pytest.raises(ValueError, match="approval"):
        execute_tool("file_complaint", values)
    result = execute_tool("file_complaint", {**values, "approved": True})
    assert result["ticket_id"].startswith("CF-")
    assert execute_tool("check_status", {"ticket_id": result["ticket_id"]})["status"] == "filed"


def test_escalation_requires_approval_and_a_breached_sla(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "civicfix.db"))
    db.initialize()
    result = execute_tool("file_complaint", {
        "approved": True, "user_id": "test-user", "issue": "Broken streetlight by bus stop", "issue_ta": "",
        "department_id": "streetlights", "department": "Street Lighting & Electrical",
        "address": "T Nagar", "severity": "medium", "priority": 42, "sla_hours": 72,
    })
    ticket_id = result["ticket_id"]
    with pytest.raises(ValueError, match="approval"):
        execute_tool("escalate", {"ticket_id": ticket_id})
    pending = execute_tool("escalate", {"ticket_id": ticket_id, "approved": True})
    assert pending["breached"] is False
    with db.connect() as connection:
        connection.execute("UPDATE complaints SET created_at='2020-01-01T00:00:00+00:00' WHERE ticket_id=?", (ticket_id,))
    assert execute_tool("escalate", {"ticket_id": ticket_id, "approved": True})["status"] == "escalated"