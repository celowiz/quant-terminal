"""Calendário do Copom: a API do BCB pode devolver 504; CDIE/FOMC usam o último calendário bom ou a semente versionada."""
import json, os
import pytest
import build_rates as br


def test_copom_meetings_pares():
    import datetime as dt
    ds = [dt.date(2026, 12, 8), dt.date(2026, 12, 9), dt.date(2027, 1, 26), dt.date(2027, 1, 27)]
    m = br.copom_meetings(ds)
    assert [x['decision'] for x in m] == ['2026-12-09', '2027-01-27'] and m[1]['label'] == 'R1/2027' and m[0]['effective'] == '2026-12-10'


def test_semente_versionada_valida():
    s = json.load(open(br.COPOM_SEED, encoding='utf-8'))['meetings']
    assert len(s) >= 16 and all({'start', 'decision', 'effective', 'label'} <= set(x) for x in s)
    assert any(x['decision'] == '2027-01-27' for x in s)


def test_copom_calendar_api_fora_usa_reserva(tmp_path, monkeypatch):
    monkeypatch.setattr(br, 'CACHE', str(tmp_path / 'cache')); monkeypatch.setattr(br, 'OUT', str(tmp_path / 'out'))
    monkeypatch.setattr(br, 'load_prev', lambda rel: {})
    def boom(*a, **k): raise RuntimeError('HTTP 504')
    m = br.copom_calendar(br.TODAY.year - 1, br.TODAY.year + 2, api=boom)
    assert m and any(x['decision'] >= br.TODAY.isoformat() for x in m) or br.TODAY.year > 2027
    # o calendário usado é regravado para o próximo build
    assert os.path.exists(tmp_path / 'out' / br.COPOM_CAL)


def test_copom_calendar_prefere_guardado_mais_novo(tmp_path, monkeypatch):
    monkeypatch.setattr(br, 'CACHE', str(tmp_path / 'cache')); monkeypatch.setattr(br, 'OUT', str(tmp_path / 'out'))
    monkeypatch.setattr(br, 'load_prev', lambda rel: {})
    os.makedirs(tmp_path / 'out')
    fut = {'start': '2099-01-01', 'decision': '2099-01-02', 'effective': '2099-01-03', 'label': 'R1/2099'}
    json.dump({'fetched_at': '2026-12-09T08:00', 'meetings': [fut]}, open(tmp_path / 'out' / br.COPOM_CAL, 'w'))
    def boom(*a, **k): raise RuntimeError('HTTP 504')
    assert br.copom_calendar(2098, 2100, api=boom) == [fut]


def test_copom_calendar_api_ok_grava(tmp_path, monkeypatch):
    monkeypatch.setattr(br, 'CACHE', str(tmp_path / 'cache')); monkeypatch.setattr(br, 'OUT', str(tmp_path / 'out'))
    fut = [{'start': '2099-01-01', 'decision': '2099-01-02', 'effective': '2099-01-03', 'label': 'R1/2099'}]
    assert br.copom_calendar(2099, 2099, api=lambda a, b: fut) == fut
    assert json.load(open(tmp_path / 'cache' / br.COPOM_CAL))['meetings'] == fut


def test_decided_after_rola_reuniao_decidida():
    import datetime as dt
    meets = [{'start': '2026-12-08', 'decision': '2026-12-09', 'effective': '2026-12-10', 'label': 'R8/2026'},
             {'start': '2027-01-26', 'decision': '2027-01-27', 'effective': '2027-01-28', 'label': 'R1/2027'}]
    selic = [(dt.date(2026, 12, 9), 13.75), (dt.date(2026, 12, 10), 13.75)]
    dec, c0 = br.decided_after(dt.date(2026, 12, 9), meets, selic, 13.65, today=dt.date(2026, 12, 10))
    assert [m['label'] for m in dec] == ['R8/2026'] and c0 == 13.65
    # corte de 25 pb: CDI de partida cai junto
    dec, c0 = br.decided_after(dt.date(2026, 12, 9), meets, [(dt.date(2026, 12, 9), 13.75), (dt.date(2026, 12, 10), 13.5)], 13.65, today=dt.date(2026, 12, 10))
    assert c0 == 13.4
    # no próprio dia da decisão (antes do comunicado ser conhecido pelo build da manhã) nada muda
    assert br.decided_after(dt.date(2026, 12, 8), meets, selic, 13.65, today=dt.date(2026, 12, 9)) == ([], 13.65)
