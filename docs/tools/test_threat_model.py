"""Tests for docs/tools/threat_model.py: the check must fail when the model goes stale (M6.1 plan D8)."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import threat_model as tm  # noqa: E402

COMPONENTS = """| Id | Component | Boundary | Routes |
|---|---|---|---|
| C1 | Patient API | x | `/health/*`, `/consent/*` |
| C2 | Authentication | x | `/auth/*` |
| C3 | Staff API | x | `/staff/*` |
| C4 | Probes | x | `/`, `/health`, `/health/live` |
"""

THREATS = """| Id | Threat | Defence | Evidence | Status |
|---|---|---|---|---|
| T01 | a | b | e2e `alpha` | Tested |
| T02 | a | b | — | Open: R-01 |
"""

PATHS = {
    "/": {"get": {"security": []}},
    "/health": {"get": {"security": []}},
    "/health/live": {"get": {"security": []}},
    "/health/records": {"get": {"security": [{"patient": []}]}},
    "/consent/me": {"get": {"security": [{"patient": []}]}},
    "/auth/login": {"post": {"security": []}},
    "/staff/auth/login": {"post": {"security": []}},
    "/staff/admin": {"get": {"security": [{"staff": []}]}},
}


def build(root: Path, threats: str = THREATS, components: str = COMPONENTS, paths: dict | None = None, test_file: bool = True) -> None:
    (root / "docs/security").mkdir(parents=True)
    (root / "docs/security/THREAT-MODEL.md").write_text(components + "\n" + threats)
    (root / "docs/security/FINDINGS.md").write_text("| F-01 | x |\n")
    (root / "docs/engineering").mkdir(parents=True)
    (root / "docs/engineering/RISKS-AND-DEBT.md").write_text("| R-01 | risk |\n| TD-01 | debt |\n")
    (root / "docs/api").mkdir(parents=True)
    (root / "docs/api/openapi.json").write_text(json.dumps({"paths": paths if paths is not None else PATHS}))
    (root / "backend/test").mkdir(parents=True)
    if test_file:
        (root / "backend/test/alpha.e2e-spec.ts").write_text("")


class ThreatModelCheck(unittest.TestCase):
    def run_check(self, **kwargs) -> list[str]:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            build(root, **kwargs)
            return tm.check(root)

    def test_a_current_model_passes(self):
        self.assertEqual(self.run_check(), [])

    def test_a_named_test_that_does_not_exist_fails(self):
        problems = self.run_check(test_file=False)
        self.assertTrue(any("`alpha` does not exist" in p for p in problems), problems)

    def test_a_route_in_no_component_fails(self):
        problems = self.run_check(paths={**PATHS, "/brand-new/route": {"get": {"security": [{"patient": []}]}}})
        self.assertTrue(any("/brand-new/route" in p and "not in any component" in p for p in problems), problems)

    def test_a_public_route_in_the_patient_api_fails(self):
        problems = self.run_check(paths={**PATHS, "/health/forgot-guard": {"get": {"security": []}}})
        self.assertTrue(any("/health/forgot-guard" in p and "needs no sign-in" in p for p in problems), problems)

    def test_a_guarded_route_among_the_probes_fails(self):
        problems = self.run_check(paths={**PATHS, "/health/live": {"get": {"security": [{"patient": []}]}}})
        self.assertTrue(any("/health/live" in p and "probes" in p for p in problems), problems)

    def test_tested_without_a_test_fails(self):
        problems = self.run_check(threats=THREATS.replace("| e2e `alpha` | Tested |", "| — | Tested |"))
        self.assertTrue(any("T01" in p and "names no test" in p for p in problems), problems)

    def test_open_without_a_risk_fails(self):
        problems = self.run_check(threats=THREATS.replace("Open: R-01", "Open"))
        self.assertTrue(any("T02" in p and "names no risk" in p for p in problems), problems)

    def test_a_risk_that_does_not_exist_fails(self):
        problems = self.run_check(threats=THREATS.replace("R-01", "R-99"))
        self.assertTrue(any("R-99 does not exist" in p for p in problems), problems)

    def test_a_repeated_id_fails(self):
        problems = self.run_check(threats=THREATS + "| T01 | a | b | e2e `alpha` | Tested |\n")
        self.assertTrue(any("T01" in p and "twice" in p for p in problems), problems)

    def test_an_unknown_status_fails(self):
        problems = self.run_check(threats=THREATS.replace("| Tested |", "| Probably fine |"))
        self.assertTrue(any("T01" in p and "status must begin" in p for p in problems), problems)

    def test_the_most_specific_entry_wins(self):
        table = tm.components(COMPONENTS)
        self.assertEqual(tm.place("/health", table), ("C4", False))
        self.assertEqual(tm.place("/health/records", table), ("C1", False))
        self.assertEqual(tm.place("/healthy", table)[0], None)

    def test_the_real_model_is_current(self):
        self.assertEqual(tm.check(), [])


if __name__ == "__main__":
    unittest.main()
