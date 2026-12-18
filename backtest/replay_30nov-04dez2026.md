# 🔁 Replay diário — 30/11 a 04/12/2026 (treino/backtest)

*Continuação de `replay_09-27nov2026.md`. A fonte é a mesma: `backtest/quant_bias.md`, com o briefing e os checks horários de cada sessão. Esta semana tem uma camada nova. Cada dia é reavaliado com as regras do paper (`backtest/quant/PAPER_RULES.md`), sem olhar para o futuro:*

- ***Bias numérica:*** *amplitude esperada contra a mediana de 20 dias. É calculada só com dados diários até à véspera (NQ=F e ^VIX, Yahoo) e com o sinal de GEX do briefing desse dia.*
- ***Plays mecânicas:*** *usam os strikes do briefing desse dia em velas de 5 min do NQ=F (Yahoo), dentro da janela 9:30–11:30 ET, com k = 0,1×ATR14.*
  - *Gamma positivo: fade do 1.º toque, stop k e TP1 = 1k.*
  - *Gamma negativo: o preço tem de atravessar o strike vindo do outro lado e fechar a ≥ k dele, depois voltar ao strike. Stop 2k e TP1 = 2k.*
  - *Strikes a menos de k um do outro contam como um só nível.*
  - *Numa vela onde batem stop e TP, conta o stop.*
- *Só o NQ, sem BTC.*

---

## 30/11

**Regime:** gamma **positivo (+991M)** no briefing, a sair de −0,36B no fecho de 27/11. Hurst 90d mean-reverting. VIX a acalmar depois do pânico de 25/11.

**NQ:** preço ~26.944 no briefing, **acima de todos os strikes**:
- Call Wall 655 QQQ (≈26.890), ~53 pts abaixo do preço
- zero-gamma 653,7 (≈26.838)
- Put Wall 650 (≈26.685)

**Catalisadores:** JOLTS no dia seguinte (1/12). Sem odds fiáveis para o FOMC de 9/12.

**O que aconteceu:** um **melt-up com o Call Wall a perseguir o preço**. Às 15:34 o preço estava a 26 pts do Call Wall 655 (agora ≈27.001), e às 16:34 já o tinha atravessado. O GEX não parou de subir: +1,10B, +1,75B, +2,14B. Às 18:34 o preço estava espremido entre o Put Wall 659 e o Call Wall 660, com o zero-gamma em cima. Fecho RTH em 27.084, com a sessão entre 26.893 e 27.240.

**Com as regras do paper:**
- **Bias numérica:** esperado 2,69% contra mediana de 3,76%, portanto **ABAIXO**. O real foi 1,75%. ✅
- **Plays:** **nenhuma disparou**. Na janela, o mínimo foi 26.892,75, a **2,75 pts** do Call Wall 655 (26.890), sem tocar. Os outros strikes ficaram longe. É um dia sem trade.

---

## 01/12

**Regime:** gamma positivo, mas **sem GEX fresco no briefing**: o `nq_gex.py` falhou 3 vezes por rate-limit do yfinance. Os dados frescos só voltaram às 15:35 UTC (+1,23B).

**NQ:** ~27.206 no briefing. Os níveis frescos das 15:35 eram:
- Call Wall 665 (≈27.278)
- Put Wall 635 (≈26.047)
- zero-gamma 661 (≈27.114)

**Catalisadores:** JOLTS às 10h ET. Odds de subida no FOMC ~85%.

**O que aconteceu:** mais um melt-up, igual a 30/11.
- Às 16:34 o preço **rompeu o Call Wall 665** e ficou ~81 pts acima dele. O GEX subiu para +2,47B.
- Às 18:34 o Call Wall já se tinha reformado em 668 (≈27.488), a 20 pts do preço. O GEX estava em +2,61B.

**Com as regras do paper:**
- **Bias numérica:** esperado 2,29% contra mediana de 3,76%, portanto **ABAIXO**. O real foi 2,11%. ✅
- **Plays:** **nenhuma**. A regra é não negociar strikes sem dados frescos, e os de 30/11 eram outra estrutura: o Put Wall passou de 659 para 635. Foi a decisão certa. O check das 14:39 chegou a dar como "rompido" um Call Wall stale que já não existia.

---

## 02/12

**Regime:** o GEX **virou negativo durante a noite** (−214M, contra +2,61B no fecho de 1/12). O 0DTE também estava negativo.

**NQ:** ~27.410 no briefing.
- zero-gamma 667 (≈27.437), ~27 pts acima do preço
- Call Wall 680 (≈27.973)
- Put Wall 650 (≈26.739)
- PCR 1,71

**O que aconteceu:** um dia instável, com o **sinal do GEX a trocar quatro vezes**.
- 15:35: −1,01B, com o preço em cima do Put Support 0DTE 664
- 17:34: +330M, a 5 pts do Call Wall 668
- 18:34: −28M, com o preço sentado no zero-gamma

Sessão RTH entre 27.239 e 27.553, fecho em 27.415. Praticamente acabou onde começou.

**Com as regras do paper:**
- **Bias numérica:** esperado 2,40% contra mediana de 3,76%, portanto **ABAIXO**. O real foi 1,17%. ✅
- **Plays:** **nenhuma disparou**. Para o zero-gamma 667 dar entrada, o preço teria de fechar a ≥ k (102 pts) acima dele e depois voltar, e isso não aconteceu na janela. Num dia de chop, a regra de quebra + reteste tirou-te do mercado, e é para isso que ela serve.

---

## 03/12

**Regime:** gamma **negativo (−523M)** no briefing. PCR 2,04. Vanna e charm do lado da compra (+0,89B/+1,45B).

**NQ:** ~27.288 no briefing.
- zero-gamma 665,5 (≈27.344), ~56 pts acima
- Call Wall 670 (≈27.530)
- Put Wall 650 (≈26.708)

**O que aconteceu:** o **GEX virou para +1,48B numa hora** e veio novo melt-up.
- 15:34: subida de 174 pts, a 8 pts do Call Wall 670
- 16:34: Call Wall rompido e reformado em 673
- 18:34: o Call Wall recuou para 670 e ficou para trás do preço

Sessão RTH entre 27.295 e 27.793, fecho em 27.653.

**Com as regras do paper:**
- **Bias numérica:** esperado 1,98% contra mediana de 3,76%, portanto **ABAIXO**. O real foi 2,85%: maior do que o modelo previa, mas ainda abaixo da mediana. ✅
- **Plays:** **nenhuma disparou**.
  - **Zero-gamma 665,5 ≈ 27.344:** a quebra confirmou-se às 9:40 ET, com fecho em 27.444, a ≥ k (98 pts). O recuo mais fundo foi a 27.374,5 às 9:45, a **~30 pts** do nível, sem reteste. Não houve entrada.
  - **Call Wall 670 ≈ 27.530:** a quebra só se confirmou às 11:00 ET (fecho 27.722) e o preço nunca mais voltou abaixo de 27.617. Não houve reteste.
- **Lição:** em gamma negativo com o GEX a virar positivo durante o dia, o melt-up deixa a quebra + reteste para trás. Perdeste o movimento, mas também não levaste stop.

---

## 04/12

**Regime:** gamma **negativo (−829M)**, uma inversão forte face aos +2,51B do fim de 03/12. PCR 2,03.

**NQ:** ~27.123 no briefing.
- Call Wall 665 (≈27.168) e zero-gamma 665,7 (≈27.195): **contam como um nível só**, porque estão a menos de k
- Put Wall 660 (≈26.964)
- COT (dado de 17/11): leveraged funds net short −10.928

**O que aconteceu:** a **queda que o regime negativo antecipava**.
- 15:34 (10:34 ET): queda de 201 pts. O Put Wall 660 foi rompido e reformado em 655, a 9,5 pts do preço. O GEX caiu para −3,26B.
- 16:34: o preço recuperou o 655.
- 18:34: GEX −3,67B.

Sessão RTH entre 26.819 e 27.307, fecho em 26.925. O dia fechou −2,6%.

**Com as regras do paper:**
- **Bias numérica:** esperado 2,34% contra mediana de 3,30%, portanto **ABAIXO**. O real foi 3,37%. ❌ Era um dia de regime negativo com o GEX a afundar.
- **Plays:** **um trade, ganho.**
  - **SHORT quebra + reteste 665 QQQ ≈ 27.168.** O preço abriu acima (27.177) e fechou a ≥ k (99 pts) abaixo do nível. Voltou ao 665 às 9:55 ET.
  - Entrada a 27.168, stop 27.366 (2k = 198 pts), TP1 26.970: **TP1 às 10:05 ET**, +198 pts, ou seja **+1R**.
  - **Atenção ao tamanho:** com stop de 198 pts, 1 MNQ arrisca $396, acima do limite de $250. Pela regra, o tamanho seria 0, a não ser que aceites o risco ou cortes o stop.
  - **Put Wall 660 ≈ 26.964:** não disparou. Estava 213 pts abaixo da abertura e não houve cruzamento + reteste na janela.

---

## Resumo da semana

| Data | Regime (briefing) | Bias numérica (esperado / mediana → real) | Plays (regras do paper) | Headline |
|------|------|------|------|------|
| 30/11 | + | 2,69 / 3,76 ABAIXO → 1,75 ✅ | nenhuma (mínimo a 2,75 pts do Call Wall) | Melt-up, Call Wall a perseguir o preço |
| 01/12 | + (sem dados no briefing) | 2,29 / 3,76 ABAIXO → 2,11 ✅ | nenhuma: sem dados frescos não se negoceia | Melt-up contínuo, Call Wall rompido e reformado |
| 02/12 | − | 2,40 / 3,76 ABAIXO → 1,17 ✅ | nenhuma (sem quebra ≥ k) | Chop: o GEX trocou de sinal 4 vezes |
| 03/12 | − | 1,98 / 3,76 ABAIXO → 2,85 ✅ | nenhuma (quebra sem reteste) | O GEX virou + numa hora, melt-up |
| 04/12 | − | 2,34 / 3,30 ABAIXO → 3,37 ❌ | **1 short, +1R** (TP1 10:05) | Regime negativo cumpriu-se, −2,6% |

**Leitura honesta:**
- **Bias numérica 4/5.** Esta semana foi fácil de acertar: a mediana de 20 dias estava inflacionada pelo pânico de 20–25/11 (3,76%), por isso "ABAIXO" era quase garantido. Só falhou no único dia de queda forte, o que é coerente com o paper: o gamma negativo alarga a amplitude, e 04/12 já estava em −829M antes da abertura.
- **Plays: 1 trade em 5 dias, 1 ganho.** As regras são muito seletivas:
  - Em 3 dos 4 dias com dados, o preço não chegou a dar gatilho.
  - Nos dias de melt-up (30/11, 01/12, 03/12) a regra deixou passar o movimento todo. É o custo de não perseguir o preço.
  - Isto não é amostra para concluir nada. O teste a sério continua a ser o do `session_plays.json`, com os strikes ao vivo de cada manhã: 40–60 sessões, toque contra placebo.
- **Limitações deste replay:**
  - Strikes só do briefing, sem a reformação intradiária.
  - Barras do Yahoo, que são de futuros e não do QQQ.
  - O contrato do NQ=F muda no rollover de dezembro (dia 11–12/12), o que pode deslocar os níveis em pontos nas semanas seguintes.
