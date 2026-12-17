"""Histórico longo semanal e mensal (OHLC) para barras semanais/mensais/trimestrais/anuais.

Os arquivos diários prices/<key>.json continuam com a janela atual (10 anos no universo principal, 5 anos na
cobertura ampliada). Para análises semanais e mensais longas (EWAVE mensal, GP semanal/mensal, HP...), este passo
baixa o histórico máximo disponível na mesma fonte dos preços diários e grava barras já agregadas:
  - prices/h/w/<key>.json: barras semanais (semana terminando no domingo, como getPrices no site), OHLC + volume
  - prices/h/m/<key>.json: barras mensais, OHLC + volume
  formato colunar {t,o,h,l,c,v}; a data de cada barra é a do último pregão do período (igual ao site).
Costura com o diário publicado: as barras a partir da primeira data de prices/<key>.json vêm exatamente do arquivo
diário publicado (mesmos ajustes, correções oficiais e barra final oficial); só o trecho anterior vem do histórico
máximo. Assim, no trecho recente, as barras semanais/mensais são idênticas às calculadas a partir do diário.
Se a fonte falhar para um ativo, o arquivo longo anterior é mantido (e, se ele não existir, o longo é só o diário
agregado, nunca menor que o atual). Nada é interpolado nem inventado: datas sem pregão ficam ausentes.
Cada execução completa refaz o histórico máximo (≈1 min para o universo todo), então os ajustes por proventos
ficam consistentes em toda a série; não há estado incremental a manter."""
import datetime as dt, json, os, re, sys, time
import pandas as pd
from common import OUT, pack_prices, unpack_prices, step, now_iso

BATCH = 60
RETRIES = 3
BREAKER = 3


def _pkey(d, tf):
    y, m, day = map(int, d.split('-'))
    if tf == 'm': return (y, m)
    x = dt.date(y, m, day)
    return x + dt.timedelta(days=(6 - x.weekday()) % 7)   # domingo que fecha a semana (JS getUTCDay)


def aggregate(rows, tf):
    """mesma agregação de getPrices (src/lib/static.ts): abertura da 1ª barra, máx/mín, fechamento e data da última"""
    out, cur, ck = [], None, None
    for r in rows:
        k = _pkey(r['time'], tf)
        if cur is None or k != ck:
            if cur: out.append(cur)
            cur, ck = dict(r), k
        else:
            cur['high'] = max(cur['high'], r['high']); cur['low'] = min(cur['low'], r['low'])
            cur['close'] = r['close']; cur['volume'] = (cur['volume'] or 0) + (r['volume'] or 0); cur['time'] = r['time']
    if cur: out.append(cur)
    return out


def stitch(long_rows, daily_rows):
    """trecho anterior ao diário publicado (do histórico máximo) + diário publicado"""
    if not daily_rows: return list(long_rows or [])
    f0 = daily_rows[0]['time']
    return [r for r in (long_rows or []) if r['time'] < f0] + list(daily_rows)


def stitch_bars(prev, new, tf):
    """barras agregadas anteriores ao início de `new` (do arquivo anterior) + `new`, sem duplicar o período da emenda"""
    if not new: return list(prev or [])
    k0 = _pkey(new[0]['time'], tf)
    return [r for r in (prev or []) if _pkey(r['time'], tf) < k0] + list(new)


def yahoo_max(tickers):
    import yfinance as yf
    from build_prices import rows_from_frame
    out, dead = {}, 0
    for i in range(0, len(tickers), BATCH):
        if dead >= BREAKER:
            print(f'  [breaker] fonte sem resposta em {dead} lotes seguidos — pulando {len(tickers) - i} tickers'); break
        lot, got = tickers[i:i + BATCH], {}
        for a in range(RETRIES):
            try:
                df = yf.download(lot, period='max', auto_adjust=True, group_by='ticker', progress=False, threads=True)
                for t in lot:
                    if t in got: continue
                    try:
                        sub = df[t] if isinstance(df.columns, pd.MultiIndex) else df
                        rows = rows_from_frame(sub.copy())
                        if len(rows) >= 20: got[t] = rows
                    except KeyError: pass
            except Exception as e:
                print(f'  lote {i // BATCH} tentativa {a + 1}: {type(e).__name__}')
            if len(got) == len(lot): break
            time.sleep(2 * (a + 1))
        dead = 0 if got else dead + 1
        out.update(got)
    return out


def sina_dce_full(symbol='I0'):
    """mesmo K-line diário do build_prices, sem o corte de 10 anos"""
    import requests
    from build_prices import _r
    url = ('https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20_' + symbol + '=/InnerFuturesNewService.getDailyKLine'
           f'?symbol={symbol}&type={pd.Timestamp.now().year}_1_1')
    txt = requests.get(url, timeout=60, headers={'User-Agent': 'quant-terminal-pipeline/1.0 (+https://celowiz.github.io/quant-terminal; educational)',
                            'Referer': 'https://finance.sina.com.cn/'}).text
    data = json.loads(re.search(r'\((\[.*\])\)', txt, re.S).group(1))
    return [{'time': r['d'], 'open': _r(r['o']), 'high': _r(r['h']), 'low': _r(r['l']), 'close': _r(r['c']), 'volume': int(float(r['v']))}
            for r in data if float(r['c']) > 0]


def _read(rel):
    try:
        with open(os.path.join(OUT, rel), encoding='utf-8') as f: return unpack_prices(json.load(f))
    except Exception: return None


def _dump(rel, rows):
    p = os.path.join(OUT, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f: json.dump(pack_prices(rows), f, separators=(',', ':'), allow_nan=False)
    os.replace(tmp, p)


def history():
    with open(os.path.join(OUT, 'tickers.json'), encoding='utf-8') as f: tk = json.load(f)['tickers']
    src = yahoo_max([t['ticker'] for t in tk if not t['ticker'].endswith('.DCE')])
    for m in tk:
        if m['ticker'].endswith('.DCE'):
            try: src[m['ticker']] = sina_dce_full(m['ticker'].split('.')[0])
            except Exception as e: print(f'  DCE histórico longo indisponível ({type(e).__name__})')
    n, kept, extended, shorter, idx = 0, 0, 0, [], {}
    for m in tk:
        t, k = m['ticker'], m['key']
        daily = _read(f'prices/{k}.json')
        if not daily: continue
        prev_w, prev_m = _read(f'prices/h/w/{k}.json'), _read(f'prices/h/m/{k}.json')
        if t in src:
            rows = stitch(src[t], daily)
            w, mo = aggregate(rows, 'w'), aggregate(rows, 'm')
            if prev_m and prev_w and prev_m[0]['time'] < mo[0]['time']:
                # a fonte devolveu menos história que antes: mantém o trecho anterior e atualiza a ponta
                shorter.append(t)
                w, mo = stitch_bars(prev_w, w, 'w'), stitch_bars(prev_m, mo, 'm')
        elif prev_w and prev_m:
            kept += 1
            w = stitch_bars(prev_w, aggregate(daily, 'w'), 'w')
            mo = stitch_bars(prev_m, aggregate(daily, 'm'), 'm')
        else:
            rows = list(daily)
            w, mo = aggregate(rows, 'w'), aggregate(rows, 'm')
        _dump(f'prices/h/w/{k}.json', w); _dump(f'prices/h/m/{k}.json', mo)
        if mo[0]['time'] < daily[0]['time']: extended += 1
        idx[k] = mo[0]['time']
        n += 1
    os.makedirs(os.path.join(OUT, 'prices', 'h'), exist_ok=True)
    with open(os.path.join(OUT, 'prices', 'h', 'index.json'), 'w', encoding='utf-8') as f:
        json.dump({'generated_at': now_iso(), 'first': idx}, f, separators=(',', ':'))
    if shorter: print(f'  histórico máximo mais curto que o anterior (trecho anterior mantido): {", ".join(shorter[:20])}')
    print(f'  {n} ativos: prices/h/w e prices/h/m; {extended} com histórico anterior ao diário; {kept} mantidos do anterior')


if __name__ == '__main__':
    sys.exit(0 if step('history', history) else 1)
