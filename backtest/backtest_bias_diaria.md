# Backtest dia a dia: bias às cegas com execução do utilizador em replay (QQQ → NQ/MNQ)

Protocolo: dou a bias só com informação de antes da abertura (VIX, GEX t−1, escada 0DTE se existir, níveis de preço, bias numérica do paper). O utilizador faz o replay do QQQ e reporta. As plays são dadas em QQQ.

| Data | VIX (pré) | Regime GEX | Bias numérica (esp/mediana → real) | Play A+ (QQQ) | Execução do utilizador | Resultado |
|---|---|---|---|---|---|---|
| 30/11 | 23,74 (−0,3%), a cair desde 25/11 | + (+0,99B) | 2,69/3,76 ABAIXO → 1,75 ✅ | LONG fade 655 · SL 652,35 · TP1 657,06–657,19 · TP2 657,65 | Entrada 655,33, saída 657,06 | ✅ +1,73 QQQ (≈ +71 pts NQ, ~0,6R) |
| 01/12 | 21,13 (−3,8%), 5.ª queda seguida | + (+2,14B no fecho de 30/11; GEX da manhã falhou) | 2,29/3,76 ABAIXO → 2,11 ✅ | LONG fade zona 660 · SL 657,51 · TP1 661,13 · TP2 662,49 | Toque ~9:40 ET, mínimo ~659,9 (MAE ~0,1–0,35), subida até 666,5 | ✅ TP1 e TP2 batidos. Com stop curto (660,25 / SL 658,75) e alvos na escada (664,44 / 666,10) dava ~2,8–3,9R |
| 02/12 | 19,38 (+0,6%), parou de cair | − (−214M; 0DTE −226M) | 2,40/3,76 ABAIXO → 1,17 ✅ | SHORT quebra+reteste PS 0DTE 665 · gatilho ≤662,52 (fecho 5m 10:20 = 662,31 ✅) · SL 665,62 · TP1 663,48–663,00 · TP2 661,88 | Entrada ~10:40 perto de 665 (máximo do reteste ~664,9, faltou ~0,1 ao nível), TP1, resto em BE | ✅ TP1 + BE. O BE salvou o resto: o SL 665,62 teria sido batido às 10:55 (máximo 665,90). MAE ≈ 0 |
| 03/12 | 20,24 (+10,1%), salto depois do mínimo do ciclo | − (−523M) | 1,98/3,76 ABAIXO → 2,85 ✅ | LONG reclaim zona 665 (ZG+max pain+PD POC) · gatilho ≥667,89 · SL 664,32 · TP2 669,61 · TP3 670–670,96 | Sem trade: depois do fecho ≥667,89 o preço nunca voltou à zona | — sem gatilho. Melt-up até ~672 (passou a Call Wall 670) |

**Nota 01/12, pedido do utilizador:** o SL de 1k com TP de 1R dá RR baixo. É uma definição estatística do paper, não uma execução de scalping. Proposta: SL estrutural para lá da zona + 0,25k, com teto em k; TPs nos níveis seguintes da escada; só entrar com RR ≥ 2 até ao TP2. Registar o MAE de cada trade para testar se o stop curto sobrevive.

**Execução a partir de 02/12:** stop curto (nível + 0,25k), TPs na escada, RR ≥ 2 até ao TP2. Mover para BE depois do TP1.

**Trades sombra (fora do plano, para medir se a regra é demasiado rígida):**
- 02/12 · LONG fade max pain/ON POC 663 em gamma negativo (fade não permitido): toque 9:35–9:40 (mínimo 663,27), subida até 668,4 às 9:50. O utilizador não jogou, como mandava o plano. Teria dado muito.

## Ao vivo (briefing das 9:15 ET)

| Data | VIX (pré) | Regime GEX | Bias numérica (esp/mediana → real) | Play A+ (QQQ) | Execução do utilizador | Resultado |
|---|---|---|---|---|---|---|
| 17/12 | 22,18 (−6,7%) | + (+0,83B) | 2,89/3,18 ABAIXO → 4,51 ❌ | (formato antigo) SHORT fade 650 | — | bias ❌ (dia de +4%) |
| 18/12 (quad witching) | 20,45 (+0,3%), 14% abaixo da média 20d | + (+1,55B; 0DTE +0,56B; snapshot 9:08 ET) | 2,81/3,30 ABAIXO → 2,84 ✅ | SHORT fade zona 669–670 (Gamma Wall 0DTE +550M + Call Wall + ON high) · entrada 669,00 · SL 670,45 · TP1 667,60 · TP2 666,00 (2,1R) · TP3 665,05 (2,7R) · [B] LONG fade 660,12 (ZG+0DTE 660+ON low) · SL 659,45 · TP1 664,00 (5,8R) | A+ disparou às 9:50 ET (máx. 668,76, dentro da tolerância; máximo do dia 669,15) | ✅ TP1 9:54 · TP2 9:56 · TP3 ~10:05 (665,02). MAE 0,15. O 670 rejeitou, não fez pin |
| 21/12 | 17,42 (+0,2%), 24% abaixo da média 20d (22,92) | + (+2,25B; 0DTE +0,48B; snapshot 8:30 ET) | 1,67/3,18 ABAIXO → 1,31 ✅ | SHORT fade zona 680–681 (Call Res 0DTE +208M + Call Wall + 681 +183M; ON high 681,81) · entrada 680,00 · SL 681,45 · TP1 677,90 (1,4R) · TP2 676,55 (2,4R) · TP3 675,70 (3,0R) · 2 MNQ ($241) · [B] LONG fade 673,3–674 (Put Wall + Put Sup 0DTE + ON low) · entrada 674,00 · SL 672,85 · TP2 676,55 (2,2R) | (sem confirmação do utilizador) | A+ ANULADA: a vela de abertura atravessou os 680 (681,15) e o máx. foi 681,60, acima do SL. B ✅: 1.º toque 674 às 9:56 (673,80), MAE 672,93 (0,08 acima do SL), TP1 10:14, TP2 10:48 |
| 22/12 | 17,77 (+4,5%), 21% abaixo da média 20d (22,44) | + fraco (+0,59B; 0DTE −0,23B; snapshot 5:46 ET) | 1,87/3,08 ABAIXO → 2,51 ✅ | LONG fade zona 667–667,6 (ON low + zero-gamma 667,4 + 0DTE 667 +15M) · entrada 667,60 · SL 666,54 · TP1 669,00 (1,3R) · TP2 670,00 (2,3R) · TP3 672,00 (4,2R) · 2 MNQ ($176) · [B] SHORT fade 677–678,1 (Call Res 0DTE + PD close + topo do straddle) · entrada 677,00 · SL 678,60 · TP2 672,93 (2,5R) · 1 MNQ | (sem confirmação do utilizador) | A+ suspensa às 9:31 (GEX ficou −0,71B). Como trade sombra, o fade tocou 667,5 e levaria SL (666,00 às 9:50): o filtro de regime evitou a perda. Short quebra+reteste sem gatilho. B não chegou (máx. 670,27) |
| 23/12 | 17,27 (−0,5%), 21% abaixo da média 20d (21,99) | + (+0,52B; 0DTE +0,14B; snapshot 9:10 ET; muda de sinal nos 667,1) | 2,10/2,85 ABAIXO → por avaliar | SHORT fade zona 670,00–670,56 (3 famílias: gamma = Call Wall + Call Res 0DTE +168M; preço = PD high + Londres high; atividade = OI 0DTE 11,4K) · entrada 670,00 · SL 671,03 · TP1 668,00 (1,9R) · TP2 667,10 (2,8R) · TP3 666,05 (3,8R) · 2 MNQ ($171) · [B] SHORT fade 672–673 (3 famílias: gamma +70M/+80M; ON high 672,02; volume 0DTE) · entrada 672,00 · SL 673,47 · TP1 670,00 (1,4R) · TP2 668,00 (2,7R) · 1 MNQ ($122) | por preencher | por preencher |
