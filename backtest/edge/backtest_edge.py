"""Backtest das plays do briefing (regras fixadas antes de ver resultados).

Regime (GEX total às 9:15): + = fade do 1.º toque; - = quebra (fecho 5m >= k para lá) + reteste.
Janela de entrada 9:30-11:30 ET. A 1.ª vela de 5 min a tocar no nível anula-o. Nível a >= 0,25k da abertura.
SL = min(1 QQQ + 0,25k, k); k = 0,10 x ATR14. Metade sai a 1,4R e o stop passa a BE; o resto sai a 2,7R.
Fecho às 15:55 (12:55 em meias sessões). SL ganha quando a mesma vela de 1 min toca SL e TP. Custo 0,03 QQQ.
Placebo: strikes inteiros à mesma distância (em k) mas a >= 1 QQQ de qualquer nível de GEX.
Uso: python3 backtest_edge.py <levels.json> <m1.parquet> <trades.csv>
"""
import json, sys
import numpy as np, pandas as pd

import os
LV, M1, OUT = sys.argv[1:4]
VAR = os.environ.get('VAR', 'base')                    # so para robustez: base | k | meio | 2k | 1R | 3R | fecho
COST, NPLA = 0.03, 60
RR1, RR2 = {'1R': (1, 1), '3R': (3, 3), 'fecho': (99, 99)}.get(VAR, (1.4, 2.7))
rng = np.random.default_rng(11)
KEYS = [('gamma_wall_0dte', 'GW0'), ('call_res_0dte', 'CR0'), ('put_sup_0dte', 'PS0'), ('call_wall', 'CW'), ('put_wall', 'PW'), ('zero_gamma', 'ZG')]


def exits(hi, lo, cl, i, entry, d, sl):
    """devolve (R do plano, R simetrico 1:1 -> reagiu?, MAE em R)"""
    st, half, r, mae = entry - d * sl, False, 0.0, 0.0
    sym = None
    for j in range(i, len(hi)):
        adv = (entry - lo[j]) if d > 0 else (hi[j] - entry)
        fav = (hi[j] - entry) if d > 0 else (entry - lo[j])
        if not half: mae = max(mae, adv / sl)
        if sym is None:
            if adv >= sl: sym = 0
            elif j > i and fav >= sl: sym = 1
        if (lo[j] <= st) if d > 0 else (hi[j] >= st):
            r += 0 if half else -1; break
        if j == i: continue
        if not half and fav >= RR1 * sl: half, r, st = True, .5 * RR1, entry
        if half and fav >= RR2 * sl: r += .5 * RR2; break
    else:
        r += (.5 if half else 1) * d * (cl[-1] - entry) / sl
    return r - COST / sl, sym, min(mae, 1)


def trade(o, h, l, c, L, k, neg, end):
    """primeiro sinal no nivel L; devolve (indice, direcao) ou None"""
    op = o[0]
    if abs(L - op) < .25 * k or l[:5].min() <= L <= h[:5].max(): return None
    side = 1 if L > op else -1                      # nivel acima (+1) ou abaixo (-1)
    if not neg:
        hit = np.where((h[5:end] >= L) if side > 0 else (l[5:end] <= L))[0]
        return (hit[0] + 5, -side) if len(hit) else None
    for e in range(9, end, 5):                       # fechos de 5 min
        if side * (c[e] - L) >= k:
            hit = np.where((l[e + 1:end] <= L) if side > 0 else (h[e + 1:end] >= L))[0]
            return (hit[0] + e + 1, side) if len(hit) else None
    return None


m = pd.read_parquet(M1); m = m[~m.index.duplicated()]
rth = m.between_time('09:30', '15:59')
S = {str(d): g for d, g in rth.groupby(rth.index.date) if len(g) > 180}
D = pd.DataFrame({d: dict(h=g.high.max(), l=g.low.min(), c=g.close.iloc[-1]) for d, g in S.items()}).T
pc = D.c.shift()
atr = pd.concat([D.h - D.l, (D.h - pc).abs(), (D.l - pc).abs()], axis=1).max(axis=1).rolling(14).mean().shift()
ln = {r['session']: r for r in json.load(open(LV))}
on = m[(m.index.hour * 60 + m.index.minute < 555) | (m.index.hour >= 18)]
key = (on.index + pd.Timedelta(hours=6)).strftime('%Y-%m-%d')
ON = on.groupby(key).agg(h=('high', 'max'), l=('low', 'min'))
days = list(D.index); rows, cand = [], []
sess = {}
for i, d in enumerate(days):
    r = ln.get(d)
    if not r or i < 15 or not atr[d] > 0: continue
    g = S[d]; o, h, l, c = (g[x].to_numpy() for x in ('open', 'high', 'low', 'close'))
    lim = 205 if len(g) < 300 else 385
    o, h, l, c = o[:lim], h[:lim], l[:lim], c[:lim]
    k = .1 * atr[d]; sl = {'k': k, 'meio': .5 * k, '2k': 2 * k}.get(VAR, min(1 + .25 * k, k)); neg = r['gex_b'] < 0; p = D.loc[days[i - 1]]
    price = [p.h, p.l, p.c] + (list(ON.loc[d]) if d in ON.index else [])
    lv = {}
    for a, b in KEYS:
        if r.get(a) and np.isfinite(r[a]): lv.setdefault(round(r[a], 2), []).append(b)
    sess[d] = (o, h, l, c, k, sl, neg, list(lv))
    for L, names in lv.items():
        cand.append((L - o[0]) / k)
        t = trade(o, h, l, c, L, k, neg, 120)
        if not t: continue
        j, dr = t; R, sym, mae = exits(h, l, c, j, L, dr, sl)
        sig = r.get('sigma'); fam = ['gamma']
        if any(abs(x - L) <= .5 * k for x in price): fam.append('preco')
        if L in (r.get('oi_top') or []): fam.append('ativ')
        if sig and min(abs(L - r['spot'] - sig), abs(L - r['spot'] + sig)) <= .5 * k: fam.append('vol')
        imp = (L - c[max(j - 5, 0)]) / k                # distancia percorrida nos 5 min antes do toque
        rows.append(dict(d=d, kind='real', L=L, names='+'.join(names), neg=neg, dir=dr, min=j, R=R, sym=sym, mae=mae, fam=len(fam), fams='+'.join(fam), imp=abs(imp), k=k, sl=sl, z=bool(r.get('gamma_wall_0dte'))))
cand = np.array([x for x in cand if abs(x) < 15])
for d, (o, h, l, c, k, sl, neg, lv) in sess.items():
    for x in rng.choice(cand, NPLA):
        L = round(o[0] + x * k)
        if lv and min(abs(L - y) for y in lv) < 1: continue
        t = trade(o, h, l, c, L, k, neg, 120)
        if t:
            R, sym, mae = exits(h, l, c, t[0], L, t[1], sl)
            rows.append(dict(d=d, kind='placebo', L=L, names='', neg=neg, dir=t[1], min=t[0], R=R, sym=sym, mae=mae, fam=0, fams='', imp=0, k=k, sl=sl, z=bool(ln[d].get('gamma_wall_0dte'))))
T = pd.DataFrame(rows); T.to_csv(OUT, index=False)
json.dump(dict(sessions=len(sess), from_=min(sess), to=max(sess)), open(OUT + '.meta', 'w'))


def boot(x, n=3000):                                    # por dia: trades do mesmo dia nao sao independentes
    g = x.groupby('d').R.agg(['sum', 'size']).to_numpy(float)
    b = g[rng.integers(0, len(g), (n, len(g)))].sum(1); q = b[:, 0] / b[:, 1]
    return np.quantile(q, [.025, .975])


def line(n, x, pl):
    if len(x) < 15: print(f'{n:38s} n={len(x)} (poucos)'); return
    lo, hi = boot(x); s = x.sym.dropna(); ps = pl.sym.dropna()
    print(f'{n:38s} n={len(x):5d} média {x.R.mean():+.3f}R [{lo:+.2f};{hi:+.2f}] win {np.mean(x.R > 0):.0%} SL {np.mean(x.R < -.99):.0%} | reage 1:1 {s.mean():.1%} vs placebo {ps.mean():.1%} | placebo {pl.R.mean():+.3f}R (n={len(pl)})')


A = T[T.kind == 'real']; P = T[T.kind == 'placebo']
if VAR != 'base':
    Z, Q = A[(A.d >= '2022-11-14') & A.z], P[(P.d >= '2022-11-14') & P.z]
    for nm, b in (('g+ ', False), ('g- ', True)): line(nm + VAR, Z[Z.neg == b], Q[Q.neg == b])
else:
    print(len(sess), 'sessoes', min(sess), max(sess))
    Z0, PZ = A[(A.d >= '2022-11-14') & A.z], P[(P.d >= '2022-11-14') & P.z]
    line('TUDO 2016-2026', A, P); line('ERA 0DTE (nov/22+)', Z0, PZ)
    for nm, f in (('gamma+ fade', lambda t: ~t.neg.astype(bool)), ('gamma- quebra+reteste', lambda t: t.neg.astype(bool))):
        z, p = Z0[f(Z0)], PZ[f(PZ)]; line(nm, z, p)
        for y in ('2023', '2024', '2025', '2026'): line('   ' + y, z[z.d.str[:4] == y], p[p.d.str[:4] == y])
        for q in ('GW0', 'CR0', 'PS0', 'CW', 'PW', 'ZG'): line('   ' + q, z[z.names.str.contains(q)], p)
        line('   long', z[z.dir > 0], p[p.dir > 0]); line('   short', z[z.dir < 0], p[p.dir < 0])
        for q in (1, 2, 3, 4): line(f'   {q} familias', z[z.fam == q], p)
        line('   impulso >=0,5k', z[z.imp >= .5], p); line('   impulso <0,5k', z[z.imp < .5], p)
        f1 = z.sort_values(['d', 'fam', 'min'], ascending=[True, False, True]).groupby('d').head(1); line('   A+ (mais familias, 1/dia)', f1, p)
