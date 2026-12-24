"""Fluxo real do QQQ (todas as bolsas, Alpaca) nos minutos entre o toque e a confirmacao.

REGRA FIXADA ANTES DE DESCARREGAR (24/12/2026):
  - toques e entradas: os de confirmacao.py, sem mudar nada;
  - agressor pela tick rule: preco acima do ultimo preco diferente = compra, abaixo = venda;
  - conta principal: so trades em bolsa (sem x='D', fora de bolsa), sem condicoes fora de sequencia/preco medio;
  - fluxo = sinal da entrada * (compras - vendas) / (compras + vendas), do minuto do toque ao da confirmacao;
  - filtro: entrar so com fluxo > 0. Sem afinar limiares. 2022-24 e 2025-26 vistos em separado.
  - o filtro so vale se separar os trades nos strikes nos DOIS periodos.
A chave e metida pelo proxy do ambiente. Retoma onde ficou.
Uso: python3 fluxo_sip.py <toques.csv> <minutos.csv> [segundos maximos]
"""
import csv, json, os, sys, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
SRC, OUT = sys.argv[1:3]; END = time.time() + float(sys.argv[3] if len(sys.argv) > 3 else 1e9)
U = 'https://data.alpaca.markets/v2/stocks/QQQ/'
BAD = set('BWZ4PQMHLCNRTUV79G')
lock, nxt = threading.Lock(), [0.0]


def get(kind, a, b, **mais):
    tok = None
    while True:
        with lock:
            t = max(time.time(), nxt[0]); nxt[0] = t + 60 / 185
        time.sleep(max(0, t - time.time()))
        q = dict(start=a, end=b, limit=10000, feed='sip', **mais, **({'page_token': tok} if tok else {}))
        for k in range(5):
            try:
                r = json.load(urllib.request.urlopen(U + kind + '?' + urllib.parse.urlencode(q), timeout=40)); break
            except Exception as ex:
                if k == 4 or getattr(ex, 'code', 0) in (401, 403): raise
                time.sleep(3 * (k + 1))
        yield from r.get(kind) or []
        tok = r.get('next_page_token')
        if not tok: return


def iso(d, m): return (pd.Timestamp(d + ' 09:30', tz='America/New_York') + pd.Timedelta(minutes=m)).tz_convert('UTC')


def job(x):
    d, a, b = x
    if time.time() > END: return []
    t0 = iso(d, a); acc = {m: [0.] * 6 for m in range(a, b + 1)}; last = side = None
    for t in get('trades', t0.strftime('%Y-%m-%dT%H:%M:%SZ'), (iso(d, b + 1) - pd.Timedelta('1ms')).strftime('%Y-%m-%dT%H:%M:%S.%fZ')):
        if BAD & set(t.get('c') or []): continue
        off = t['x'] == 'D'
        if not off:
            if last is not None and t['p'] != last: side = t['p'] > last
            last = t['p']; s = side
        else: s = side if last is None or t['p'] == last else t['p'] > last
        r = acc[a + (int(t['t'][11:13]) * 60 + int(t['t'][14:16]) - t0.hour * 60 - t0.minute)]
        r[5] += 1
        if s is None: r[4] += t['s']; continue
        r[(2 if off else 0) + (0 if s else 1)] += t['s']
    return [[d, m] + v for m, v in acc.items()]


if __name__ == '__main__':
    T = pd.read_csv(SRC); need = {}
    for r in T.itertuples(): need.setdefault(r.d, set()).update(range(r.j, r.e + 1))
    if os.path.exists(OUT):
        for r in pd.read_csv(OUT).itertuples(): need.get(r.d, set()).discard(r.m)
    jobs = []
    for d, ms in need.items():
        ms = sorted(ms); i = 0
        while i < len(ms):
            k = i
            while k + 1 < len(ms) and ms[k + 1] == ms[k] + 1: k += 1
            jobs.append((d, ms[i], ms[k])); i = k + 1
    # ordem baralhada mas fixa: uma paragem a meio deixa uma amostra de todos os anos
    import random; random.Random(1).shuffle(jobs)
    print(len(jobs), 'blocos', sum(b - a + 1 for _, a, b in jobs), 'minutos', flush=True)
    new = not os.path.exists(OUT); f = open(OUT, 'a', newline=''); w = csv.writer(f)
    if new: w.writerow('d m buy sell offbuy offsell unk n'.split())
    with ThreadPoolExecutor(16) as ex:
        for i, rows in enumerate(ex.map(job, jobs)):
            w.writerows(rows); f.flush()
            if i % 200 == 0: print(i, time.strftime('%T'), flush=True)
