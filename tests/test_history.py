"""build_history: agregação semanal/mensal igual à do site e costura com o diário publicado."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'pipeline'))
os.environ.setdefault('QT_DATA_OUT', '/tmp/qt_test_history')
import build_history as bh  # noqa: E402


def bar(d, o, h, l, c, v=100):
    return {'time': d, 'open': o, 'high': h, 'low': l, 'close': c, 'volume': v}


def test_weekly_groups_by_sunday_week():
    rows = [bar('2024-01-04', 1, 3, 0.5, 2), bar('2024-01-05', 2, 4, 1.5, 3),   # qui, sex
            bar('2024-01-07', 3, 3, 3, 3),                                      # domingo: mesma semana
            bar('2024-01-08', 5, 6, 4, 5)]                                      # segunda: semana seguinte
    w = bh.aggregate(rows, 'w')
    assert [r['time'] for r in w] == ['2024-01-07', '2024-01-08']
    assert w[0] == bar('2024-01-07', 1, 4, 0.5, 3, 300)


def test_monthly_ohlc():
    rows = [bar('2024-01-30', 10, 11, 9, 10.5), bar('2024-01-31', 10.5, 12, 10, 11), bar('2024-02-01', 11, 11, 8, 9)]
    m = bh.aggregate(rows, 'm')
    assert m == [bar('2024-01-31', 10, 12, 9, 11, 200), bar('2024-02-01', 11, 11, 8, 9)]


def test_stitch_uses_published_daily_from_its_first_date():
    long_rows = [bar('2010-01-04', 1, 1, 1, 1), bar('2016-12-15', 2, 2, 2, 2), bar('2016-12-16', 9, 9, 9, 9)]
    daily = [bar('2016-12-16', 3, 3, 3, 3), bar('2016-12-19', 4, 4, 4, 4)]
    s = bh.stitch(long_rows, daily)
    assert [r['time'] for r in s] == ['2010-01-04', '2016-12-15', '2016-12-16', '2016-12-19']
    assert s[2]['close'] == 3   # barra do diário publicado, não a do histórico máximo


def test_stitch_without_long_history_is_daily():
    daily = [bar('2021-12-16', 3, 3, 3, 3)]
    assert bh.stitch(None, daily) == daily


def test_stitch_bars_keeps_previous_older_part_without_duplicate_period():
    prev = [bar('2015-01-30', 1, 1, 1, 1), bar('2015-02-27', 2, 2, 2, 2), bar('2015-03-31', 3, 3, 3, 3)]
    new = [bar('2015-03-30', 4, 4, 4, 4), bar('2015-04-30', 5, 5, 5, 5)]
    s = bh.stitch_bars(prev, new, 'm')
    assert [r['time'] for r in s] == ['2015-01-30', '2015-02-27', '2015-03-30', '2015-04-30']
