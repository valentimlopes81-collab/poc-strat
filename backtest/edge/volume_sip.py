"""Volume real do QQQ por minuto, 9:30-11:45 ET (Alpaca SIP). Uso: python3 volume_sip.py <saida.parquet>"""
import sys
OUT = sys.argv[1]; sys.argv = ['x', '', '']
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
from fluxo_sip import get
ms = pd.date_range('2022-10-01', '2026-12-01', freq='MS')
f = lambda a: [(b['t'], b['v']) for b in get('bars', a.strftime('%Y-%m-%dT00:00:00Z'), min(a + pd.offsets.MonthEnd(1), pd.Timestamp('2026-12-08')).strftime('%Y-%m-%dT23:59:59Z'), timeframe='1Min')]
with ThreadPoolExecutor(12) as ex: r = pd.DataFrame(sum(ex.map(f, ms), []), columns=['t', 'volume'])
r = r.set_index(pd.to_datetime(r.t).dt.tz_convert('America/New_York').dt.tz_localize(None)).sort_index()[['volume']]
r = r.between_time('09:30', '11:45'); r.to_parquet(OUT); print(len(r), r.index.min(), r.index.max())
