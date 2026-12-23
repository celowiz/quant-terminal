"""Rolagem de futuros contínuos (=F).

1) Fechamento anterior do mesmo contrato: chartPreviousClose do gráfico diário com range=1d (o ajuste anterior do
   contrato que está sendo cotado agora). A série contínua sem ajuste troca de contrato e a barra anterior pode ser
   de outro vencimento.
2) Vencimento na tela: contrato datado (ex.: BZH27.NYM) cujo fechamento coincide com o da série contínua nos
   últimos pregões. Sem coincidência clara, nenhum vencimento é gravado.
3) Ajuste proporcional (ratio) para trás: quando a série contínua passa do contrato A para o B, as barras
   anteriores à troca são multiplicadas por B(véspera)/A(véspera). A última barra continua igual ao preço real e os
   retornos percentuais através da rolagem são os do mesmo contrato. OHLC recebe o mesmo fator.
   Contratos datados vencidos somem da fonte, então só dá para detectar rolagens enquanto o contrato anterior ainda
   é publicado. As rolagens detectadas ficam em futures_rolls.json e são reaplicadas nas execuções seguintes.
"""
import json, os, time, datetime as dt, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor

MONTHS = 'FGHJKMNQUVXZ'
# contínuo -> (raiz do contrato datado, sufixo da bolsa)
SPEC = {
    'BZ=F': ('BZ', '.NYM'), 'CL=F': ('CL', '.NYM'), 'NG=F': ('NG', '.NYM'), 'RB=F': ('RB', '.NYM'), 'HO=F': ('HO', '.NYM'),
    'PL=F': ('PL', '.NYM'), 'PA=F': ('PA', '.NYM'),
    'GC=F': ('GC', '.CMX'), 'SI=F': ('SI', '.CMX'), 'HG=F': ('HG', '.CMX'),
    'ZC=F': ('ZC', '.CBT'), 'ZW=F': ('ZW', '.CBT'), 'ZS=F': ('ZS', '.CBT'),
    'KC=F': ('KC', '.NYB'), 'SB=F': ('SB', '.NYB'), 'CC=F': ('CC', '.NYB'), 'CT=F': ('CT', '.NYB'),
    'LE=F': ('LE', '.CME'), 'HE=F': ('HE', '.CME'),
}
TOL = 3e-4          # coincidência de fechamento (relativa)
STALE_DAYS = 4      # meta com horário de negócio muito anterior à última barra = preço velho, ignorado

def chart(sym, rng='1d', timeout=20):
    u = f'https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?range={rng}&interval=1d'
    req = urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r: return json.load(r)
    except Exception:
        return None

def _result(j):
    try: return j['chart']['result'][0]
    except Exception: return None

def closes(j):
    """{data: fechamento} de um gráfico diário (data no fuso da bolsa)."""
    r = _result(j)
    if not r: return {}
    off = r['meta'].get('gmtoffset') or 0
    q = (r.get('indicators') or {}).get('quote') or [{}]
    out = {}
    for t, c in zip(r.get('timestamp') or [], q[0].get('close') or []):
        if c is None: continue
        out[dt.datetime.fromtimestamp(t + off, dt.timezone.utc).strftime('%Y-%m-%d')] = float(c)
    return out

def day_ref(j, last_bar_date=None):
    """meta do range=1d -> {'prev': fechamento anterior do contrato atual, 'last': último preço, 'day': data}.
    None quando falta dado ou quando o horário do último negócio é muito anterior à última barra (preço velho)."""
    r = _result(j)
    if not r: return None
    m = r['meta']
    prev, last, t = m.get('chartPreviousClose'), m.get('regularMarketPrice'), m.get('regularMarketTime')
    if not all(isinstance(v, (int, float)) and v > 0 for v in (prev, last, t)): return None
    off = m.get('gmtoffset') or 0
    day = dt.datetime.fromtimestamp(t + off, dt.timezone.utc).strftime('%Y-%m-%d')
    if last_bar_date and (dt.date.fromisoformat(last_bar_date) - dt.date.fromisoformat(day)).days > STALE_DAYS: return None
    return {'prev': float(prev), 'last': float(last), 'day': day}

def contract_code(sym, root, suf):
    return sym[len(root):len(sym) - len(suf)] if suf else sym[len(root):]

def code_order(code):
    """'H27' -> (2027, 3)"""
    return (2000 + int(code[1:]), MONTHS.index(code[0]) + 1)

def expiry_label(code):
    """'H27' -> '2027-03'"""
    y, m = code_order(code)
    return f'{y}-{m:02d}'

def fetch_contracts(root, suf, year, span=3, workers=8):
    syms = [f'{root}{m}{y % 100:02d}{suf}' for y in range(year, year + span) for m in MONTHS]
    with ThreadPoolExecutor(workers) as ex:
        res = list(ex.map(lambda s: closes(chart(s, '2y')), syms))
    return {contract_code(s, root, suf): c for s, c in zip(syms, res) if c}

def match(contracts, date, value):
    if value is None: return []
    return sorted([k for k, c in contracts.items() if date in c and abs(c[date] - value) <= TOL * max(abs(value), 1e-12)], key=code_order)

def identify(series, contracts, n=5):
    """contrato atual: o vencimento mais próximo entre os que coincidem com a última barra; confirma nas barras
    anteriores quando a última não coincide com nenhum. Devolve código ou None."""
    for d, c in reversed(series[-n:]):
        m = match(contracts, d, c)
        if m: return m[0]
    return None

def detect_rolls(series, contracts, current):
    """Anda para trás a partir do fim enquanto a série coincide com o contrato atual. Quando deixa de coincidir e
    coincide com um contrato anterior disponível, registra a rolagem. Para quando não dá para identificar.
    series: [(data, fechamento)] em ordem crescente. Devolve [{'date', 'from', 'to', 'ratio'}]."""
    rolls = []
    if not current or len(series) < 2: return rolls
    i = len(series) - 1
    cur = current
    while i > 0:
        d, c = series[i]
        if cur in match(contracts, d, c):
            i -= 1; continue
        # a barra i não é do contrato cur: ou a troca aconteceu entre i e i+1, ou o dado não permite dizer
        m = [k for k in match(contracts, d, c) if code_order(k) < code_order(cur)]
        if not m: break
        old = m[-1]
        dp = d
        po, pn = contracts[old].get(dp), contracts[cur].get(dp)
        if not po or not pn or po <= 0: break
        rolls.append({'date': series[i + 1][0], 'from': old, 'to': cur, 'ratio': pn / po})
        cur = old
        i -= 1
    return rolls

def merge_rolls(prev, new):
    """une rolagens guardadas e novas; a mesma data fica com a detecção nova"""
    by = {r['date']: r for r in (prev or []) if isinstance(r, dict) and r.get('date') and r.get('ratio')}
    for r in new or []: by[r['date']] = r
    return [by[d] for d in sorted(by)]

def factor_before(rolls, date):
    f = 1.0
    for r in rolls:
        if date < r['date']: f *= r['ratio']
    return f

def adjust_rows(rows, rolls, keys=('open', 'high', 'low', 'close')):
    """barras [{time, open, high, low, close, ...}] ajustadas para trás; barras sem rolagem posterior ficam iguais"""
    if not rolls: return rows
    out = []
    for r in rows:
        f = factor_before(rolls, r['time'])
        if f == 1.0: out.append(r); continue
        q = dict(r)
        for k in keys:
            if isinstance(q.get(k), (int, float)): q[k] = float(f'{q[k] * f:.6g}')
        out.append(q)
    return out

def adjust_series(series, rolls):
    """[[data, fechamento], ...]"""
    if not rolls: return series
    return [[d, (float(f'{v * factor_before(rolls, d):.6g}') if isinstance(v, (int, float)) else v)] for d, v in series]

def ohlc(j):
    """{data: {open, high, low, close}} de um gráfico diário."""
    r = _result(j)
    if not r: return {}
    off = r['meta'].get('gmtoffset') or 0
    q = ((r.get('indicators') or {}).get('quote') or [{}])[0]
    out = {}
    for i, t in enumerate(r.get('timestamp') or []):
        c = (q.get('close') or [None] * (i + 1))[i]
        if c is None: continue
        d = dt.datetime.fromtimestamp(t + off, dt.timezone.utc).strftime('%Y-%m-%d')
        out[d] = {k: (q.get(k) or [None] * (i + 1))[i] for k in ('open', 'high', 'low', 'close')}
    return out

def fix_roll_bar(bar, new):
    """Barra do dia da rolagem: a fonte às vezes deixa a abertura do contrato anterior (ex.: NG=F e LE=F em 23/12/2026,
    com abertura fora de [mínima, máxima]). Se a abertura está fora da faixa e a do contrato novo existe e está dentro,
    usa a abertura do contrato novo. Devolve (barra, corrigiu). Sem dado do contrato novo, não inventa."""
    o, h, l = bar.get('open'), bar.get('high'), bar.get('low')
    if not all(isinstance(v, (int, float)) for v in (o, h, l)): return bar, False
    eps = 1e-9 * max(1.0, abs(h))
    if l - eps <= o <= h + eps: return bar, False
    if not new: return bar, False
    no = new.get('open')
    if not isinstance(no, (int, float)): return bar, False
    # a máxima/mínima da barra publicada pode ser de outro instante do pregão que a do contrato datado; basta que a
    # abertura do contrato dono do fechamento caia dentro da faixa da barra
    if not (l - eps <= no <= h + eps): return bar, False
    q = dict(bar); q['open'] = float(f'{no:.6g}')
    return q, True
