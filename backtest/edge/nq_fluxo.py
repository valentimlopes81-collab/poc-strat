"""Order flow real do NQ (CME, agressor oficial) nos toques dos strikes do QQQ.

REGRAS FIXADAS ANTES DE VER DADOS DO NQ (24/12/2026). Toques, entradas, stop e saidas: os de confirmacao.py (medidos no QQQ), sem mudar nada.
Nivel no NQ = strike x (fecho NQ / fecho QQQ) do minuto antes do toque. Zona = a menos de 0,1k do nivel ou para la dele. Janela = do toque a confirmacao.
  1. DELTA: compras - vendas agressoras na janela a favor da entrada (> 0).
  2. ABSORCAO: na zona, agressao contra a entrada >= 10% do volume, e volume do NQ na janela >= 1,5x a mediana dos mesmos minutos nas 20 sessoes antes.
  3. ICEBERG: agressao contra na zona >= 10%, e o preco mais defendido levou mais volume do que mostrava: max por preco de
     (volume agressor contra executado nesse preco / maior quantidade mostrada nesse preco no melhor bid/ask), no terco de cima dos toques.
PASSA se for melhor que o resto em 2022-24 E em 2025-26, e media > 0R no total. Sao 3 tentativas: um so 'passa' com IC a incluir 0 e pista, nao prova.
Uso: python3 nq_fluxo.py <toques.csv> <pasta NQ> <m1 real.parquet>"""
import glob, os, sys
from concurrent.futures import ProcessPoolExecutor
import databento as db, numpy as np, pandas as pd
T = pd.read_csv(sys.argv[1]); T = T[T.kind == 'real'].reset_index(drop=True); D = sys.argv[2]
B = {}
for f in glob.glob(D + '/2*_*.dbn.zst'):
    d, a, b = os.path.basename(f)[:-8].split('_'); B.setdefault(d, []).append((int(a), int(b), f))


def calc(a):
    r, ratio = a; f = next((f for a, b, f in B.get(r['d'], []) if a <= r['j'] and r['e'] <= b), None)
    if f is None or not ratio > 0: return [np.nan] * 3
    x = db.DBNStore.from_file(f).to_ndarray(); mi = x['ts_event' if 'ts_event' in x.dtype.names else 'hd'].astype('int64')
    t0 = pd.Timestamp(r['d'] + ' 09:30', tz='America/New_York').value; mi = (mi - t0) // 60_000_000_000
    x = x[(mi >= r['j']) & (mi <= r['e'])]; tr = x[(x['action'] == b'T') & (x['side'] != b'N')]
    s = np.where(tr['side'] == b'B', 1, -1); v = tr['size'].astype(float); delta = r['dir'] * (s * v).sum() / max(v.sum(), 1)
    p = tr['price'] / 1e9; L = r['L'] * ratio; z = r['dir'] * (p - L) <= .1 * r['k'] * ratio; c = z & (s == -r['dir'])
    if not v[z].sum(): return [delta, np.nan, np.nan]
    agr = (2 * v[c].sum() - v[z].sum()) / v[z].sum()
    # lado que defende: ask num short, bid num long
    px, sz = ('ask_px_00', 'ask_sz_00') if r['dir'] < 0 else ('bid_px_00', 'bid_sz_00')
    mostra = pd.Series(x[sz].astype(float)).groupby(x[px]).max(); leva = pd.Series(v[c]).groupby(tr['price'][c]).sum()
    q = (leva / mostra.reindex(leva.index)).max() if len(leva) else 0.
    return [delta, agr, q]


if __name__ == '__main__':
    N = db.DBNStore.from_file(D + '/velas.dbn.zst').to_df(); N.index = N.index.tz_convert('America/New_York').tz_localize(None); N = N[~N.index.duplicated()]
    Q = pd.read_parquet(sys.argv[3]).close; t = pd.to_datetime(T.d) + pd.to_timedelta(570 + T.j - 1, unit='min')
    ratio = N.close.reindex(t).to_numpy() / Q.reindex(t).to_numpy()
    print('racio NQ/QQQ', np.nanquantile(ratio, [0, .5, 1]).round(2), 'em falta', np.isnan(ratio).sum())
    w = N.between_time('09:30', '11:45'); V = w.volume.astype(float).set_axis(pd.MultiIndex.from_arrays([w.index.strftime('%Y-%m-%d'), w.index.hour * 60 + w.index.minute - 570])).unstack()
    M = V.rolling(20, min_periods=15).median().shift()
    T['vol'] = [V.loc[r.d, list(range(r.j, r.e + 1))].sum() / M.loc[r.d, list(range(r.j, r.e + 1))].sum() if r.d in V.index else np.nan for r in T.itertuples()]
    with ProcessPoolExecutor(4) as ex: T[['delta', 'agr', 'ice']] = list(ex.map(calc, zip(T.to_dict('records'), ratio), chunksize=8))
    print('com dados', T.delta.notna().sum(), 'zona', T.agr.notna().sum(), 'de', len(T))
    if os.environ.get('ENSAIO'): print(T[['vol', 'delta', 'agr', 'ice']].describe().round(2)); sys.exit()
    T.to_csv(D + '/toques_nq.csv', index=False); rng = np.random.default_rng(5)

    def boot(x):
        g = x.groupby('d').R.agg(['sum', 'size']).to_numpy(float); b = g[rng.integers(0, len(g), (4000, len(g)))].sum(1); return np.quantile(b[:, 0] / b[:, 1], [.025, .975])

    def show(n, x):
        if len(x) < 10: return print(f'{n:30s} n={len(x)}')
        lo, hi = boot(x); print(f'{n:30s} n={len(x):4d} {x.R.mean():+.3f}R [{lo:+.2f};{hi:+.2f}] +1R {x.sym.mean():.1%}')

    def dif(n, x):
        if x.f.nunique() < 2: return
        a = x.pivot_table(index='d', columns='f', values='R', aggfunc=['sum', 'size'], fill_value=0).to_numpy(float); b = a[rng.integers(0, len(a), (4000, len(a)))].sum(1)
        with np.errstate(all='ignore'): v = b[:, 1] / b[:, 3] - b[:, 0] / b[:, 2]
        print(f'{n:30s} diferenca {x.R[x.f].mean() - x.R[~x.f].mean():+.3f}R [{np.nanquantile(v, .025):+.2f};{np.nanquantile(v, .975):+.2f}]')
    Z = T.dropna(subset=['agr', 'ice', 'vol'])
    for nome, x in (('1 DELTA', T.dropna(subset=['delta']).assign(f=lambda y: y.delta > 0)), ('2 ABSORCAO', Z.assign(f=(Z.agr >= .1) & (Z.vol >= 1.5))), ('3 ICEBERG', Z.assign(f=(Z.agr >= .1) & (Z.ice >= Z.ice.quantile(2 / 3))))):
        print('==', nome)
        for p, y in (('tudo', x), ('2022-24', x[x.d < '2025']), ('2025-26', x[x.d >= '2025']), ('gamma+', x[~x.neg]), ('gamma-', x[x.neg])): show(p + ' com', y[y.f]); show(p + ' sem', y[~y.f]); dif(p, y)
