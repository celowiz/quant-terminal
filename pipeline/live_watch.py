"""Watcher leve (fase 2 do tempo real): roda só em dias úteis 07:00–22:00 BRT e publica arquivos pequenos
no branch órfão `live` (um único commit, force-push, só quando o conteúdo muda). O site lê esses arquivos
via raw.githubusercontent.com e cai no snapshot diário se algo falhar. Nunca inventa dado: fonte que falha
mantém o último valor publicado (com a hora original) ou some do arquivo.

Arquivos:
  world.json  último preço + fechamento anterior + hora do negócio + fuso da bolsa de índices mundiais e futuros (a cada 5 min)
  news.json   manchetes de fontes que o navegador não alcança (RSS oficiais, fatos relevantes, plantão da bolsa)
  dispatch.json  dia do último disparo dos builds diários (manhã/noite) — ver fase 4 abaixo
  mov.json    MOV ao vivo: carteira do dia (peso no fechamento anterior) dos índices IBOV, IBrX-100, IBrX-50, SMLL e IDIV
              e cotação com atraso de cada membro e do índice (a cada 3 min no pregão; uma vez por hora fora dele)
  fred.json   últimas observações das séries dos EUA do ECON e das que a ECO acompanha (a cada 30 min, a cada 1 min perto de uma divulgação
              dos EUA na agenda; chave só no segredo do Actions)
  br.json     divulgações oficiais do Brasil: últimas observações das séries do Banco Central (SGS) e do IBGE (SIDRA) que
              ECON, ECST e ECO mostram (a cada 30 min; a cada 1 min de 1 min antes de uma divulgação do Brasil na agenda até
              o valor novo aparecer, por até 40 min depois). Fonte que falha mantém o último valor publicado.

Uso: python live_watch.py            (loop até o fim da janela ou QT_LIVE_MAX_S)
     python live_watch.py --once     (uma passada, útil para teste)
     python live_watch.py --in-window (sai 0 se ainda estamos na janela; 1 caso contrário)
"""
import os, re, sys, json, time, html, base64, hashlib, subprocess, email.utils, datetime as dt, xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
import requests

BRT = dt.timezone(dt.timedelta(hours=-3))
WIN = (7 * 60, 22 * 60)
OUT = os.path.abspath(os.environ.get('QT_LIVE_DIR', 'live-out'))
PAGES = os.environ.get('QT_PAGES_DATA', 'https://celowiz.github.io/quant-terminal/data')
UA = {'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) quant-terminal-live (educational)'}
MAX_S = int(os.environ.get('QT_LIVE_MAX_S', str(5 * 3600 + 40 * 60)))
TICK = int(os.environ.get('QT_LIVE_TICK', '20'))

FEEDS = [  # mesmos rótulos do pipeline diário (build_news.py), só os que o navegador não consegue ler
    ('CVM – Notícias', 'https://www.gov.br/cvm/pt-br/assuntos/noticias/RSS', 'gov.br'),
    ('Receita Federal – Notícias', 'https://www.gov.br/receitafederal/pt-br/assuntos/noticias/RSS', 'gov.br'),
    ('Fed – Press releases', 'https://www.federalreserve.gov/feeds/press_all.xml', 'public domain'),
    ('SEC – Press releases', 'https://www.sec.gov/news/pressreleases.rss', 'public domain'),
]
CVM_FACTS = 'CVM – Fatos relevantes'
B3_NEWS = 'B3 – Plantão de notícias'
RAD = 'https://www.rad.cvm.gov.br/ENET/frmConsultaExternaCVM.aspx/ListarDocumentos'
RAD_DOC = 'https://www.rad.cvm.gov.br/ENET/frmExibirArquivoIPEExterno.aspx?NumeroProtocoloEntrega='
B3_LIST = 'https://sistemasweb.b3.com.br/PlantaoNoticias/Noticias/ListarTitulosNoticias?agencia=18&palavra=&dataInicial={d}&dataFinal={d}'
B3_DOC = 'https://sistemasweb.b3.com.br/PlantaoNoticias/Noticias/Detail?idNoticia={id}&agencia=18&dataNoticia={dt}'
# Plantão da bolsa publica centenas de avisos rotineiros por dia; esses padrões são ruído para a tela NEWS.
B3_SKIP = re.compile(r'informe mensal|informe trimestral|informe anual|posi[cç][aã]o individual|valores mobili[aá]rios negociados|'
                     r'demonstra[cç][oõ]es financeiras|rendimentos? (de|em)|aviso aos cotistas.*rendimento|relat[oó]rio gerencial', re.I)

def now(): return dt.datetime.now(BRT)

def in_window(t=None):
    t = t or now()
    return t.weekday() < 5 and WIN[0] <= t.hour * 60 + t.minute < WIN[1]

def iso_brt(x):
    """Data de RSS/Atom/ISO -> ISO em BRT (minutos); None se não der para ler."""
    if not x: return None
    try: d = email.utils.parsedate_to_datetime(x)
    except Exception:
        try: d = dt.datetime.fromisoformat(x.strip().replace('Z', '+00:00'))
        except Exception: return None
    if d.tzinfo is None: d = d.replace(tzinfo=BRT)
    return d.astimezone(BRT).isoformat(timespec='minutes')

def http_get(url, timeout=25, **kw):
    r = requests.get(url, headers=UA, timeout=timeout, **kw)
    r.raise_for_status()
    return r

# ---------------------------------------------------------------- parsers (puros, testados)
def _txt(el, tag):
    for c in el:
        if c.tag.split('}')[-1] == tag: return (c.text or '').strip()
    return ''

def parse_feed(xml_bytes, source, lic, n=30):
    root = ET.fromstring(xml_bytes)
    out = []
    for it in [e for e in root.iter() if e.tag.split('}')[-1] in ('item', 'entry')][:n]:
        title = html.unescape(re.sub('<[^>]+>', '', _txt(it, 'title'))).strip()
        link = _txt(it, 'link') or next((c.get('href') for c in it if c.tag.split('}')[-1] == 'link'), '') or ''
        link = link.strip()
        if not re.match(r'^https?://[^\s/]+', link, re.I): continue
        date = iso_brt(_txt(it, 'pubDate') or _txt(it, 'updated') or _txt(it, 'published') or _txt(it, 'date'))
        if title: out.append({'source': source, 'license': lic, 'title': title[:220], 'link': link, 'date': date})
    return out

def parse_rad(payload):
    """Resposta do ListarDocumentos (categoria fato relevante) -> itens de notícia."""
    dados = ((payload or {}).get('d') or {}).get('dados') or ''
    out = []
    for rec in dados.split('&*'):
        f = rec.split('$&')
        if len(f) < 11: continue
        company = html.unescape(f[1]).strip()
        subject = html.unescape(re.sub('<[^>]+>', '', f[12] if len(f) > 12 and f[12].strip() else f[4])).strip(' -')
        m = re.search(r'(\d{2})/(\d{2})/(\d{4}) (\d{2}):(\d{2})', re.sub('<[^>]+>', ' ', f[6]))
        p = re.search(r'NumeroProtocoloEntrega=(\d+)', rec)
        if not (company and m and p): continue
        d, mo, y, hh, mi = m.groups()
        title = f'{company}: {subject}' if subject else company
        out.append({'source': CVM_FACTS, 'license': 'gov.br', 'title': title[:220], 'link': RAD_DOC + p.group(1),
                    'date': f'{y}-{mo}-{d}T{hh}:{mi}-03:00'})
    out.sort(key=lambda x: x['date'], reverse=True)
    return out

def parse_b3(rows, n=40):
    out = []
    for r in rows or []:
        m = (r or {}).get('NwsMsg') or {}
        h, i, t = (m.get('headline') or '').strip(), m.get('id'), (m.get('dateTime') or '').strip()
        if not (h and i and re.match(r'^\d{4}-\d{2}-\d{2} \d{2}:\d{2}', t)) or B3_SKIP.search(h): continue
        out.append({'source': B3_NEWS, 'license': 'b3.com.br', 'title': html.unescape(h)[:220],
                    'link': B3_DOC.format(id=int(i), dt=requests.utils.quote(t)), 'date': t[:10] + 'T' + t[11:16] + '-03:00'})
    out.sort(key=lambda x: x['date'], reverse=True)
    return out[:n]

def parse_chart(j):
    """meta do chart v8 -> [último, fechamento anterior, unix do último negócio, fuso da bolsa em s] ou None."""
    try: m = j['chart']['result'][0]['meta']
    except Exception: return None
    last, prev, t = m.get('regularMarketPrice'), m.get('chartPreviousClose') or m.get('previousClose'), m.get('regularMarketTime')
    if not all(isinstance(v, (int, float)) and v > 0 for v in (last, prev, t)): return None
    off = m.get('gmtoffset')
    return [round(float(last), 4), round(float(prev), 4), int(t), int(off) if isinstance(off, (int, float)) else 0]

def parse_fred(j, n=3):
    pts = []
    for o in (j or {}).get('observations') or []:
        try: pts.append([o['date'], round(float(o['value']), 4)])
        except Exception: continue  # '.' = sem valor
    pts.sort()
    return pts[-n:]

def content_hash(obj):
    o = {k: v for k, v in obj.items() if k != 'generated_at'}
    return hashlib.sha256(json.dumps(o, sort_keys=True, ensure_ascii=False).encode()).hexdigest()

# ---------------------------------------------------------------- tarefas
def task_world(state):
    if 'tickers' not in state:
        tk = []
        try:
            w = http_get(f'{PAGES}/world.json').json()
            tk += [r['ticker'] for g in w.get('regions', []) for r in g.get('rows', [])]
        except Exception as e: print('world.json (lista) falhou', e)
        try: tk += [r['ticker'] for r in http_get(f'{PAGES}/futures.json').json().get('rows', [])]
        except Exception as e: print('futures.json (lista) falhou', e)
        state['tickers'] = list(dict.fromkeys(t for t in tk if isinstance(t, str) and re.match(r'^[\w^.=\-]{1,20}$', t)))
    prev = (state['files'].get('world.json') or {}).get('quotes') or {}
    quotes, ok = {}, 0
    for t in state['tickers']:
        try:
            q = parse_chart(http_get(f'https://query1.finance.yahoo.com/v8/finance/chart/{requests.utils.quote(t)}?range=1d&interval=5m').json())
        except Exception: q = None
        if q: quotes[t] = q; ok += 1
        elif t in prev: quotes[t] = prev[t]  # mantém o último publicado, com a hora original do negócio
        time.sleep(0.25)
    print(f'world: {ok}/{len(state["tickers"])}')
    if not quotes: return None
    return {'quotes': quotes}

def task_news(state):
    old = (state['files'].get('news.json') or {}).get('items') or []
    items, failed = [], []
    for name, url, lic in FEEDS:
        try: items += parse_feed(http_get(url, timeout=30).content, name, lic)
        except Exception as e: failed.append(name); print(' ', name, 'falhou', e)
    today = now().strftime('%d/%m/%Y')
    try:
        body = {'dataDe': today, 'dataAte': today, 'empresa': '', 'setorAtividade': '-1', 'categoriaEmissor': '-1',
                'situacaoEmissor': '-1', 'tipoParticipante': '1', 'dataReferencia': '', 'categoria': 'IPE_4_-1_-1',
                'periodo': '2', 'horaIni': '', 'horaFim': '', 'palavraChave': '', 'ultimaDtRef': 'false',
                'tipoEmpresa': '0', 'token': '', 'versaoCaptcha': ''}
        r = requests.post(RAD, json=body, headers={**UA, 'Content-Type': 'application/json; charset=utf-8'}, timeout=40)
        r.raise_for_status(); items += parse_rad(r.json())[:40]
    except Exception as e: failed.append(CVM_FACTS); print(' ', CVM_FACTS, 'falhou', e)
    try: items += parse_b3(http_get(B3_LIST.format(d=now().strftime('%Y-%m-%d')), timeout=30).json())
    except Exception as e: failed.append(B3_NEWS); print(' ', B3_NEWS, 'falhou', e)
    items += [i for i in old if i.get('source') in failed]  # fonte fora: mantém o que já tinha sido publicado
    seen, out = set(), []
    for i in sorted(items, key=lambda x: x.get('date') or '', reverse=True):
        if i['link'] in seen: continue
        seen.add(i['link']); out.append(i)
    print(f'news: {len(out)} itens; falharam: {failed or "nenhuma"}')
    return {'items': out[:150]} if out else None

# séries dos EUA que a ECO acompanha (realizado e anterior), além das do ECON: precisam de histórico para as
# transformações (var. mensal, 12 meses, trimestral) — por isso mais observações que as 3 do ECON.
FRED_ECO = {'A191RL1Q225SBEA': 8, 'PCEPILFE': 16, 'BOPGSTB': 4, 'RSAFS': 4, 'HOUST': 4, 'HSN1F': 4, 'DGORDER': 4, 'TTLCONS': 4,
            'ICSA': 6, 'INDPRO': 4, 'ECIALLCIV': 4, 'CPIAUCSL': 16, 'PAYEMS': 4, 'UNRATE': 4}

def task_fred(state):
    key = os.environ.get('FRED_API_KEY', '').strip()
    if not key: return None
    if 'fred_ids' not in state:
        try: state['fred_ids'] = [s['id'] for s in http_get(f'{PAGES}/econ.json').json().get('series', []) if s.get('country') == 'US']
        except Exception as e: print('econ.json (lista) falhou', e); return None
    ids = list(dict.fromkeys([i for i in state['fred_ids'] if isinstance(i, str)] + list(FRED_ECO)))
    prev = (state['files'].get('fred.json') or {}).get('series') or {}
    series = {}
    for sid in ids:
        if not re.match(r'^[A-Z0-9]{2,20}$', sid): continue
        n = max(3, FRED_ECO.get(sid, 3))
        try:
            j = http_get('https://api.stlouisfed.org/fred/series/observations', params={
                'series_id': sid, 'api_key': key, 'file_type': 'json', 'sort_order': 'desc', 'limit': n + 2}).json()
            pts = parse_fred(j, n)
            if pts: series[sid] = pts
            elif sid in prev: series[sid] = prev[sid]
        except Exception as e:
            print(' ', sid, 'falhou', type(e).__name__)  # nunca imprime a URL (tem a chave)
            if sid in prev: series[sid] = prev[sid]
        time.sleep(0.3)
    print(f'fred: {len(series)}/{len(ids)}')
    out = {'series': series} if series else None
    # vendas de casas novas por região: últimos meses do arquivo histórico oficial (atualizado na divulgação)
    prev_reg = ((state['files'].get('fred.json') or {}).get('regions') or {}).get('HSN1F')
    reg = None
    try:
        import nhs_regions
        reg = nhs_regions.tail_regions(nhs_regions.parse_xlsx(http_get(nhs_regions.URL, timeout=30).content), 6)
    except Exception as e:
        print('  regiões casas novas falhou', type(e).__name__); reg = prev_reg
    if reg:
        out = out or {'series': {}}
        out['regions'] = {'HSN1F': reg}
    return out

def release_near(events, t, countries=('US',), before=2, after=40):
    """Modo rápido da agenda: há divulgação com horário exato dos países pedidos entre `before` min antes e `after` min depois?"""
    for e in events or []:
        if not isinstance(e, dict) or e.get('country') not in countries or e.get('allday') or e.get('time_approx'): continue
        try: et = dt.datetime.fromisoformat(e['time'])
        except Exception: continue
        if et - dt.timedelta(minutes=before) <= t <= et + dt.timedelta(minutes=after): return True
    return False

def agenda(state):
    """Eventos da agenda publicada (relida a cada 2 h); [] se faltar."""
    if time.time() - state.get('agenda_t', 0) > 7200:
        state['agenda_t'] = time.time()
        try: state['agenda'] = http_get(f'{PAGES}/eco.json').json().get('events') or []
        except Exception as e: print('eco.json (agenda) falhou', e); state.setdefault('agenda', [])
    return state.get('agenda', [])

def fred_every(state):
    return 60 if release_near(agenda(state), now()) else 1800


# ---------------------------------------------------------------- divulgações oficiais do Brasil (br.json)
# Séries do SGS (código, frequência) usadas por ECON/ECST e pelo realizado da ECO, e tabelas do SIDRA do ECST/ECO.
BR_SGS = [(432, 'D'), (12, 'D'), (433, 'M'), (13522, 'M'), (7478, 'M'), (189, 'M'), (188, 'M'), (24369, 'M'), (24363, 'M'),
          (4380, 'M'), (1, 'D'), (13762, 'M'), (5793, 'M'), (22707, 'M'), (3546, 'D'),
          (7447, 'M'), (190, 'M'), (7456, 'M'), (24364, 'M')]  # 7478 = IPCA-15 mensal; 7447/190/7456/24364 = realizado da ECO
BR_SIDRA = [('pib_qq', 't/5932/n1/all/v/6564/p/last%2012/c11255/90707'),
            ('pib_aa', 't/5932/n1/all/v/6561/p/last%2012/c11255/90707'),
            ('desemprego', 't/6381/n1/all/v/4099/p/last%2024'),
            ('pim', 't/8888/n1/all/v/11601/p/last%2024/c544/129314'),
            ('pmc', 't/8880/n1/all/v/11708/p/last%2024/c11046/56734'),
            ('pms', 't/5906/n1/all/v/11623/p/last%2024/c11046/56726'),
            ('ipca15', 't/3065/n1/all/v/355/p/last%2024'),
            ('ipca15_12m', 't/3065/n1/all/v/1120/p/last%2024')]

def parse_sgs_rows(rows, daily, today, n=6):
    """Linhas do SGS [{'data':'dd/mm/aaaa','valor':'..'}] -> [[AAAA-MM-DD, valor]] em ordem, no máximo n.
    A meta da Selic traz datas futuras até a próxima reunião: só até hoje. Diárias: só os últimos ~100 dias."""
    out = []
    for r in rows or []:
        try:
            d = dt.datetime.strptime(str(r['data']), '%d/%m/%Y').date()
            v = float(str(r['valor']).replace(',', '.'))
        except Exception: continue
        if d > today or (daily and (today - d).days > 100): continue
        out.append([d.isoformat(), v])
    out.sort()
    return out[-n:]

def parse_sidra_rows(rows):
    """Resposta do SIDRA (1ª linha = cabeçalho) -> [[código do período, rótulo, valor]]; mesmo formato do ecst.json."""
    out = []
    for r in (rows or [])[1:]:
        try:
            if r.get('V') in ('...', '-', 'X', '..', None) or not re.match(r'^\d{6}$', str(r.get('D3C', ''))): continue
            out.append([r['D3C'], r.get('D3N') or '', round(float(str(r['V']).replace(',', '.')), 3)])
        except Exception: continue
    out.sort()
    return out

def _period_code(period):
    """Período da agenda ECO ('12/2026', 'Q3/2026') -> código do SIDRA/SGS ('202612', '202603')."""
    m = re.match(r'^(\d{2})/(\d{4})$', period or '')
    if m: return m.group(2) + m.group(1)
    m = re.match(r'^Q(\d)/(\d{4})$', period or '')
    if m: return f'{m.group(2)}{int(m.group(1)):02d}'
    return None

def _ref_month(day, k):
    y, m = day.year, day.month - k
    while m <= 0: m += 12; y -= 1
    return f'{y:04d}{m:02d}'

def br_event_series(e):
    """evento da agenda -> (grupo, id da série, período esperado em código AAAAMM/AAAAQQ)"""
    sid, per = e.get('series'), e.get('period')
    if sid in ('ipca15', 'desemprego', 'pim', 'pmc', 'pms', 'pib_qq'): return ('sidra', sid, _period_code(per))
    if sid == 'ipca': return ('sgs', '433', _period_code(per))
    if isinstance(sid, str) and sid.startswith('sgs:'):
        code = sid[4:]
        try: day = dt.date.fromisoformat(e['time'][:10])
        except Exception: return None
        if code == '24364': return ('sgs', code, _ref_month(day, 2))
        return ('sgs', code, _period_code(per))
    txt = f"{e.get('event_pt') or ''} {e.get('event') or ''}"
    if re.search(r'\bINPC\b', txt): return ('sgs', '188', _period_code(per))
    return None

def _has_period(body, grp, sid, code):
    for p in ((body or {}).get(grp) or {}).get(sid) or []:
        c = p[0] if grp == 'sidra' else str(p[0])[:4] + str(p[0])[5:7]
        if c == code: return True
    return False

def br_pending(events, t, body, before=1, after=40):
    """Divulgações do Brasil com horário exato, de `before` min antes até `after` min depois, cujo valor novo ainda não
    está em br.json. Sem série conhecida, conta como pendente até o fim da janela."""
    out = []
    for e in events or []:
        if not isinstance(e, dict) or e.get('country') != 'BR' or e.get('allday') or e.get('time_approx'): continue
        try: et = dt.datetime.fromisoformat(e['time'])
        except Exception: continue
        if not (et - dt.timedelta(minutes=before) <= t <= et + dt.timedelta(minutes=after)): continue
        m = br_event_series(e)
        if m and m[2] and _has_period(body, *m): continue
        out.append(e)
    return out

def br_every(state):
    return 60 if br_pending(agenda(state), now(), state['files'].get('br.json')) else 1800

def task_br(state):
    prev = state['files'].get('br.json') or {}
    p_sgs, p_sidra = prev.get('sgs') or {}, prev.get('sidra') or {}
    today = now().date()
    sgs, sidra, ok = {}, {}, 0
    def get_sgs(cf):
        code, fq = cf
        try:
            if fq == 'D':
                a = (today - dt.timedelta(days=100)).strftime('%d/%m/%Y')
                u = f'https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados?formato=json&dataInicial={a}&dataFinal={today.strftime("%d/%m/%Y")}'
            else:
                u = f'https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados/ultimos/6?formato=json'
            return parse_sgs_rows(http_get(u, timeout=20).json(), fq == 'D', today, 30 if fq == 'D' else 6)
        except Exception as e:
            print('  sgs', code, 'falhou', type(e).__name__); return None
    def get_sidra(kp):
        try: return parse_sidra_rows(http_get('https://apisidra.ibge.gov.br/values/' + kp[1], timeout=30).json())
        except Exception as e:
            print('  sidra', kp[0], 'falhou', type(e).__name__); return None
    with ThreadPoolExecutor(6) as ex:
        rs = dict(zip([c for c, _ in BR_SGS], ex.map(get_sgs, BR_SGS)))
        rd = dict(zip([k for k, _ in BR_SIDRA], ex.map(get_sidra, BR_SIDRA)))
    for c, _ in BR_SGS:
        pts = rs.get(c)
        if pts: sgs[str(c)] = pts; ok += 1
        elif str(c) in p_sgs: sgs[str(c)] = p_sgs[str(c)]
    for k, _ in BR_SIDRA:
        pts = rd.get(k)
        if pts: sidra[k] = pts; ok += 1
        elif k in p_sidra: sidra[k] = p_sidra[k]
    print(f'br: {ok}/{len(BR_SGS) + len(BR_SIDRA)} séries')
    return {'sgs': sgs, 'sidra': sidra} if (sgs or sidra) else None

# ---------------------------------------------------------------- fase 4: builds diários na hora certa
# O agendamento deste repo atrasa horas; o watcher, que já está rodando, dispara o pages.yml nos horários do cron:
#   manhã  — ter–sex a partir das 07:47 (sábado fica com o cron)
#   noite  — seg–sex quando o arquivo diário oficial da bolsa sair (checado a cada 5 min a partir das 20:00), ou às 21:55
# O pages.yml pula o cron atrasado quando já houve esse disparo (job gate). Estado em dispatch.json (sobrevive ao encadeamento).
COTAHIST = 'https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_D{d}.ZIP'

def due_slot(t, done, official_ok):
    day, hm, dow = t.date().isoformat(), t.hour * 60 + t.minute, t.isoweekday()
    if 2 <= dow <= 5 and 7 * 60 + 47 <= hm < 9 * 60 + 30 and done.get('morning') != day: return 'morning'
    if 1 <= dow <= 5 and 20 * 60 <= hm < 22 * 60 and done.get('evening') != day and (official_ok or hm >= 21 * 60 + 55): return 'evening'
    return None

def cotahist_ready(t):
    try:
        r = requests.head(COTAHIST.format(d=t.strftime('%d%m%Y')), headers=UA, timeout=30, allow_redirects=True)
        return r.status_code == 200
    except Exception: return False

def dispatch_pages(slot):
    tok, repo = os.environ.get('GH_TOKEN', ''), os.environ.get('REPO', '')
    if not tok or not repo: print('disparo (simulado):', slot); return False
    try:
        r = requests.post(f'https://api.github.com/repos/{repo}/actions/workflows/pages.yml/dispatches', timeout=30,
                          headers={'Authorization': f'Bearer {tok}', 'Accept': 'application/vnd.github+json', 'User-Agent': UA['User-Agent']},
                          json={'ref': 'main', 'inputs': {'slot': slot}})
        print('disparo do build', slot, r.status_code)
        return r.status_code == 204
    except Exception as e: print('disparo falhou', type(e).__name__); return False

def task_dispatch(state):
    t = now()
    old = state['files'].get('dispatch.json') or {}
    done = {k: old.get(k) for k in ('morning', 'evening') if old.get(k)}
    hm = t.hour * 60 + t.minute
    if t.isoweekday() <= 5 and 20 * 60 <= hm < 22 * 60 and done.get('evening') != t.date().isoformat() and time.time() - state.get('off_t', 0) >= 300:
        state['off_t'] = time.time(); state['off'] = cotahist_ready(t)
        print('arquivo oficial do dia:', 'disponível' if state['off'] else 'ainda não')
    slot = due_slot(t, done, state.get('off', False))
    if slot and dispatch_pages(slot): done[slot] = t.date().isoformat()
    return done or None


# ---------------------------------------------------------------- MOV ao vivo
B3Q = 'https://cotacao.b3.com.br/mds/api/v1/instrumentQuotation/'
B3_PORT = 'https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/'
MOV_IDX = ('IBOV', 'IBXX', 'IBXL', 'SMLL', 'IDIV')

def b3_session(t):
    """Pregão de ações (com folga para o leilão de fechamento): dias úteis 09:55–18:35 BRT."""
    m = t.hour * 60 + t.minute
    return t.weekday() < 5 and 595 <= m <= 1115

def br_num(x):
    x = (x or '').strip()
    try: return float(x.replace('.', '').replace(',', '.')) if x else None
    except ValueError: return None

def parse_b3q(j):
    """Cotação com atraso → [último, variação % vs fechamento anterior]; None sem negócio ou fora do formato."""
    try:
        if j.get('BizSts', {}).get('cd') != 'OK': return None
        q = j['Trad'][0]['scty']['SctyQtn']
        last, pct = float(q['curPrc']), q.get('prcFlcn')
        return [last, None if pct is None else round(float(pct), 4)] if last > 0 else None
    except Exception: return None

def parse_port(j):
    """Carteira do dia → (data ISO, {código: peso %}) — o peso é o do fechamento do pregão anterior."""
    h = j.get('header') or {}
    d, mth, y = (h.get('date') or '').split('/')
    y = int(y); y = y + 2000 if y < 100 else y
    parts = {r['cod'].strip(): br_num(r.get('part')) for r in j.get('results') or [] if r.get('cod')}
    return f'{y:04d}-{int(mth):02d}-{int(d):02d}', {c: p for c, p in parts.items() if p}

def mov_every(state):
    return 180 if b3_session(now()) else 3600

def task_mov(state):
    t = now(); day = t.date().isoformat()
    ports = state.setdefault('mov_ports', {})
    for idx in MOV_IDX:
        if (ports.get(idx) or {}).get('day') == day: continue
        q = base64.b64encode(json.dumps({'language': 'pt-br', 'pageNumber': 1, 'pageSize': 200, 'index': idx, 'segment': '2'}).encode()).decode()
        try:
            d, parts = parse_port(http_get(B3_PORT + q).json())
            if parts and d == day: ports[idx] = {'day': d, 'parts': parts}
        except Exception as e: print('mov: carteira', idx, 'falhou', e)
    ok_idx = [i for i in MOV_IDX if (ports.get(i) or {}).get('day') == day]
    if not ok_idx: return None
    syms = sorted(set(ok_idx) | {c for i in ok_idx for c in ports[i]['parts']})
    def one(s):
        try: return s, parse_b3q(http_get(B3Q + s, timeout=15).json())
        except Exception: return s, None
    with ThreadPoolExecutor(6) as ex: got = dict(ex.map(one, syms))
    quotes = {s: v for s, v in got.items() if v}
    print(f'mov: {len(quotes)}/{len(syms)} cotações')
    if len(quotes) < 0.5 * len(syms): return None
    return {'day': day, 'session': b3_session(t),
            'indices': {i: {'quote': quotes.get(i), 'parts': ports[i]['parts']} for i in ok_idx},
            'quotes': {s: v for s, v in quotes.items() if s not in MOV_IDX}}

# intervalo em segundos (número ou função do estado)
TASKS = [('world.json', task_world, 300), ('news.json', task_news, 240), ('fred.json', task_fred, fred_every), ('br.json', task_br, br_every), ('dispatch.json', task_dispatch, 60), ('mov.json', task_mov, mov_every)]

# ---------------------------------------------------------------- publicação
def git(*a, check=True, **kw): return subprocess.run(['git', '-C', OUT, *a], check=check, capture_output=True, text=True, **kw)

def load_existing(state):
    os.makedirs(OUT, exist_ok=True)
    for name, *_ in TASKS:
        p = os.path.join(OUT, name)
        if os.path.exists(p):
            try: state['files'][name] = json.load(open(p, encoding='utf-8'))
            except Exception: pass

def publish(changed):
    """Um commit órfão com os arquivos atuais; force-push para `live`. Sem histórico = branch sempre pequeno."""
    if os.environ.get('QT_LIVE_NOPUSH') or not os.path.isdir(os.path.join(OUT, '.git')): print('publicar (simulado):', changed); return True
    try:
        git('add', '-A')
        tree = git('write-tree').stdout.strip()
        c = subprocess.run(['git', '-C', OUT, '-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
                            'commit-tree', tree, '-m', 'live: ' + ', '.join(changed)], check=True, capture_output=True, text=True).stdout.strip()
        git('push', '-q', '-f', 'origin', f'{c}:refs/heads/live')
        print('publicado:', ', '.join(changed), c[:7])
        return True
    except subprocess.CalledProcessError as e:
        print('push falhou', (e.stderr or '')[-300:].replace(os.environ.get('GH_TOKEN', '\0'), '***'))
        return False

def run(once=False):
    t0 = time.time()
    state = {'files': {}}
    load_existing(state)
    last = {name: 0.0 for name, *_ in TASKS}
    while True:
        if not in_window(): print('fora da janela (dias úteis 07:00–22:00 BRT)'); break
        changed = []
        for name, fn, every in TASKS:
            if time.time() - last[name] < (every(state) if callable(every) else every): continue
            last[name] = time.time()
            try: body = fn(state)
            except Exception as e: print(name, 'erro', e); body = None
            if not body: continue
            old = state['files'].get(name)
            if old and content_hash(old) == content_hash(body): continue
            body = {'generated_at': now().isoformat(timespec='seconds'), **body}
            state['files'][name] = body
            with open(os.path.join(OUT, name), 'w', encoding='utf-8') as f: json.dump(body, f, ensure_ascii=False, separators=(',', ':'))
            changed.append(name)
        if changed: publish(changed)
        if once or time.time() - t0 > MAX_S: break
        time.sleep(TICK)

if __name__ == '__main__':
    if '--in-window' in sys.argv: sys.exit(0 if in_window() else 1)
    run(once='--once' in sys.argv)
