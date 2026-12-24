"""Velas reais de 1 min do QQQ (Alpaca SIP, sem ajustes), hora de NY sem fuso. Uso: python3 precos_sip.py <saida.parquet>"""
import sys
OUT = sys.argv[1]; sys.argv = ['x', '', '']
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
from fluxo_sip import get
ms = pd.date_range('2016-01-01', '2026-12-01', freq='MS'); FIM = pd.Timestamp('2026-12-08')
f = lambda a: [(b['t'], b['o'], b['h'], b['l'], b['c'], b['v']) for b in get('bars', a.strftime('%Y-%m-%dT00:00:00Z'), min(a + pd.offsets.MonthEnd(1), FIM).strftime('%Y-%m-%dT23:59:59Z'), timeframe='1Min', adjustment='raw')]
with ThreadPoolExecutor(14) as ex: r = pd.DataFrame(sum(ex.map(f, ms), []), columns=['t', 'open', 'high', 'low', 'close', 'volume'])
r = r.set_index(pd.to_datetime(r.t).dt.tz_convert('America/New_York').dt.tz_localize(None)).sort_index().drop(columns='t')
r.to_parquet(OUT); print(len(r), r.index.min(), r.index.max())
