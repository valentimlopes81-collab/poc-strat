"""Níveis de GEX antes da abertura, por sessão, so com o que se sabe as 9:15 (OI da manha, IV do fecho anterior).

Mesmas fórmulas do terminal (terminal/api/_lib/exposure.js + nq-analytics.js).
Uso: python3 levels_history.py <repo Nasdaq-QQQ-Options-Data> <m1.parquet> <saida.json>
"""
import glob, json, os, sys
from multiprocessing import Pool
import numpy as np, pandas as pd

ROOT, M1, OUT = sys.argv[1:4]
R, MIN_T = 0.04, 2 / 24 / 365


def gex(S, K, T, iv, oi, sgn):
    T = np.maximum(T, MIN_T)
    s = iv * np.sqrt(T)
    d1 = (np.log(S / K) + (R + iv * iv / 2) * T) / s
    return sgn * np.exp(-d1 * d1 / 2) / np.sqrt(2 * np.pi) / (S * s) * oi * S * S * 0.01 * 100


def chain_days(job):
    kind, path = job
    if kind == 'dubach':
        d = pd.read_parquet(path, columns=['date', 'expiration', 'strike', 'type', 'open_interest', 'implied_volatility', 'volume'])
        d['cp'] = d['type'].str[0].str.upper()
        for day, g in d.groupby('date'):
            yield str(day)[:10], g.rename(columns={'open_interest': 'oi', 'implied_volatility': 'iv'})
    else:
        fs = glob.glob(path + '/*.csv')
        if not fs:
            return
        g = pd.concat([pd.read_csv(f).assign(expiration=os.path.basename(f)[:10]) for f in fs])
        # a sessão da cadeia é a do último negócio, não a da pasta
        day = str(pd.to_datetime(g.lastTradeDate, utc=True).max().tz_convert('America/New_York').date())
        g['cp'] = g['type'].str[0].str.upper()
        yield day, g.rename(columns={'openInterest': 'oi', 'impliedVolatility': 'iv'})


def compact(job):
    out = []
    for day, g in chain_days(job):
        dte = (pd.to_datetime(g.expiration) - pd.Timestamp(day)).dt.days
        g = g.assign(expiration=g.expiration.astype(str).str[:10])[(dte >= 0) & (dte <= 28)]
        g = g[['expiration', 'strike', 'cp', 'oi', 'iv', 'volume']] if 'volume' in g else g[['expiration', 'strike', 'cp', 'oi', 'iv']]
        out.append((day, g.drop_duplicates(['expiration', 'strike', 'cp'])))
    return out


def work(args):
    """OI publicado na manha da sessao (ficheiro do proprio dia), IV do fecho anterior."""
    ses, day, S, prev, cur = args
    if not (cur.expiration == ses).any():               # o Yahoo apaga a expiracao do dia depois do fecho: usa o OI da vespera
        cur = pd.concat([cur, prev[prev.expiration == ses]])
    g = cur.drop(columns=['iv']).merge(prev[['expiration', 'strike', 'cp', 'iv']], on=['expiration', 'strike', 'cp'], how='left')
    good = prev[(prev.iv > .01)]
    atm = good.iloc[(good.strike - S).abs().argsort()[:20]].iv.median()
    g['iv'] = g.iv.where(g.iv > .01, atm)
    t0 = pd.Timestamp(ses + ' 09:15')
    exp = pd.to_datetime(g.expiration)
    dte = (exp - pd.Timestamp(ses)).dt.days
    g = g.assign(dte=dte, T=((exp + pd.Timedelta(hours=16)) - t0).dt.total_seconds() / 86400 / 365.25)
    g = g[(g.dte >= 0) & (g.dte <= 21) & (g.oi > 0)]
    if len(g) < 50:
        return None
    return levels(ses, day, S, g)


def levels(ses, day, S, g):
    K, T, iv, oi = (g[c].to_numpy(float) for c in ('strike', 'T', 'iv', 'oi'))
    sg = np.where(g.cp == 'C', 1, -1)
    v = gex(S, K, T, iv, oi, sg)
    agg = pd.Series(v).groupby(K).sum()
    grid = S * np.linspace(.88, 1.12, 241)
    prof = np.array([gex(s, K, T, iv, oi, sg).sum() for s in grid])
    x = np.where(np.sign(prof[1:]) != np.sign(prof[:-1]))[0]
    flips = [grid[i] + (grid[i + 1] - grid[i]) * abs(prof[i]) / (abs(prof[i]) + abs(prof[i + 1])) for i in x]
    r = dict(session=ses, chain=day, spot=S, gex_b=v.sum() / 1e9, call_wall=agg.idxmax(), put_wall=agg.idxmin(),
             zero_gamma=min(flips, key=lambda f: abs(f - S)) if flips else None)
    z = (g.dte == 0).to_numpy()
    if z.any():
        a = pd.Series(v[z]).groupby(K[z]).sum()
        r.update(gex0_b=v[z].sum() / 1e9, gamma_wall_0dte=a.abs().idxmax(),
                 call_res_0dte=a.idxmax() if a.max() > 0 else None, put_sup_0dte=a.idxmin() if a.min() < 0 else None,
                 ladder=[[float(k), round(float(q) / 1e6, 1)] for k, q in a.loc[a.abs().nlargest(12).index].sort_index().items()])
        oi0 = pd.Series(oi[z]).groupby(K[z]).sum()
        near = oi0[(oi0.index > S * .97) & (oi0.index < S * 1.03)]
        r['oi_top'] = [float(k) for k in near.nlargest(3).index]
        atm = min(set(K[z]), key=lambda k: abs(k - S))
        r['sigma'] = float(S * iv[z][K[z] == atm].mean() * np.sqrt(T[z][0]))
    return {k: (float(q) if isinstance(q, (np.floating, np.integer)) else q) for k, q in r.items()}


if __name__ == '__main__':
    m = pd.read_parquet(M1)
    rth = m.between_time('09:30', '15:59')
    n = rth.groupby(rth.index.date).size()
    days = [str(d) for d in n[n > 180].index]
    nxt = dict(zip(days, days[1:]))
    pre = m.between_time('08:30', '09:15').close
    spots = pre.groupby(pre.index.strftime('%Y-%m-%d')).last().to_dict()
    jobs = [('dubach', f) for f in sorted(glob.glob(ROOT + '/qqq-options/dubach-eod/chains/*/*.parquet'))]
    jobs += [('yahoo', p) for p in sorted(glob.glob(ROOT + '/qqq-options/yahoo-chains/2026/*/*'))]
    with Pool(4) as p:
        C = {d: g for o in p.imap_unordered(compact, jobs, chunksize=2) for d, g in o}
        prv = {b: a for a, b in nxt.items()}
        todo = [(d, prv[d], spots[d], C[prv[d]], C[d]) for d in days if d in C and prv.get(d) in C and spots.get(d)]
        res = [r for r in p.imap_unordered(work, todo, chunksize=20) if r]
    a, b = [], []                                       # o OI do ficheiro do dia D ja inclui o volume de D ou so o de D-1?
    for d in days[-900:-450:15]:
        x, y, z = prv.get(d), d, nxt.get(d)
        if not all(q in C for q in (x, y, z)) or 'volume' not in C[y]: continue
        j = ['expiration', 'strike', 'cp']
        w = C[x].merge(C[y], on=j, suffixes=('0', '1'))
        dO = (w.oi1 - w.oi0).abs(); a.append(dO.corr(w.volume0, 'spearman')); b.append(dO.corr(w.volume1, 'spearman'))
    print('|dOI(D-1->D)| corr com volume de D-1: %.2f · com volume de D: %.2f' % (np.mean(a), np.mean(b)))
    res = sorted({r['session']: r for r in res}.values(), key=lambda r: r['session'])
    json.dump(res, open(OUT, 'w'))
    d = pd.DataFrame(res); d['y'] = d.session.str[:4]
    print(d.groupby('y').agg(n=('session', 'size'), zero=('gex0_b', 'count'), pos=('gex_b', lambda x: (x > 0).mean()), g=('gex_b', 'median')))
