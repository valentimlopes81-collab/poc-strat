# Edge das plays do briefing: backtest 2016–2026 (corrido a 24/12/2026)

**Resultado: jogadas de forma mecânica, as plays não mostram edge.** Na era 0DTE (nov/2022 a 7/12/2026, 963 sessões, 551 trades) a média é −0,12R por trade [IC 95%: −0,23; −0,00], custos incluídos.

| Era 0DTE | Trades | Média (IC 95%) | Reage 1:1 | Placebo 1:1 | Média do placebo |
|---|---|---|---|---|---|
| Gamma +, fade do 1.º toque | 431 | −0,08R [−0,21; +0,05] | 48,4% | 48,4% | −0,06R |
| Gamma −, quebra + reteste | 120 | −0,24R [−0,47; −0,01] | 38,3% | 51,3% | +0,03R |
| A+ (mais famílias, 1 por dia, gamma +) | 318 | −0,11R [−0,25; +0,03] | 47,6% | 48,4% | −0,06R |

- Por famílias (gamma +): 1 = +0,07R, 2 = −0,21R, 3 = −0,07R. Mais confluência não melhorou.
- Por ano (gamma +): 2023 +0,23R · 2024 −0,07R · 2025 −0,27R · 2026 −0,14R.
- Zero-gamma foi o único nível positivo (+0,12R, 101 trades), mas o intervalo inclui zero [−0,14; +0,38] e é o melhor de muitos cortes: hipótese, não regra.
- Mudar o stop (0,5k, k, 2k) ou os alvos (1R, 3R, até ao fecho) não tornou nenhum regime positivo.
- Total da era 0DTE: −64R; pior queda 74R; 10 perdas seguidas.

## Método
Regras escritas antes de ver resultados (ver o cabeçalho de `backtest_edge.py`). Houve depois duas correções de dados, não de regras: o OI passou a ser o publicado na manhã da sessão, e em 2026 a expiração do dia, que o Yahoo apaga, usa o OI da véspera. Placebo = strikes inteiros à mesma distância, longe dos níveis de GEX.

## Limites
- O preço até meados de nov/2026 é o CFD do NAS100 convertido para QQQ (desvio típico do fecho 0,15–0,3 QQQ).
- Usa TPs fixos em R (1,4R e 2,7R), não a escada de cada dia. Não inclui os POC (não há volume) nem a leitura discricionária.
- GEX de meados de dez/2025 a meados de jan/2026 em falta. Antes de nov/2022 não havia 0DTE todos os dias.
- Strikes e GEX reconstruídos com OI e IV; nos dias comparáveis de nov/2026 as walls batem com as gravadas pelo terminal, com pequenas diferenças no zero-gamma.

## Repetir
Dados: github.com/Darthh/Nasdaq-QQQ-Options-Data (cadeias MIT de P. Dubach e oceanyang2024; preços HistData/Dukascopy/Yahoo, com os termos de cada fonte). `m1.parquet` é a junção dos ficheiros `qqq/qqq-m1`.
`python3 levels_history.py <repo> m1.parquet levels.json && python3 backtest_edge.py levels.json m1.parquet trades.csv`

## Confirmação no nível, com e sem order flow (24/12/2026)

`confirmacao.py`. Regra escrita antes de ver resultados: 1.º toque entre as 9:35 e as 11:30 ET; nos 10 min seguintes, 1.º fecho de 1 min
de volta a pelo menos 0,1k do nível, sem ter passado mais de 1k para lá; entrada nesse fecho; SL no extremo + 0,1k (mínimo 0,25k); metade a
1,4R e BE, resto a 2,7R; custo 0,03 QQQ. Fluxo = compras − vendas agressoras do perpétuo QQQUSDT (Binance), do toque até à confirmação.

| Amostra | n | R médio [IC 95%] | chega a +1R |
|---|---|---|---|
| Só preço, strikes, nov/2022–dez/2026 | 588 | −0,19 [−0,28; −0,09] | 46,1% |
| Só preço, níveis ao acaso | 1504 | −0,08 [−0,15; −0,02] | 47,3% |
| Strikes, mai–dez 2026, sem filtro | 69 | −0,22 [−0,48; +0,04] | 49,3% |
| Strikes, fluxo a favor | 31 | +0,05 [−0,36; +0,45] | 58,1% |
| Strikes, fluxo contra | 38 | −0,44 [−0,77; −0,10] | 42,1% |
| Ao acaso, fluxo a favor | 155 | +0,06 [−0,15; +0,28] | 49,0% |
| Ao acaso, fluxo contra | 219 | 0,00 [−0,17; +0,18] | 47,9% |

Leitura: a rejeição só por preço não chega. O fluxo separa os trades nos strikes, mas em 69 casos e sem o mesmo efeito nos níveis ao acaso, por
isso é uma hipótese para o forward test e não um edge provado. O fluxo é de um perpétuo que segue o QQQ, não da CME, e antes de junho tinha
pouco volume. O terminal usa outros dois mercados (Hyperliquid e OKX), porque a API ao vivo da Binance não responde a partir de todos os sítios:
a equivalência entre eles não foi medida. `terminal/scripts/tape.mjs` grava esse fluxo em `terminal/public/data/tape/`.

## Fluxo real do QQQ (Alpaca, SIP): o filtro não resiste (24/12/2026)

`fluxo_sip.py`, `analisa_sip.py`, `valida_tick.py`. Mesmas entradas; regra e análise no commit 423a55e, antes dos resultados. Agressor pela tick rule em
trades em bolsa.

| Strikes | A favor | Contra | Diferença [IC 95%] |
|---|---|---|---|
| Todos (588) | −0,24R (214) | −0,16R (374) | −0,08R [−0,28; +0,12] |
| 2022–24 | −0,22R (112) | −0,12R (223) | −0,10R [−0,37; +0,18] |
| 2025–26 | −0,26R (102) | −0,22R (151) | −0,04R [−0,33; +0,26] |
| Níveis ao acaso (1504) | −0,10R (528) | −0,08R (976) | −0,02R [−0,16; +0,12] |

Falha o critério fixado (separar nos dois períodos). O resultado do perpétuo da Binance (69 trades) acima não se confirma. Com os trades fora de bolsa a
diferença é +0,07R [−0,13; +0,27]: também nada. Em gamma positivo dá +0,24R [−0,05; +0,54], mas é um corte entre muitos e a favor continua em −0,02R.
A tick rule acerta o lado de 78% do volume e o sinal do delta em 79% de 14 minutos comparados com o bid/ask, o que dilui o efeito mas não o inverte.
Só foi testado o delta líquido do toque à confirmação, com esta entrada e estas saídas; footprint, tamanho dos trades e livro de ordens não foram.

O fluxo do perpétuo também não serve de substituto do real: em 443 toques (mai–dez 2026) o sinal do delta da Binance e o do QQQ coincidem em 51%
(Spearman 0,08). Para Hyperliquid e OKX, os do terminal, não foi medido.

## Correção de preços e absorção (24/12/2026): resultados finais

O ficheiro de 1 min usado até aqui não era o preço de bolsa: desvio mediano de 0,07 QQQ em 2026 e até 0,41 no percentil 95, quase constante dentro do dia.
`precos_sip.py` traz as velas reais (Alpaca SIP; 20:00–4:00 ET continua do ficheiro antigo). **As tabelas das secções anteriores usam os preços antigos;
valem os números desta secção.**

- Backtest base, era 0DTE: −0,13R [−0,23; −0,02], 560 trades (antes −0,12R). Gamma+ −0,11R (439), gamma− −0,20R (121). Conclusão igual.
- Rejeição só por preço: strikes −0,23R [−0,32; −0,13] (601); níveis ao acaso −0,09R [−0,15; −0,02] (1564).

`absorcao.py` (regra no commit 0139ecb, antes dos resultados): agressão ≥ 10% contra a entrada na zona do strike, volume ≥ 1,5x o normal, preço rejeita.

| Strikes | Com | Sem | Diferença [IC 95%] |
|---|---|---|---|
| Absorção, total | −0,22R (167) | −0,23R (434) | +0,01R [−0,21; +0,24] |
| Absorção, 2022–24 | −0,32R (108) | −0,22R (230) | −0,11R [−0,37; +0,18] |
| Absorção, 2025–26 | −0,02R (59) | −0,24R (204) | +0,22R [−0,13; +0,58] |
| Delta a favor, total | −0,31R (182) | −0,19R (419) | −0,13R [−0,33; +0,09] |

Nenhum dos dois passa. Nos níveis ao acaso a absorção dá +0,02R [−0,11; +0,15]. Com os toques antigos a absorção dava −0,10R contra −0,23R: também falhava.
Não testado: livro de ordens (não vem nos dados), ordens grandes e a leitura discricionária.

## Fluxo real do NQ (CME, Databento): nenhuma regra passa (24/12/2026)

`nq_dados.py`, `nq_fluxo.py`; regras no commit 195f11c, antes dos resultados. Agressor oficial da CME, 601 toques nos strikes, nov/2022–dez/2026. Custo: 29,55 $ de crédito.

| Regra | Com | Sem | Diferença [IC 95%] | 2022–24 com/sem | 2025–26 com/sem |
|---|---|---|---|---|---|
| Delta a favor | −0,28R (202) | −0,20R (399) | −0,08R [−0,28; +0,12] | −0,29 / −0,23 | −0,27 / −0,16 |
| Absorção | −0,27R (101) | −0,22R (494) | −0,06R [−0,31; +0,20] | −0,31 / −0,23 | −0,23 / −0,19 |
| Iceberg | −0,10R (39) | −0,23R (556) | +0,14R [−0,26; +0,53] | −0,02 / −0,26 | −0,19 / −0,20 |

O iceberg é melhor nos dois períodos, mas por 0,01R no segundo, com média abaixo de zero e 39 trades: não passa. Não testado: livro completo (mbp-10) e a leitura discricionária.
