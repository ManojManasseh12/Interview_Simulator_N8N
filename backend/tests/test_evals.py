"""The offline eval scenarios also run inside the pytest suite."""

from __future__ import annotations

import json

from evals.run_evals import SCENARIOS, run_scenario


def test_all_eval_scenarios_pass():
    scenarios = json.loads(SCENARIOS.read_text(encoding="utf-8"))
    failures = {
        scenario["name"]: run_scenario(scenario)
        for scenario in scenarios
    }
    assert all(not messages for messages in failures.values()), failures
