from datetime import date, timedelta
from random import Random

import pytest

from app.reproductive.contracts.inputs import (
    ReproductiveObservationRecord,
    TemperatureUnit,
)
from app.reproductive.evaluation.fertility_simulator import MATCHED_PARAMETERS as P
from app.reproductive.fertility.evidence import (
    DailyReading,
    daily_temperatures,
    detect_bbt_shift,
    first_lh_surge,
    to_celsius,
)
from tests.reproductive.builders import charted_cycle, ovulation_test, temperature

START = date(2026, 3, 1)


def observations(records: list[dict]) -> list[ReproductiveObservationRecord]:
    return [ReproductiveObservationRecord.model_validate(record) for record in records]


def readings(records: list[dict], last: date = START + timedelta(days=60)) -> list[DailyReading]:
    parsed = observations(records)
    return daily_temperatures(parsed, {record.id for record in parsed}, START, last)


def test_a_sustained_rise_is_found_and_ovulation_is_placed_by_the_rules_offset():
    chart = readings(charted_cycle(START, 28, shift_from_day=15))
    evidence = detect_bbt_shift(chart, P)
    assert evidence is not None
    assert evidence.method == "fertility_bbt_shift"
    assert evidence.estimate == START + timedelta(days=15 - P.bbt_ovulation_offset_days)
    assert evidence.spread_days == P.bbt_offset_spread_days
    assert evidence.band == (evidence.estimate - timedelta(days=1), evidence.estimate + timedelta(days=1))
    assert len(evidence.evidence_ids) == P.bbt_baseline_days + P.bbt_sustained_days


def test_nothing_is_claimed_without_enough_readings_a_clear_rise_or_unbroken_days():
    assert detect_bbt_shift(readings(charted_cycle(START, 28, None)), P) is None                              # flat chart
    assert detect_bbt_shift(readings(charted_cycle(START, 28, 15, rise=0.1)), P) is None                       # rise below the rule
    assert detect_bbt_shift(readings(charted_cycle(START, 8, 6)), P) is None                                   # fewer than the minimum readings
    # a missing day inside the elevated run breaks it: the run must be consecutive days, so detection comes later,
    # never earlier, than the unbroken chart would give (here the first full run of three starts two days on)
    unbroken = detect_bbt_shift(readings(charted_cycle(START, 28, 15)), P)
    gappy = detect_bbt_shift(readings(charted_cycle(START, 28, 15, skip={16})), P)
    assert unbroken is not None and gappy is not None and gappy.estimate == unbroken.estimate + timedelta(days=2)
    assert detect_bbt_shift(readings(charted_cycle(START, 17, 15, skip={16})), P) is None      # not enough days left for a run
    # too few baseline readings before the rise
    assert detect_bbt_shift(readings(charted_cycle(START, 20, 3)), P) is None


def test_the_first_qualifying_run_wins_and_a_later_dip_does_not_undo_it():
    chart = charted_cycle(START, 28, 12)
    for index in range(20, 23):
        chart[index]["numeric_value"] = "36.40"
    evidence = detect_bbt_shift(readings(chart), P)
    assert evidence is not None and evidence.estimate == START + timedelta(days=12 - P.bbt_ovulation_offset_days)


def test_units_duplicates_unknown_units_and_implausible_values_are_handled_not_guessed():
    fahrenheit = temperature("f", START, 97.52, unit="FAHRENHEIT")
    assert readings([fahrenheit])[0].celsius == pytest.approx(36.4, abs=0.01)
    assert to_celsius(97.52, TemperatureUnit.FAHRENHEIT) == pytest.approx(36.4, abs=0.01)
    two = [temperature("a", START, 36.4), temperature("b", START, 36.6), temperature("c", START, 36.8)]
    day = readings(two)
    assert len(day) == 1 and day[0].celsius == pytest.approx(36.6) and day[0].observation_ids == ("a", "b", "c")
    no_unit = temperature("n", START, 36.5)
    no_unit.pop("temperature_unit")
    assert readings([no_unit]) == []
    assert readings([temperature("hot", START, 41.0), temperature("cold", START + timedelta(days=1), 30.0), temperature("typo", START + timedelta(days=2), 3.64)]) == []


def test_only_accepted_observations_inside_the_cycle_count():
    records = observations([temperature("in", START, 36.5), temperature("before", START - timedelta(days=1), 36.5), temperature("after", START + timedelta(days=40), 36.5), temperature("rejected", START + timedelta(days=1), 36.5, verification="REJECTED")])
    found = daily_temperatures(records, {"in", "before", "after"}, START, START + timedelta(days=30))
    assert [item.observation_ids for item in found] == [("in",)]


def test_the_first_positive_ovulation_test_sets_the_estimate_and_other_results_are_ignored():
    tests = observations([
        ovulation_test("neg", START + timedelta(days=11), False),
        ovulation_test("pos2", START + timedelta(days=14), True),
        ovulation_test("pos1", START + timedelta(days=13), True),
        ovulation_test("old", START - timedelta(days=15), True),
    ])
    evidence, positives = first_lh_surge(tests, {record.id for record in tests}, START, START + timedelta(days=30), P)
    assert evidence is not None and positives == 2
    assert evidence.estimate == START + timedelta(days=13 + P.lh_ovulation_offset_days)
    assert evidence.evidence_ids == ("pos1",)
    none, count = first_lh_surge(tests, {"neg"}, START, START + timedelta(days=30), P)
    assert none is None and count == 0


def reference_shift(chart: list[tuple[date, float]], baseline: int, rise: float, run: int, minimum: int):
    """A deliberately plain re-statement of the rule, sharing no code with the engine."""

    if len(chart) < minimum:
        return None
    for i in range(baseline, len(chart) - run + 1):
        base = sum(value for _, value in chart[i - baseline:i]) / baseline
        window = chart[i:i + run]
        days_ok = all((window[k][0] - window[0][0]).days == k for k in range(run))
        if days_ok and all(value - base >= rise - 1e-9 for _, value in window):
            return window[0][0]
    return None


@pytest.mark.parametrize("seed", range(60))
def test_shift_detection_matches_an_independent_statement_of_the_rule(seed):
    rng = Random(seed)
    length = rng.randint(10, 35)
    shift = rng.choice([None, rng.randint(6, max(7, length - 4))])
    skip = {rng.randrange(length) for _ in range(rng.randint(0, 4))}
    records = charted_cycle(START, length, shift, rise=rng.choice([0.1, 0.25, 0.4]), skip=skip)
    for record in records:
        if rng.random() < 0.1:
            record["numeric_value"] = f"{float(record['numeric_value']) + rng.choice([-0.3, 0.3]):.2f}"
    chart = readings(records)
    found = detect_bbt_shift(chart, P)
    expected = reference_shift([(item.day, item.celsius) for item in chart], P.bbt_baseline_days, P.bbt_min_rise_celsius, P.bbt_sustained_days, P.bbt_min_readings_per_cycle)
    if expected is None:
        assert found is None
    else:
        assert found is not None and found.estimate == expected - timedelta(days=P.bbt_ovulation_offset_days)
