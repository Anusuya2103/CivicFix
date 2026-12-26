import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.tools import analyze_photo, find_department


cases = json.loads((Path(__file__).parent / "complaints.json").read_text(encoding="utf-8"))
route_hits = sum(find_department(case["issue"])["id"] == case["department"] for case in cases)
severity_hits = sum(analyze_photo(case["issue"], None)["severity"] == case["severity"] for case in cases)
print(f"Cases: {len(cases)}")
print(f"Department routing: {route_hits}/{len(cases)} ({route_hits / len(cases):.0%})")
print(f"Text-only severity: {severity_hits}/{len(cases)} ({severity_hits / len(cases):.0%})")
if route_hits != len(cases) or severity_hits != len(cases):
    raise SystemExit(1)