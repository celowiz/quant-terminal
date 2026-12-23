import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'pipeline'))
import fut_roll as F

def _series():
    # contínuo: contrato G27 até 22/12, H27 em 23/12
    return [('2026-12-18', 90.02), ('2026-12-21', 90.61), ('2026-12-22', 93.90), ('2026-12-23', 88.18)]

CONTRACTS = {
    'G27': {'2026-12-18': 90.02, '2026-12-21': 90.61, '2026-12-22': 93.90, '2026-12-23': 90.38},
    'H27': {'2026-12-18': 87.80, '2026-12-21': 88.59, '2026-12-22': 91.34, '2026-12-23': 88.18},
}

def test_identifica_contrato_e_rolagem():
    s = _series()
    cur = F.identify(s, CONTRACTS)
    assert cur == 'H27'
    rolls = F.detect_rolls(s, CONTRACTS, cur)
    assert len(rolls) == 1 and rolls[0]['date'] == '2026-12-23' and rolls[0]['from'] == 'G27'
    assert abs(rolls[0]['ratio'] - 91.34 / 93.90) < 1e-9

def test_ajuste_proporcional_mantem_ultima_barra_e_retorno_do_mesmo_contrato():
    s = _series()
    rolls = F.detect_rolls(s, CONTRACTS, F.identify(s, CONTRACTS))
    rows = [{'time': d, 'open': c, 'high': c, 'low': c, 'close': c, 'volume': 1} for d, c in s]
    adj = F.adjust_rows(rows, rolls)
    assert adj[-1]['close'] == 88.18
    assert abs(adj[-2]['close'] - 91.34) < 1e-3
    assert abs(adj[-1]['close'] / adj[-2]['close'] - 88.18 / 91.34) < 1e-4

def test_sem_contrato_anterior_nao_inventa_rolagem():
    s = _series()
    only_new = {'H27': CONTRACTS['H27']}
    assert F.detect_rolls(s, only_new, 'H27') == []
    assert F.identify(s, {}) is None

def test_rolagens_guardadas_sao_reaplicadas():
    prev = [{'date': '2026-11-23', 'from': 'Z26', 'to': 'F27', 'ratio': 0.99}]
    merged = F.merge_rolls(prev, [])
    assert merged == prev

def test_meta_velha_ignorada():
    j = {'chart': {'result': [{'meta': {'regularMarketPrice': 161.91, 'chartPreviousClose': 133.82, 'regularMarketTime': 1628647552, 'gmtoffset': 0}}]}}
    assert F.day_ref(j, '2026-12-22') is None
    ok = {'chart': {'result': [{'meta': {'regularMarketPrice': 88.18, 'chartPreviousClose': 91.34, 'regularMarketTime': 1798053490, 'gmtoffset': -18000}}]}}
    assert F.day_ref(ok, '2026-12-23')['prev'] == 91.34

def test_rotulo_vencimento():
    assert F.expiry_label('H27') == '2027-03'
    assert F.expiry_label('G27') == '2027-02'

def test_abertura_do_contrato_anterior_no_dia_da_rolagem():
    # NG=F 23/12/2026: abertura do contrato de janeiro, resto da barra do de fevereiro
    bar = {'time': '2026-12-23', 'open': 3.537, 'high': 3.215, 'low': 3.135, 'close': 3.193}
    fixed, ok = F.fix_roll_bar(bar, {'open': 3.165, 'high': 3.215, 'low': 3.135, 'close': 3.179})
    assert ok and fixed['open'] == 3.165 and fixed['close'] == 3.193
    # barra consistente não muda
    ok_bar = {'time': '2026-12-23', 'open': 91.45, 'high': 91.48, 'low': 87.91, 'close': 88.44}
    assert F.fix_roll_bar(ok_bar, {'open': 90.0}) == (ok_bar, False)
    # sem dado do contrato novo, não inventa
    assert F.fix_roll_bar(bar, None) == (bar, False)
    # abertura do contrato novo fora da faixa também não entra
    assert F.fix_roll_bar(bar, {'open': 3.9}) == (bar, False)
