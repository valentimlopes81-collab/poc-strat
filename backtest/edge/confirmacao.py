"""Entrada com confirmacao no nivel, com e sem order flow (regra fixada antes de ver resultados).

Toque: igual ao backtest_edge (1.º toque, 9:30-11:30 ET, vela de abertura nao conta), em qualquer regime.
Confirmacao: nos 10 min a partir do toque, 1.º fecho de 1 min de volta >= 0,1k para o lado de onde veio,
sem ter passado mais de k para la do nivel. Entrada nesse fecho.
SL = extremo desde o toque + 0,1k (minimo 0,25k). Metade a 1,4R e BE; resto a 2,7R. Custo 0,03 QQQ.
Fluxo = compras - vendas agressoras (perpetuo QQQUSDT, Binance), desde o toque ate a confirmacao:
  a favor = delta com o sinal da entrada; absorcao = delta CONTRA a entrada e mesmo assim o preco rejeita.
Uso: python3 confirmacao.py <levels.json> <m1.parquet> <bn.parquet> [toques.csv]
"""
import sys
import numpy as np, pandas as pd
A = sys.argv[1:5]
sys.argv = ['x', A[0], A[1], '/dev/null']
src = open(__file__.replace('confirmacao.py', 'backtest_edge.py')).read()
exec(src[:src.index("rows, cand = [], []")] + "rows, cand = [], []\n" + src[src.index("sess = {}\n"):src.index("T = pd.DataFrame(rows)")].replace("NPLA", "0"))
F = pd.read_parquet(A[2]); F = F[~F.index.duplicated()]
rng = np.random.default_rng(5); out = []
for d, (o, h, l, c, k, sl, neg, lv) in sess.items():
    if d < '2022-11-14' or not ln[d].get('gamma_wall_0dte'): continue
    t0 = pd.Timestamp(d + ' 09:30')
    f = F.reindex(pd.date_range(t0, periods=len(c), freq='min')) if d >= '2026-05-01' else None
    ok = f is not None and f.delta.notna().mean() > .95
    dl, vol = (f.delta.fillna(0).to_numpy(), f.volume.fillna(0).to_numpy()) if ok else (None, None)
    pl = {round(o[0] + x * k) for x in rng.choice(cand, 60)}
    pl = [x for x in pl if min(abs(x - y) for y in lv) >= 1]
    for kind, Ls in (('real', lv), ('placebo', pl)):
        for L in Ls:
            t = trade(o, h, l, c, L, k, False, 120)
            if not t: continue
            j, dr = t; ext = 0
            for e in range(j, min(j + 11, len(c) - 1)):
                ext = max(ext, (L - l[e]) if dr > 0 else (h[e] - L))
                if ext > k: break
                if dr * (c[e] - L) >= .1 * k:
                    s = max(dr * (c[e] - (L - dr * (ext + .1 * k))), .25 * k)
                    R, sym, mae = exits(h, l, c, e + 1, c[e], dr, s)
                    r = dict(d=d, kind=kind, neg=neg, dir=dr, R=R, sym=sym, L=float(L), j=j, e=e, k=k)
                    if ok:
                        r['flow'] = dr * dl[j:e + 1].sum() / max(vol[j:e + 1].sum(), 1e-9)
                        r['pre'] = dr * dl[max(j - 5, 0):j].sum() / max(vol[max(j - 5, 0):j].sum(), 1e-9)
                    out.append(r); break
T = pd.DataFrame(out)
if len(A) > 3: T.to_csv(A[3], index=False)


def boot(x, n=3000):
    g = x.groupby('d').R.agg(['sum', 'size']).to_numpy(float); b = g[rng.integers(0, len(g), (n, len(g)))].sum(1)
    return np.quantile(b[:, 0] / b[:, 1], [.025, .975])


def show(n, x):
    if len(x) < 15: return print(f'{n:44s} n={len(x)} (poucos)')
    lo, hi = boot(x); print(f'{n:44s} n={len(x):5d} dias={x.d.nunique():4d} {x.R.mean():+.3f}R [{lo:+.2f};{hi:+.2f}] 1:1 {x.sym.mean():.1%}')


print('== so preco (rejeicao), 2022-11 a 2026-12')
for kd in ('real', 'placebo'):
    x = T[T.kind == kd]; show(kd, x)
    show('  2022-24', x[x.d < '2025']); show('  2025-26', x[x.d >= '2025'])
    show('  gamma+', x[~x.neg.astype(bool)]); show('  gamma-', x[x.neg.astype(bool)])
print('== com fluxo, 2026-05 a 2026-12')
Q = T[T.flow.notna()]
for kd in ('real', 'placebo'):
    x = Q[Q.kind == kd]; show(kd + ' sem filtro', x)
    show('  fluxo a favor', x[x.flow > 0]); show('  fluxo forte a favor (>10%)', x[x.flow > .1])
    show('  absorcao (fluxo contra, preco rejeita)', x[x.flow < 0]); show('  chegada com fluxo contra + viragem', x[(x.pre < 0) & (x.flow > 0)])
x = Q[Q.kind == 'placebo']; print('corr(fluxo, R) nos niveis ao acaso:', round(x.flow.corr(x.R, 'spearman'), 3))
