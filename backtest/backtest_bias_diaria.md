# Backtest dia a dia: bias às cegas com execução do utilizador em replay (QQQ → NQ/MNQ)

Protocolo: dou a bias só com informação de antes da abertura (VIX, GEX t−1, escada 0DTE se existir, níveis de preço, bias numérica do paper). O utilizador faz o replay do QQQ e reporta. As plays são dadas em QQQ.

| Data | VIX (pré) | Regime GEX | Bias numérica (esp/mediana → real) | Play A+ (QQQ) | Execução do utilizador | Resultado |
|---|---|---|---|---|---|---|
| 30/11 | 23,74 (−0,3%), a cair desde 25/11 | + (+0,99B) | 2,69/3,76 ABAIXO → 1,75 ✅ | LONG fade 655 · SL 652,35 · TP1 657,06–657,19 · TP2 657,65 | Entrada 655,33, saída 657,06 | ✅ +1,73 QQQ (≈ +71 pts NQ, ~0,6R) |
