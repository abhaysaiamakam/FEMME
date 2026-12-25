from datetime import date, timedelta

import pytest

from app.reproductive.evidence.assessment import assess_reproductive_evidence
from app.reproductive.prediction.features import (
    IntervalPoint,
    detect_set_aside,
    extract_features,
    mad,
    theil_sen_slope,
)
from tests.reproductive.builders import payload


def features_for(intervals, **kwargs):
    body = payload(intervals, **kwargs)
    return extract_features(body, assess_reproductive_evidence(body))


def test_intervals_and_evidence_follow_the_accepted_records():
    features = features_for([28, 30, 27, 29])

    assert features.used_days == [28, 30, 27, 29]
    assert features.latest_start == date(2026, 1, 1) + timedelta(days=28 + 30 + 27 + 29)
    assert features.median_days == 28.5
    assert features.range_days == 3
    assert set(features.evidence_record_ids) == {"c000", "c001", "c002", "c003", "c004"}


def test_days_since_latest_start_uses_the_analysis_date():
    assert features_for([28, 28, 28], elapsed=9).days_since_latest_start == 9


def test_robust_statistics_match_hand_computation():
    assert mad([1, 2, 3, 4, 100]) == 1.0
    assert theil_sen_slope([10, 12, 14, 16]) == 2.0
    assert theil_sen_slope([10, 10, 10, 10, 10, 90]) == 0.0   # one outlier cannot move the trend
    assert theil_sen_slope([5]) == 0.0


@pytest.mark.parametrize(
    ("intervals", "expected_set_aside"),
    [
        ([28, 28, 56, 28, 29], [56]),            # almost exactly double her usual length, tight otherwise
        ([28, 28, 56], []),                      # too few intervals to be sure
        ([28, 40, 56, 22, 33], []),              # she varies a lot: an interval near double is not a missed log
        ([28, 29, 27, 28, 45], []),              # long, but not close to double
        ([28, 28, 70, 28, 29], []),              # more than 2.35 times: treated as real
    ],
)
def test_missed_log_detection_is_conservative(intervals, expected_set_aside):
    points = [IntervalPoint(days=value, from_record_id=f"a{i}", to_record_id=f"b{i}") for i, value in enumerate(intervals)]
    assert [point.days for point in detect_set_aside(points)] == expected_set_aside


def test_set_aside_intervals_leave_the_series_but_are_reported():
    features = features_for([28, 29, 27, 56, 28, 29])
    assert [p.days for p in features.set_aside_intervals] == [56]
    assert 56 not in features.used_days
    assert len(features.all_intervals) == 6


def test_drift_is_detected_only_when_it_exceeds_her_noise():
    assert features_for([27, 28, 29, 30, 31, 32, 33, 34]).drift_detected
    assert not features_for([28, 29, 28, 29, 28, 29, 28, 29]).drift_detected
    assert not features_for([28, 40, 22, 35, 25, 38, 26, 37]).drift_detected   # noisy, no direction
    assert not features_for([28, 29, 30]).drift_detected                       # too few intervals


def test_unverified_share_and_old_history_window():
    assert features_for([28, 28, 28], verification="UNVERIFIED").unverified_share == 1.0
    assert features_for([28, 28, 28]).unverified_share == 0.0
    long_history = features_for([28] * 40)
    assert len(long_history.all_intervals) == 24   # only the most recent are considered
