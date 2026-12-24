"""Absorcao no strike, com os trades reais do QQQ (trades_sip.py).

REGRA FIXADA ANTES DOS RESULTADOS (24/12/2026):
  - toques, entrada, stop e saidas: os de confirmacao.py (o preco ja rejeitou e nunca passou mais de k para la);
  - zona do strike: trades em bolsa a menos de 0,1k do nivel ou para la dele, do toque ate a confirmacao;
  - ABSORCAO = as duas condicoes:
      1. agressao contra a entrada na zona: (agressor para dentro do nivel - o outro lado) / total >= 10%;
      2. volume anormal: volume dos minutos da janela >= 1,5x a mediana dos mesmos minutos nas 20 sessoes anteriores;
  - agressor pela tick rule (acerta em ~78% do volume).
  - PASSA se, nos strikes, a absorcao for melhor que o resto em 2022-24 E em 2025-26, e tiver media > 0R no total.
  - Uma so regra principal. Os tercos do indice (agressao x volume) sao so descricao.
Uso: python3 absorcao.py <toques.csv> <pasta trades> <volume.parquet>"""
import glob, os, sys
import numpy as np, pandas as pd
T = pd.read_csv(sys.argv[1]); rng = np.random.default_rng(5)
B = {}
for f in glob.glob(sys.argv[2] + '/*.parquet'):
    d, a, b = os.path.basename(f)[:-8].split('_'); B.setdefault(d, []).append((int(a), int(b), f))
m = pd.read_parquet(sys.argv[3]); m = m[~m.index.duplicated()].between_time('09:30', '11:45')
V = m.volume.set_axis(pd.MultiIndex.from_arrays([m.index.strftime('%Y-%m-%d'), m.index.hour * 60 + m.index.minute - 570])).unstack()
N = V.rolling(20, min_periods=15).median().shift()




def calc(r):
    f = next((f for a, b, f in B.get(r.d, []) if a <= r.j and r.e <= b), None)
    if f is None: return np.nan, np.nan
    t = pd.read_parquet(f); t = t[t.lit]; s = np.sign(t.p.diff().round(4)).replace(0, np.nan).ffill()
    mm = (t.t.dt.tz_convert('America/New_York')); mi = mm.dt.hour * 60 + mm.dt.minute - 570
    z = (mi >= r.j) & (mi <= r.e) & (r.dir * (t.p - r.L) <= .1 * r.k) & s.notna()
    v = t.s[z].sum(); agr = -r.dir * (t.s[z] * s[z]).sum() / v if v else np.nan
    ms = list(range(r.j, r.e + 1)); return agr, V.loc[r.d, ms].sum() / N.loc[r.d, ms].sum()


T[['agr', 'vol']] = [calc(r) for r in T.itertuples()]
print('com dados', T.agr.notna().sum(), 'de', len(T)); T = T.dropna(subset=['agr', 'vol'])
T['abs'] = (T.agr >= .1) & (T.vol >= 1.5)


def boot(x):
    g = x.groupby('d').R.agg(['sum', 'size']).to_numpy(float); b = g[rng.integers(0, len(g), (4000, len(g)))].sum(1); return np.quantile(b[:, 0] / b[:, 1], [.025, .975])
def show(n, x):
    if len(x) < 10: return print(f'{n:36s} n={len(x)}')
    lo, hi = boot(x); print(f'{n:36s} n={len(x):5d} {x.R.mean():+.3f}R [{lo:+.2f};{hi:+.2f}] +1R {x.sym.mean():.1%}')
def dif(n, x):
    if x['abs'].nunique() < 2: return
    a = x.pivot_table(index='d', columns='abs', values='R', aggfunc=['sum', 'size'], fill_value=0).to_numpy(float)
    b = a[rng.integers(0, len(a), (4000, len(a)))].sum(1)
    with np.errstate(all='ignore'): v = b[:, 1] / b[:, 3] - b[:, 0] / b[:, 2]
    print(f'{n:36s} diferenca {x.R[x["abs"]].mean() - x.R[~x["abs"]].mean():+.3f}R [{np.nanquantile(v, .025):+.2f};{np.nanquantile(v, .975):+.2f}]')


for kd in ('real', 'placebo'):
    k = T[T.kind == kd]
    for p, x in (('tudo', k), ('2022-24', k[k.d < '2025']), ('2025-26', k[k.d >= '2025']), ('gamma+', k[~k.neg]), ('gamma-', k[k.neg])):
        show(f'{kd} {p} absorcao', x[x['abs']]); show(f'{kd} {p} sem', x[~x['abs']]); dif(f'{kd} {p}', x)
    show(f'{kd} so agressao >=10%', k[k.agr >= .1]); show(f'{kd} so volume >=1,5x', k[k.vol >= 1.5])
    q = pd.qcut(k.agr.clip(0) * k.vol + k.agr.clip(upper=0) * 1e-3, 3, labels=False)
    for i, n in enumerate(('baixo', 'medio', 'alto')): show(f'{kd} indice {n}', k[q == i])
