import argparse
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import db


def reset_demo() -> int:
    db.initialize()
    now = datetime.now(timezone.utc)
    samples = [
        ("CF-DEMO-001", "demo-seed", "Broken sidewalk tile by the library entrance", "roads", "Roads & Infrastructure", "in progress", 48, "medium", 13.0067, 80.2572, "Adyar, Chennai", 72, 6, now - timedelta(days=1)),
        ("CF-DEMO-002", "demo-seed", "Water leaking across the market footpath", "water", "Water & Sewerage", "filed", 55, "medium", 13.0335, 80.2691, "Mylapore, Chennai", 48, 3, now - timedelta(hours=12)),
        ("CF-DEMO-003", "demo-seed", "Streetlight repaired near the school gate", "streetlights", "Street Lighting & Electrical", "resolved", 36, "low", 13.0569, 80.2751, "Triplicane, Chennai", 72, 4, now - timedelta(days=3)),
    ]
    with db.connect() as connection:
        connection.execute("DELETE FROM events")
        connection.execute("DELETE FROM complaints")
        connection.execute("DELETE FROM sqlite_sequence WHERE name IN ('complaints', 'events')")
        for ticket, user_id, issue, department_id, department, status, priority, severity, latitude, longitude, address, sla_hours, report_count, created in samples:
            stamp = created.isoformat()
            cursor = connection.execute(
                """INSERT INTO complaints (ticket_id,user_id,issue,department_id,department,status,priority,severity,latitude,longitude,address,sla_hours,report_count,created_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (ticket, user_id, issue, department_id, department, status, priority, severity, latitude, longitude, address, sla_hours, report_count, stamp, stamp),
            )
            connection.execute(
                "INSERT INTO events (complaint_id,status,message,created_at) VALUES (?,?,?,?)",
                (cursor.lastrowid, "filed", "Synthetic demo complaint seeded for recording.", stamp),
            )
            if status != "resolved":
                connection.execute(
                    "INSERT INTO events (complaint_id,status,message,created_at) VALUES (?,?,?,?)",
                    (cursor.lastrowid, status, f"Routed to {department}.", stamp),
                )
    return len(samples)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Reset CivicFix local demo records before a recording.")
    parser.add_argument("--confirm", action="store_true", help="Confirm deletion of the current demo SQLite records.")
    arguments = parser.parse_args()
    if not arguments.confirm:
        parser.error("Pass --confirm to reset the local demo database.")
    count = reset_demo()
    print(f"Reset local demo database; seeded {count} synthetic complaints.")