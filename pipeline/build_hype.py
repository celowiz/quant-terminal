"""Pipeline HYPE: retrato diário + histórico acumulado de perpétuos Hyperliquid (cripto + HIP-3).

Armazenamento custo zero: grava public/data/hype.json no artefato do GitHub Pages (sem commits de dados na main).
O workflow pages.yml restaura o artefato anterior antes do pipeline; cada execução mescla o histórico diário
preservando Open Interest (OI) e funding históricos que a API pública não serve em série longa, e respeitando
o limite de ~5.000 velas da API.
"""
import datetime as dt
import json
import math
import os
import random
import sys
import time
import requests

sys.path.insert(0, os.path.dirname(__file__))
import common  # noqa: E402

HYPERLIQUID_INFO = 'https://api.hyperliquid.xyz/info'
MAX_DAILY_BARS = 1825  # ~5 anos por mercado rastreado
TOP_CRYPTO_MARKETS = 80
HISTORY_CRYPTO_TOP = 15
HISTORY_HIP3_TOP = 25

PRIORITY_HISTORY_COINS = [
    'xyz:BRENTOIL', 'xyz:CL', 'xyz:GOLD', 'xyz:SILVER', 'xyz:COPPER',
    'xyz:NATGAS', 'xyz:PLATINUM', 'xyz:PALLADIUM', 'xyz:XYZ100', 'xyz:SP500',
    'xyz:NVDA', 'xyz:TSLA', 'xyz:AAPL', 'xyz:MSFT', 'xyz:META',
    'BTC', 'ETH', 'SOL', 'HYPE', 'XRP',
]

COMMODITIES = {
    'BRENTOIL', 'BRENT', 'CL', 'WTI', 'OIL', 'USOIL', 'CRUDE',
    'NATGAS', 'GAS', 'GOLD', 'SILVER', 'COPPER', 'PLATINUM', 'PALLADIUM',
    'WHEAT', 'SOY', 'CORN', 'COFFEE', 'SUGAR', 'URANIUM', 'GOLDJM', 'SILVERJM',
}
INDICES = {
    'XYZ100', 'SP500', 'USA500', 'USA100', 'US500', 'USTECH', 'SMALL2000',
    'JPN225', 'EWY', 'KWEB', 'EUR', 'GBP', 'JPY', 'DXY', 'USBOND', '10Y',
    'MAG7', 'SEMIS', 'SEMI', 'USENERGY', 'INFOTECH', 'DEFENSE', 'ENERGY',
    'BIOTECH', 'ROBOT', 'NUCLEAR', 'GLDMINE', 'TOTAL2', 'OTHERS', 'BTCD', 'H100',
}
CRYPTO_SYMS = {
    'BTC', 'ETH', 'SOL', 'HYPE', 'XRP', 'DOGE', 'SUI', 'BNB', 'LTC', 'LINK',
    'BCH', 'AVAX', 'ADA', 'DOT', 'UNI', 'AAVE', 'XMR', 'ZEC', 'ENA', 'PUMP',
    'FARTCOIN', 'LIT', 'LIGHTER', 'XPL', 'IP', 'USDE', 'PEPE', 'WIF', 'ARB', 'OP',
}


def hl_post(payload, *, tries=5, timeout=20, base_delay=1.5, session=None, sleep_fn=time.sleep):
    """POST JSON em https://api.hyperliquid.xyz/info com retry, backoff exponencial e jitter."""
    cli = session or requests
    last_err = None
    for attempt in range(tries):
        try:
            r = cli.post(
                HYPERLIQUID_INFO,
                json=payload,
                headers={**common.UA, 'Content-Type': 'application/json'},
                timeout=timeout,
            )
            if r.status_code == 200:
                return r.json()
            last_err = f'HTTP {r.status_code}'
            if r.status_code not in (429, 500, 502, 503, 504):
                break
        except Exception as e:
            last_err = repr(e)
        if attempt < tries - 1:
            delay = min(16.0, base_delay * (2 ** attempt)) + random.uniform(0.0, 0.5)
            sleep_fn(delay)
    raise RuntimeError(f'Hyperliquid {payload.get("type")}: {last_err}')


def _num(v):
    if v is None or v == '':
        return None
    try:
        x = float(v)
        return None if (math.isnan(x) or math.isinf(x)) else x
    except Exception:
        return None


def classify_coin(coin, dex=''):
    s = str(coin or '').strip()
    if ':' in s:
        d, sym = s.split(':', 1)
    else:
        d, sym = '', s
    d = (dex or d).lower()
    su = sym.upper()
    if not d:
        return 'crypto'
    if su in COMMODITIES:
        return 'commodities'
    if su in INDICES:
        return 'indices'
    if d == 'hyna' or su in CRYPTO_SYMS:
        return 'crypto'
    return 'equities'


def parse_meta_and_ctxs(meta, ctxs, dex='', dex_name=''):
    if not isinstance(meta, dict) or not isinstance(meta.get('universe'), list) or not isinstance(ctxs, list):
        return []
    out = []
    for u, c in zip(meta['universe'], ctxs):
        if not isinstance(u, dict) or not isinstance(c, dict) or u.get('isDelisted'):
            continue
        coin = str(u.get('name') or '').strip()
        if not coin:
            continue
        mark_px = _num(c.get('markPx'))
        if mark_px is None or mark_px <= 0:
            continue
        prev_px = _num(c.get('prevDayPx'))
        mid_px = _num(c.get('midPx'))
        oracle_px = _num(c.get('oraclePx'))
        vol24 = _num(c.get('dayNtlVlm')) or 0.0
        oi_base = _num(c.get('openInterest')) or 0.0
        oi_usd = oi_base * mark_px
        funding = _num(c.get('funding'))
        funding_ann = (funding * 24.0 * 365.0 * 100.0) if funding is not None else None
        ch24 = (((mark_px / prev_px) - 1.0) * 100.0) if (prev_px and prev_px > 0) else None
        ch24_abs = (mark_px - prev_px) if (prev_px and prev_px > 0) else None
        d = dex or (coin.split(':', 1)[0] if ':' in coin else '')
        out.append({
            'coin': coin,
            'dex': d,
            'dexName': dex_name or (d.upper() if d else 'Main'),
            'cat': classify_coin(coin, d),
            'isHip3': bool(d),
            'markPx': common.clean(mark_px, 6),
            'midPx': common.clean(mid_px, 6),
            'oraclePx': common.clean(oracle_px, 6),
            'prevDayPx': common.clean(prev_px, 6),
            'ch24': common.clean(ch24, 3),
            'ch24Abs': common.clean(ch24_abs, 6),
            'vol24h': common.clean(vol24, 2),
            'oiBase': common.clean(oi_base, 4),
            'oiUsd': common.clean(oi_usd, 2),
            'funding1h': common.clean(funding, 8),
            'fundingAnn': common.clean(funding_ann, 3),
            'maxLev': _num(u.get('maxLeverage')),
            'szDecimals': int(u.get('szDecimals') or 2),
        })
    return out


def merge_daily_history(existing_rows, candles, today_str, snapshot_oi=None, snapshot_fund_ann=None, max_bars=MAX_DAILY_BARS):
    """Mescla barras diárias anteriores com velas novas, preservando OI e funding históricos já gravados.

    Formato de cada linha: [date_iso, o, h, l, c, v, oiUsd, fundingAnn]
    """
    by_day = {}
    for row in (existing_rows or []):
        if isinstance(row, list) and len(row) >= 6 and isinstance(row[0], str):
            oi_old = row[6] if len(row) > 6 else None
            fa_old = row[7] if len(row) > 7 else None
            by_day[row[0]] = [row[0], row[1], row[2], row[3], row[4], row[5], oi_old, fa_old]

    for bar in (candles or []):
        t_ms = _num(bar.get('t'))
        o = _num(bar.get('o'))
        h = _num(bar.get('h'))
        lo = _num(bar.get('l'))
        c = _num(bar.get('c'))
        v = _num(bar.get('v')) or 0.0
        if t_ms is None or o is None or h is None or lo is None or c is None:
            continue
        day = dt.datetime.fromtimestamp(t_ms / 1000.0, tz=dt.timezone.utc).strftime('%Y-%m-%d')
        prev = by_day.get(day)
        oi_keep = prev[6] if prev else None
        fa_keep = prev[7] if prev else None
        by_day[day] = [
            day,
            common.clean(o, 6),
            common.clean(h, 6),
            common.clean(lo, 6),
            common.clean(c, 6),
            common.clean(v, 2),
            oi_keep,
            fa_keep,
        ]

    if today_str in by_day:
        if snapshot_oi is not None:
            by_day[today_str][6] = common.clean(snapshot_oi, 2)
        if snapshot_fund_ann is not None:
            by_day[today_str][7] = common.clean(snapshot_fund_ann, 3)

    rows = [by_day[k] for k in sorted(by_day.keys())]
    if len(rows) > max_bars:
        rows = rows[-max_bars:]
    return rows


def load_prev(rel='hype.json'):
    p = os.path.join(common.OUT, rel)
    if not os.path.exists(p):
        return None
    try:
        with open(p, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return None


def select_history_coins(markets):
    by_coin = {m['coin']: m for m in markets}
    picked = []
    seen = set()
    for c in PRIORITY_HISTORY_COINS:
        if c in by_coin and c not in seen:
            picked.append(c)
            seen.add(c)
    hip3 = sorted([m for m in markets if m['isHip3']], key=lambda x: -(x.get('vol24h') or 0))
    for m in hip3[:HISTORY_HIP3_TOP]:
        if m['coin'] not in seen:
            picked.append(m['coin'])
            seen.add(m['coin'])
    crypto = sorted([m for m in markets if not m['isHip3']], key=lambda x: -(x.get('vol24h') or 0))
    for m in crypto[:HISTORY_CRYPTO_TOP]:
        if m['coin'] not in seen:
            picked.append(m['coin'])
            seen.add(m['coin'])
    return picked


def build(post_fn=hl_post):
    prev = load_prev('hype.json') or {}
    prev_daily = prev.get('daily') if isinstance(prev.get('daily'), dict) else {}

    try:
        main_res = post_fn({'type': 'metaAndAssetCtxs'})
        dex_list = post_fn({'type': 'perpDexs'})
    except Exception as e:
        print(f'HYPE: falha na API ({e}); mantendo snapshot anterior se existir')
        if prev.get('markets'):
            return prev
        raise

    markets = []
    if isinstance(main_res, list) and len(main_res) >= 2:
        crypto = parse_meta_and_ctxs(main_res[0], main_res[1], '', 'Main')
        crypto.sort(key=lambda x: -(x.get('vol24h') or 0))
        markets.extend(crypto[:TOP_CRYPTO_MARKETS])

    if isinstance(dex_list, list):
        for d in dex_list:
            if not isinstance(d, dict) or not d.get('name'):
                continue
            name = str(d['name']).strip()
            full_name = str(d.get('fullName') or name.upper())
            try:
                res = post_fn({'type': 'metaAndAssetCtxs', 'dex': name})
                if isinstance(res, list) and len(res) >= 2:
                    ms = parse_meta_and_ctxs(res[0], res[1], name, full_name)
                    active = [m for m in ms if (m.get('vol24h') or 0) > 0 or (m.get('oiUsd') or 0) > 0]
                    markets.extend(active)
            except Exception as e:
                print(f'HYPE: dex {name} ignorado ({e})')

    markets.sort(key=lambda x: -(x.get('vol24h') or 0))
    by_coin = {m['coin']: m for m in markets}
    today_utc = dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%d')
    now_ms = int(time.time() * 1000)

    daily = dict(prev_daily)
    for coin in select_history_coins(markets):
        existing = prev_daily.get(coin) or []
        lookback_days = 14 if len(existing) >= 30 else 365
        start_ms = now_ms - lookback_days * 86400 * 1000
        try:
            candles = post_fn({
                'type': 'candleSnapshot',
                'req': {'coin': coin, 'interval': '1d', 'startTime': start_ms, 'endTime': now_ms},
            })
        except Exception as e:
            print(f'HYPE: velas 1d de {coin} falharam ({e})')
            candles = []
        m = by_coin.get(coin, {})
        daily[coin] = merge_daily_history(
            existing,
            candles,
            today_utc,
            snapshot_oi=m.get('oiUsd'),
            snapshot_fund_ann=m.get('fundingAnn'),
        )

    out = {
        'generated_at': common.now_iso(),
        'as_of': str(common.today_brt()),
        'market_count': len(markets),
        'hip3_count': sum(1 for m in markets if m['isHip3']),
        'crypto_count': sum(1 for m in markets if not m['isHip3']),
        'markets': markets,
        'daily': daily,
    }
    common.save('hype.json', out)
    return out


if __name__ == '__main__':
    build()
