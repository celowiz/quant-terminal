"""Monitor ao vivo: divulgações oficiais do Brasil (br.json). Sem rede."""
import datetime as dt
import live_watch as L

BRT = L.BRT

def test_parse_sgs_rows():
    rows = [{'data': '01/11/2026', 'valor': '0.22'}, {'data': '01/12/2026', 'valor': '0.67'}, {'data': '28/01/2027', 'valor': '13.75'}, {'data': 'x', 'valor': '1'}]
    assert L.parse_sgs_rows(rows, False, dt.date(2026, 12, 23)) == [['2026-11-01', 0.22], ['2026-12-01', 0.67]]

def test_parse_sidra_rows():
    rows = [{'D3C': 'Mês (Código)'}, {'D3C': '202611', 'D3N': 'novembro 2026', 'V': '4.64'}, {'D3C': '202612', 'D3N': 'dezembro 2026', 'V': '5.08'},
            {'D3C': '202610', 'D3N': 'outubro 2026', 'V': '...'}]
    assert L.parse_sidra_rows(rows) == [['202611', 'novembro 2026', 4.64], ['202612', 'dezembro 2026', 5.08]]

def test_br_pending_ate_valor_novo():
    ev = [{'country': 'BR', 'time': '2026-12-23T09:00-03:00', 'series': 'ipca15', 'period': '12/2026'}]
    t = dt.datetime(2026, 12, 23, 9, 30, tzinfo=BRT)
    assert len(L.br_pending(ev, t, {'sidra': {'ipca15': [['202611', 'novembro 2026', 0.22]]}})) == 1
    assert L.br_pending(ev, t, {'sidra': {'ipca15': [['202612', 'dezembro 2026', 0.67]]}}) == []
    assert len(L.br_pending(ev, dt.datetime(2026, 12, 23, 8, 59, tzinfo=BRT), None)) == 1
    assert L.br_pending(ev, dt.datetime(2026, 12, 23, 8, 58, tzinfo=BRT), None) == []
    assert L.br_pending(ev, dt.datetime(2026, 12, 23, 9, 41, tzinfo=BRT), None) == []
    ibc = [{'country': 'BR', 'time': '2026-12-11T09:00-03:00', 'series': 'sgs:24364', 'period': '10/2026'}]
    assert L.br_event_series(ibc[0]) == ('sgs', '24364', '202610')
    assert L.br_event_series({'series': 'ipca', 'period': '11/2026'}) == ('sgs', '433', '202611')
    assert L.br_event_series({'series': 'pib_qq', 'period': 'Q3/2026'}) == ('sidra', 'pib_qq', '202603')
