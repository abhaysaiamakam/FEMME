import pytest

from app.reproductive.prediction.forecasters import (
    AlternatingPattern,
    DriftAdjusted,
    LastInterval,
    MeanAll,
    MedianRecent,
    RecencyWeightedMedian,
    weighted_median,
)


def test_each_forecaster_refuses_to_guess_without_enough_history():
    for forecaster, too_few in [
        (MedianRecent(), [28, 28]),
        (RecencyWeightedMedian(), [28, 28, 28]),
        (DriftAdjusted(), [28] * 5),
        (AlternatingPattern(), [28] * 5),
        (MeanAll(), [28]),
        (LastInterval(), []),
    ]:
        assert forecaster.forecast(too_few) is None, forecaster.model_id
        assert forecaster.forecast([28] * 12) is not None, forecaster.model_id


def test_values_on_known_series():
    assert LastInterval().forecast([30, 28, 31]) == 31.0
    assert MeanAll().forecast([28, 30]) == 29.0
    assert MedianRecent().forecast([40, 28, 29, 30, 28, 29, 30]) == 29.0   # only the last six count: 28 29 30 28 29 30
    assert MedianRecent().forecast([28, 29, 30]) == 29.0


def test_weighted_median_equals_median_for_equal_weights_and_follows_heavy_weights():
    assert weighted_median([1, 2, 3, 4, 5], [1] * 5) == 3
    assert weighted_median([1, 2, 3, 4], [1] * 4) == 2.5
    assert weighted_median([10, 20, 30], [1, 1, 10]) == 30
    assert weighted_median([7.0], [3.0]) == 7.0


def test_recency_weighted_median_leans_on_recent_cycles():
    series = [26] * 6 + [32] * 4
    assert RecencyWeightedMedian().forecast(series) > MedianRecent(window=100).forecast(series)


def test_drift_adjusted_follows_a_trend_but_not_noise():
    lengthening = [27, 28, 29, 30, 31, 32, 33, 34]
    assert DriftAdjusted().forecast(lengthening) == 34.5   # fitted level 34 plus half the trend of 1 day per cycle
    assert DriftAdjusted(model_id='linear', damping=1.0).forecast(lengthening) == 35.0   # the trend continued in full
    noisy = [28, 31, 27, 30, 26, 32, 27, 30]
    level = DriftAdjusted().forecast(noisy)
    assert level == float(__import__("statistics").median(noisy[-4:]))       # equals the recent level


def test_alternating_pattern_predicts_the_same_parity():
    series = [26, 38, 26, 38, 26, 38, 26]
    assert AlternatingPattern().forecast(series) == 38.0
    assert AlternatingPattern().forecast(series + [38]) == 26.0


@pytest.mark.parametrize("forecaster", [MedianRecent(), RecencyWeightedMedian(), DriftAdjusted(), AlternatingPattern()])
def test_forecasts_stay_within_a_sane_range_of_her_history(forecaster):
    history = [24, 31, 28, 35, 27, 29, 33, 26, 30, 28]
    forecast = forecaster.forecast(history)
    assert forecast is not None
    assert min(history) - 8 <= forecast <= max(history) + 8
