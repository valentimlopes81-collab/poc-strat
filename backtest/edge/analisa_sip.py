"""Filtro de fluxo real (fluxo_sip.py) nos toques de confirmacao.py. Principal: fluxo em bolsa > 0.
Uso: python3 analisa_sip.py <toques.csv> <minutos.csv>"""
import sys
import numpy as np, pandas as pd
T, M = pd.read_csv(sys.argv[1]), pd.read_csv(sys.argv[2]).drop_duplicates(['d', 'm']).set_index(['d', 'm'])
rng = np.random.default_rng(5)
A = {}
for d, g in M.groupby(level=0): A[d] = g.droplevel(0)
def fl(r, cols):
    g = A.get(r.d); ix = range(r.j, r.e + 1)
    if g is None or not set(ix) <= set(g.index): return np.nan
    x = g.loc[list(ix)].sum(); b, s = sum(x[c[0]] for c in cols), sum(x[c[1]] for c in cols)
    return r.dir * (b - s) / (b + s) if b + s else np.nan
T['lit'] = [fl(r, [('buy', 'sell')]) for r in T.itertuples()]
T['tudo'] = [fl(r, [('buy', 'sell'), ('offbuy', 'offsell')]) for r in T.itertuples()]
print('com fluxo:', T.lit.notna().sum(), 'de', len(T)); T = T[T.lit.notna()]


def per(x): g = x.groupby('d').R.agg(['sum', 'size']); return g
def boot(x, n=4000):
    g = per(x).to_numpy(float); b = g[rng.integers(0, len(g), (n, len(g)))].sum(1); return np.quantile(b[:, 0] / b[:, 1], [.025, .975])
def show(n, x):
    if len(x) < 15: return print(f'{n:34s} n={len(x)}')
    lo, hi = boot(x); print(f'{n:34s} n={len(x):5d} {x.R.mean():+.3f}R [{lo:+.2f};{hi:+.2f}] +1R {x.sym.mean():.1%}')
def dif(n, x, c):
    """a favor - contra, bootstrap por dia"""
    a = x.assign(f=x[c] > 0).pivot_table(index='d', columns='f', values='R', aggfunc=['sum', 'size'], fill_value=0).to_numpy(float)
    b = a[rng.integers(0, len(a), (4000, len(a)))].sum(1); v = b[:, 1] / b[:, 3] - b[:, 0] / b[:, 2]
    print(f'{n:34s} diferenca {x.R[x[c] > 0].mean() - x.R[x[c] <= 0].mean():+.3f}R [{np.nanquantile(v, .025):+.2f};{np.nanquantile(v, .975):+.2f}]')


for c, nome in (('lit', 'PRINCIPAL: em bolsa'), ('tudo', 'com fora de bolsa')):
    print('==', nome)
    for kd in ('real', 'placebo'):
        k = T[T.kind == kd]
        for p, x in (('tudo', k), ('2022-24', k[k.d < '2025']), ('2025-26', k[k.d >= '2025']), ('gamma+', k[~k.neg]), ('gamma-', k[k.neg])):
            show(f'{kd} {p} a favor', x[x[c] > 0]); show(f'{kd} {p} contra', x[x[c] <= 0]); dif(f'{kd} {p}', x, c)
        k = k.assign(t=pd.qcut(k[c], 3, labels=['baixo', 'medio', 'alto']))
        for t in ('baixo', 'medio', 'alto'): show(f'{kd} terco {t}', k[k.t == t])
