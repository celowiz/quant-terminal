"""Testes das funções puras de build_macro.py (WB, FOMC, WIRP, ECO, FXFC, FXC, GMM) com fixtures reais."""
import datetime as dt, json, math, pathlib
import pandas as pd
import pytest
import build_macro as bm

FX = pathlib.Path(__file__).parent / 'fixtures'


def test_parse_td():
    h = bm.parse_td((FX / 'td_sample.csv').read_text(encoding='utf-8'))
    assert list(h) == ['2026-10-22', '2026-10-23']
    rows = h['2026-10-23']
    assert {r['bond'] for r in rows} == {'LTN', 'NTN-F', 'NTN-B', 'NTN-B P', 'LFT'}   # Educa+ e Renda+ fora
    f = next(r for r in rows if r['bond'] == 'NTN-F')
    assert f == {'bond': 'NTN-F', 'ref': '2026-10-23', 'maturity': '2035-01-01', 'rate': 13.42, 'bid': 13.42, 'ask': 13.3, 'pu': 862.4}
    assert bm.parse_td((FX / 'td_sample.csv').read_text(encoding='utf-8'), dt.date(2026, 10, 23)).keys() == {'2026-10-23'}


def test_interp_e_br_pre_tenor():
    assert bm.interp([1, 2], [10, 20], 1.5) == 15
    assert bm.interp([1, 2], [10, 20], 0.5) == 10      # trava na ponta
    assert bm.interp([1, 2], [10, 20], 3.5) is None    # não extrapola além de 1 ano
    rows = [{'bond': 'LTN', 'ref': '2026-01-01', 'maturity': '2027-01-01', 'rate': 12.0},
            {'bond': 'NTN-F', 'ref': '2026-01-01', 'maturity': '2031-01-01', 'rate': 13.0},
            {'bond': 'NTN-B', 'ref': '2026-01-01', 'maturity': '2029-01-01', 'rate': 6.0}]
    assert bm.br_pre_tenor(rows, 3.0) == pytest.approx(12.5, abs=0.01)


def test_series_stats_bp():
    idx = pd.bdate_range('2025-01-01', '2026-10-23')
    s = pd.Series([4.0 + i * 0.001 for i in range(len(idx))], index=idx)
    st = bm.series_stats(s, 'D')
    assert st['date'] == '2026-10-23' and st['d1'] == pytest.approx(0.1, abs=1e-6)
    assert st['yld'] == pytest.approx(s.iloc[-1], abs=1e-3) and len(st['spark']) == 66


FOMC_HTML = '''<h4><a id="1">2026 FOMC Meetings</a></h4>
<div class="fomc-meeting__month"><strong>January</strong></div><div class="fomc-meeting__date">27-28</div>
<div class="fomc-meeting__month"><strong>March</strong></div><div class="fomc-meeting__date">17-18*</div>
<div class="fomc-meeting__month"><strong>Apr/May</strong></div><div class="fomc-meeting__date">28-29</div>
<div class="fomc-meeting__month"><strong>Jul/Aug</strong></div><div class="fomc-meeting__date">31-1</div>
<div class="fomc-meeting__month"><strong>October</strong></div><div class="fomc-meeting__date">27-28 (notation vote)</div>
'''


def test_parse_fomc_calendar():
    m = bm.parse_fomc_calendar(FOMC_HTML)
    assert [x['decision'] for x in m] == ['2026-01-28', '2026-03-18', '2026-04-29', '2026-08-01', '2026-10-28']
    assert m[1]['sep'] and not m[0]['sep'] and m[4]['note'] == 'notation vote' and m[3]['start'] == '2026-07-31'


def test_fomc_decisions_e_unscheduled():
    idx = pd.date_range('2026-01-01', '2026-03-31')
    up = pd.Series([4.5] * len(idx), index=idx); up[up.index >= '2026-01-29'] = 4.25; up[up.index >= '2026-03-05'] = 4.0
    lo = up - 0.25
    meets = [{'start': '2026-01-27', 'decision': '2026-01-28', 'sep': False, 'note': ''}]
    out = bm.fomc_decisions(meets, up, lo)
    assert out[0]['decided'] and out[0]['change_bp'] == -25 and out[0]['upper'] == 4.25
    assert out[1]['note'].startswith('unscheduled') and out[1]['change_bp'] == -25


def test_move_probs():
    p = bm.move_probs(-37.0)
    assert p == [{'move_bp': -50, 'prob': 48.0}, {'move_bp': -25, 'prob': 52.0}]
    assert bm.move_probs(0.0) == [{'move_bp': 0, 'prob': 100.0}]
    assert bm.move_probs(None) == []


def test_fed_implied():
    # reunião em 28/out: 28 dias à taxa anterior, 3 dias à nova; novembro sem reunião → usa a média de novembro
    avg = {(2026, 10): 3.90, (2026, 11): 3.875, (2026, 12): 3.80}
    out = bm.fed_implied(['2026-10-28', '2026-12-09'], avg, 3.875)
    assert out[0]['contract'] == 'ZQX26.CBT' and out[0]['move_bp'] == pytest.approx(0.0)
    # dezembro: (3.80·31 − 3.875·9)/22
    assert out[1]['implied'] == pytest.approx((3.80 * 31 - 3.875 * 9) / 22, abs=1e-4)
    assert bm.zq_ticker(2027, 1) == 'ZQF27.CBT' and bm.days_in_month(2028, 2) == 29


def test_ibge_rows_fixture_real():
    items = json.loads((FX / 'ibge_calendar.json').read_text(encoding='utf-8'))['items']
    sidra = {'desemprego': {'202608': 5.3}, 'pim': {'202608': -0.6}, 'pib_qq': {'202602': 0.5}}
    sgs433 = {'202608': -0.32, '202609': 0.82}
    focus = {'09/2026': [('2026-10-01', 0.6)], '10/2026': [('2026-10-20', 0.32), ('2026-11-20', 0.4)]}
    rows = bm.ibge_rows(items, sidra, sgs433, focus)
    by = {(r['event'], r['period']): r for r in rows}
    ipca = by[('IPCA MoM', '09/2026')]
    assert ipca['time'] == '2026-10-09T09:00-03:00' and ipca['actual'] == 0.82 and ipca['prior'] == -0.32 and ipca['survey'] == 0.6
    assert by[('IPCA MoM', '10/2026')]['survey'] == 0.32       # só expectativas até a data de divulgação
    assert by[('IPCA MoM', '10/2026')]['actual'] is None
    assert by[('GDP QoQ (sa)', 'Q3/2026')]['prior'] == 0.5      # trimestral: chave YYYYQQ
    assert by[('Industrial production MoM (sa)', '09/2026')]['prior'] == -0.6
    assert ('Industrial production MoM (sa)', '08/2026') not in by   # Regional não é a PIM Brasil
    assert by[('Unemployment rate (PNAD, 3-mo)', '10/2026')]['prior'] is None   # set/26 ainda não divulgado
    assert any(r['event'] == 'INPC consumer prices' for r in rows)
    assert all(r['country'] == 'BR' for r in rows)


def test_prev_key():
    assert bm.prev_key('202601') == '202512' and bm.prev_key('202610') == '202609'
    assert bm.prev_key('202601', True) == '202504' and bm.prev_key('202603', True) == '202602'


def test_parse_ics_e_census_e_period_key():
    ics = ('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;TZID=America/New_York:20261029T083000\r\nSUMMARY:GDP (Advance Estimate)\\, 3rd Q\r\n uarter 2026\r\nEND:VEVENT\r\n'
           'BEGIN:VEVENT\r\nDTSTART:20261126T133000Z\r\nSUMMARY:Personal Income and Outlays\\, October 2026\r\nEND:VEVENT\r\nEND:VCALENDAR')
    ev = bm.parse_ics(ics)
    assert ev[0]['summary'] == 'GDP (Advance Estimate), 3rd Quarter 2026' and ev[0]['time'].hour == 8
    assert ev[1]['time'].utcoffset() == dt.timedelta(0)
    h = ('<table id="calendar"><tr><td><a href="#">Advance Monthly Sales for Retail and Food Services</a></td>'
         '<td>November 17, 2026</td><td>8:30 AM</td><td>October 2026</td></tr></table>')
    c = bm.parse_census(h)
    assert c[0]['period'] == 'October 2026' and c[0]['time'].month == 11 and c[0]['time'].hour == 8
    assert bm.period_key('October 2026') == 202610 and bm.period_key('3rd Quarter 2026') == 202607
    assert re_gdp('GDP (Advance Estimate), 3rd Quarter 2026') and not re_gdp('GDP by State, 2nd Quarter 2026')


def re_gdp(s):
    import re
    return bool(re.search(bm.US_MAP[0][0], s))


def test_us_rows_actual_e_prior():
    fr = {'RSAFS': pd.Series([100.0, 101.0, 102.01], index=pd.to_datetime(['2026-07-01', '2026-08-01', '2026-09-01']))}
    ev = [{'summary': 'Advance Monthly Sales for Retail and Food Services', 'time': dt.datetime(2026, 10, 15, 8, 30, tzinfo=bm.NY), 'period': 'September 2026'}]
    r = bm.us_rows(ev, fr)[0]
    assert r['event'] == 'Retail sales MoM' and r['actual'] == pytest.approx(1.0) and r['prior'] == pytest.approx(1.0)
    assert r['time'] == '2026-10-15T09:30-03:00'


def test_cip_forward_e_cross():
    f = bm.cip_forward(5.0, 13.0, 252, 4.0, 1.0)
    assert f == pytest.approx(5.0 * 1.13 / 1.04)
    assert bm.cip_forward(None, 13, 1, 4, 1) is None
    up = {'BRL': 5.0, 'EUR': 0.9}
    assert bm.cross(up, 'EUR', 'BRL') == pytest.approx(5.0 / 0.9)
    assert bm.cross(up, 'USD', 'BRL') == 5.0 and bm.cross(up, 'BRL', 'USD') == pytest.approx(0.2)
    assert bm.cross(up, 'XXX', 'BRL') is None


def test_chg_block():
    d = pd.bdate_range('2025-12-01', '2026-10-23')
    v = [100.0] * (len(d) - 1) + [110.0]
    b = bm.chg_block(d, v, 'pct')
    assert b['d1'] == pytest.approx(10.0) and b['ytd'] == pytest.approx(10.0) and b['mtd'] == pytest.approx(10.0)
    r = bm.chg_block(d, [4.0] * (len(d) - 1) + [4.1], 'bp')
    assert r['d1'] == pytest.approx(10.0) and r['kind'] == 'bp'
    assert bm.chg_block(d[:2], [1, 2], 'pct') is None


# ---- FRED fora do ar no CI: disjuntor e fontes alternativas -------------------------------------------------------
def test_parse_treasury_csv():
    txt = ('Date,"1 Mo","1.5 Month","2 Mo","3 Mo","4 Mo","6 Mo","1 Yr","2 Yr","3 Yr","5 Yr","7 Yr","10 Yr","20 Yr","30 Yr"\n'
           '10/23/2026,4.11,4.11,4.16,4.22,4.30,4.30,4.44,4.69,4.75,4.82,4.89,5.00,5.37,5.33\n'
           '10/22/2026,4.11,4.10,4.16,4.22,4.29,4.29,4.41,4.65,4.72,4.78,4.86,4.96,5.32,5.29\n')
    f = bm.parse_treasury_csv(txt)
    assert set(f) == {'DGS2', 'DGS5', 'DGS10', 'DGS30'}
    assert list(f['DGS10'].index.strftime('%Y-%m-%d')) == ['2026-10-22', '2026-10-23']   # ordenado
    assert f['DGS10'].iloc[-1] == 5.00 and f['DGS2'].iloc[0] == 4.65


def test_parse_nyfed_effr():
    d = {'refRates': [
        {'effectiveDate': '2026-10-22', 'type': 'EFFR', 'percentRate': 3.88, 'targetRateFrom': 3.75, 'targetRateTo': 4.00},
        {'effectiveDate': '2026-09-16', 'type': 'EFFR', 'percentRate': 4.08, 'targetRateFrom': 4.00, 'targetRateTo': 4.25}]}
    f = bm.parse_nyfed_effr(d)
    assert f['DFF'].iloc[-1] == 3.88 and f['DFEDTARU'].iloc[0] == 4.25 and f['DFEDTARL'].iloc[-1] == 3.75
    assert f['DFF'].index[0] < f['DFF'].index[-1]


def test_fred_breaker(monkeypatch):
    import common
    calls = []
    def boom(url, **kw): calls.append(url); raise RuntimeError('ReadTimeout')
    monkeypatch.setattr(common, 'get', boom)
    monkeypatch.setitem(common._FRED, 'fails', 0)
    monkeypatch.delenv('QT_NO_FRED', raising=False)
    out = bm.fred(['A', 'B', 'C', 'D'], '2026-01-01')
    assert out == {} and len(calls) == common.FRED_MAX_FAILS   # depois de 2 falhas, as demais séries nem tentam
    monkeypatch.setenv('QT_NO_FRED', '1'); monkeypatch.setitem(common._FRED, 'fails', 0)
    assert bm.fred(['A'], '2026-01-01') == {} and len(calls) == common.FRED_MAX_FAILS


def test_fred_api_key_path(monkeypatch, capsys):
    """Com FRED_API_KEY usa a API oficial, devolve o mesmo CSV do fredgraph e nunca expõe a chave em erros/log."""
    import common
    seen = []
    class R:
        def __init__(self, code, js=None): self.status_code, self._js = code, js
        def json(self): return self._js
    def fake(url, params=None, **kw):
        seen.append((url, dict(params)))
        if params['series_id'] == 'BAD': return R(400)
        return R(200, {'observations': [{'date': '2026-10-01', 'value': '4.1'}, {'date': '2026-10-02', 'value': '.'}]})
    monkeypatch.setattr(common.requests, 'get', fake)
    monkeypatch.setattr(common.time, 'sleep', lambda s: None)
    monkeypatch.setitem(common._FRED, 'fails', 0)
    monkeypatch.delenv('QT_NO_FRED', raising=False)
    monkeypatch.setenv('FRED_API_KEY', 'sekret123')
    out = bm.fred(['DGS10'], '2026-10-01')
    assert seen[0][0] == common.FRED_API and seen[0][1]['api_key'] == 'sekret123' and seen[0][1]['series_id'] == 'DGS10'
    assert list(out['DGS10'].values) == [4.1]          # '.' vira NaN e sai
    with pytest.raises(RuntimeError) as e: common.fred_csv('BAD', '2026-10-01')
    assert 'sekret123' not in str(e.value) and 'HTTP 400' in str(e.value)
    assert len([s for s in seen if s[1]['series_id'] == 'BAD']) == 1   # 400 não repete
    bm.fred(['BAD'], '2026-10-01')
    assert 'sekret123' not in capsys.readouterr().out


def test_ibge_events_cache_e_semente(tmp_path, monkeypatch):
    """API do IBGE fora (como nos runners do Actions): usa o cache que cubra a janela; senão a semente versionada;
    o calendário usado é regravado em data/ para o próximo build; sem nada, falha."""
    monkeypatch.setattr(bm, 'CACHE', str(tmp_path / 'cache')); monkeypatch.setattr(bm, 'OUT', str(tmp_path / 'out'))
    monkeypatch.setattr(bm, 'IBGE_SEED', str(tmp_path / 'seed.json'))
    a, b = dt.date(2026, 10, 9), dt.date(2026, 12, 14)
    item = {'tipo_id': 1, 'titulo': 'Índice Nacional de Preços ao Consumidor Amplo', 'data_divulgacao': '10/11/2026 12:00:00'}
    def down(u): raise RuntimeError('ConnectTimeout')
    with pytest.raises(RuntimeError):   # nada guardado
        bm.ibge_events(a, b, fetch=down)
    items, cached_at = bm.ibge_events(a, b, fetch=lambda u: {'items': [item]})
    assert items == [item] and cached_at is None
    assert (tmp_path / 'cache' / bm.IBGE_CAL).exists() and (tmp_path / 'out' / bm.IBGE_CAL).exists()
    items, cached_at = bm.ibge_events(a + dt.timedelta(days=3), b + dt.timedelta(days=3), fetch=down)
    assert items == [item] and cached_at
    seed_item = dict(item, data_divulgacao='10/02/2027 12:00:00')
    (tmp_path / 'seed.json').write_text(json.dumps({'fetched_at': '2026-11-01T10:00:00-03:00', 'from': '2026-10-01', 'to': '2027-06-30', 'seed': True, 'items': [seed_item]}))
    items, cached_at = bm.ibge_events(a + dt.timedelta(days=60), b + dt.timedelta(days=60), fetch=down)
    assert items == [seed_item] and cached_at == '2026-11-01T10:00:00-03:00'   # cache não cobre: semente
    for f in ('cache', 'out'): (tmp_path / f / bm.IBGE_CAL).unlink()
    items, _ = bm.ibge_events(a, b, fetch=down)
    assert items == [seed_item] and json.loads((tmp_path / 'out' / bm.IBGE_CAL).read_text())['items'] == [seed_item]


def test_ibge_seed_versionada_cobre_janela():
    c = json.loads(open(bm.IBGE_SEED, encoding='utf-8').read())
    assert c['items'] and c.get('seed') and c['from'] <= '2026-11-01' and c['to'] >= '2027-03-31'
    rows = bm.ibge_rows(c['items'], {}, {}, {})
    assert any(r['event'] == 'IPCA MoM' and r['time'].startswith('2026-11-12T09:00') for r in rows)


def test_parse_oecd_sdmx_csv_colombia():
    txt = ('STRUCTURE,STRUCTURE_ID,ACTION,REF_AREA,FREQ,MEASURE,UNIT_MEASURE,ACTIVITY,ADJUSTMENT,TRANSFORMATION,TIME_HORIZ,METHODOLOGY,TIME_PERIOD,OBS_VALUE,OBS_STATUS,UNIT_MULT,DECIMALS,BASE_PER\n'
           'DATAFLOW,OECD.SDD.STES:DSD_STES@DF_FINMARK(4.0),I,COL,M,IRLT,PA,_Z,_Z,_Z,_Z,N,2026-09,12.73,A,0,2,\n'
           'DATAFLOW,OECD.SDD.STES:DSD_STES@DF_FINMARK(4.0),I,COL,M,IRLT,PA,_Z,_Z,_Z,_Z,N,2026-08,12.9,A,0,2,\n'
           'DATAFLOW,OECD.SDD.STES:DSD_STES@DF_FINMARK(4.0),I,MEX,M,IRLT,PA,_Z,_Z,_Z,_Z,N,2026-09,,M,0,2,\n'
           'DATAFLOW,OECD.SDD.STES:DSD_STES@DF_FINMARK(4.0),I,XXX,M,IRLT,PA,_Z,_Z,_Z,_Z,N,2026-09,1.0,A,0,2,\n')
    o = bm.parse_oecd_csv(txt)
    assert set(o) == {'CO'}                     # vazio (MEX) e país desconhecido ficam de fora
    assert o['CO'].index[-1].strftime('%Y-%m-%d') == '2026-09-01' and o['CO'].iloc[-1] == 12.73 and len(o['CO']) == 2


def test_parse_treasury_full_curve():
    txt = ('Date,"1 Mo","1.5 Month","2 Mo","3 Mo","4 Mo","6 Mo","1 Yr","2 Yr","3 Yr","5 Yr","7 Yr","10 Yr","20 Yr","30 Yr"\n'
           '10/29/2026,4.06,4.08,4.17,4.18,4.21,4.28,4.42,4.61,4.73,4.78,4.87,4.98,5.35,5.32\n'
           '10/28/2026,4.07,4.10,4.16,4.18,4.22,4.32,4.47,4.67,4.80,4.85,4.95,5.05,5.41,5.37\n')
    c = bm.parse_treasury_csv(txt, bm.UST_CURVE)
    assert list(c) == list(bm.UST_CURVE) and c['DGS10'].iloc[-1] == 4.98 and c['DGS1MO'].index[-1].day == 29
    assert set(bm.parse_treasury_csv(txt)) == {'DGS2', 'DGS5', 'DGS10', 'DGS30'}

def test_eco_bls_actuals_e_dedupe():
    import pandas as pd, eco_sources as es
    idx = pd.date_range('2025-01-01', '2026-10-01', freq='MS')
    fr = {'CPIAUCSL': pd.Series([100 + i for i in range(len(idx))], index=idx, dtype=float),
          'PAYEMS': pd.Series([1000 + 10 * i for i in range(len(idx))], index=idx, dtype=float),
          'UNRATE': pd.Series([4.0 + i / 100 for i in range(len(idx))], index=idx, dtype=float)}
    rows = [es.row('US', dt.datetime(2026, 11, 6, 8, 30, tzinfo=es.NY), 'Nonfarm payrolls & unemployment rate', 'x', 'BLS', tier=3, src='bls'),
            es.row('US', dt.datetime(2026, 11, 10, 8, 30, tzinfo=es.NY), 'CPI inflation', 'x', 'BLS', tier=3, src='bls')]
    out = bm.bls_actuals(rows, lambda ids, start: {i: fr[i] for i in ids})
    pay = next(r for r in out if r['series'] == 'PAYEMS')
    assert pay['period'] == '10/2026' and pay['prior'] == 10.0 and pay['unit'] == 'k'
    assert next(r for r in out if r['series'] == 'UNRATE')['prior'] == 4.2
    assert next(r for r in out if r['series'] == 'CPIAUCSL')['period'] == '10/2026'
    a = es.row('US', dt.date(2026, 11, 10), 'CPI YoY', 'x', 'BLS', approx=True, src='fred_bls')
    b = dict(out[-1])
    assert bm.dedupe([a, b]) == [b] and len(bm.dedupe([b, b])) == 1


BCRP_SAMPLE = {'config': {'title': 'Tasas de interés'}, 'periods': [
    {'name': '29.Set.26', 'values': ['6.81']}, {'name': '30.Oct.26', 'values': ['6.73']},
    {'name': '02.Nov.26', 'values': ['n.d.']}, {'name': 'lixo', 'values': ['1']}, {'name': '29.Oct.26', 'values': ['6.74']}]}


def test_parse_bcrp_peru_10y():
    s = bm.parse_bcrp(BCRP_SAMPLE)
    assert [d.strftime('%Y-%m-%d') for d in s.index] == ['2026-09-29', '2026-10-29', '2026-10-30']   # 'Set' = setembro; n.d. fora; ordenada
    assert s.iloc[-1] == 6.73
    assert bm.parse_bcrp({}).empty and bm.parse_bcrp(None).empty
    st = bm.series_stats(s, 'D')
    assert st['freq'] == 'D' and st['yld'] == 6.73 and st['d1'] == -1.0 and st['date'] == '2026-10-30'


def test_bcrp_daily_url_e_vazio(monkeypatch):
    seen = []
    monkeypatch.setattr(bm, 'get_json', lambda url, **kw: seen.append(url) or BCRP_SAMPLE)
    s = bm.bcrp_daily(bm.BCRP_PE10, '2026-09-01', '2026-11-03')
    assert seen == ['https://estadisticas.bcrp.gob.pe/estadisticas/series/api/PD31893DD/json/2026-09-01/2026-11-03/ing'] and len(s) == 3
    monkeypatch.setattr(bm, 'get_json', lambda url, **kw: {'periods': [{'name': '02.Nov.26', 'values': ['n.d.']}]})
    with pytest.raises(RuntimeError): bm.bcrp_daily(bm.BCRP_PE10, '2026-11-01')


def test_prev_country_last_good(monkeypatch):
    pub = {'wb.json': {'countries': [{'cc': 'US'}, {'cc': 'PE', 'tenors': {'10Y': {'yld': 6.7}}}]},
           'wfi.json': {'sovereign10y': [{'country': 'PE', 'points': [['2026-09-01', 6.8]]}]}}
    monkeypatch.setattr(bm, 'load_prev', lambda rel: pub.get(rel))
    assert bm.prev_country('wb.json', 'PE')['tenors']['10Y']['yld'] == 6.7
    assert bm.prev_country('wfi.json', 'PE', key='sovereign10y', field='country')['points'][0][1] == 6.8
    assert bm.prev_country('wb.json', 'AR') is None and bm.prev_country('nada.json', 'PE') is None
    assert bm.REGION['PE'] == 'Americas'


def test_parse_fed_statement():
    h = (FX / 'fomc_statement_20261209.htm').read_text(encoding='utf-8')
    assert bm.parse_fed_statement(h) == (4.0, 4.25)
    hold = '<p>The Committee decided to maintain the target range for the federal funds rate at 3-3/4 to 4 percent.</p>'
    assert bm.parse_fed_statement(hold) == (3.75, 4.0)
    assert bm.parse_fed_statement('<p>nothing here</p>') is None
    assert bm._fed_num('4-1/4') == 4.25 and bm._fed_num('1/4') == 0.25 and bm._fed_num('x') is None


def test_fomc_decisions_serie_sem_dia_seguinte_usa_comunicado(monkeypatch):
    # série diária ainda no dia da decisão (faixa antiga): a faixa decidida vem do comunicado, não da série
    monkeypatch.setattr(bm, 'TODAY', dt.date(2026, 12, 10))
    idx = pd.date_range('2026-11-01', '2026-12-09')
    up = pd.Series([4.0] * len(idx), index=idx); lo = up - 0.25
    meets = [{'start': '2026-12-08', 'decision': '2026-12-09', 'sep': True, 'note': ''}]
    out = bm.fomc_decisions(meets, up, lo, statement=lambda d: (4.0, 4.25))
    assert out[0]['decided'] and out[0]['upper'] == 4.25 and out[0]['lower'] == 4.0 and out[0]['change_bp'] == 25 and out[0]['from_statement']
    # comunicado indisponível: decidida, mas sem faixa (nunca a faixa antiga)
    out = bm.fomc_decisions(meets, up, lo, statement=lambda d: None)
    assert out[0]['decided'] and out[0].get('upper') is None
    # série já com o dia seguinte: usa a série
    idx2 = pd.date_range('2026-11-01', '2026-12-10')
    up2 = pd.Series([4.0] * len(idx2), index=idx2); up2[up2.index >= '2026-12-10'] = 4.25
    out = bm.fomc_decisions(meets, up2, up2 - 0.25, statement=lambda d: pytest.fail('não deveria buscar o comunicado'))
    assert out[0]['upper'] == 4.25 and out[0]['change_bp'] == 25 and not out[0].get('from_statement')


def test_wirp_start_rate():
    done = {'decision': '2026-12-09', 'change_bp': 25}
    # EFFR publicada ainda de antes da decisão: taxa implícita do resto de dezembro
    assert bm.wirp_start_rate(3.89, '2026-12-09', 4.065, False, done) == pytest.approx((4.065 * 31 - 3.89 * 9) / 22, abs=1e-6)
    assert bm.wirp_start_rate(3.89, '2026-12-09', None, False, done) == pytest.approx(4.14)
    assert bm.wirp_start_rate(4.14, '2026-12-10', 4.065, False, done) == 4.14
    assert bm.wirp_start_rate(3.89, '2026-12-01', 3.9, True, None) == 3.89
    assert bm.wirp_start_rate(3.89, '2026-11-20', 3.88, False, None) == 3.88


def test_usmm_band(monkeypatch):
    monkeypatch.setattr(bm, 'TODAY', dt.date(2026, 12, 10))
    fed = {'meetings': [{'decision': '2026-12-09', 'upper': 4.25, 'lower': 4.0, 'from_statement': True}]}
    u = bm.usmm_band({'band': [['2026-12-09', 3.75, 4.0]]}, fed)
    assert u['band'][-1] == ['2026-12-10', 4.0, 4.25]
    u = bm.usmm_band({'band': [['2026-12-10', 4.0, 4.25]]}, fed)
    assert len(u['band']) == 1
