"""Ajuste de rolagem dos futuros contínuos (ver fut_roll.py). Roda depois de prices, history e extra, antes de macro e slim.

Grava:
- prices/<key>.json, prices/h/w|m/<key>.json: OHLC ajustado para trás nas rolagens detectadas (último preço real);
- futures.json: série ajustada, fechamento anterior do mesmo contrato (prev), vencimento (expiry) e Var./Var.% do dia
  contra esse fechamento anterior;
- tickers.json: nos futuros, prev_close (fechamento anterior do mesmo contrato, com prev_date) e expiry ('2027-03');
- futures_rolls.json: rolagens detectadas, reaplicadas nas execuções seguintes mesmo depois que o contrato anterior vence.
Sem dado suficiente nada é inventado: o campo fica ausente e a tela mostra o que já mostrava ou "—".
"""
import json, os, datetime as dt
from common import today_brt
import fut_roll as F
from common import OUT, load_prev, now_iso, pack_prices, unpack_prices, file_key

def fix_roll_days(t, root, suf, rows, rolls, contracts, fresh, prev_open_fix, open_fix, lookback=10):
    """Abertura fora de [mínima, máxima]: a fonte às vezes grava a abertura de outro contrato (NG=F, LE=F e KC=F em
    23/12/2026). Nos últimos pregões, troca pela abertura do contrato a que pertence o fechamento da barra, quando esse
    contrato datado existe e a sua abertura está dentro da faixa. Sem esse dado, não inventa: fica como está e sai no log.
    A correção fica guardada (campo 'open' da rolagem, ou 'open_fix') para ser reaplicada depois."""
    by = {r['time']: i for i, r in enumerate(rows)}
    out = list(rows)
    roll_by = {r['date']: r for r in rolls}
    saved = prev_open_fix.get(t) or {}
    fresh_close = dict(fresh)
    for bar0 in rows[-lookback:]:
        i = by[bar0['time']]
        bar = out[i]
        o, h, l = bar.get('open'), bar.get('high'), bar.get('low')
        if not all(isinstance(v, (int, float)) for v in (o, h, l)) or l - 1e-9 <= o <= h + 1e-9: continue
        d = bar['time']
        r = roll_by.get(d)
        code = (r or {}).get('to')
        if not code:
            m = F.match(contracts, d, fresh_close.get(d, bar.get('close'))) or F.match(contracts, d, bar.get('close'))
            code = m[0] if m else None
        new = F.ohlc(F.chart(f'{root}{code}{suf}', '1mo')).get(d) if code else None
        fixed, ok = F.fix_roll_bar(bar, new)
        if not ok and d in saved:
            fixed, ok = F.fix_roll_bar(bar, {'open': saved[d]})
        if ok:
            out[i] = fixed
            if r is not None: r['open'] = fixed['open']
            else: open_fix.setdefault(t, {})[d] = fixed['open']
            print(f"  {t}: abertura de {d} fora da faixa, trocada pela do contrato {code or 'guardado'}: {o} -> {fixed['open']}")
        else:
            print(f"  {t}: abertura de {d} fora de [mínima, máxima] ({o}; {l}–{h}) e sem abertura do mesmo contrato; mantida")
    for d, v in saved.items(): open_fix.setdefault(t, {}).setdefault(d, v)
    return out

def _sig(rows):
    import hashlib
    return hashlib.sha1(json.dumps([[r['time'], r['close']] for r in rows]).encode()).hexdigest()

def _read(rel):
    try:
        with open(os.path.join(OUT, rel), encoding='utf-8') as f: return json.load(f)
    except Exception: return None

def _write(rel, obj):
    p = os.path.join(OUT, rel); tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f: json.dump(obj, f, separators=(',', ':'), ensure_ascii=False, allow_nan=False)
    os.replace(tmp, p)

def _pct(a, b):
    return round((a / b - 1) * 100, 2) if a is not None and b else None

def main():
    year = today_brt().year
    prev_fr = load_prev('futures_rolls.json') or {}
    prev_rolls = prev_fr.get('rolls') or {}
    prev_raw = load_prev('futures_raw.json') or {}
    raw_store = {}
    prev_open_fix = prev_fr.get('open_fix') or {}
    open_fix = {}
    rolls_out, info = {}, {}
    fut = _read('futures.json')
    fut_rows = {r['ticker']: r for r in (fut or {}).get('rows', [])}
    tick = _read('tickers.json')
    tmeta = {m['ticker']: m for m in (tick or {}).get('tickers', [])}
    for t, (root, suf) in F.SPEC.items():
        key = file_key(t)
        praw = _read(f'prices/{key}.json')
        rows = unpack_prices(praw) if praw else None
        # se o download do dia falhou, prices/ mantém o arquivo anterior, que já pode estar ajustado: nesse caso parte
        # da cópia sem ajuste guardada na execução anterior, para não ajustar duas vezes
        raw_prev = (prev_raw.get(t) or {})
        if rows and raw_prev.get('d'):
            sig = _sig(rows)
            if sig == raw_prev.get('adj') and sig != raw_prev.get('raw'):
                rows = unpack_prices(raw_prev['d'])
        if rows: raw_store[t] = {'d': pack_prices(rows), 'raw': _sig(rows)}
        frow = fut_rows.get(t)
        stored = [(r['time'], r['close']) for r in rows] if rows else [tuple(p) for p in (frow or {}).get('series', [])]
        # a barra de hoje do retrato publicado pode ser de um instante diferente do fechamento dos contratos datados;
        # a identificação usa a série contínua baixada agora, e as rolagens são aplicadas por data na série publicada
        fresh = sorted(F.closes(F.chart(t, '2y')).items())
        base = fresh if len(fresh) >= 2 else stored
        if len(base) < 2 or len(stored) < 2:
            print(f'  {t}: sem série'); continue
        try: contracts = F.fetch_contracts(root, suf, year)
        except Exception as e: contracts = {}; print(f'  {t}: contratos datados falharam ({type(e).__name__})')
        cur = F.identify(base, contracts) if contracts else None
        new = F.detect_rolls(base, contracts, cur) if cur else []
        rolls = F.merge_rolls(prev_rolls.get(t), new)
        rolls_out[t] = rolls
        ref = F.day_ref(F.chart(t, '1d'), base[-1][0])
        prev_close = ref['prev'] if ref else None
        # referência do dia só vale se for do pregão da última barra ou do pregão seguinte (barra de hoje ainda ausente)
        if ref and ref['day'] < stored[-1][0]: prev_close = None
        info[t] = {'contract': cur, 'expiry': F.expiry_label(cur) if cur else None, 'prev': prev_close,
                   'prev_date': stored[-2][0], 'last_date': stored[-1][0], 'rolls': len(rolls), 'contracts': len(contracts)}
        if rows:
            rows = fix_roll_days(t, root, suf, rows, rolls, contracts, base, prev_open_fix, open_fix)
            raw_store[t]['raw'] = _sig(rows)
        if rows and (rolls or rows != unpack_prices(praw)):
            adj = F.adjust_rows(rows, rolls)
            _write(f'prices/{key}.json', pack_prices(adj))
            raw_store[t]['adj'] = _sig(adj)
        # histórico longo: prices/history é regravado sem ajuste a cada execução completa; parte sempre da cópia sem ajuste
        for tf in ('w', 'm'):
            rel = f'prices/h/{tf}/{key}.json'
            h = _read(rel)
            if not h: continue
            hr = unpack_prices(h); hk = f'{t}:{tf}'
            hp = prev_raw.get(hk) or {}
            if hp.get('d') and _sig(hr) == hp.get('adj') and _sig(hr) != hp.get('raw'): hr = unpack_prices(hp['d'])
            raw_store[hk] = {'d': pack_prices(hr), 'raw': _sig(hr)}
            if rolls:
                ha = F.adjust_rows(hr, rolls)
                _write(rel, pack_prices(ha)); raw_store[hk]['adj'] = _sig(ha)
            elif hp.get('adj'):
                _write(rel, pack_prices(hr))
        m = tmeta.get(t)
        if m is not None:
            for k in ('prev_close', 'prev_date', 'expiry'): m.pop(k, None)
            if prev_close: m['prev_close'] = round(prev_close, 6); m['prev_date'] = stored[-2][0]
            if cur: m['expiry'] = F.expiry_label(cur)
        print(f"  {t}: contrato {cur or '—'}, anterior {prev_close if prev_close else '—'}, rolagens {[(r['date'], r['from'], r['to']) for r in rolls]}")
    if fut:
        # etapa extra falhou e o futures.json anterior (já ajustado) ficou: parte da série sem ajuste guardada
        fprev = prev_raw.get('futures.json') or {}
        fsig = _sig([{'time': p[0], 'close': p[1]} for r in fut['rows'] for p in r['series']])
        if fprev.get('series') and fsig == fprev.get('adj') and fsig != fprev.get('raw'):
            for r in fut['rows']:
                if r['ticker'] in fprev['series']: r['series'] = fprev['series'][r['ticker']]
        raw_store['futures.json'] = {'series': {r['ticker']: r['series'] for r in fut['rows']},
                                     'raw': _sig([{'time': p[0], 'close': p[1]} for r in fut['rows'] for p in r['series']])}
        for r in fut['rows']:
            t = r['ticker']; i = info.get(t)
            if not i: continue
            for k in ('prev', 'expiry', 'contract'): r.pop(k, None)
            ser = F.adjust_series(r['series'], rolls_out.get(t) or [])
            r['series'] = ser
            last = r['last']
            if i['prev']:
                r['prev'] = round(i['prev'], 6)
                if isinstance(last, (int, float)):
                    r['chg'] = round(last - i['prev'], 4); r['pct'] = _pct(last, i['prev'])
            if i['expiry']: r['expiry'] = i['expiry']
            # períodos mais longos sobre a série ajustada
            if rolls_out.get(t) and len(ser) > 2:
                import pandas as pd
                c = pd.Series([p[1] for p in ser], index=pd.to_datetime([p[0] for p in ser])).dropna()
                d0 = c.index[-1]
                at = lambda days: (float(s.iloc[-1]) if len(s := c[c.index <= d0 - pd.Timedelta(days=days)]) else None)
                ytd = c[c.index < pd.Timestamp(d0.year, 1, 1)]
                lv = float(last) if isinstance(last, (int, float)) else float(c.iloc[-1])
                r['w1'], r['m1'], r['m3'] = _pct(lv, at(7)), _pct(lv, at(30)), _pct(lv, at(91))
                r['ytd'] = _pct(lv, float(ytd.iloc[-1])) if len(ytd) else None
                r['y1'] = _pct(lv, at(365))
        fut['roll_adjusted'] = True
        raw_store['futures.json']['adj'] = _sig([{'time': p[0], 'close': p[1]} for r in fut['rows'] for p in r['series']])
        _write('futures.json', fut)
    if tick: _write('tickers.json', tick)
    _write('futures_rolls.json', {'generated_at': now_iso(), 'rolls': rolls_out, 'info': info, 'open_fix': open_fix})
    _write('futures_raw.json', raw_store)

if __name__ == '__main__':
    main()
