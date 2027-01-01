"""Testes do pipeline HYPE (Hyperliquid perpétuos + HIP-3)."""
import os
import sys
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'pipeline'))
import build_hype as bh  # noqa: E402
import common  # noqa: E402


def test_classify_coin():
    assert bh.classify_coin('BTC') == 'crypto'
    assert bh.classify_coin('xyz:BRENTOIL', 'xyz') == 'commodities'
    assert bh.classify_coin('xyz:CL', 'xyz') == 'commodities'
    assert bh.classify_coin('xyz:SP500', 'xyz') == 'indices'
    assert bh.classify_coin('xyz:NVDA', 'xyz') == 'equities'
    assert bh.classify_coin('hyna:BTC', 'hyna') == 'crypto'


def test_parse_meta_and_ctxs_skips_delisted_and_computes_metrics():
    meta = {
        'universe': [
            {'name': 'xyz:BRENTOIL', 'szDecimals': 2, 'maxLeverage': 20},
            {'name': 'xyz:WHEAT', 'szDecimals': 2, 'maxLeverage': 5, 'isDelisted': True},
        ]
    }
    ctxs = [
        {'markPx': '95.0', 'prevDayPx': '90.0', 'dayNtlVlm': '100000000', 'openInterest': '1000000', 'funding': '0.0001'},
        {'markPx': '6.0', 'prevDayPx': '6.0', 'dayNtlVlm': '0', 'openInterest': '0', 'funding': '0'},
    ]
    rows = bh.parse_meta_and_ctxs(meta, ctxs, 'xyz', 'XYZ')
    assert len(rows) == 1
    r = rows[0]
    assert r['coin'] == 'xyz:BRENTOIL'
    assert r['isHip3'] is True
    assert r['cat'] == 'commodities'
    assert r['oiUsd'] == 95000000.0
    assert abs(r['ch24'] - 5.556) < 0.01
    assert abs(r['fundingAnn'] - 87.6) < 0.01


def test_merge_daily_history_preserves_past_oi_and_caps_length():
    existing = [
        ['2026-12-30', 89.0, 91.0, 88.5, 90.0, 5000.0, 150000000.0, 42.5],
    ]
    # 2026-12-30T00:00:00Z = 1798588800000, 2026-12-31T00:00:00Z = 1798675200000
    candles = [
        {'t': 1798588800000, 'o': '89.0', 'h': '91.2', 'l': '88.5', 'c': '90.1', 'v': '5100'},
        {'t': 1798675200000, 'o': '90.1', 'h': '94.5', 'l': '89.5', 'c': '94.2', 'v': '9200'},
    ]
    merged = bh.merge_daily_history(
        existing, candles, '2026-12-31', snapshot_oi=175000000.0, snapshot_fund_ann=53.1, max_bars=5
    )
    assert len(merged) == 2
    assert merged[0][0] == '2026-12-30'
    assert merged[0][6] == 150000000.0  # OI anterior preservado
    assert merged[0][7] == 42.5         # funding anterior preservado
    assert merged[1][0] == '2026-12-31'
    assert merged[1][6] == 175000000.0  # OI do dia gravado
    assert merged[1][7] == 53.1


def test_hl_post_retries_on_429_then_succeeds():
    calls = []

    class FakeResp:
        def __init__(self, code, data=None):
            self.status_code = code
            self._data = data

        def json(self):
            return self._data

    class FakeSession:
        def post(self, url, json=None, headers=None, timeout=None):
            calls.append(json)
            if len(calls) < 3:
                return FakeResp(429)
            return FakeResp(200, {'ok': True})

    res = bh.hl_post({'type': 'perpDexs'}, tries=4, session=FakeSession(), sleep_fn=lambda _: None)
    assert res == {'ok': True}
    assert len(calls) == 3


def test_build_falls_back_to_prev_when_api_fails(tmp_path, monkeypatch):
    monkeypatch.setattr(common, 'OUT', str(tmp_path))
    prev = {'generated_at': '2026-12-31T18:00:00-03:00', 'markets': [{'coin': 'BTC'}], 'daily': {}}
    common.save('hype.json', prev)

    def broken(_payload):
        raise RuntimeError('API down')

    res = bh.build(post_fn=broken)
    assert res['markets'] == [{'coin': 'BTC'}]
