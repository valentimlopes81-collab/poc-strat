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
