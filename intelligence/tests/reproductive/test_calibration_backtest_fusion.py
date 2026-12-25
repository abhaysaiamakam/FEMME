import pytest

from app.reproductive.contracts.outputs import CalibrationBasis
from app.reproductive.prediction import fusion
from app.reproductive.prediction.backtest import (
    BacktestPoint,
    mean_absolute_error,
    rolling_origin,
)
from app.reproductive.prediction.calibration import (
    calibration_basis,
    conformal_band,
    leave_one_out_residuals,
)
from app.reproductive.prediction.fusion import fused_forecast, fused_rolling


def test_conformal_band_uses_the_split_conformal_ranks():
    residuals = [-4, -3, -2, -1, 0, 1, 2, 3, 4, 5, -5, 6, -6, 7, -7, 8, -8, 9, -9]   # 19 values
    band = conformal_band(residuals, 0.9)
    # n=19, alpha=0.1: low rank floor(20*0.05)=1, high rank ceil(20*0.95)=19
    assert band.lower_offset == -9
    assert band.upper_offset == 9
    assert not band.widened
    inner = conformal_band(residuals, 0.8)
    # low rank floor(20*0.1)=2, high rank ceil(20*0.9)=18
    assert inner.lower_offset == -8
    assert inner.upper_offset == 8
    assert not inner.widened


def test_conformal_band_widens_and_says_so_when_history_is_short():
    band = conformal_band([-1, 0, 1], 0.8)
    assert band.widened
    assert band.lower_offset < -1
    assert band.upper_offset > 1
    assert conformal_band([2], 0.8).widened


def test_conformal_band_rejects_nonsense():
    with pytest.raises(ValueError):
        conformal_band([], 0.8)
    for level in (0, 1, -0.2, 1.5):
        with pytest.raises(ValueError):
            conformal_band([1, 2, 3], level)


def test_band_is_monotone_in_level_and_covers_the_residuals_it_was_built_from():
    residuals = [float(value) for value in range(-10, 11)]
    narrow, wide = conformal_band(residuals, 0.5), conformal_band(residuals, 0.9)
    assert wide.lower_offset <= narrow.lower_offset <= narrow.upper_offset <= wide.upper_offset
    inside = sum(1 for r in residuals if narrow.lower_offset <= r <= narrow.upper_offset)
    assert inside / len(residuals) >= 0.5


def test_calibration_basis_labels():
    assert calibration_basis(10, False, 9) is CalibrationBasis.ROLLING_ORIGIN
    assert calibration_basis(10, True, 9) is CalibrationBasis.WIDENED_SMALL_SAMPLE
    assert calibration_basis(4, False, 9) is CalibrationBasis.LEAVE_ONE_OUT


def test_leave_one_out_residuals():
    assert leave_one_out_residuals([28, 28]) == []
    residuals = leave_one_out_residuals([28, 30, 26])
    assert residuals == [28 - 28.0, 30 - 27.0, 26 - 29.0]


def test_rolling_origin_never_lets_a_forecast_see_its_own_answer():
    seen: list[tuple[int, ...]] = []

    class Spy:
        model_id = "spy"
        version = "1"
        min_intervals = 1

        def forecast(self, intervals):
            seen.append(tuple(intervals))
            return float(intervals[-1])

    series = [28, 29, 30, 31, 32, 33]
    points = rolling_origin(Spy(), series)
    assert [point.index for point in points] == [3, 4, 5]
    assert seen == [(28, 29, 30), (28, 29, 30, 31), (28, 29, 30, 31, 32)]
    assert [point.actual for point in points] == [31, 32, 33]
    assert mean_absolute_error(points) == 1.0
    assert mean_absolute_error([]) is None
    assert BacktestPoint(index=3, forecast=30.5, actual=31).residual == 0.5


def test_fusion_returns_nothing_below_three_intervals_and_the_median_with_little_history():
    assert fused_forecast([28, 29]) is None
    result = fused_forecast([28, 30, 29])
    assert result is not None
    assert result.value_days == 29.0
    assert [c.model_id for c in result.contributions] == ["personal_median_recent"]
    assert result.contributions[0].weight == 1.0


def test_challengers_earn_weight_only_by_beating_the_incumbent_on_her_history():
    steady = [28] * 12   # nothing can beat the incumbent on a constant history (ties go to the incumbent)
    stable = fused_forecast(steady)
    assert stable is not None
    assert [c.model_id for c in stable.contributions] == ["personal_median_recent"]

    lengthening = [24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35]
    drifting = fused_forecast(lengthening)
    assert drifting is not None
    ids = {c.model_id for c in drifting.contributions}
    assert "personal_drift_damped" in ids
    assert 33.0 < drifting.value_days < 36.0   # the incumbent alone would say 32.5; the true next is 36
    assert abs(sum(c.weight for c in drifting.contributions) - 1.0) < 1e-9
    assert all(0 <= c.weight <= 1 for c in drifting.contributions)

    alternating = [26, 38] * 8
    pattern = fused_forecast(alternating)
    assert pattern is not None
    assert "personal_alternating_pattern" in {c.model_id for c in pattern.contributions}
    # The next cycle (index 16, even) is a 26; the plain median would say 32.
    assert abs(pattern.value_days - 26) < abs(32 - 26)


def test_a_naive_baseline_that_clearly_beats_the_median_on_her_history_earns_weight_and_it_is_said(monkeypatch):
    from app.reproductive.prediction.forecasters import LastInterval

    monkeypatch.setattr(fusion, "CHALLENGER_FORECASTERS", (LastInterval(),))
    staircase = [24, 24, 24, 28, 28, 28, 32, 32, 32, 36, 36, 36, 40, 40, 40]   # the median always lags the steps
    result = fused_forecast(staircase)
    assert result is not None
    assert result.used_fallback
    assert "naive_last_interval" in {c.model_id for c in result.contributions}
    assert result.value_days > 36   # leans toward the last interval, away from the lagging median (about 36)


def test_noise_cannot_buy_influence():
    """On histories with no structure, a challenger takes weight rarely (this is the false-activation rate)."""

    from random import Random

    activated = 0
    trials = 300
    for seed in range(trials):
        rng = Random(seed)
        series = [max(18, round(rng.gauss(28, 1.5))) for _ in range(rng.choice([8, 11, 14, 19]))]
        result = fused_forecast(series)
        assert result is not None
        assert result.contributions[0].model_id == "personal_median_recent"      # the incumbent is never dropped
        assert result.contributions[0].weight > 0
        activated += any(c.model_id != "personal_median_recent" for c in result.contributions)
    assert activated / trials <= 0.08


def test_a_real_alternating_pattern_is_found_reliably_once_there_is_enough_history():
    from random import Random

    found = 0
    for seed in range(100):
        rng = Random(seed)
        series = [round(rng.gauss(26 if index % 2 == 0 else 38, 1.5)) for index in range(16)]
        result = fused_forecast(series)
        assert result is not None
        found += "personal_alternating_pattern" in {c.model_id for c in result.contributions}
    assert found >= 90


def test_fused_rolling_replays_the_method_on_earlier_cycles():
    series = [28, 29, 27, 30, 28, 29, 28]
    points = fused_rolling(series)
    assert [p.index for p in points] == [3, 4, 5, 6]
    assert all(p.actual == series[p.index] for p in points)
