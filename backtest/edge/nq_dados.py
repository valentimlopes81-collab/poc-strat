"""Descarrega NQ da CME (Databento, GLBX.MDP3) nos minutos dos toques nos strikes: mbp-1 (trades com agressor + melhor bid/ask) e velas de 1 min.
Guarda os ficheiros originais, para nunca pagar duas vezes, e para se o custo somado passar o teto. A chave e metida pelo proxy.
Uso: python3 nq_dados.py <toques.csv> <pasta> <teto em $> [max blocos]"""
import os, random, sys, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
H = 'https://hist.databento.com/v0/'
BASE = dict(dataset='GLBX.MDP3', symbols='NQ.v.0', stype_in='continuous')


def iso(d, m): return (pd.Timestamp(d + ' 09:30', tz='America/New_York') + pd.Timedelta(minutes=m)).tz_convert('UTC').strftime('%Y-%m-%dT%H:%M')


def call(path, q, f=None):
    for k in range(4):
        try:
            with urllib.request.urlopen(H + path + '?' + urllib.parse.urlencode({**BASE, **q}), timeout=180) as r:
                if not f: return r.read()
                with open(f + '.tmp', 'wb') as o:
                    while b := r.read(1 << 20): o.write(b)
            return os.rename(f + '.tmp', f)
        except urllib.error.HTTPError as ex:
            if ex.code < 500 and ex.code != 429 or k == 3: raise RuntimeError(ex.read()[:300])
            time.sleep(4 * (k + 1))


def blocos(T):
    o = []
    for d, g in T.groupby('d'):
        ms = sorted(set().union(*[range(a, b + 1) for a, b in zip(g.j, g.e)])); a = b = ms[0]
        for m in ms[1:] + [10 ** 6]:
            if m != b + 1: o.append((d, a, b)); a = m
            b = m
    return o


if __name__ == '__main__':
    T = pd.read_csv(sys.argv[1]); T = T[T.kind == 'real']; D = sys.argv[2]; TETO = float(sys.argv[3]); os.makedirs(D, exist_ok=True)
    lock, gasto = threading.Lock(), [0.0]; reg = D + '/gasto.txt'
    if os.path.exists(reg): gasto[0] = sum(float(x) for x in open(reg))

    def baixa(f, q):
        if os.path.exists(f): return
        c = float(call('metadata.get_cost', {k: v for k, v in q.items() if k in ('schema', 'start', 'end')}))
        with lock:
            if gasto[0] + c > TETO: raise SystemExit(f'teto: {gasto[0]:.2f} + {c:.2f}')
            gasto[0] += c; open(reg, 'a').write(f'{c}\n')
        call('timeseries.get_range', dict(q, encoding='dbn', compression='zstd'), f)
    J = blocos(T); random.Random(1).shuffle(J); J = J[:int(sys.argv[4])] if len(sys.argv) > 4 else J
    if len(sys.argv) <= 4: baixa(D + '/velas.dbn.zst', dict(schema='ohlcv-1m', start='2022-10-01', end='2026-12-08'))
    with ThreadPoolExecutor(8) as ex:
        for i, _ in enumerate(ex.map(lambda x: baixa(f'{D}/{x[0]}_{x[1]}_{x[2]}.dbn.zst', dict(schema='mbp-1', start=iso(x[0], x[1]), end=iso(x[0], x[2] + 1))), J)):
            if i % 50 == 0: print(i, time.strftime('%T'), f'${gasto[0]:.2f}', flush=True)
    print('fim', len(J), f'${gasto[0]:.2f}')
