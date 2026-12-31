// Dados para o briefing das 9:15 ET (14:15 Lisboa) no formato combinado com o utilizador:
// VIX primeiro, regime, bias numérica, escada em QQQ (0DTE + macro + preço) e k em QQQ.
// Depois junta o resto do terminal (scripts/terminal-context.mjs): zonas de confluência, strikes,
// migração dos níveis, vanna/charm, volatilidade, Net Drift, ES, cross-asset, calendário e COT.
// A escolha da play A+ e o texto ficam para quem escreve o briefing.
//
// Uso (a partir de terminal/): node scripts/briefing.mjs [--json]
// GEX: cálculo ao vivo; se a Nasdaq bloquear, usa o snapshot do ciclo intradiário no GitHub.
import nq from '../api/nq.js'
import { atr, bigMoveProb, dailyBars, expectedRange, fillMissingDays, splitSessions, volumeProfile } from '../api/_lib/plays.js'
import { ratioFromCandles } from '../api/_lib/nq-analytics.js'
import { nyClock } from '../api/_lib/time.js'
import { fetchChart } from '../api/_lib/yahoo.js'
import { printContext } from './terminal-context.mjs'

const RAW = 'https://raw.githubusercontent.com/valentimlopes81-collab/poc-strat/claude/crypto-poc-indicator-vic87s/terminal/public/data/snap'
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100)

function call(handler, url) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      status(c) {
        this.statusCode = c
        return this
      },
      end(body) {
        const json = JSON.parse(body)
        this.statusCode >= 400 ? reject(new Error(json.error ?? `HTTP ${this.statusCode}`)) : resolve(json)
      },
    }
    Promise.resolve(handler({ url, method: 'GET', headers: {} }, res)).catch(reject)
  })
}

async function gexCore() {
  try {
    return { core: await call(nq, '/api/nq'), source: 'ao vivo' }
  } catch (err) {
    const res = await fetch(`${RAW}/nq.json?t=${Date.now()}`)
    if (!res.ok) throw new Error(`${err.message} · snapshot ${res.status}`)
    const core = await res.json()
    return { core, source: `snapshot (${err.message})` }
  }
}

const now = Date.now()
const [q5, n5, n1d, vix1d, vix5m, gex] = await Promise.all([
  fetchChart('QQQ', '5d', '5m'),
  fetchChart('NQ=F', '5d', '5m'),
  fetchChart('NQ=F', '2y', '1d'),
  // 2 anos como o painel: a constante do modelo é calibrada em 250 dias
  fetchChart('^VIX', '2y', '1d'),
  fetchChart('^VIX', '5d', '5m').catch(() => null),
  gexCore().catch((e) => ({ error: e.message })),
])

// Sem velas do NQ=F (falha do Yahoo a 31/12): usa o pré-mercado do QQQ (desde as 4:00 ET) × rácio
const semNQ = n5.candles.length === 0
if (semNQ) {
  const ref = q5.candles.filter((b) => b.time <= n5.lastTime).at(-1) ?? q5.candles.at(-1)
  const r = n5.last / ref.close
  n5.candles = q5.candles.map((b) => ({ ...b, open: b.open * r, high: b.high * r, low: b.low * r, close: b.close * r }))
  console.log(`!! Yahoo sem velas de NQ=F: ON/Ásia/Londres vêm só do pré-mercado do QQQ (desde as 4:00 ET), rácio ${r.toFixed(3)} estimado do último preço`)
}

const sq = splitSessions(q5.candles, now)
const sn = splitSessions(n5.candles, now)
// o `last` do Yahoo é o fecho regular: antes da abertura usa-se a última vela (com pré-mercado)
const qLast = q5.candles.at(-1).close
const nLast = n5.candles.at(-1).close
const ratio = ratioFromCandles(q5.candles, n5.candles) ?? nLast / qLast
const hl = (bars) => (bars.length ? [Math.min(...bars.map((b) => b.low)), Math.max(...bars.map((b) => b.high))] : [null, null])
const poc = (bars) => volumeProfile(bars)?.poc ?? null

const today = sq.today
const daily = dailyBars(n1d.candles).filter((d) => d.date < today)
const vix = fillMissingDays(dailyBars(vix1d.candles), vix5m?.candles)
const vixPrev = vix.filter((v) => v.date < today)
const ma20 = vixPrev.slice(-20).reduce((s, v) => s + v.close, 0) / Math.min(20, vixPrev.length)
const a = atr(daily, 14)
const k = 0.1 * a

const core = gex.core
const L = core?.level ?? {}
const z = core?.zero_dte ?? {}
const neg = (L.gex_total_b ?? 0) < 0
const weekday = nyClock(now).weekday
const er = expectedRange(daily, vixPrev, { neg, weekday })
const prev = daily.at(-1)
const prev2 = daily.at(-2)
const pBig = er ? bigMoveProb({ neg, vix: er.vix, absRetLag: Math.abs(100 * Math.log(prev.close / prev2.close)) }) : null
const em0 = (core?.expected_moves ?? []).find((e) => e.dte === 0)

const out = {
  as_of_ny: `${nyClock(now).date} ${String(Math.floor(nyClock(now).minutes / 60)).padStart(2, '0')}:${String(nyClock(now).minutes % 60).padStart(2, '0')} ET`,
  vix: {
    live: r2(vix1d.candles.at(-1)?.close ?? vix1d.last),
    prev_close: r2(vixPrev.at(-1)?.close),
    change_pct: r2(100 * ((vix1d.candles.at(-1)?.close ?? vix1d.last) / vixPrev.at(-1)?.close - 1)),
    ma20: r2(ma20),
    vs_ma20_pct: r2(100 * ((vix1d.candles.at(-1)?.close ?? vix1d.last) / ma20 - 1)),
    last6: vixPrev.slice(-6).map((v) => `${v.date.slice(5)} ${r2(v.close)}`),
  },
  gex: gex.error
    ? { error: gex.error }
    : {
        source: gex.source,
        as_of_utc: L.as_of_utc,
        total_b: L.gex_total_b,
        regime: neg ? 'negativo: quebra + reteste, metade do tamanho' : 'positivo: fade do 1.º toque, tamanho normal',
        zero_dte_total_b: z.gex_total_b,
        zero_dte_expiry: z.expiry,
        call_wall: L.call_wall_qqq,
        put_wall: L.put_wall_qqq,
        zero_gamma: L.zero_gamma_qqq,
        gamma_wall_0dte: z.gamma_wall_qqq,
        call_res_0dte: z.call_resistance_qqq,
        put_sup_0dte: z.put_support_qqq,
        ladder_0dte: (z.strikes ?? []).map((s) => ({ strike: s.strike, gex_m: Math.round(s.gex / 1e6) })).sort((x, y) => y.strike - x.strike),
        max_pain: core.max_pain_qqq,
        max_pain_expiry: core.max_pain_expiry,
        pcr_oi: core.pcr_oi,
        straddle_0dte: em0 ? { straddle: em0.straddle, upper: em0.upper, lower: em0.lower } : null,
      },
  numeric_bias: er
    ? {
        expected_pct: r2(er.pct),
        median20_pct: r2(er.median20),
        call: er.pct > er.median20 ? 'ACIMA da mediana 20d' : 'ABAIXO da mediana 20d',
        p_big_move_pct: r2(100 * pBig),
        expected_range_qqq: [r2(qLast * (1 - er.pct / 200)), r2(qLast * (1 + er.pct / 200))],
      }
    : null,
  qqq: {
    price: r2(qLast),
    ratio: r2(ratio),
    k_qqq: r2(k / ratio),
    stop_buffer_qqq: r2((0.25 * k) / ratio),
    entry_tolerance_qqq: 0.25,
    pd: { date: sq.pdDate, low: r2(hl(sq.pd)[0]), high: r2(hl(sq.pd)[1]), close: r2(sq.pd.at(-1)?.close), poc: r2(poc(sq.pd)) },
    // overnight do QQQ tem pouco volume: vem do NQ convertido pelo rácio atual
    on: { low: r2(hl(sn.on)[0] / ratio), high: r2(hl(sn.on)[1] / ratio), poc: r2(poc(sn.on) / ratio) },
  },
  nq: { price: nLast, atr14: Math.round(a), k_pts: Math.round(k), point_value_mnq: 2 },
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(out, null, 2))
} else {
  const v = out.vix
  console.log(`== Briefing ${out.as_of_ny}`)
  console.log(`VIX ${v.live} (${v.change_pct > 0 ? '+' : ''}${v.change_pct}% vs fecho ${v.prev_close}) · média 20d ${v.ma20} (${v.vs_ma20_pct}%) · ${v.last6.join(' | ')}`)
  const g = out.gex
  if (g.error) console.log(`GEX: ERRO ${g.error}`)
  else {
    console.log(`GEX ${g.total_b}B (${g.source}, ${g.as_of_utc}) -> ${g.regime} · 0DTE ${g.zero_dte_total_b}B (exp ${g.zero_dte_expiry})`)
    console.log(`macro: Call Wall ${g.call_wall} · Put Wall ${g.put_wall} · zero-gamma ${g.zero_gamma} · max pain ${g.max_pain} (${g.max_pain_expiry}) · PCR ${g.pcr_oi}`)
    console.log(`0DTE: Gamma Wall ${g.gamma_wall_0dte} · Call Res ${g.call_res_0dte} · Put Sup ${g.put_sup_0dte}${g.straddle_0dte ? ` · straddle ${g.straddle_0dte.straddle} (${g.straddle_0dte.lower}-${g.straddle_0dte.upper})` : ''}`)
    console.log(`escada 0DTE: ${g.ladder_0dte.map((s) => `${s.strike} (${s.gex_m > 0 ? '+' : ''}${s.gex_m}M)`).join(' · ')}`)
  }
  const b = out.numeric_bias
  if (b) console.log(`bias numérica: ${b.expected_pct}% vs mediana ${b.median20_pct}% -> ${b.call} · P(|r|>1,5%) ${b.p_big_move_pct}% · faixa QQQ ${b.expected_range_qqq.join('-')}`)
  const q = out.qqq
  console.log(`QQQ ${q.price} · rácio ${q.ratio} · k ${q.k_qqq} QQQ (${out.nq.k_pts} pts NQ) · folga stop ${q.stop_buffer_qqq} · tolerância entrada ${q.entry_tolerance_qqq}`)
  console.log(`PD ${q.pd.date}: low ${q.pd.low} · high ${q.pd.high} · close ${q.pd.close} · POC ${q.pd.poc}`)
  console.log(`ON: low ${q.on.low} · high ${q.on.high} · POC ${q.on.poc}`)
  await printContext({ out, core, on5m: sn.on })
}
