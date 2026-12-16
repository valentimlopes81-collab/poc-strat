# Regras do paper para a bias diária

Fonte: "O edge do NQ visto pela econometria: gamma dos dealers, Volume Profile e o terminal NQ"
(Valentim Lopes, Optica 13, 15/12/2026). Estas regras mandam no briefing diário, nos checks
horários e no painel **Plays do Dia** do terminal (`terminal/api/_lib/plays.js`,
`node terminal/scripts/plays.mjs`).

## O que o GEX diz e o que não diz

1. **O GEX prevê volatilidade, não direção.** Em 2011–2026, um dia que começa com GEX < 0 tem o
   dobro da amplitude (3,28% contra 1,59%). Controlando pelo VIX e pela amplitude da véspera, ainda
   acrescenta +11% (t = 4,1, Newey-West). A relação é monótona por quintis (Q1 2,64% … Q5 1,13%).
2. **A direção fica fora.** As regras "momentum em gamma negativo / reversão em gamma positivo" dão
   Sharpe ≈ 0. Nunca escrever uma bias direcional baseada só no sinal do GEX.
3. **O que conta é o GEX de ontem (t−1).** O efeito é quase todo imediato e os desfasamentos
   t−2…t−5 não somam nada. Por isso a bias pode e deve sair **antes da abertura**, com o GEX do fecho
   anterior e o VIX de ontem. Não é preciso esperar que as opções abram.
4. **Na era 0DTE (desde mai/2022) o GEX diário perdeu força.** O efeito do regime caiu de +24% para
   +2% e é igual no NQ e no ES. O gamma 0DTE (Gamma Wall, Call Resistance, Put Support) tem de ser
   seguido à parte e atualizado durante a sessão.
5. **Dia de cauda: o VIX e o calendário mandam.** Para P(|r| > 1,5%) o GEX quase não acrescenta nada
   ao VIX. CPI, FOMC e NFP são o sinal de pânico; o GEX serve para o dia normal.

## Volume Profile (1.º toque, janela 9:30–11:30 ET)

| Nível   | Reação | vs placebo 45% | Uso |
|---------|--------|----------------|-----|
| PD POC  | 62%    | +16,7 p.p. (p = 0,026) | negociável (A) |
| ON POC  | 59%    | +13,5 p.p. (p = 0,056) | negociável (A) |
| PD VAH  | 51%    | +5,7 p.p. (n.s.)       | negociável fraco (B) |
| VWAP    | 48,5%  | ≈ acaso                | só informação |
| PD VAL  | 37,5%  | abaixo do acaso        | só informação, **nunca** suporte |

- O POC não é íman: o que prevê uma visita é a **distância** (−47,7 p.p. por ATR), não o POC.
- A "regra dos 80%" cumpriu-se em 47%: não serve de gatilho.
- Os níveis seguram melhor em gamma positivo (+0,37) e pior em negativo (−1,17, amostra pequena).

## Tradução para setups (o que o terminal calcula)

- **Amplitude esperada:** ln(amp) = a + 0,107·neg + 0,834·ln VIX(t−1) + 0,260·ln amp(t−1). A
  constante é recalibrada nos últimos 250 dias, com smearing de Duan. Segunda e sexta são 7% mais
  calmas.
- **Bias numérica pré-registada:** "amplitude ACIMA/ABAIXO da mediana 20d". É verificável no dia
  seguinte, não é uma frase vaga.
- **Barreira k = 0,10 × ATR14 diário:** foi com ela que o edge foi medido. Stop = k e TP1 = k (1R).
  A expectativa por toque é 2p − 1: PD POC +0,24R, ON POC +0,18R, VAH +0,02R, antes de custos.
- **Gamma positivo:** fade do 1.º toque nos POCs.
- **Gamma negativo:** só quebra + reteste, stop 2k, metade do tamanho.
- **Risco:** 250 $ por trade (1% de 25.000 $). Contratos MNQ/MES = 250 / (stop × valor do ponto).
  Se 1 micro já passa os 250 $, saltar ou reduzir.
- **Confluência:** um nível de GEX (Call/Put Wall, Gamma Wall 0DTE, zero-gamma) a ≤ k de um POC
  sobe a nota. No diário, a confluência de GEX valeu +93 $/trade (IC [25; 162]).
- **Execução:** os erros assumidos (antecipação, pressa, perseguir o preço) custaram cerca de 69 $
  por trade. O maior ganho marginal está em cortá-los.

## Para o briefing

- Correr `node terminal/scripts/plays.mjs` antes da abertura. Usa o GEX do fecho, o VIX de ontem,
  a amplitude de ontem e o overnight.
- Escrever a bias com: regime, amplitude esperada (pts e %), bias numérica vs mediana 20d,
  P(|r| > 1,5%), tamanho, abordagem (fade vs quebra + reteste) e as plays com entrada, stop,
  TP1/TP2 e contratos.
- Nunca escrever uma bias direcional a partir do GEX. A direção só sai de dados externos (macro),
  e com confiança declarada.
