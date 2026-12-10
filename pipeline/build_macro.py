"""Macro global (11 funções novas, parte 1): WB, FOMC, WIRP, TAYL, ECO, FXFC, FXC e GMM.
Fontes públicas e gratuitas, sem chave de API:
- Títulos soberanos (WB): FRED (Treasuries, OECD mensal; se o FRED cair, Treasuries via home.treasury.gov), Bank of Canada Valet, Bundesbank (BBSIS), Bank of England (IADB),
  Reserve Bank of Australia (F2), Ministry of Finance Japan (JGB), Tesouro Transparente (taxas do Tesouro Direto).
- Bancos centrais (FOMC/WIRP/TAYL): federalreserve.gov (calendário do FOMC), FRED (DFEDTARU/L, DFF, FEDFUNDS, PCE, NROU, GDPPOT...; meta/EFFR via API do NY Fed se o FRED cair),
  Yahoo Finance (futuros de Fed Funds ZQ, CBOT), BCB (histórico de metas do Copom, calendário, SGS, Focus/Olinda), cdie.json (DI1 B3).
- Calendário (ECO): IBGE (API de calendário), BEA (ICS), Census (indicadores econômicos), SIDRA/SGS/FRED (realizado), Focus (consenso).
Cada etapa é independente e mantém o JSON anterior se a fonte falhar."""
import io, re, sys, os, json, math, datetime as dt, urllib.parse, html as htmlmod
from zoneinfo import ZoneInfo
import pandas as pd
import eco_sources, eco_actuals, requests, time
from common import save, get, get_json, load_prev, clean, step, now_iso, today_brt, cached, OUT, TZ, fred_csv, CACHE

TODAY = today_brt()
NY = ZoneInfo('America/New_York')
OL = 'https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/'

def load_out(rel):
    p = os.path.join(OUT, rel)
    if not os.path.exists(p): return None
    with open(p, encoding='utf-8') as f: return json.load(f)

def fred(ids, start='2000-01-01'):
    cols = {}
    for i in ids:
        try:
            df = pd.read_csv(io.StringIO(fred_csv(i, start)), na_values=['.'])
            cols[i] = pd.Series(pd.to_numeric(df.iloc[:, 1], errors='coerce').values, index=pd.to_datetime(df.iloc[:, 0])).dropna()
        except Exception as e: print('fred', i, e)
    return cols

# Fontes alternativas sem chave quando o FRED não responde (as mesmas séries, direto da fonte primária).
UST_COLS = {'DGS2': '2 Yr', 'DGS5': '5 Yr', 'DGS10': '10 Yr', 'DGS30': '30 Yr'}
# curva completa (mesmos vértices das séries DGS* do FRED/H.15)
UST_CURVE = {'DGS1MO': '1 Mo', 'DGS3MO': '3 Mo', 'DGS6MO': '6 Mo', 'DGS1': '1 Yr', 'DGS2': '2 Yr', 'DGS3': '3 Yr', 'DGS5': '5 Yr',
             'DGS7': '7 Yr', 'DGS10': '10 Yr', 'DGS20': '20 Yr', 'DGS30': '30 Yr'}
UST_SOURCE = 'U.S. Department of the Treasury – Daily Treasury Par Yield Curve Rates (home.treasury.gov)'

def parse_treasury_csv(txt, cols=UST_COLS):
    """CSV 'Daily Treasury Par Yield Curve Rates' (home.treasury.gov) → {DGSn: Series}."""
    df = pd.read_csv(io.StringIO(txt))
    idx = pd.to_datetime(df['Date'], format='%m/%d/%Y')
    return {k: pd.Series(pd.to_numeric(df[c], errors='coerce').values, index=idx).dropna().sort_index() for k, c in cols.items() if c in df}

def treasury_yields(start, cols=UST_COLS):
    """Curva do Tesouro dos EUA direto da fonte (um CSV por ano; anos fechados ficam em cache por 1 semana)."""
    out = {}
    for y in range(int(start[:4]), TODAY.year + 1):
        url = (f'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/{y}/all'
               f'?type=daily_treasury_yield_curve&field_tdr_date_value={y}&page&_format=csv')
        txt = open(cached(url, f'ust_curve_{y}.csv', max_age_h=168 if y < TODAY.year else 2), encoding='utf-8-sig').read()
        if not txt.lstrip().startswith('Date'): raise RuntimeError(f'Treasury {y}: resposta não é o CSV esperado')
        for k, v in parse_treasury_csv(txt, cols).items(): out[k] = pd.concat([out[k], v]) if k in out else v
    return {k: v[~v.index.duplicated()].sort_index().loc[pd.Timestamp(start):] for k, v in out.items()}

def parse_nyfed_effr(d):
    """JSON da API do NY Fed (EFFR) → {DFF, DFEDTARU, DFEDTARL} (dias úteis)."""
    rows = sorted(d.get('refRates', []), key=lambda r: r['effectiveDate'])
    idx = pd.to_datetime([r['effectiveDate'] for r in rows])
    ser = lambda k: pd.Series([r.get(k) for r in rows], index=idx, dtype=float).dropna()
    return {'DFF': ser('percentRate'), 'DFEDTARU': ser('targetRateTo'), 'DFEDTARL': ser('targetRateFrom')}

def nyfed_effr(start):
    return parse_nyfed_effr(get_json(f'https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate={start}&endDate={TODAY.isoformat()}'))

def pts(s, nd=3):
    return [[i.strftime('%Y-%m-%d'), clean(v, nd)] for i, v in s.items() if clean(v, nd) is not None]

# =====================================================================================
# WB – mercados de títulos soberanos
# =====================================================================================
# Tesouro Transparente (dados abertos do Tesouro Nacional): preços e taxas do Tesouro Direto.
# A ANBIMA não é usada: os termos de uso dela proíbem automação (ver README).
TD_URL = ('https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/'
          '796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv')
TD_MAP = {'Tesouro Prefixado': 'LTN', 'Tesouro Prefixado com Juros Semestrais': 'NTN-F', 'Tesouro IPCA+ com Juros Semestrais': 'NTN-B',
          'Tesouro IPCA+': 'NTN-B P', 'Tesouro Selic': 'LFT'}
TD_SOURCE = 'Tesouro Nacional – Tesouro Transparente open data (PrecoTaxaTesouroDireto.csv, Tesouro Direto morning rates and prices)'

def parse_td(txt, since=None):
    """CSV do Tesouro Direto → {data_base_iso: [{bond, ref, maturity, rate, bid, ask, pu}]}.
    rate/pu = taxa e PU de venda (recompra pelo Tesouro, a marcação mais próxima do mercado secundário);
    ask = taxa de compra do investidor, bid = taxa de venda."""
    df = pd.read_csv(io.StringIO(txt), sep=';', decimal=',')
    df = df[df['Tipo Titulo'].isin(TD_MAP)].copy()
    df['base'] = pd.to_datetime(df['Data Base'], dayfirst=True).dt.date
    df['venc'] = pd.to_datetime(df['Data Vencimento'], dayfirst=True).dt.date
    if since: df = df[df.base >= since]
    num = lambda v: None if v is None or pd.isna(v) or float(v) <= 0 else float(v)
    out = {}
    for r in df.itertuples(index=False):
        g = dict(zip(df.columns, r))
        sell, buy = num(g.get('Taxa Venda Manha')), num(g.get('Taxa Compra Manha'))
        pus, pub = num(g.get('PU Venda Manha')), num(g.get('PU Compra Manha'))
        rate, pu = (sell, pus) if sell is not None and pus else (buy, pub)
        if rate is None or not pu or g['venc'] <= g['base']: continue
        out.setdefault(g['base'].isoformat(), []).append({'bond': TD_MAP[g['Tipo Titulo']], 'ref': g['base'].isoformat(), 'maturity': g['venc'].isoformat(),
                                                           'rate': rate, 'bid': sell, 'ask': buy, 'pu': pu})
    return dict(sorted(out.items()))

def td_history(days=800):
    from common import cached
    p = cached(TD_URL, 'td_PrecoTaxaTesouroDireto.csv', max_age_h=12)
    txt = open(p, 'rb').read().decode('latin1')
    if not txt.lstrip().startswith(('Tipo', '"Tipo')): raise RuntimeError('Tesouro Transparente: resposta não é o CSV esperado')
    return parse_td(txt, TODAY - dt.timedelta(days=days))

def interp(xs, ys, x):
    """Interpolação linear (sem extrapolar além de 1 ano das pontas)."""
    if not xs: return None
    if x < xs[0] - 1 or x > xs[-1] + 1: return None
    if x <= xs[0]: return ys[0]
    if x >= xs[-1]: return ys[-1]
    for i in range(1, len(xs)):
        if x <= xs[i]:
            w = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[i - 1] + w * (ys[i] - ys[i - 1])

def br_pre_tenor(rows, years):
    """Taxa prefixada (LTN/NTN-F do Tesouro Direto) interpolada no prazo em anos corridos."""
    q = sorted([((dt.date.fromisoformat(r['maturity']) - dt.date.fromisoformat(r['ref'])).days / 365.25, r['rate'])
                for r in rows if r['bond'] in ('LTN', 'NTN-F') and r['rate'] is not None])
    return interp([a for a, _ in q], [b for _, b in q], years)

TENORS = ['2Y', '5Y', '10Y', '30Y']
OECD = [('FR', 'France', 'IRLTLT01FRM156N'), ('IT', 'Italy', 'IRLTLT01ITM156N'), ('ES', 'Spain', 'IRLTLT01ESM156N'), ('NL', 'Netherlands', 'IRLTLT01NLM156N'),
        ('PT', 'Portugal', 'IRLTLT01PTM156N'), ('GR', 'Greece', 'IRLTLT01GRM156N'), ('BE', 'Belgium', 'IRLTLT01BEM156N'), ('AT', 'Austria', 'IRLTLT01ATM156N'),
        ('IE', 'Ireland', 'IRLTLT01IEM156N'), ('SE', 'Sweden', 'IRLTLT01SEM156N'), ('CH', 'Switzerland', 'IRLTLT01CHM156N'), ('NO', 'Norway', 'IRLTLT01NOM156N'),
        ('DK', 'Denmark', 'IRLTLT01DKM156N'), ('PL', 'Poland', 'IRLTLT01PLM156N'), ('CZ', 'Czechia', 'IRLTLT01CZM156N'), ('HU', 'Hungary', 'IRLTLT01HUM156N'),
        ('MX', 'Mexico', 'IRLTLT01MXM156N'), ('CL', 'Chile', 'IRLTLT01CLM156N'), ('CO', 'Colombia', 'IRLTLT01COM156N'), ('ZA', 'South Africa', 'IRLTLT01ZAM156N'),
        ('KR', 'South Korea', 'IRLTLT01KRM156N'), ('NZ', 'New Zealand', 'IRLTLT01NZM156N'), ('IL', 'Israel', 'IRLTLT01ILM156N'), ('IN', 'India', 'INDIRLTLT01STM')]
REGION = {'US': 'Americas', 'CA': 'Americas', 'BR': 'Americas', 'MX': 'Americas', 'CL': 'Americas', 'CO': 'Americas', 'PE': 'Americas',
          'JP': 'Asia/Pacific', 'AU': 'Asia/Pacific', 'NZ': 'Asia/Pacific', 'KR': 'Asia/Pacific', 'IN': 'Asia/Pacific'}

ISO3 = {'FR': 'FRA', 'IT': 'ITA', 'ES': 'ESP', 'NL': 'NLD', 'PT': 'PRT', 'GR': 'GRC', 'BE': 'BEL', 'AT': 'AUT', 'IE': 'IRL', 'SE': 'SWE', 'CH': 'CHE',
        'NO': 'NOR', 'DK': 'DNK', 'PL': 'POL', 'CZ': 'CZE', 'HU': 'HUN', 'MX': 'MEX', 'CL': 'CHL', 'CO': 'COL', 'ZA': 'ZAF', 'KR': 'KOR', 'NZ': 'NZL',
        'IL': 'ISR', 'IN': 'IND', 'DE': 'DEU', 'GB': 'GBR', 'JP': 'JPN', 'CA': 'CAN', 'AU': 'AUS', 'US': 'USA'}
OECD_SRC = 'OECD Data Explorer – SDMX API (DF_FINMARK, IRLT: long-term interest rates, monthly average)'

def parse_oecd_csv(txt):
    """CSV SDMX da OCDE (format=csvfile) → {ISO2: Series mensal (1º dia do mês)}."""
    df = pd.read_csv(io.StringIO(txt))
    inv = {v: k for k, v in ISO3.items()}
    out = {}
    for a, g in df[df['MEASURE'] == 'IRLT'].groupby('REF_AREA'):
        if a not in inv: continue
        s = pd.Series(pd.to_numeric(g['OBS_VALUE'], errors='coerce').values, index=pd.to_datetime(g['TIME_PERIOD'], format='%Y-%m')).dropna().sort_index()
        if len(s): out[inv[a]] = s[~s.index.duplicated(keep='last')]
    return out

def oecd_lt(ccs, start_month):
    keys = '+'.join(ISO3[c] for c in ccs if c in ISO3)
    r = get(f'https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/{keys}.M.IRLT.PA.....'
            f'?startPeriod={start_month}&dimensionAtObservation=AllDimensions&format=csvfile', timeout=120)
    return parse_oecd_csv(r.text)

# Peru: Banco Central de Reserva del Perú (API de séries estatísticas, grátis e sem chave), diária.
# PD31893DD = rendimento do título do governo peruano de 10 anos em soles. A OCDE não cobre o Peru.
BCRP_PE10 = 'PD31893DD'
BCRP_SRC = 'Banco Central de Reserva del Perú – statistics API, series PD31893DD (10-year sovereign bond yield, PEN, daily)'
BCRP_MON = {'jan': 1, 'ene': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'abr': 4, 'may': 5, 'jun': 6, 'jul': 7, 'aug': 8, 'ago': 8,
            'sep': 9, 'set': 9, 'oct': 10, 'nov': 11, 'dec': 12, 'dic': 12}

def parse_bcrp(d):
    """JSON da API do BCRP ({periods: [{name: '20.Oct.26', values: ['6.7']}]}) → pd.Series diária; 'n.d.' = sem valor."""
    vals = {}
    for p in (d or {}).get('periods') or []:
        m = re.match(r'^(\d{1,2})\.([A-Za-z]{3})\.(\d{2})$', str(p.get('name', '')).strip())
        v = (p.get('values') or [None])[0]
        if not m or m.group(2).lower() not in BCRP_MON: continue
        try: x = float(v)
        except (TypeError, ValueError): continue
        vals[pd.Timestamp(2000 + int(m.group(3)), BCRP_MON[m.group(2).lower()], int(m.group(1)))] = x
    return pd.Series(vals, dtype=float).sort_index()

def bcrp_daily(code, start, end=None):
    """Série diária do BCRP (get_json já repete em erro/HTML); RuntimeError se vier vazia."""
    end = end or TODAY.isoformat()
    s = parse_bcrp(get_json(f'https://estadisticas.bcrp.gob.pe/estadisticas/series/api/{code}/json/{start}/{end}/ing', timeout=60))
    if not len(s): raise RuntimeError(f'BCRP {code}: série vazia')
    return s

def prev_country(rel, cc, key='countries', field='cc'):
    """Último dado bom de um país no JSON já publicado (quando a fonte falha nesta execução)."""
    return next((c for c in ((load_prev(rel) or {}).get(key) or []) if c.get(field) == cc), None)

def series_stats(s, freq):
    """s: pd.Series diária ou mensal (índice datetime). Variações em pb."""
    s = s.dropna()
    if not len(s): return None
    last = float(s.iloc[-1]); d0 = s.index[-1]
    def at(days):
        q = s[s.index <= d0 - pd.Timedelta(days=days)]; return float(q.iloc[-1]) if len(q) else None
    bp = lambda b: clean((last - b) * 100, 1) if b is not None else None
    w3 = s[s.index > d0 - pd.Timedelta(days=92)]
    ytd = s[s.index < pd.Timestamp(d0.year, 1, 1)]
    return {'date': d0.strftime('%Y-%m-%d'), 'freq': freq, 'yld': clean(last, 3),
            'd1': bp(float(s.iloc[-2])) if freq == 'D' and len(s) > 1 else None, 'w1': bp(at(7)) if freq == 'D' else None,
            'm1': bp(at(30)), 'm3': bp(at(91)), 'ytd': bp(float(ytd.iloc[-1]) if len(ytd) else None), 'y1': bp(at(365)),
            'lo3m': clean(w3.min(), 3), 'hi3m': clean(w3.max(), 3), 'avg3m': clean(w3.mean(), 3),
            'spark': [clean(v, 3) for v in (s.tail(66) if freq == 'D' else s.tail(24)).values]}

def wb():
    start = (TODAY - dt.timedelta(days=760)).isoformat()
    countries = []  # {cc, name, region, src, tenors: {T: stats + series}}
    def add(cc, name, src, ser, freq):
        ten = {}
        for t, s in ser.items():
            if s is None or not len(s.dropna()): continue
            st = series_stats(s, freq)
            if st: st['series'] = pts(s.dropna()[s.dropna().index >= pd.Timestamp(TODAY - dt.timedelta(days=400))]); ten[t] = st
        if ten: countries.append({'cc': cc, 'name': name, 'region': REGION.get(cc, 'EMEA'), 'source': src, 'tenors': ten})
    # EUA (FRED, diário)
    # fonte primária (Tesouro, publica no fim do mesmo dia); o FRED (H.15) repete os mesmos números com 1 dia de atraso
    try: f = treasury_yields(start); us_src = UST_SOURCE
    except Exception as e: print('wb US treasury', e); f = {}
    if len(f) < 4: f = fred(['DGS2', 'DGS5', 'DGS10', 'DGS30'], start); us_src = 'FRED – US Treasury constant maturity (H.15)'
    add('US', 'United States', us_src, {'2Y': f.get('DGS2'), '5Y': f.get('DGS5'), '10Y': f.get('DGS10'), '30Y': f.get('DGS30')}, 'D')
    # Canadá (BoC Valet)
    try:
        ids = {'2Y': 'BD.CDN.2YR.DQ.YLD', '5Y': 'BD.CDN.5YR.DQ.YLD', '10Y': 'BD.CDN.10YR.DQ.YLD', '30Y': 'BD.CDN.LONG.DQ.YLD'}
        d = get_json(f"https://www.bankofcanada.ca/valet/observations/{','.join(ids.values())}/json?start_date={start}")['observations']
        ser = {t: pd.Series({pd.Timestamp(o['d']): float(o[i]['v']) for o in d if i in o and o[i].get('v') not in (None, '')}) for t, i in ids.items()}
        add('CA', 'Canada', 'Bank of Canada – Valet API (benchmark bond yields; 30Y = long-term benchmark)', ser, 'D')
    except Exception as e: print('wb CA', e)
    # Alemanha (Bundesbank – curva de juros dos títulos federais)
    try:
        ser = {}
        for t, k in [('2Y', 'R02XX'), ('5Y', 'R05XX'), ('10Y', 'R10XX'), ('30Y', 'R30XX')]:
            r = get(f'https://api.statistiken.bundesbank.de/rest/data/BBSIS/D.I.ZAR.ZI.EUR.S1311.B.A604.{k}.R.A.A._Z._Z.A?format=csv&startPeriod={start}')
            vals = {}
            for ln in r.text.splitlines():
                m = re.match(r'^(\d{4}-\d\d-\d\d);(-?\d+(?:,\d+)?);', ln)
                if m: vals[pd.Timestamp(m.group(1))] = float(m.group(2).replace(',', '.'))
            ser[t] = pd.Series(vals)
        add('DE', 'Germany', 'Deutsche Bundesbank – yields on Federal securities derived from the term structure (BBSIS)', ser, 'D')
    except Exception as e: print('wb DE', e)
    # Reino Unido (BoE – curva nominal zero-cupom)
    try:
        a = (TODAY - dt.timedelta(days=760)).strftime('%d/%b/%Y')
        r = get(f'https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom={a}&Dateto=now'
                '&SeriesCodes=IUDSNZC,IUDMNZC&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N')
        df = pd.read_csv(io.StringIO(r.text)); df['DATE'] = pd.to_datetime(df['DATE'], format='%d %b %Y')
        df = df.set_index('DATE')
        add('GB', 'United Kingdom', 'Bank of England – nominal zero-coupon gilt yields (5Y, 10Y)',
            {'5Y': df['IUDSNZC'], '10Y': df['IUDMNZC']}, 'D')
    except Exception as e: print('wb GB', e)
    # Japão (MoF)
    try:
        frames = []
        for u in ['https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/historical/jgbcme_all.csv',
                  'https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/jgbcme.csv']:
            r = get(u); txt = r.content.decode('utf-8', 'ignore').splitlines()
            df = pd.read_csv(io.StringIO('\n'.join(txt[1:])), na_values=['-']).dropna(subset=['Date'])
            df = df[df['Date'].astype(str).str.match(r'^\d{4}/\d{1,2}/\d{1,2}$')]
            df['Date'] = pd.to_datetime(df['Date'], format='%Y/%m/%d'); frames.append(df.set_index('Date'))
        df = pd.concat(frames); df = df[~df.index.duplicated(keep='last')].sort_index()
        df = df[df.index >= pd.Timestamp(start)].apply(pd.to_numeric, errors='coerce')
        add('JP', 'Japan', 'Ministry of Finance Japan – JGB interest rates (constant maturity)', {t: df[t] for t in TENORS if t in df}, 'D')
    except Exception as e: print('wb JP', e)
    # Austrália (RBA F2)
    try:
        r = get('https://www.rba.gov.au/statistics/tables/csv/f2-data.csv'); L = r.content.decode('utf-8', 'ignore').splitlines()
        hi = next(i for i, l in enumerate(L) if l.startswith('Series ID'))
        df = pd.read_csv(io.StringIO('\n'.join([L[hi]] + L[hi + 1:])))
        df['Series ID'] = pd.to_datetime(df['Series ID'], format='%d-%b-%Y', errors='coerce'); df = df.dropna(subset=['Series ID']).set_index('Series ID')
        df = df[df.index >= pd.Timestamp(start)].apply(pd.to_numeric, errors='coerce')
        add('AU', 'Australia', 'Reserve Bank of Australia – F2 government bond yields (interpolated)', {'2Y': df['FCMYGBAG2D'], '5Y': df['FCMYGBAG5D'], '10Y': df['FCMYGBAG10D']}, 'D')
    except Exception as e: print('wb AU', e)
    # Brasil (Tesouro Direto – LTN/NTN-F, interpoladas no prazo)
    try:
        h = td_history(800)
        acc = {d: {t: clean(br_pre_tenor(rows, y), 4) for t, y in [('2Y', 2), ('5Y', 5), ('10Y', 10)]} for d, rows in h.items()}
        ser = {t: pd.Series({pd.Timestamp(d): v.get(t) for d, v in acc.items()}, dtype=float) for t in ('2Y', '5Y', '10Y')}
        add('BR', 'Brazil (local, BRL)', 'Tesouro Direto (Tesouro Transparente) – fixed-rate LTN/NTN-F rates, linearly interpolated by maturity', ser, 'D')
    except Exception as e: print('wb BR', e)
    # Peru (BCRP, diário); se a API falhar, mantém o último dado publicado
    try: add('PE', 'Peru', BCRP_SRC, {'10Y': bcrp_daily(BCRP_PE10, start)}, 'D')
    except Exception as e:
        print('wb PE', e); pe = prev_country('wb.json', 'PE')
        if pe: countries.append(pe)
    # Demais países: OCDE, mensal. A API SDMX da própria OCDE é a fonte primária (o espelho do FRED atrasa e
    # parou de atualizar alguns países, ex.: Colômbia); fica a série mais recente das duas.
    s0 = (TODAY - dt.timedelta(days=900)).isoformat()
    try: o = oecd_lt([cc for cc, _, _ in OECD], s0[:7])
    except Exception as e: print('wb OECD SDMX', e); o = {}
    try: f = fred([i for cc, _, i in OECD if cc not in o], s0)   # FRED só para quem a OCDE não devolveu
    except Exception as e: print('wb OECD FRED', e); f = {}
    for cc, name, i in OECD:
        a, b = o.get(cc), f.get(i)
        if a is not None and len(a) and (b is None or not len(b) or a.index[-1] >= b.index[-1]): s, src = a, OECD_SRC
        elif b is not None and len(b): s, src = b, f'OECD Main Economic Indicators via FRED ({i}) – long-term government bond yield, monthly average'
        else: continue
        add(cc, name, src, {'10Y': s}, 'M')
    if len(countries) < 5: raise RuntimeError(f'só {len(countries)} países')
    save('wb.json', {'generated_at': now_iso(), 'tenors': TENORS, 'countries': countries, 
                     'note': 'D = daily series published by the central bank / treasury; M = monthly average (1D/1W blank; the latest month is published with a lag of a few weeks). '
                             'Brazil = local-currency fixed-rate curve from Tesouro Direto rates (may lag a few days), not USD bonds.',
                     'unavailable': ['AR', 'CN'],
                     'source': 'US Treasury (FRED fallback), Bank of Canada, Deutsche Bundesbank, Bank of England, MoF Japan, RBA, Tesouro Transparente, BCRP (Peru), OECD SDMX API (FRED fallback)'})

# =====================================================================================
# FOMC / Copom – datas e decisões
# =====================================================================================
MONTHS_EN = {m: i + 1 for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'])}

def parse_fomc_calendar(h):
    """Página federalreserve.gov/monetarypolicy/fomccalendars.htm → [{start, decision, sep, note}]."""
    out = []
    for m in re.finditer(r'<h4><a id="[^"]*">(\d{4}) FOMC Meetings</a></h4>', h):
        y = int(m.group(1)); nxt = h.find('FOMC Meetings</a></h4>', m.end()); blk = h[m.end(): nxt if nxt > 0 else len(h)]
        for r in re.finditer(r'fomc-meeting__month[^>]*>\s*<strong>([^<]+)</strong>.*?fomc-meeting__date[^>]*>([^<]+)<', blk, re.S):
            mon, dd = r.group(1).strip(), htmlmod.unescape(r.group(2)).strip()
            mons = [MONTHS_EN.get(x.strip()[:3].lower()) for x in mon.split('/')]
            if not mons[0]: continue
            note = ''
            if '(' in dd: note = dd[dd.index('(') + 1:].rstrip(')').strip(); dd = dd[:dd.index('(')].strip()
            sep = dd.endswith('*'); dd = dd.rstrip('*').strip()
            days = [int(x) for x in re.findall(r'\d+', dd)]
            if not days: continue
            m1 = mons[0]; m2 = mons[-1] if len(mons) > 1 else m1
            if len(days) > 1 and days[-1] >= days[0]: m2 = m1   # 'Apr/May 28-29' = 28 e 29 de abril; 'Apr/May 30-1' cruza o mês
            a = dt.date(y, m1, days[0]); b = dt.date(y, m2, days[-1]) if len(days) > 1 else a
            if b < a: b = dt.date(y + 1, m2, days[-1])
            out.append({'start': a.isoformat(), 'decision': b.isoformat(), 'sep': sep, 'note': note})
    out.sort(key=lambda x: x['decision'])
    return out

def step_changes(s):
    """Série diária de meta → lista de (data_efetiva, antes, depois)."""
    s = s.dropna(); out = []
    prev = None
    for d, v in s.items():
        if prev is not None and abs(v - prev) > 1e-9: out.append((d.date(), prev, float(v)))
        prev = float(v)
    return out

# Comunicado oficial do FOMC (federalreserve.gov). As séries diárias da meta (FRED DFEDTARU/L, API do NY Fed) só mostram a
# faixa nova a partir do dia em que ela vale (o dia seguinte à decisão) e são publicadas com 1 dia útil de atraso; a observação
# do próprio dia da decisão ainda traz a faixa antiga. Enquanto a série não tem um dia depois da decisão, a faixa decidida vem
# do comunicado; se ele também falhar, a reunião aparece como decidida sem faixa ("—"), nunca com a faixa antiga.
FED_STATEMENT = 'https://www.federalreserve.gov/newsevents/pressreleases/monetary{ymd}a.htm'
_FRAC = {'1/8': .125, '1/4': .25, '3/8': .375, '1/2': .5, '5/8': .625, '3/4': .75, '7/8': .875}

def _fed_num(x):
    """'4' → 4.0; '4-1/4' → 4.25; '3/4' → 0.75; '1-3/4' → 1.75."""
    x = x.strip().replace('\u2011', '-').replace('\u2010', '-')
    m = re.fullmatch(r'(\d+)(?:-(\d/\d))?', x)
    if m: return float(m.group(1)) + (_FRAC.get(m.group(2), 0) if m.group(2) else 0)
    if x in _FRAC: return _FRAC[x]
    return None

def parse_fed_statement(h):
    """HTML do comunicado do FOMC → (lower, upper) da faixa decidida, ou None se a frase não for reconhecida."""
    t = re.sub(r'\s+', ' ', htmlmod.unescape(re.sub(r'<[^>]+>', ' ', h)))
    m = re.search(r'target range for the federal funds rate (?:at|to|by [^.]*? to) ([\d/-]+) to ([\d/-]+) percent', t)
    if not m: return None
    lo, up = _fed_num(m.group(1)), _fed_num(m.group(2))
    if lo is None or up is None or not (0 <= lo < up <= 25): return None
    return lo, up

def fed_statement_range(decision):
    try: return parse_fed_statement(get(FED_STATEMENT.format(ymd=decision.replace('-', '')), tries=3, timeout=30).text)
    except Exception as e: print('fomc statement', decision, e); return None

def fomc_decisions(meets, upper, lower, statement=fed_statement_range):
    """Associa a cada reunião passada a faixa decidida: série diária da meta quando ela já tem um dia depois da decisão
    (mudança efetiva até 7 dias após); senão, o comunicado oficial do dia."""
    ch = step_changes(upper)
    out = []
    for mt in meets:
        d = dt.date.fromisoformat(mt['decision']); r = dict(mt)
        if d <= TODAY:
            after_u = upper[upper.index <= pd.Timestamp(d + dt.timedelta(days=7))] if len(upper) else upper
            before_u = upper[upper.index < pd.Timestamp(dt.date.fromisoformat(mt['start']))] if len(upper) else upper
            after_l = lower[lower.index <= pd.Timestamp(d + dt.timedelta(days=7))] if len(lower) else lower
            if len(after_u) and len(before_u) and after_u.index[-1] > pd.Timestamp(d):
                u1, u0 = float(after_u.iloc[-1]), float(before_u.iloc[-1])
                r.update({'decided': True, 'upper': u1, 'lower': float(after_l.iloc[-1]) if len(after_l) else None, 'change_bp': round((u1 - u0) * 100)})
            else:
                rng = statement(mt['decision']) if (TODAY - d).days <= 14 else None
                if rng:
                    u0 = float(before_u.iloc[-1]) if len(before_u) else None
                    r.update({'decided': True, 'upper': rng[1], 'lower': rng[0], 'change_bp': round((rng[1] - u0) * 100) if u0 is not None else None,
                              'from_statement': True})
                else: r['decided'] = d < TODAY
        else: r['decided'] = False
        out.append(r)
    # mudanças fora de reuniões agendadas (ex.: 2020) entram como "unscheduled"
    sched = {mt['decision'] for mt in meets}
    for d, a, b in ch:
        if not any(abs((d - dt.date.fromisoformat(x)).days) <= 7 for x in sched) and str(d) >= (meets[0]['start'] if meets else '9999'):
            out.append({'start': d.isoformat(), 'decision': d.isoformat(), 'sep': False, 'note': 'unscheduled (rate change)', 'decided': True,
                        'upper': b, 'lower': None, 'change_bp': round((b - a) * 100)})
    out.sort(key=lambda x: x['decision'])
    return out

def copom_history():
    d = get_json('https://www.bcb.gov.br/api/servico/sitebcb/historicotaxasjuros')['conteudo']
    out = []
    for r in d:
        dd = dt.datetime.fromisoformat(r['DataReuniaoCopom'].replace('Z', '+00:00')).astimezone(TZ).date()
        out.append({'n': int(r['NumeroReuniaoCopom']), 'decision': dd.isoformat(), 'selic': r['MetaSelic'], 'extra': bool(r.get('ReuniaoExtraordinaria')),
                    'bias': None if r.get('Vies') in (None, 'n/a') else r['Vies']})
    out.sort(key=lambda x: (x['decision'], x['n']))
    for i, r in enumerate(out):
        r['change_bp'] = round((r['selic'] - out[i - 1]['selic']) * 100) if i and r['selic'] is not None and out[i - 1]['selic'] is not None else None
    return out

def fomc():
    from build_rates import copom_calendar
    h = get('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm').text
    meets = [m for m in parse_fomc_calendar(h) if m['decision'] >= '2021-01-01']
    if len(meets) < 8: raise RuntimeError('calendário do FOMC não reconhecido')
    f = fred(['DFEDTARU', 'DFEDTARL', 'DFF'], '2020-06-01')
    fed_src = 'FRED DFEDTARU/DFEDTARL (target range), DFF (effective rate)'
    if len(f) < 3:
        try: f = nyfed_effr('2020-06-01'); fed_src = 'Federal Reserve Bank of New York – EFFR API (effective rate and target range, business days)'
        except Exception as e: print('fomc nyfed', e)
    fed = fomc_decisions(meets, f.get('DFEDTARU', pd.Series(dtype=float)), f.get('DFEDTARL', pd.Series(dtype=float)))
    tu = clean(f['DFEDTARU'].iloc[-1], 2) if 'DFEDTARU' in f else None
    tl = clean(f['DFEDTARL'].iloc[-1], 2) if 'DFEDTARL' in f else None
    tser = pts(f['DFEDTARU'][f['DFEDTARU'].index >= pd.Timestamp('2021-01-01')].resample('W').last().dropna(), 2) if 'DFEDTARU' in f else []
    # decisão mais nova que a série diária (faixa do comunicado): vale a partir do dia seguinte à decisão
    st = [m for m in fed if m.get('from_statement') and m.get('upper') is not None]
    if st:
        m = st[-1]; tu, tl = m['upper'], m['lower']
        eff = (dt.date.fromisoformat(m['decision']) + dt.timedelta(days=1)).isoformat()
        tser = [p for p in tser if p[0] < eff] + [[eff, tu]]
    out = {'generated_at': now_iso(), 'fed': {'meetings': fed, 'target_upper': tu, 'target_lower': tl,
                                               'effr': clean(f['DFF'].iloc[-1], 2) if 'DFF' in f else None,
                                               'effr_date': f['DFF'].index[-1].strftime('%Y-%m-%d') if 'DFF' in f else None,
                                               'target_series': tser}}
    try:
        hist = copom_history()
        cal = copom_calendar(TODAY.year - 1, TODAY.year + 1)
        past = {r['decision']: r for r in hist}
        rows = [dict(r, decided=True, start=None, label=None) for r in hist if r['decision'] >= '2021-01-01']
        for c in cal:
            if c['decision'] in past:
                for r in rows:
                    if r['decision'] == c['decision']: r['start'] = c['start']; r['label'] = c['label']
            elif c['decision'] >= TODAY.isoformat():
                rows.append({'n': None, 'decision': c['decision'], 'start': c['start'], 'label': c['label'], 'selic': None, 'change_bp': None, 'decided': False, 'extra': False})
        rows.sort(key=lambda x: x['decision'])
        out['copom'] = {'meetings': rows, 'selic': hist[-1]['selic'], 'selic_date': hist[-1]['decision']}
    except Exception as e:
        print('copom', e); prev = load_prev('fomc.json') or {}
        if prev.get('copom'): out['copom'] = prev['copom']
    out['source'] = (f'Federal Reserve – FOMC meeting calendar and statements (federalreserve.gov); {fed_src}; '
                     'BCB – Copom rate history and meeting calendar (bcb.gov.br)')
    save('fomc.json', out)

# =====================================================================================
# WIRP – probabilidades implícitas por reunião
# =====================================================================================
def move_probs(move_bp, step_bp=25.0):
    """Converte movimento implícito (pb) em probabilidades entre os dois múltiplos de 25 pb adjacentes.
    Ex.: −37 pb → 52% de −25 pb e 48% de −50 pb."""
    if move_bp is None: return []
    lo = math.floor(move_bp / step_bp) * step_bp; hi = lo + step_bp
    p_hi = (move_bp - lo) / step_bp
    out = [{'move_bp': round(lo), 'prob': round((1 - p_hi) * 100, 1)}, {'move_bp': round(hi), 'prob': round(p_hi * 100, 1)}]
    return [o for o in out if o['prob'] > 0.05]

ZQ_MONTHS = 'FGHJKMNQUVXZ'
def zq_ticker(y, m): return f'ZQ{ZQ_MONTHS[m - 1]}{y % 100:02d}.CBT'

def days_in_month(y, m): return ((dt.date(y + (m == 12), m % 12 + 1, 1)) - dt.date(y, m, 1)).days

def fed_implied(meetings, avg_rate, effr0):
    """Método dos futuros de Fed Funds (como no CME FedWatch, simplificado):
    avg_rate: {(ano, mês): média implícita da EFFR no mês = 100 − preço}.
    Para cada reunião, taxa pós-reunião = média do mês seguinte (se ele não tem reunião) ou
    (média_mês·N − taxa_pré·d) / (N − d), com d = dias do mês antes da vigência (dia seguinte à decisão)."""
    months_with = {(dt.date.fromisoformat(m).year, dt.date.fromisoformat(m).month) for m in meetings}
    out = []; pre = effr0
    for ms in meetings:
        d = dt.date.fromisoformat(ms); y, m = d.year, d.month
        N = days_in_month(y, m); k = d.day  # vigência no dia seguinte: d dias à taxa anterior
        nxt = (y + (m == 12), m % 12 + 1)
        post, how = None, None
        if nxt not in months_with and nxt in avg_rate: post, how = avg_rate[nxt], zq_ticker(*nxt)
        elif (y, m) in avg_rate and N - k > 0: post, how = (avg_rate[(y, m)] * N - pre * k) / (N - k), zq_ticker(y, m)
        if post is None: break
        mv = (post - pre) * 100; cum = (post - effr0) * 100
        out.append({'decision': ms, 'contract': how, 'implied': round(post, 4), 'move_bp': round(mv, 1), 'cum_bp': round(cum, 1),
                    'n_moves': round(cum / 25, 3), 'pct_move': round(mv / 25 * 100, 1), 'probs': move_probs(mv)})
        pre = post
    return out

def wirp_start_rate(effr, effr_date, avg_cur, has_meet_now, done):
    """Taxa de partida do caminho implícito dos EUA.
    - Reunião deste mês já decidida (done) e EFFR publicada ainda de antes dela: taxa implícita no resto do mês,
      (média_mês·N − EFFR·d)/(N − d), d = dia da decisão (a nova faixa vale no dia seguinte); sem o contrato do mês,
      EFFR + mudança decidida. Se a EFFR já é de depois da decisão, ela mesma.
    - Reunião deste mês ainda por vir: EFFR publicada. Sem reunião no mês: média implícita do mês corrente."""
    if done is not None:
        d = dt.date.fromisoformat(done['decision'])
        if effr is None: return None
        if effr_date and effr_date > done['decision']: return effr
        N = days_in_month(d.year, d.month)
        if avg_cur is not None and N - d.day > 0: return (avg_cur * N - effr * d.day) / (N - d.day)
        return effr + done['change_bp'] / 100 if done.get('change_bp') is not None else None
    if has_meet_now or avg_cur is None: return effr
    return avg_cur

def wirp():
    out = {'generated_at': now_iso()}
    cd = load_out('cdie.json')
    if cd and cd.get('path'):
        meet = []
        for p in cd['path']:
            meet.append({'label': p['label'], 'decision': p['decision'], 'contract': p.get('contract'), 'implied_cdi': p.get('cdi'), 'implied': p.get('selic'),
                         'move_bp': p.get('move_bp'), 'cum_bp': p.get('cum_bp'), 'n_moves': round(p['cum_bp'] / 25, 3) if p.get('cum_bp') is not None else None,
                         'pct_move': round(p['move_bp'] / 25 * 100, 1) if p.get('move_bp') is not None else None, 'probs': move_probs(p.get('move_bp')),
                         'focus': (p.get('focus') or {}).get('median')})
        out['br'] = {'ref_date': cd['ref_date'], 'target': cd.get('selic'), 'effective': cd.get('cdi'), 'meetings': meet,
                     'history': [{'date': h['date'], 'next': h.get('next'), 'next_move_bp': h.get('next_move_bp'), 'cum_12m_bp': h.get('cum_12m_bp')} for h in cd.get('history', [])],
                     'instrument': 'DI1 futures (B3)', 'source': 'B3 DI1 settlement rates → flat-forward CDI per Copom meeting (cdie.json); Selic = CDI + spread (Selic − CDI today)'}
    # EUA: futuros de Fed Funds (Yahoo, CBOT ZQ)
    try:
        import yfinance as yf
        fm = load_out('fomc.json') or {}
        meets = [m['decision'] for m in (fm.get('fed') or {}).get('meetings', []) if m['decision'] >= TODAY.isoformat()][:8]
        if not meets: raise RuntimeError('sem calendário do FOMC (fomc.json)')
        tick = []; y, m = TODAY.year, TODAY.month
        for _ in range(16): tick.append(zq_ticker(y, m)); y, m = y + (m == 12), m % 12 + 1
        raw = yf.download(tick, period='10d', auto_adjust=False, progress=False, group_by='ticker')
        avg, px, asof = {}, [], None
        for t in tick:
            try: c = raw[t]['Close'].dropna()
            except Exception: continue
            if not len(c): continue
            mm = ZQ_MONTHS.index(t[2]) + 1; yy = 2000 + int(t[3:5])
            avg[(yy, mm)] = 100 - float(c.iloc[-1]); asof = max(asof or c.index[-1], c.index[-1])
            px.append({'ticker': t, 'month': f'{yy}-{mm:02d}', 'price': clean(c.iloc[-1], 4), 'implied': clean(100 - float(c.iloc[-1]), 4), 'date': c.index[-1].strftime('%Y-%m-%d')})
        if len(avg) < 4: raise RuntimeError(f'só {len(avg)} contratos ZQ')
        effr = (fm.get('fed') or {}).get('effr')
        cur = (TODAY.year, TODAY.month)
        has_meet_now = any(dt.date.fromisoformat(x).month == TODAY.month and dt.date.fromisoformat(x).year == TODAY.year for x in meets)
        done_now = [m for m in (fm.get('fed') or {}).get('meetings', []) if m.get('decided') and m['decision'] < TODAY.isoformat()
                    and m['decision'][:7] == TODAY.isoformat()[:7]]
        effr0 = wirp_start_rate(effr, (fm.get('fed') or {}).get('effr_date'), avg.get(cur), has_meet_now, done_now[-1] if done_now else None)
        out['us'] = {'ref_date': asof.strftime('%Y-%m-%d') if asof is not None else None, 'target_lower': fm['fed'].get('target_lower'), 'target_upper': fm['fed'].get('target_upper'),
                     'effective': effr, 'effective_date': (fm.get('fed') or {}).get('effr_date'), 'start_rate': round(effr0, 4) if effr0 is not None else None,
                     'meetings': fed_implied(meets, avg, effr0) if effr0 is not None else [], 'contracts': px,
                     'instrument': '30-day Fed Funds futures (CBOT ZQ)', 'source': 'Yahoo Finance (ZQ contracts, delayed daily close); FRED DFF; federalreserve.gov FOMC calendar'}
    except Exception as e:
        print('wirp us', e)
    if not out.get('br') and not out.get('us'): raise RuntimeError('sem dados para WIRP')
    out['method'] = ('Implied move per meeting = change in the implied overnight rate after the meeting. Probabilities split the move between the two adjacent '
                     '25 bp outcomes (e.g. −37 bp → 52% −25 bp / 48% −50 bp). #moves = cumulative move ÷ 25 bp. Risk premia are ignored.')
    save('wirp.json', out)

# =====================================================================================
# TAYL – regra de Taylor (dados; o cálculo com parâmetros fica no cliente)
# =====================================================================================
CMN_TARGET = {2005: 4.5, 2006: 4.5, 2007: 4.5, 2008: 4.5, 2009: 4.5, 2010: 4.5, 2011: 4.5, 2012: 4.5, 2013: 4.5, 2014: 4.5, 2015: 4.5, 2016: 4.5,
              2017: 4.5, 2018: 4.5, 2019: 4.25, 2020: 4.0, 2021: 3.75, 2022: 3.5, 2023: 3.25, 2024: 3.0}

def br_target(y): return CMN_TARGET.get(y, 3.0 if y > 2024 else None)

def monthly(s, how='last'):
    s = s.dropna()
    if not len(s): return s
    r = s.resample('MS')
    return r.last() if how == 'last' else r.mean()

def yoy(s):
    s = s.dropna(); return (s / s.shift(12) - 1) * 100

def frame_rows(cols):
    df = pd.DataFrame(cols).sort_index()
    return [{'date': i.strftime('%Y-%m'), **{k: clean(v, 3) for k, v in r.items()}} for i, r in df.iterrows()]

def tayl_meta(out):
    """Faixa vigente do Fed, próximas reuniões e pesquisa do Copom, a partir de fomc.json/cdie.json (os mesmos das telas FOMC/CDIE)."""
    fm = load_out('fomc.json') or {}
    fed = fm.get('fed') or {}
    fu = [m for m in fed.get('meetings', []) if m['decision'] >= TODAY.isoformat() and not m.get('decided')]
    cu = [m for m in (fm.get('copom') or {}).get('meetings', []) if m['decision'] >= TODAY.isoformat() and not m.get('decided')]
    cd = load_out('cdie.json') or {}
    if 'us' in out:
        if fed.get('target_upper') is not None:
            out['us']['policy_now'] = fed['target_upper']; out['us']['policy_now_lower'] = fed.get('target_lower')
        out['us']['next_meeting'] = fu[0]['decision'] if fu else None
    if 'br' in out:
        cp = fm.get('copom') or {}
        if cp.get('selic') is not None: out['br']['policy_now'] = cp['selic']
        out['br']['next_meeting'] = cu[0]['decision'] if cu else None
        p = next((p for p in cd.get('path', []) if cu and p['decision'] == cu[0]['decision']), None)
        out['br']['survey'] = {'median': p['focus'].get('median'), 'date': p['focus'].get('date'), 'n': p['focus'].get('n')} if p and p.get('focus') else None
    return out

def usmm_band(u, fed):
    """Faixa-alvo do USMM (série diária publicada com 1 dia útil de atraso): acrescenta a faixa decidida no comunicado
    quando ela vale a partir de uma data posterior ao último ponto (só datas até hoje)."""
    st = [m for m in fed.get('meetings', []) if m.get('from_statement') and m.get('upper') is not None and m.get('lower') is not None]
    band = u.get('band') or []
    if not st or not band: return u
    m = st[-1]; eff = (dt.date.fromisoformat(m['decision']) + dt.timedelta(days=1)).isoformat()
    if eff > band[-1][0] and eff <= TODAY.isoformat():
        u['band'] = band + [[eff, m['lower'], m['upper']]]
    return u

def fomc_sync():
    """Etapa leve depois de FOMC/CDIE: o tayl.json vem do slow.yml (semanal) e o usmm.json sai antes do FOMC na fase 1;
    aqui a faixa vigente do Fed e as próximas reuniões são atualizadas para TAYL e USMM não mostrarem uma reunião que já passou."""
    fed = (load_out('fomc.json') or {}).get('fed') or {}
    t = load_out('tayl.json')
    if t: save('tayl.json', tayl_meta(t))
    else: print('fomc_sync: sem tayl.json publicado')
    u = load_out('usmm.json')
    if u: save('usmm.json', usmm_band(u, fed))

def tayl():
    from build_markets import sgs
    out = {'generated_at': now_iso()}
    f = fred(['FEDFUNDS', 'DFEDTARU', 'PCEPILFE', 'CPIAUCSL', 'UNRATE', 'NROU', 'GDPC1', 'GDPPOT', 'FEDTARMDLR'], '1999-01-01')
    if 'FEDFUNDS' in f:
        q = lambda k: f[k].resample('MS').ffill() if k in f else pd.Series(dtype=float)
        gap = ((f['GDPC1'] / f['GDPPOT'].reindex(f['GDPC1'].index) - 1) * 100).dropna() if 'GDPC1' in f and 'GDPPOT' in f else pd.Series(dtype=float)
        rows = frame_rows({'rate': f['FEDFUNDS'], 'core_pce': yoy(f['PCEPILFE']) if 'PCEPILFE' in f else None, 'cpi': yoy(f['CPIAUCSL']) if 'CPIAUCSL' in f else None,
                           'unemp': f.get('UNRATE'), 'nairu': q('NROU').reindex(f['FEDFUNDS'].index).ffill() if 'NROU' in f else None,
                           'gap': gap.resample('MS').ffill().reindex(f['FEDFUNDS'].index).ffill() if len(gap) else None})
        rows = [r for r in rows if r['date'] >= '2000-01']
        lr = f.get('FEDTARMDLR')
        out['us'] = {'rows': rows, 'policy_now': clean(f['DFEDTARU'].iloc[-1], 2) if 'DFEDTARU' in f else None,
                     'policy_now_lower': None, 'pi_target': 2.0, 'longrun_ffr': clean(lr.iloc[-1], 3) if lr is not None and len(lr) else None,
                     'longrun_date': lr.index[-1].strftime('%Y-%m-%d') if lr is not None and len(lr) else None,
                     'source': 'FRED: FEDFUNDS (effective, monthly avg), DFEDTARU (target upper), PCEPILFE (core PCE), CPIAUCSL, UNRATE, NROU (CBO NAIRU), GDPC1/GDPPOT (CBO output gap), FEDTARMDLR (FOMC SEP longer-run median)'}
    try:
        st = dt.date(2001, 1, 1)
        sel = pd.Series({pd.Timestamp(d): v for d, v in sgs(432, st) if d <= TODAY})
        ipca12 = pd.Series({pd.Timestamp(d): v for d, v in sgs(13522, st)})
        un = pd.Series({pd.Timestamp(d): v for d, v in sgs(24369, dt.date(2012, 1, 1))})
        # Focus: IPCA esperado 12 meses à frente (suavizado), média mensal das medianas diárias
        u = (OL + 'ExpectativasMercadoInflacao12Meses?' + urllib.parse.urlencode({'$top': 10000, '$format': 'json', '$orderby': 'Data desc',
             '$filter': "Indicador eq 'IPCA' and Suavizada eq 'S' and baseCalculo eq 0 and Data ge '2005-01-01'", '$select': 'Data,Mediana'}, quote_via=urllib.parse.quote))
        ex = pd.Series({pd.Timestamp(r['Data']): r['Mediana'] for r in get_json(u)['value']}).sort_index()
        rows = frame_rows({'rate': monthly(sel), 'ipca12': ipca12.resample('MS').last(), 'exp12': monthly(ex, 'mean'), 'unemp': un.resample('MS').last()})
        for r in rows: r['target'] = br_target(int(r['date'][:4]))
        rows = [r for r in rows if r['date'] >= '2005-01']
        fo = load_out('focus.json') or {}
        lr = {}
        for ind in ('Selic', 'IPCA'):
            snap = ((fo.get('indicators') or {}).get(ind) or {}).get('snap') or {}
            if snap:
                y = max(snap); lr[ind] = {'year': y, 'median': snap[y].get('median')}
        rstar = clean(lr['Selic']['median'] - lr['IPCA']['median'], 2) if lr.get('Selic') and lr.get('IPCA') and lr['Selic']['median'] is not None and lr['IPCA']['median'] is not None else None
        out['br'] = {'rows': rows, 'policy_now': clean(sel.iloc[-1], 2), 'pi_target': 3.0, 'focus_longrun': lr, 'rstar_focus': rstar,
                     'source': 'BCB SGS 432 (Selic target), 13522 (IPCA 12m), 24369 (PNAD unemployment); Focus/Olinda (IPCA expected 12m ahead, smoothed; long-run Selic and IPCA); CMN inflation targets'}
    except Exception as e:
        print('tayl br', e)
    tayl_meta(out)
    if 'us' not in out and 'br' not in out: raise RuntimeError('sem dados')
    out['method'] = ('Taylor = r* + π + α·(π − π*) + β·gap. Gap = output gap (US) or Okun × (NAIRU − unemployment). '
                     'With inertia ρ: rate = ρ·previous policy rate + (1 − ρ)·Taylor. Parameters are user inputs; defaults follow Taylor (1993): α = β = 0.5.')
    save('tayl.json', out)

# =====================================================================================
# ECO – calendário econômico (BR: IBGE + BCB; EUA: BEA + Census + FOMC)
# =====================================================================================
IBGE_MAP = [  # (regex no título, id da série, nome EN, unidade, nome PT, importância 1–3)
    (r'Amplo 15', 'ipca15', 'IPCA-15 MoM', '%', 'IPCA-15 (var. mensal)', 3),
    (r'Pre[çc]os ao Consumidor Amplo$', 'ipca', 'IPCA MoM', '%', 'IPCA (var. mensal)', 3),
    (r'Amostra de Domic[ií]lios Cont[ií]nua Mensal', 'desemprego', 'Unemployment rate (PNAD, 3-mo)', '%', 'Taxa de desemprego (PNAD, trimestre móvel)', 3),
    (r'Industrial Mensal.*F[ií]sica - Brasil', 'pim', 'Industrial production MoM (sa)', '%', 'Produção industrial (var. mensal, dessaz.)', 2),
    (r'Mensal de Com[ée]rcio$', 'pmc', 'Retail sales MoM (sa)', '%', 'Vendas no varejo (var. mensal, dessaz.)', 2),
    (r'Mensal de Servi[çc]os$', 'pms', 'Services volume MoM (sa)', '%', 'Volume de serviços (var. mensal, dessaz.)', 2),
    (r'Contas Nacionais Trimestrais', 'pib_qq', 'GDP QoQ (sa)', '%', 'PIB (var. trimestral, dessaz.)', 3),
]
IBGE_EN = {'Índice de Preços ao Produtor': 'Producer prices (IPP)', 'Levantamento Sistemático da Produção Agrícola': 'Crop production survey (LSPA)',
           'Pesquisa Nacional por Amostra de Domicílios Contínua Trimestral': 'PNAD quarterly labour survey', 'Sistema Nacional de Pesquisa de Custos e Índices da Construção Civil': 'Construction costs (SINAPI)',
           'Índice Nacional de Preços ao Consumidor': 'INPC consumer prices', 'Pesquisa Industrial Mensal Produção Física - Regional': 'Industrial production – regional',
           'Pesquisa Mensal de Serviços - Regional': 'Services survey – regional',
           'Pesquisa Industrial Mensal: Produção Física - Regional': 'Industrial production – regional',
           'Pesquisas Trimestrais do Abate de Animais, do Leite, do Couro e da Produção de Ovos de Galinha': 'Quarterly livestock surveys (slaughter, milk, hides, eggs)',
           'Índice de Preços ao Produtor - Indústrias Extrativas e de Transformação': 'Producer prices (IPP) – mining & manufacturing',
           'Prognóstico da Safra': 'Crop forecast', 'Pesquisa de Estoques': 'Grain stocks survey'}

# Calendário do IBGE: desde out/2026 a API não aceita conexão dos runners do GitHub Actions (ConnectTimeout).
# Ordem: API (3 tentativas com espera crescente, connect 10 s) → itens guardados (QT_CACHE ou data/ibge_calendar.json,
# restaurado do último site publicado) → semente versionada pipeline/data/ibge_calendar_seed.json (calendário oficial
# do IBGE, gerado por pipeline/refresh_ibge_seed.py numa máquina que alcança a API). O que for usado é regravado em
# data/ibge_calendar.json, para o próximo build herdar o último calendário bom. Assim uma falha nunca esvazia o Brasil.
# O navegador ainda completa a agenda direto na API (CORS aberto) se, mesmo assim, o JSON vier sem o IBGE.
IBGE_CAL = 'ibge_calendar.json'
IBGE_SEED = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data', 'ibge_calendar_seed.json')
IBGE_TRIES, IBGE_TIMEOUT = 3, (10, 40)

def _ibge_candidates():
    out = []
    for p in (os.path.join(CACHE, IBGE_CAL), os.path.join(OUT, IBGE_CAL), IBGE_SEED):
        try:
            with open(p, encoding='utf-8') as f: c = json.load(f)
            if c.get('items'): out.append(c)
        except Exception: pass
    return out

def _ibge_pick(cands, a, b):
    """Prefere o calendário que cobre [a, b] inteiro; entre esses, o buscado por último. Sem cobertura total: o mais recente."""
    if not cands: return None
    full = [c for c in cands if c.get('from', '9999') <= a.isoformat() and c.get('to', '0000') >= b.isoformat()]
    return max(full or cands, key=lambda c: c.get('fetched_at', ''))

def _ibge_write(c):
    for p in (os.path.join(CACHE, IBGE_CAL), os.path.join(OUT, IBGE_CAL)):
        try:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, 'w', encoding='utf-8') as f: json.dump(c, f, ensure_ascii=False, separators=(',', ':'))
        except Exception as e: print('ibge cache', e)

def ibge_events(a, b, fetch=None):
    """(itens, fetched_at do cache ou None se veio da API). Busca uma janela maior (a−7d, b+21d) para o cache cobrir a semana."""
    fa, fb = a - dt.timedelta(days=7), b + dt.timedelta(days=21)
    u = f'https://servicodados.ibge.gov.br/api/v3/calendario/?qtd=1000&de={fa:%m-%d-%Y}&ate={fb:%m-%d-%Y}'
    try:
        d = fetch(u) if fetch else get(u, tries=IBGE_TRIES, timeout=IBGE_TIMEOUT).json()
        items = d.get('items', [])
        if not items: raise RuntimeError('calendário IBGE vazio')
        _ibge_write({'fetched_at': now_iso(), 'from': fa.isoformat(), 'to': fb.isoformat(), 'source': u, 'items': items})
        return items, None
    except Exception as e:
        c = _ibge_pick(_ibge_candidates(), a, b)
        if not c: raise
        print(f'eco ibge: API falhou ({e!r}); usando {"a semente" if c.get("seed") else "o cache"} de {c["fetched_at"]} ({c.get("from")}..{c.get("to")})')
        _ibge_write(c)
        return c['items'], c['fetched_at']

def ref_key(y, m): return f'{y:04d}{m:02d}' if y and m else None

def prev_key(key, quarterly=False):
    """'202601' → '202512' (mensal) ou '202504' (trimestral, YYYYQQ)."""
    y, p = int(key[:4]), int(key[4:])
    n = 4 if quarterly else 12
    return f'{y - 1:04d}{n:02d}' if p == 1 else f'{y:04d}{p - 1:02d}'

def ibge_rows(items, sidra, sgs433, focus_m):
    """items: itens do calendário IBGE; sidra: {id: {'YYYYMM': valor}}; sgs433: {'YYYYMM': valor}; focus_m: {'MM/YYYY': [(data, mediana)]}."""
    out = []
    for it in items:
        if it.get('tipo_id') != 1: continue
        t = (it.get('titulo') or '').strip()
        when = dt.datetime.strptime(it['data_divulgacao'], '%d/%m/%Y %H:%M:%S').replace(tzinfo=dt.timezone.utc).astimezone(TZ)
        y, m = it.get('ano_referencia_inicio'), it.get('mes_referencia_inicio')
        if it.get('ano_referencia_fim') and it.get('mes_referencia_fim'): y, m = it['ano_referencia_fim'], it['mes_referencia_fim']
        key = ref_key(y, m)
        quarterly = bool(re.search(r'Contas Nacionais Trimestrais', t))
        qkey = f'{y:04d}{(m - 1) // 3 + 1:02d}' if key and quarterly else None
        r = {'country': 'BR', 'time': when.isoformat(timespec='minutes'), 'event': t, 'period': (f'Q{(m - 1) // 3 + 1}/{y}' if quarterly else f'{m:02d}/{y}') if key else None, 'agency': 'IBGE',
             'survey': None, 'actual': None, 'prior': None, 'unit': None, 'key': False, 'event_pt': t, 'tier': 1, 'src': 'ibge'}
        for pat, sid, name, unit, pt, tier in IBGE_MAP:
            if re.search(pat, t):
                r.update({'event': name, 'event_pt': pt, 'tier': tier, 'unit': unit, 'key': tier >= 3, 'series': sid})
                ser = sgs433 if sid == 'ipca' else sidra.get(sid, {})
                if qkey: key = qkey
                if key and ser:
                    if key in ser and when.date() <= TODAY: r['actual'] = ser[key]
                    r['prior'] = ser.get(prev_key(key, bool(qkey)))
                if sid == 'ipca' and key:
                    fm = focus_m.get(f'{m:02d}/{y}') or []
                    fm = [v for d0, v in fm if d0 <= when.date().isoformat()]
                    if fm: r['survey'] = fm[-1]
                break
        else:
            r['event'] = next((v for k, v in IBGE_EN.items() if t == k or t.startswith(k + ':') or t.startswith(k + ' (')), t)
        out.append(r)
    return out

def parse_ics(txt):
    txt = re.sub(r'\r?\n[ \t]', '', txt)  # desdobra linhas
    ev = []
    for blk in txt.split('BEGIN:VEVENT')[1:]:
        s = re.search(r'\nSUMMARY[^:]*:(.*)', blk); d = re.search(r'\nDTSTART[^:]*:(\d{8}T\d{6}Z?)', blk)
        if not s or not d: continue
        v = d.group(1)
        t = dt.datetime.strptime(v[:15], '%Y%m%dT%H%M%S')
        t = t.replace(tzinfo=dt.timezone.utc) if v.endswith('Z') else t.replace(tzinfo=NY)
        ev.append({'summary': s.group(1).replace('\\,', ',').replace('\\;', ';').strip(), 'time': t})
    return ev

def parse_census(h):
    out = []
    i = h.find('id="calendar"')
    for r in re.finditer(r'<tr[^>]*>\s*<td[^>]*>\s*<a[^>]*>([^<]+)</a>\s*</td>\s*<td[^>]*>([^<]+)</td>\s*<td>([^<]+)</td>\s*<td>([^<]+)</td>', h[i:]):
        name, day, tm, per = [htmlmod.unescape(x).strip() for x in r.groups()]
        try: t = dt.datetime.strptime(f'{day} {tm}', '%B %d, %Y %I:%M %p').replace(tzinfo=NY)
        except Exception: continue
        out.append({'summary': name, 'time': t, 'period': per})
    return out

US_MAP = [  # (regex, série FRED, nome EN, transformação, unidade, nome PT, importância)
    (r'^Gross Domestic Product(?! by)|^GDP \(', 'A191RL1Q225SBEA', 'GDP QoQ annualized', 'level', '%', 'PIB (var. trimestral anualizada)', 3),
    (r'^Personal Income and Outlays', 'PCEPILFE', 'Core PCE price index YoY', 'yoy', '%', 'Núcleo do PCE (var. em 12 meses)', 3),
    (r'International Trade in Goods and Services', 'BOPGSTB', 'Trade balance', 'level_bn', 'US$ bn', 'Balança comercial', 2),
    (r'Advance Monthly Sales for Retail|Advance Monthly Retail', 'RSAFS', 'Retail sales MoM', 'mom', '%', 'Vendas no varejo (var. mensal)', 3),
    (r'New Residential Construction', 'HOUST', 'Housing starts (SAAR, k)', 'level', 'k', 'Início de construções residenciais (anualizado, mil)', 2),
    (r'New Residential Sales', 'HSN1F', 'New home sales (SAAR, k)', 'level', 'k', 'Vendas de casas novas (anualizado, mil)', 2),
    (r'Durable Goods', 'DGORDER', 'Durable goods orders MoM', 'mom', '%', 'Encomendas de bens duráveis (var. mensal)', 2),
    (r'^Construction Spending', 'TTLCONS', 'Construction spending MoM', 'mom', '%', 'Gastos com construção (var. mensal)', 1),
]
# divulgações sem série acompanhada: nome PT escrito à mão (as que faltarem aparecem com o nome oficial em inglês)
US_PT = {'Activities of U.S. Multinational Enterprises': 'Atividades de multinacionais americanas',
         'Experimental Research and Development Economic Statistics': 'Estatísticas experimentais de P&D',
         'GDP by County and Personal Income by County': 'PIB e renda pessoal por condado',
         'GDP by State and Personal Income by State': 'PIB e renda pessoal por estado',
         'Outdoor Recreation Economic Statistics': 'Estatísticas econômicas de recreação ao ar livre',
         'Real Personal Consumption Expenditures by State and Real Personal Income by State': 'Consumo e renda pessoal reais por estado',
         'Advance Economic Indicators Report (International Trade': 'Indicadores antecipados (comércio exterior, estoques)',
         'Advance Economic Indicators Report': 'Indicadores antecipados (comércio exterior, estoques)',
         'Advance Services Report': 'Relatório antecipado de serviços',
         'Business Formation Statistics': 'Abertura de empresas',
         "Full Report - Manufacturers' Shipments": 'Encomendas e estoques da indústria (relatório completo)',
         'Housing Vacancies and Homeownership': 'Imóveis vagos e taxa de casa própria',
         'Manufacturing and Trade: Inventories and Sales': 'Estoques e vendas da indústria e do comércio',
         'Monthly Wholesale Trade: Sales and Inventories': 'Vendas e estoques do atacado',
         'Preliminary U.S. Imports for Consumption of Steel Products': 'Importações de aço (preliminar)',
         'Quarterly Financial Report--Manufacturing': 'Relatório financeiro trimestral – indústria',
         'Quarterly Financial Report--Retail Trade': 'Relatório financeiro trimestral – varejo',
         'Quarterly Services Survey': 'Pesquisa trimestral de serviços',
         'Quarterly Retail E-Commerce Sales': 'Vendas trimestrais do comércio eletrônico',
         'Personal Income and Outlays': 'Renda e gastos pessoais',
         'U.S. International Transactions': 'Transações internacionais dos EUA (balanço de pagamentos)',
         'Corporate Profits': 'Lucros das empresas'}

def period_key(txt):
    """'November 2026' → 202611; '3rd Quarter 2026' → 202607 (1º mês do trimestre, como no FRED)."""
    m = re.search(r'(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})', txt or '')
    if m: return int(m.group(2)) * 100 + MONTHS_EN[m.group(1)[:3].lower()]
    m = re.search(r'(\d)(?:st|nd|rd|th) Quarter(?: and Year)? (\d{4})', txt or '')
    if m: return int(m.group(2)) * 100 + (int(m.group(1)) - 1) * 3 + 1
    return None

def transform(s, how):
    if how == 'diff': return s.diff()
    if how == 'yoy': return (s / s.shift(12) - 1) * 100
    if how == 'mom': return (s / s.shift(1) - 1) * 100
    if how == 'level_bn': return s / 1000
    return s

def us_rows(events, fr):
    out = []; seen = set()
    for e in events:
        name = e['summary']; t = e['time'].astimezone(TZ)
        per = e.get('period') or name.split(',', 1)[1].strip() if ',' in name or e.get('period') else e.get('period')
        r = {'country': 'US', 'time': t.isoformat(timespec='minutes'), 'event': name.split(',')[0].strip(), 'period': per, 'agency': e.get('agency'),
             'survey': None, 'actual': None, 'prior': None, 'unit': None, 'key': False, 'tier': 1, 'src': (e.get('agency') or '').lower()}
        r['event_pt'] = US_PT.get(r['event'], r['event'])
        for pat, sid, nm, how, unit, pt, tier in US_MAP:
            if re.search(pat, name):
                r.update({'event': nm, 'event_pt': pt, 'tier': tier, 'unit': unit, 'key': tier >= 3, 'series': sid})
                pk = period_key(per or name)
                s = fr.get(sid)
                if pk and s is not None and len(s):
                    v = transform(s, how).dropna()
                    idx = {i.year * 100 + i.month: float(x) for i, x in v.items()}
                    if pk in idx and t.date() <= TODAY: r['actual'] = clean(idx[pk], 2)
                    q = how == 'level' and sid.endswith('Q225SBEA')
                    pp = (pk - 3 if pk % 100 > 3 else pk - 100 + 9) if q else (pk - 1 if pk % 100 > 1 else pk - 100 + 11)
                    if pp in idx: r['prior'] = clean(idx[pp], 2)
                break
        k = (r['time'][:10], r['event'])
        if k in seen: continue
        seen.add(k); out.append(r)
    return out

def eco():
    a, b = TODAY - dt.timedelta(days=21), TODAY + dt.timedelta(days=45)
    rows, status = [], {}
    prev = load_prev('eco.json') or {}
    focus = focus_monthly(('IPCA', 'IGP-M', 'Taxa de desocupação'), a - dt.timedelta(days=60))
    # --- Brasil: IBGE
    try:
        ec = load_out('ecst.json') or {}
        sidra = {s['id']: {p[0]: p[2] for p in s['points']} for s in ec.get('sidra', [])}
        en = load_out('econ.json') or {}
        s433 = next((s for s in en.get('series', []) if s['id'] == 'SGS433'), None)
        sgs433 = {p[0][:4] + p[0][5:7]: p[1] for p in s433['points']} if s433 else {}
        focus_m = focus.get('IPCA', {})
        items, cached_at = ibge_events(a, b)
        lo, hi = a.isoformat(), b.isoformat()
        br = [r for r in ibge_rows(items, sidra, sgs433, focus_m) if lo <= r['time'][:10] <= hi]
        rows += br; status['ibge'] = len(br)
        if cached_at: status['ibge_cached_at'] = cached_at
    except Exception as e:
        print('eco ibge', e); status['ibge'] = 0
        old = [r for r in prev.get('events', []) if r.get('agency') == 'IBGE']
        if old: rows += old; status['ibge_stale'] = True
    # --- Brasil: Copom
    fm = load_out('fomc.json') or {}
    cd = load_out('cdie.json') or {}
    focus_by = {p['decision']: (p.get('focus') or {}).get('median') for p in cd.get('recent', []) + cd.get('path', [])}
    cm = (fm.get('copom') or {}).get('meetings', [])
    for i, m in enumerate(cm):
        if a.isoformat() <= m['decision'] <= b.isoformat():
            prior = next((x['selic'] for x in reversed(cm[:i]) if x.get('selic') is not None), None)
            t = dt.datetime.fromisoformat(m['decision'] + 'T18:30').replace(tzinfo=TZ)
            rows.append({'country': 'BR', 'time': t.isoformat(timespec='minutes'), 'event': 'Copom rate decision (Selic target)', 'event_pt': 'Decisão do Copom (meta da Selic)',
                         'period': m.get('label'), 'agency': 'BCB', 'survey': focus_by.get(m['decision']), 'actual': m.get('selic') if m.get('decided') else None,
                         'prior': prior, 'unit': '%', 'key': True, 'tier': 3, 'src': 'copom', 'time_approx': True})
    # --- EUA: BEA (ICS) + Census
    us_ev = []
    try:
        for e in parse_ics(get('https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics').text): e['agency'] = 'BEA'; us_ev.append(e)
        status['bea'] = True
    except Exception as e: print('eco bea', e); status['bea'] = False
    try:
        for u in sorted({f'calendar-listview-{a.year}.html', f'calendar-listview-{b.year}.html'}):
            try: h = get('https://www.census.gov/economic-indicators/' + u).content.decode('latin1')
            except Exception as e: print('census', u, e); continue
            for e in parse_census(h): e['agency'] = 'Census'; us_ev.append(e)
        status['census'] = True
    except Exception as e: print('eco census', e); status['census'] = False
    us_ev = [e for e in us_ev if a <= e['time'].astimezone(TZ).date() <= b]
    fr = fred(sorted({x[1] for x in US_MAP}), (TODAY - dt.timedelta(days=900)).isoformat()) if us_ev else {}
    rows += us_rows(us_ev, fr)
    # FOMC
    fd = (fm.get('fed') or {}).get('meetings', [])
    for i, m in enumerate(fd):
        if a.isoformat() <= m['decision'] <= b.isoformat():
            t = dt.datetime.fromisoformat(m['decision'] + 'T14:00').replace(tzinfo=NY).astimezone(TZ)
            prior = next((x['upper'] for x in reversed(fd[:i]) if x.get('upper') is not None), None)
            rows.append({'country': 'US', 'time': t.isoformat(timespec='minutes'), 'event': 'FOMC rate decision (upper bound)', 'event_pt': 'Decisão do FOMC (teto da meta)',
                         'period': None, 'agency': 'Fed', 'survey': None, 'actual': m.get('upper') if m.get('decided') else None, 'prior': prior, 'unit': '%',
                         'key': True, 'tier': 3, 'src': 'fomc'})
    # --- demais calendários oficiais (BCB, FGV, MTE, MDIC, BLS, ISM, DOL, EIA, UMich, Tesouro, PMI, Eurostat, ONS, StatCan, BCs)
    extra, st = eco_sources.collect(a, b, prev.get('events', []), fred_key=os.environ.get('FRED_API_KEY') or None)
    status.update(st)
    rows += bls_actuals(extra, fred)
    if not rows: raise RuntimeError('calendário vazio')
    rows = dedupe(rows)
    try:
        series, st2 = eco_series(a)
        rows, n = eco_actuals.enrich(rows, series, focus, TODAY)
        status['official_series'] = {'filled': n, **{k: len(v) for k, v in st2.items()}}
        if st2['cached']: status['official_series_cached'] = st2['cached']
    except Exception as e: print('eco actuals', e); status['official_series'] = 0
    rows.sort(key=lambda r: (r['time'], -(r.get('tier') or 1)))
    save('eco.json', {'generated_at': now_iso(), 'from': a.isoformat(), 'to': b.isoformat(), 'events': rows, 'status': status,
                      'note': 'Times in Brasília time (BRT); "all day" means the releaser publishes the date but not the time, and "≈" marks an approximate time. '
                              'Importance (1–3 dots) is our own rough ranking by indicator type. Survey: market survey median for IPCA, IGP-M and the unemployment rate (month) and per-meeting Selic; '
                              'other releases have no free consensus and show "—". Actual and prior come from the official series of each releaser.',
                      'note_pt': 'Horários de Brasília (BRT); "dia todo" indica que o órgão divulga a data mas não o horário, e "≈" marca horário aproximado. '
                                 'A importância (1–3 pontos) é uma classificação nossa, aproximada, pelo tipo de indicador. Expectativa: mediana da pesquisa de mercado para o IPCA, o IGP-M e a taxa de desemprego (mês) '
                                 'e a Selic por reunião; as demais divulgações não têm consenso gratuito e mostram "—". Atual e anterior vêm das séries oficiais de cada órgão.',
                      'source': 'IBGE – release calendar (API v3); IBGE SIDRA and BCB SGS (actuals); BCB Focus (survey); BCB Copom calendar; '
                                'BEA release calendar (ICS); U.S. Census Bureau economic indicator calendar; FRED (US actuals); federalreserve.gov (FOMC); '
                                'BCB SGS 189/7447/190/7456/24364, Eurostat API and StatCan WDS (actuals); '
                                'calendars of BCB, FGV IBRE, MTE, MDIC, BLS, EIA, UMich, TreasuryDirect, S&P Global, Eurostat, ONS, StatCan, ECB, BoE, BoJ, BoC'})

def focus_monthly(inds, since):
    """{indicador: {'MM/YYYY': [(data, mediana)]}} da pesquisa Focus (mensal, baseCalculo 0); falha de um indicador não afeta os outros."""
    out = {}
    for ind in inds:
        try:
            u = (OL + 'ExpectativaMercadoMensais?' + urllib.parse.urlencode({'$top': 5000, '$format': 'json', '$orderby': 'Data asc',
                 '$filter': f"Indicador eq '{ind}' and baseCalculo eq 0 and Data ge '{since.isoformat()}'", '$select': 'Data,DataReferencia,Mediana'}, quote_via=urllib.parse.quote))
            d = out.setdefault(ind, {})
            for r in get_json(u)['value']: d.setdefault(r['DataReferencia'], []).append((r['Data'], r['Mediana']))
        except Exception as e: print('focus mensal', ind, e)
    return out

def _post_json(url, body, tries=3):
    last = None
    for t in range(tries):
        try:
            r = requests.post(url, json=body, headers={'User-Agent': 'quant-terminal-pipeline/1.0'}, timeout=60)
            r.raise_for_status(); return r.json()
        except Exception as e:
            last = e; time.sleep(2 * (t + 1))
    raise last

def eco_series(a):
    """Séries oficiais usadas no realizado/anterior da agenda (com último valor bom em cache)."""
    start = a - dt.timedelta(days=800)
    fetchers = {
        'sgs': lambda ids: {i: eco_actuals.fetch_sgs(i.split(':')[1], get_json, start) for i in ids},
        'fred': lambda ids: eco_actuals.fetch_fred(ids, fred, start),
        'es': lambda ids: {i: eco_actuals.fetch_eurostat(i, get_json, start) for i in ids},
        'sc': lambda ids: eco_actuals.fetch_statcan(ids, _post_json),
    }
    paths = [os.path.join(CACHE, eco_actuals.SERIES_FILE), os.path.join(OUT, eco_actuals.SERIES_FILE)]
    return eco_actuals.fetch_all(eco_actuals.series_ids(), fetchers, now_iso(), paths)

# Realizado/anterior das divulgações do BLS (série do FRED; período = mês anterior ao da divulgação, como no calendário do BLS).
BLS_ACT = {'CPI inflation': ('CPIAUCSL', 'yoy', '%', 'CPI YoY', 'CPI (var. em 12 meses)'),
           'Nonfarm payrolls & unemployment rate': ('PAYEMS', 'diff', 'k', 'Nonfarm payrolls (change, k)', 'Payroll (vagas criadas, mil)')}

def bls_actuals(rows, fred_fn):
    want = [r for r in rows if r.get('src') in ('bls', 'fred_bls') and r['event'] in BLS_ACT]
    if not want: return rows
    fr = fred_fn(sorted({v[0] for v in BLS_ACT.values()}), (TODAY - dt.timedelta(days=900)).isoformat())
    out = []
    for r in rows:
        spec = BLS_ACT.get(r['event']) if r in want else None
        if spec:
            sid, how, unit, en, pt = spec
            r = {**r, 'event': en, 'event_pt': pt, 'unit': unit, 'series': sid}
            y, m = int(r['time'][:4]), int(r['time'][5:7])
            pk = y * 100 + m - 1 if m > 1 else (y - 1) * 100 + 12
            r['period'] = f'{pk % 100:02d}/{pk // 100}'
            pp = pk - 1 if pk % 100 > 1 else pk - 100 + 11
            s = fr.get(sid)
            if s is not None and len(s):
                v = transform(s, how).dropna()
                idx = {i.year * 100 + i.month: float(x) for i, x in v.items()}
                if pk in idx and r['time'][:10] <= TODAY.isoformat(): r['actual'] = clean(idx[pk], 1 if how == 'diff' else 2)
                if pp in idx: r['prior'] = clean(idx[pp], 1 if how == 'diff' else 2)
            out.append(r)
            if sid == 'PAYEMS':  # mesma divulgação: taxa de desemprego
                u = {**r, 'event': 'Unemployment rate', 'event_pt': 'Taxa de desemprego', 'unit': '%', 'series': 'UNRATE', 'actual': None, 'prior': None, 'tier': 3, 'key': True}
                ur = fred_fn(['UNRATE'], (TODAY - dt.timedelta(days=900)).isoformat()).get('UNRATE')
                if ur is not None and len(ur):
                    idx = {i.year * 100 + i.month: float(x) for i, x in ur.dropna().items()}
                    if pk in idx and r['time'][:10] <= TODAY.isoformat(): u['actual'] = clean(idx[pk], 1)
                    if pp in idx: u['prior'] = clean(idx[pp], 1)
                out.append(u)
            continue
        out.append(r)
    return out

def dedupe(rows):
    """Mesmo país, dia e nome (ex.: BLS e reserva do FRED; IBGE da API e do cache): fica a primeira com horário exato."""
    best = {}
    for r in rows:
        k = (r['country'], r['time'][:10], r['event'])
        o = best.get(k)
        if o is None or (o.get('time_approx') and not r.get('time_approx')): best[k] = r
    return list(best.values())

# =====================================================================================
# FXFC – projeções Focus para o câmbio
# =====================================================================================
def cip_forward(spot, r_brl, du, r_usd, years):
    """Forward teórico por paridade coberta: S·(1+r_BRL)^(du/252) / (1+r_USD)^anos."""
    if None in (spot, r_brl, r_usd) or du is None: return None
    return spot * (1 + r_brl / 100) ** (du / 252) / (1 + r_usd / 100) ** years

def fxfc():
    from build_rates import du as bdu
    q = lambda ent, flt, sel: (OL + ent + '?' + urllib.parse.urlencode({'$top': 5000, '$format': 'json', '$orderby': 'Data desc', '$filter': flt, '$select': sel}, quote_via=urllib.parse.quote))
    since = (TODAY - dt.timedelta(days=400)).isoformat()
    mv = get_json(q('ExpectativaMercadoMensais', f"Indicador eq 'Câmbio' and baseCalculo eq 0 and Data ge '{since}'",
                    'Data,DataReferencia,Media,Mediana,DesvioPadrao,Minimo,Maximo,numeroRespondentes'))['value']
    av = get_json(q('ExpectativasMercadoAnuais', f"Indicador eq 'Câmbio' and baseCalculo eq 0 and Data ge '{since}'",
                    'Data,DataReferencia,Media,Mediana,DesvioPadrao,Minimo,Maximo,numeroRespondentes'))['value']
    if not mv and not av: raise RuntimeError('pesquisa de câmbio vazia')
    last = max(r['Data'] for r in mv + av)
    def snap(rows, ref):
        h = sorted([r for r in rows if r['DataReferencia'] == ref], key=lambda r: r['Data'])
        if not h: return None
        x = h[-1]
        def ago(days):
            c = [r for r in h if r['Data'] <= (dt.date.fromisoformat(x['Data']) - dt.timedelta(days=days)).isoformat()]
            return c[-1]['Mediana'] if c else None
        return {'ref': ref, 'date': x['Data'], 'median': x['Mediana'], 'mean': x['Media'], 'sd': x['DesvioPadrao'], 'min': x['Minimo'], 'max': x['Maximo'],
                'n': x['numeroRespondentes'], 'w1': ago(7), 'w4': ago(28), 'hist': [[r['Data'], r['Mediana']] for r in h][-260:]}
    def ym(ref):
        m, y = ref.split('/'); return int(y), int(m)
    months = sorted({r['DataReferencia'] for r in mv if r['Data'] == last}, key=lambda s: ym(s))
    years = sorted({r['DataReferencia'] for r in av if r['Data'] == last})
    monthly_rows = [s for s in (snap(mv, ref) for ref in months) if s]
    annual_rows = [s for s in (snap(av, ref) for ref in years) if s]
    for s in monthly_rows: y, m = ym(s['ref']); s['end'] = (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)).isoformat()
    for s in annual_rows: s['end'] = f"{s['ref']}-12-31"
    # spot (PTAX venda) e forward teórico
    fx = load_out('fx.json') or {}
    pt = (fx.get('ptax') or {}).get('USD') or []
    spot = pt[-1]['sell'] if pt else None; spot_date = pt[-1]['date'] if pt else None
    cd = load_out('cdie.json') or {}; cv = load_out('curves.json') or {}
    di = [(c['du'], c['rate']) for c in cd.get('contracts', []) if c.get('rate') is not None]
    us = [(p[0], p[1]) for p in ((cv.get('us') or {}).get('now') or {}).get('points', []) if p[1] is not None]
    for s in monthly_rows + annual_rows:
        end = dt.date.fromisoformat(s['end'])
        if end <= TODAY or not spot: continue
        n = bdu(TODAY, end); yrs = (end - TODAY).days / 365.25
        rb = interp([a for a, _ in di], [b for _, b in di], n) if di else None
        ru = interp([a for a, _ in us], [b for _, b in us], yrs) if us else None
        s['forward'] = clean(cip_forward(spot, rb, n, ru, yrs), 4)
    hist_spot = [[p['date'], p['sell']] for p in pt]
    sgs1 = next((x for x in (load_out('econ.json') or {}).get('series', []) if x['id'] == 'SGS1'), None)
    if sgs1: hist_spot = [p for p in sgs1['points'] if p[0] >= since]
    hist_spot = [[k, v] for k, v in sorted(dict((p[0], p[1]) for p in hist_spot).items())]  # econ.json mixes monthly + daily points
    save('fxfc.json', {'generated_at': now_iso(), 'survey_date': last, 'spot': spot, 'spot_date': spot_date, 'monthly': monthly_rows, 'annual': annual_rows,
                       'spot_hist': hist_spot,
                       'note': 'Market survey (median of respondents, BRL per USD, monthly average for monthly references / year-end for annual). '
                               'Forward = theoretical covered-interest-parity value from DI1 and US Treasury yields; not a traded onshore forward.',
                       'source': 'BCB Focus via Olinda (ExpectativaMercadoMensais / ExpectativasMercadoAnuais, indicator Câmbio = BRL/USD); BCB PTAX; B3 DI1; FRED Treasuries'})

# =====================================================================================
# FXC – matriz de taxas cruzadas
# =====================================================================================
FXC_CCY = ['USD', 'EUR', 'JPY', 'GBP', 'CHF', 'CAD', 'AUD', 'CNY', 'BRL', 'MXN', 'ARS', 'CLP', 'ZAR', 'INR', 'KRW']

def cross(usd_per, base, quote):
    """Unidades de `quote` por 1 `base`, dado usd_per[X] = unidades de X por 1 USD (USD = 1)."""
    a = 1.0 if base == 'USD' else usd_per.get(base); b = 1.0 if quote == 'USD' else usd_per.get(quote)
    if not a or not b: return None
    return b / a

def fxc():
    fx = load_out('fx.json')
    if not fx: raise RuntimeError('fx.json ausente')
    dates = fx['dates']; up = fx['usd_per']
    def at(i): return {c: (up[c][i] if c in up and up[c][i] is not None else None) for c in FXC_CCY if c != 'USD'}
    n = len(dates) - 1
    while n > 0 and sum(1 for v in at(n).values() if v) < 8: n -= 1
    now, prev = at(n), at(n - 1)
    j = max(i for i, d in enumerate(dates) if d <= (dt.date.fromisoformat(dates[n]) - dt.timedelta(days=7)).isoformat())
    wk = at(j)
    ccys = [c for c in FXC_CCY if c == 'USD' or now.get(c)]
    out = {'generated_at': now_iso(), 'date': dates[n], 'prev_date': dates[n - 1], 'week_date': dates[j], 'ccys': ccys,
           'usd_per': {c: now[c] for c in ccys if c != 'USD'}, 'usd_per_prev': {c: prev[c] for c in ccys if c != 'USD'},
           'usd_per_week': {c: wk[c] for c in ccys if c != 'USD'},
           'spark': {c: [v for v in up[c][max(0, n - 60): n + 1]] for c in ccys if c != 'USD'}}
    # PTAX (BCB): todas as moedas do boletim, R$ por unidade (fechamento)
    try:
        moedas = [m['simbolo'] for m in get_json('https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/Moedas?$format=json')['value']]
        ini = (TODAY - dt.timedelta(days=10)).strftime('%m-%d-%Y'); fim = TODAY.strftime('%m-%d-%Y')
        pt = {}
        for m in moedas:
            u = (f"https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo(moeda=@m,dataInicial=@a,dataFinalCotacao=@b)"
                 f"?@m='{m}'&@a='{ini}'&@b='{fim}'&$format=json")
            v = [r for r in get_json(u)['value'] if r['tipoBoletim'] == 'Fechamento']
            if v: pt[m] = {'date': v[-1]['dataHoraCotacao'][:10], 'buy': v[-1]['cotacaoCompra'], 'sell': v[-1]['cotacaoVenda'],
                           'par_buy': v[-1]['paridadeCompra'], 'par_sell': v[-1]['paridadeVenda'], 'prev_sell': v[-2]['cotacaoVenda'] if len(v) > 1 else None}
        out['ptax'] = pt
    except Exception as e: print('fxc ptax', e)
    out['source'] = 'Yahoo Finance via yfinance (USD/XXX daily close, fx.json); BCB PTAX via Olinda (closing bulletin, BRL per unit)'
    out['note'] = 'Cross rate (row → column) = units of the column currency per 1 unit of the row currency, derived from USD rates. Delayed daily closes, not real time.'
    save('fxc.json', out)

# =====================================================================================
# GMM – maiores movimentos macro globais
# =====================================================================================
def chg_block(dates, vals, kind):
    """kind: 'pct' (preços) ou 'bp' (taxas). Retorna variações 1D/1W/MTD/YTD + spark."""
    s = pd.Series(vals, index=pd.to_datetime(dates)).dropna()
    if len(s) < 3: return None
    last = float(s.iloc[-1]); d0 = s.index[-1]
    def base(cond):
        q = s[cond]; return float(q.iloc[-1]) if len(q) else None
    bases = {'d1': float(s.iloc[-2]), 'w1': base(s.index <= d0 - pd.Timedelta(days=7)),
             'mtd': base(s.index < pd.Timestamp(d0.year, d0.month, 1)), 'ytd': base(s.index < pd.Timestamp(d0.year, 1, 1))}
    f = (lambda b: clean((last / b - 1) * 100, 2) if b else None) if kind == 'pct' else (lambda b: clean((last - b) * 100, 1) if b is not None else None)
    return {'last': clean(last, 4), 'date': d0.strftime('%Y-%m-%d'), 'abs_d1': clean(last - bases['d1'], 4), 'kind': kind,
            **{k: f(v) for k, v in bases.items()}, 'spark': [clean(v, 4) for v in s.tail(30).values]}

GMM_EQ = ['^GSPC', '^IXIC', '^GSPTSE', '^BVSP', '^MXX', '^STOXX50E', '^FTSE', '^GDAXI', '^N225', '^HSI', '000001.SS', '^AXJO']
GMM_FX = [('DXY', 'US Dollar Index (DXY)'), ('EUR', 'Euro'), ('JPY', 'Japanese Yen'), ('GBP', 'British Pound'), ('CNY', 'Chinese Renminbi'),
          ('BRL', 'Brazilian Real'), ('MXN', 'Mexican Peso'), ('CAD', 'Canadian Dollar'), ('AUD', 'Australian Dollar'), ('CHF', 'Swiss Franc')]
GMM_CMD = ['CL=F', 'BZ=F', 'NG=F', 'GC=F', 'SI=F', 'HG=F', 'ZS=F', 'ZC=F', 'KC=F', 'SB=F']
GMM_BONDS = [('US', '2Y'), ('US', '10Y'), ('US', '30Y'), ('DE', '10Y'), ('GB', '10Y'), ('JP', '10Y'), ('CA', '10Y'), ('AU', '10Y'), ('BR', '2Y'), ('BR', '10Y')]

def gmm():
    groups = []
    w = load_out('world.json') or {}
    rows = {r['ticker']: r for g in w.get('regions', []) for r in g['rows']}
    eq = []
    for t in GMM_EQ:
        r = rows.get(t)
        if r:
            b = chg_block(r['dates'], r['close'], 'pct')
            if b: eq.append({'id': t, 'name': r['name'], **b})
    groups.append({'group': 'Equity Indices', 'tiles': eq})
    fx = load_out('fx.json') or {}
    fxt = []
    for c, name in GMM_FX:
        vals = fx.get('dxy') if c == 'DXY' else (fx.get('usd_per') or {}).get(c)
        if not vals: continue
        inv = c in ('EUR', 'GBP', 'AUD')  # cotadas como USD por unidade (convenção de mercado)
        v = [(1 / x if inv and x else x) for x in vals]
        b = chg_block(fx['dates'], v, 'pct')
        if b: fxt.append({'id': c, 'name': name, 'pair': 'DXY' if c == 'DXY' else (f'{c}USD' if inv else f'USD{c}'), **b})
    groups.append({'group': 'Forex', 'tiles': fxt})
    wbj = load_out('wb.json') or {}
    cmap = {c['cc']: c for c in wbj.get('countries', [])}
    bt = []
    for cc, ten in GMM_BONDS:
        c = cmap.get(cc); s = (c or {}).get('tenors', {}).get(ten)
        if not s or s.get('freq') != 'D': continue
        b = chg_block([p[0] for p in s['series']], [p[1] for p in s['series']], 'bp')
        if b: bt.append({'id': f'{cc}{ten}', 'name': f"{c['name'].split(' (')[0]} {ten}", **b})
    groups.append({'group': 'Sovereign Bonds', 'tiles': bt})
    fu = load_out('futures.json') or {}
    CMD_EN = {'CL=F': 'WTI Crude', 'BZ=F': 'Brent Crude', 'NG=F': 'Natural Gas', 'GC=F': 'Gold', 'SI=F': 'Silver', 'HG=F': 'Copper',
              'ZS=F': 'Soybeans', 'ZC=F': 'Corn', 'KC=F': 'Coffee (Arabica)', 'SB=F': 'Sugar No. 11'}
    frow = {r['ticker']: r for r in fu.get('rows', [])}
    ct = []
    for t in GMM_CMD:
        r = frow.get(t)
        if r and r.get('series'):
            b = chg_block([p[0] for p in r['series']], [p[1] for p in r['series']], 'pct')
            if b: ct.append({'id': t, 'name': CMD_EN.get(t, r['name']), 'unit': r.get('unit'), **b})
    groups.append({'group': 'Commodities', 'tiles': ct})
    if sum(len(g['tiles']) for g in groups) < 10: raise RuntimeError('poucos ativos para GMM')
    save('gmm.json', {'generated_at': now_iso(), 'groups': groups,
                      'note': 'Price moves in %, yield moves in basis points. Delayed daily closes. FX quoted as USD per unit for EUR, GBP, AUD; units per USD otherwise.',
                      'source': 'Yahoo Finance via yfinance (indices, FX, commodity futures – world.json, fx.json, futures.json); sovereign yields from wb.json (US Treasury, BoC, Bundesbank, BoE, MoF Japan, RBA, Tesouro Transparente, OECD)'})

STEPS = {'wb': wb, 'fomc': fomc, 'wirp': wirp, 'tayl': tayl, 'fomc_sync': fomc_sync, 'eco': eco, 'fxfc': fxfc, 'fxc': fxc, 'gmm': gmm}
if __name__ == '__main__':
    res = [step(k, STEPS[k]) for k in (sys.argv[1:] or STEPS)]
    sys.exit(0 if all(res) else 1)
