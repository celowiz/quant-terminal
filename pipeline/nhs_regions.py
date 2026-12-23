"""Vendas de casas novas dos EUA (anualizado, com ajuste sazonal) por região: arquivo histórico oficial em planilha,
https://www.census.gov/construction/nrs/xls/sold_cust.xlsx, aba "Monthly", colunas G–K (Estados Unidos, Nordeste,
Centro-Oeste, Sul, Oeste). Lido só com a biblioteca padrão (zip + XML), sem dependência extra.

Saída: {'dates': ['AAAA-MM-01', ...], 'total': [...], 'northeast': [...], 'midwest': [...], 'south': [...], 'west': [...]}
em milhares de unidades. Célula sem número ('(NA)', 'S') vira None — nunca é estimada."""
import io, zipfile, datetime as dt, xml.etree.ElementTree as ET

URL = 'https://www.census.gov/construction/nrs/xls/sold_cust.xlsx'
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
      'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
      'pr': 'http://schemas.openxmlformats.org/package/2006/relationships'}
COLS = {'G': 'total', 'H': 'northeast', 'I': 'midwest', 'J': 'south', 'K': 'west'}
KEYS = ['total', 'northeast', 'midwest', 'south', 'west']

def _num(v):
    try: return float(v)
    except (TypeError, ValueError): return None

def parse_xlsx(data, years=None):
    z = zipfile.ZipFile(io.BytesIO(data))
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rid = None
    for s in wb.find('m:sheets', NS):
        if (s.get('name') or '').strip().lower() == 'monthly': rid = s.get(f"{{{NS['r']}}}id")
    if not rid: raise ValueError('aba Monthly não encontrada')
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    target = next(r.get('Target') for r in rels if r.get('Id') == rid)
    path = target.lstrip('/') if target.startswith('/') else 'xl/' + target
    ws = ET.fromstring(z.read(path))
    out = {k: [] for k in ['dates'] + KEYS}
    for row in ws.iter(f"{{{NS['m']}}}row"):
        cells = {}
        for c in row:
            ref = c.get('r') or ''
            col = ''.join(ch for ch in ref if ch.isalpha())
            v = c.find('m:v', NS)
            cells[col] = None if c.get('t') == 's' or v is None else v.text
        serial = _num(cells.get('A'))
        if serial is None or serial < 20000: continue
        d = dt.date(1899, 12, 30) + dt.timedelta(days=int(serial))
        vals = {k: _num(cells.get(col)) for col, k in COLS.items()}
        if vals['total'] is None: continue
        out['dates'].append(d.replace(day=1).isoformat())
        for k in KEYS: out[k].append(vals[k])
    order = sorted(range(len(out['dates'])), key=lambda i: out['dates'][i])
    out = {k: [v[i] for i in order] for k, v in out.items()}
    if years and out['dates']:
        cut = f'{int(out["dates"][-1][:4]) - years}-01-01'
        idx = [i for i, d in enumerate(out['dates']) if d >= cut]
        out = {k: [v[i] for i in idx] for k, v in out.items()}
    if not out['dates']: raise ValueError('sem dados mensais')
    return out

def tail_regions(full, n=6):
    """Últimos n meses, para o arquivo ao vivo."""
    return {k: v[-n:] for k, v in full.items()}

def merge_regions(base, live):
    """Junta o histórico publicado com os últimos meses ao vivo (datas novas entram; datas existentes são revisadas)."""
    if not base or not base.get('dates'): return live if live and live.get('dates') else base
    if not live or not live.get('dates'): return base
    idx = {d: i for i, d in enumerate(base['dates'])}
    out = {k: list(v) for k, v in base.items()}
    last = base['dates'][-1]
    for j, d in enumerate(live['dates']):
        if d in idx:
            for k in KEYS:
                if live.get(k) and live[k][j] is not None: out[k][idx[d]] = live[k][j]
        elif d > last:
            out['dates'].append(d)
            for k in KEYS: out[k].append(live[k][j] if live.get(k) else None)
    return out
