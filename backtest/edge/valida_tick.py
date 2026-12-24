"""Quanto acerta a tick rule? Compara com o lado pelo bid/ask do momento, em minutos ao acaso.
Uso: python3 valida_tick.py <toques.csv> [n minutos]"""
import sys
ARG = sys.argv[1:]; sys.argv = ['x', ARG[0], '/dev/null']
import numpy as np, pandas as pd
from fluxo_sip import BAD, get, iso
T = pd.read_csv(ARG[0]).sample(int(ARG[1]) if len(ARG) > 1 else 10, random_state=3); ok = n = 0; q1, t1 = [], []
for r in T.itertuples():
    a, b = iso(r.d, r.e), iso(r.d, r.e + 1) - pd.Timedelta('1ms'); f = lambda x: x.strftime('%Y-%m-%dT%H:%M:%S.%fZ')
    t = pd.DataFrame([(pd.Timestamp(x['t']), x['p'], x['s']) for x in get('trades', f(a), f(b)) if x['x'] != 'D' and not BAD & set(x.get('c') or [])], columns=['t', 'p', 's'])
    q = pd.DataFrame([(pd.Timestamp(x['t']), x['bp'], x['ap']) for x in get('quotes', f(a), f(b)) if x['ap'] >= x['bp'] > 0], columns=['t', 'b', 'a'])
    ch = np.sign(t.p.diff()).replace(0, np.nan).ffill(); m = pd.merge_asof(t.assign(k=ch), q, on='t', allow_exact_matches=False)
    mid = (m.a + m.b) / 2; m['q'] = np.sign(m.p - mid).replace(0, np.nan); v = m.dropna()
    ok += (v.s * (v.q == v.k)).sum(); n += v.s.sum(); q1.append((v.s * v.q).sum() / v.s.sum()); t1.append((v.s * v.k).sum() / v.s.sum())
print(f'volume com o mesmo lado: {ok / n:.1%} · correlacao do delta por minuto: {np.corrcoef(q1, t1)[0, 1]:.2f} · mesmo sinal: {np.mean(np.sign(q1) == np.sign(t1)):.0%} ({len(q1)} min)')
