import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def database_path() -> str:
    return os.getenv("DATABASE_PATH", str(Path(__file__).resolve().parents[1] / "civicfix.db"))


def connect() -> sqlite3.Connection:
    connection = sqlite3.connect(database_path())
    connection.row_factory = sqlite3.Row
    return connection


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def initialize() -> None:
    with connect() as db:
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS complaints (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ticket_id TEXT UNIQUE,
                user_id TEXT NOT NULL,
                issue TEXT NOT NULL,
                issue_ta TEXT NOT NULL DEFAULT '',
                department_id TEXT NOT NULL DEFAULT '',
                department TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'draft',
                priority INTEGER NOT NULL DEFAULT 0,
                severity TEXT NOT NULL DEFAULT 'medium',
                latitude REAL,
                longitude REAL,
                address TEXT NOT NULL DEFAULT '',
                sla_hours INTEGER NOT NULL DEFAULT 72,
                report_count INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                complaint_id INTEGER NOT NULL REFERENCES complaints(id),
                status TEXT NOT NULL,
                message TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_complaints_user ON complaints(user_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_complaints_location ON complaints(latitude, longitude);
            """
        )


def add_event(complaint_id: int, status: str, message: str) -> None:
    with connect() as db:
        db.execute(
            "INSERT INTO events (complaint_id, status, message, created_at) VALUES (?, ?, ?, ?)",
            (complaint_id, status, message, now_iso()),
        )


def complaint_dict(row: sqlite3.Row) -> dict[str, Any]:
    result = dict(row)
    with connect() as db:
        result["timeline"] = [
            dict(event)
            for event in db.execute(
                "SELECT status, message, created_at FROM events WHERE complaint_id=? ORDER BY id",
                (result["id"],),
            ).fetchall()
        ]
    return result


def list_complaints(user_id: str | None = None) -> list[dict[str, Any]]:
    with connect() as db:
        if user_id:
            rows = db.execute("SELECT * FROM complaints WHERE user_id=? ORDER BY created_at DESC", (user_id,)).fetchall()
        else:
            rows = db.execute("SELECT * FROM complaints ORDER BY created_at DESC").fetchall()
    return [complaint_dict(row) for row in rows]


def load_departments() -> list[dict[str, Any]]:
    path = Path(__file__).resolve().parents[1] / "data" / "departments.json"
    return json.loads(path.read_text(encoding="utf-8"))