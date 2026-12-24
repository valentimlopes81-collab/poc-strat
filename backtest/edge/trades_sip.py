"""Guarda os trades reais do QQQ (Alpaca SIP) dos minutos de cada toque, um parquet por bloco.
Uso: python3 trades_sip.py <toques.csv> <pasta> [segundos maximos]"""
import sys
ARG = sys.argv[1:]; sys.argv = ['x', ARG[0], '/dev/null', *ARG[2:]]
import os, random, time
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
from fluxo_sip import BAD, END, get, iso
os.makedirs(ARG[1], exist_ok=True); need = {}
for r in pd.read_csv(ARG[0]).itertuples(): need.setdefault(r.d, set()).update(range(r.j, r.e + 1))
jobs = []
for d, ms in need.items():
    ms = sorted(ms); a = b = ms[0]
    for m in ms[1:] + [10 ** 6]:
        if m != b + 1: jobs.append((d, a, b)); a = m
        b = m
tem = {}
for f in os.listdir(ARG[1]):
    if f.endswith('.parquet'): d, a, b = f[:-8].split('_'); tem.setdefault(d, []).append((int(a), int(b)))
jobs = [(d, a, b) for d, a, b in jobs if not any(x <= a and b <= y for x, y in tem.get(d, []))]
random.Random(1).shuffle(jobs); print(len(jobs), 'blocos', flush=True)


def job(x):
    d, a, b = x; f = f'{ARG[1]}/{d}_{a}_{b}.parquet'
    if os.path.exists(f) or time.time() > END: return
    g = lambda t: t.strftime('%Y-%m-%dT%H:%M:%S.%fZ')
    t = [(t['t'], t['p'], t['s'], t['x'] != 'D') for t in get('trades', g(iso(d, a)), g(iso(d, b + 1) - pd.Timedelta('1ms'))) if not BAD & set(t.get('c') or [])]
    t = pd.DataFrame(t, columns=['t', 'p', 's', 'lit']); t['t'] = pd.to_datetime(t.t, format='ISO8601')
    t.astype({'p': 'float32', 's': 'int32'}).to_parquet(f + '.tmp'); os.rename(f + '.tmp', f)


with ThreadPoolExecutor(16) as ex:
    for i, _ in enumerate(ex.map(job, jobs)):
        if i % 200 == 0: print(i, time.strftime('%T'), flush=True)
