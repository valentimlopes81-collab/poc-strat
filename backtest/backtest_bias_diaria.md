# Backtest dia a dia: bias às cegas com execução do utilizador em replay (QQQ → NQ/MNQ)

Protocolo: dou a bias só com informação de antes da abertura (VIX, GEX t−1, escada 0DTE se existir, níveis de preço, bias numérica do paper). O utilizador faz o replay do QQQ e reporta. As plays são dadas em QQQ.

| Data | VIX (pré) | Regime GEX | Bias numérica (esp/mediana → real) | Play A+ (QQQ) | Execução do utilizador | Resultado |
|---|---|---|---|---|---|---|
| 30/11 | 23,74 (−0,3%), a cair desde 25/11 | + (+0,99B) | 2,69/3,76 ABAIXO → 1,75 ✅ | LONG fade 655 · SL 652,35 · TP1 657,06–657,19 · TP2 657,65 | Entrada 655,33, saída 657,06 | ✅ +1,73 QQQ (≈ +71 pts NQ, ~0,6R) |
| 01/12 | 21,13 (−3,8%), 5.ª queda seguida | + (+2,14B no fecho de 30/11; GEX da manhã falhou) | 2,29/3,76 ABAIXO → 2,11 ✅ | LONG fade zona 660 · SL 657,51 · TP1 661,13 · TP2 662,49 | Toque ~9:40 ET, mínimo ~659,9 (MAE ~0,1–0,35), subida até 666,5 | ✅ TP1 e TP2 batidos. Com stop curto (660,25 / SL 658,75) e alvos na escada (664,44 / 666,10) dava ~2,8–3,9R |

**Nota 01/12, pedido do utilizador:** o SL de 1k com TP de 1R dá RR baixo. É uma definição estatística do paper, não uma execução de scalping. Proposta: SL estrutural para lá da zona + 0,25k, com teto em k; TPs nos níveis seguintes da escada; só entrar com RR ≥ 2 até ao TP2. Registar o MAE de cada trade para testar se o stop curto sobrevive.
