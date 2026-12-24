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
| PD POC  | 62%    | +16,7 p.p. (p = 0,026) | confluência dos strikes de GEX |
| ON POC  | 59%    | +13,5 p.p. (p = 0,056) | confluência dos strikes de GEX |
| PD VAH  | 51%    | +5,7 p.p. (n.s.)       | fora |
| VWAP    | 48,5%  | ≈ acaso                | fora |
| PD VAL  | 37,5%  | abaixo do acaso        | fora, **nunca** suporte |

- O POC não é íman: o que prevê uma visita é a **distância** (−47,7 p.p. por ATR), não o POC.
- A "regra dos 80%" cumpriu-se em 47%: não serve de gatilho.
- Os níveis seguram melhor em gamma positivo (+0,37) e pior em negativo (−1,17, amostra pequena).

## Tradução para setups (o que o terminal calcula, decidido a 16/12)

O utilizador vê o gráfico do QQQ para entrar e executa no MNQ. As entradas são os **strikes de GEX
do ETF** e não o Volume Profile.

- **Níveis de entrada (strikes QQQ/SPY):** primeiro o 0DTE (Gamma Wall, Call Resistance,
  Put Support), depois Call/Put Wall e zero-gamma. Cada um aparece em strike e em pontos NQ/ES,
  convertido com o rácio ao vivo, que muda durante o dia. Strikes a menos de k uns dos outros
  juntam-se numa só play.
- **POC só como confluência:** um PD/ON POC a ≤ k do strike sobe a nota para A. É o único nível com
  edge medido (62% / 59%).
- **VAH e VAL ficam de fora:** a VAL ficou abaixo do placebo e a VAH não foi significativa. A
  dificuldade em conjugá-las com o GEX era real.
- **Medido a 24/12 (`backtest/edge/README.md`):** versão mecânica sem edge na era 0DTE (551 trades, −0,12R por trade; fade igual ao placebo). O que falta medir é a execução discricionária, em forward test.
- **Nota anterior a esse teste:** o paper só testou o Volume Profile contra placebo.
  O terminal grava todos os dias os strikes e as plays antes da abertura
  (`terminal/public/data/history/session_plays.json`). Com 40–60 sessões corre-se o mesmo teste de
  1.º toque com placebo. Até lá, nunca apresentar estas plays como tendo edge demonstrado.
- **Amplitude esperada:** ln(amp) = a + 0,107·neg + 0,834·ln VIX(t−1) + 0,260·ln amp(t−1). A
  constante é recalibrada nos últimos 250 dias, com smearing de Duan. Segunda e sexta são 7% mais
  calmas. Strikes fora da amplitude esperada não geram play.
- **Bias numérica pré-registada:** "amplitude ACIMA/ABAIXO da mediana 20d".
- **Barreira k = 0,10 × ATR14 diário:** stop = TP1 = k (1R); em gamma negativo, 2k.
- **Gamma positivo:** fade do 1.º toque no strike.
- **Gamma negativo:** só quebra + reteste (atravessa ≥ k e volta), metade do tamanho.
- **Preço em cima de um strike:** sem lado até sair ≥ k dele.
- **Risco:** 250 $ por trade (1% de 25.000 $). Contratos = 250 / (stop × valor do ponto). Se 1 micro
  já passa os 250 $, saltar ou reduzir.
- **Execução:** os erros assumidos custaram cerca de 69 $ por trade. A confluência de GEX valeu
  +93 $ por trade no diário.

## Para o briefing

- Correr `cd terminal && node scripts/plays.mjs --record` antes da abertura (grava a amostra). Usa o GEX do fecho, o VIX de ontem,
  a amplitude de ontem e o overnight.
- Escrever a bias com: regime, amplitude esperada (pts e %), bias numérica vs mediana 20d,
  P(|r| > 1,5%), tamanho, abordagem (fade vs quebra + reteste) e as plays com entrada, stop,
  TP1/TP2 e contratos.
- Nunca escrever uma bias direcional a partir do GEX. A direção só sai de dados externos (macro),
  e com confiança declarada.

### Formato pedido pelo utilizador (18/12)

- **Abrir sempre pelo VIX:** nível, variação, comparação com a média de 20 dias e tendência dos últimos dias. Só depois o regime de GEX.
- **Plays em valores de QQQ/SPY primeiro:** entrada, SL e TP em strike/preço do ETF, que é o que ele vê no gráfico. A conversão em pontos NQ/ES vem depois. O rácio de antes da abertura pode estar desviado ~2 QQQ×rácio, por isso o valor do ETF é o que manda.
- **Marcar a play A+ do dia:** uma só, a de maior confluência, ou seja strike 0DTE + nível macro + POC.
- **Dar a escada 0DTE perto do preço** (níveis de scalping da manhã de NY), não só as walls macro.
- **1.º toque** = o primeiro regresso ao strike vindo do lado de onde o preço estava. Se a vela de abertura atravessa o strike, isso não conta como toque.

### Usar todo o terminal na análise diária (pedido do utilizador, 23/12)

O briefing parte sempre do bloco "Resto do terminal" do `scripts/briefing.mjs`, não só da escada 0DTE.

- **Níveis:** escolher entradas, SL e TPs a partir das zonas de confluência. Contam as famílias diferentes (gamma, preço, atividade, vol), não o número de nomes: três nomes para o mesmo strike de gamma são uma só família.
- **Qualidade do nível:** OI e volume 0DTE no strike, gamma de todas as expirações, e se o nível se manteve ou migrou nas últimas sessões.
- **Regime:** ver no perfil a que preço o GEX muda de sinal. Se for a menos de 1k do preço ou da entrada, dizer que o regime é frágil e o que anula a play.
- **Contexto:** vanna/charm, IV e skew face ao dia anterior, Net Drift da última sessão, ES a confirmar ou a contradizer, cross-asset, calendário, COT.
- **Limites:** isto escolhe e filtra níveis; não cria uma bias direcional. O Net Drift é uma estimativa e o edge destas confluências ainda não foi medido. Um painel INDISPONÍVEL ou antigo diz-se, não se omite.
- **Registo:** anotar as famílias da zona da A+ na linha do dia, para se poder medir mais tarde se mais confluência dá melhor resultado.

## Order flow como confirmação: testado e rejeitado (24/12/2026)

- Regra testada: toque → fecho de 1 min de volta ≥ 0,1k em ≤ 10 min → entrar só com o delta desde o toque a favor.
- Com os trades reais do QQQ (601 rejeições, nov/2022–dez/2026) não separa: a favor −0,31R, contra −0,19R.
- Absorção no strike (agressão contra ≥ 10%, volume ≥ 1,5x, preço rejeita): −0,22R contra −0,23R sem ela. Rejeitada.
- Repetido com o fluxo real do NQ (CME): delta −0,28R contra −0,20R, absorção −0,27R contra −0,22R, iceberg −0,10R (39 trades) contra −0,23R. Nenhum passa.
- Não usar o delta nem a absorção para entrar nem para saltar entradas. Fica como contexto no terminal. Ver `backtest/edge/README.md`.
