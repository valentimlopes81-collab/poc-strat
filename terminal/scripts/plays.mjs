// Imprime a bias numérica e as plays do dia (NQ e ES) com o mesmo código da API.
// Uso (a partir de terminal/): node scripts/plays.mjs [--json] [--record]
// --record acrescenta a leitura pré-abertura a public/data/history/session_plays.json
import fs from 'node:fs'
import path from 'node:path'
import es from '../api/es.js'
import nq from '../api/nq.js'
import { fetchChart } from '../api/_lib/yahoo.js'
import { appendSessionPlays } from './history.mjs'

// se o cálculo ao vivo falhar (a Nasdaq bloqueia IPs de cloud), usa a cópia que o job
// intradiário do GitHub guarda a cada 15 min, mais o preço atual dos futuros (Yahoo)
const RAW = 'https://raw.githubusercontent.com/valentimlopes81-collab/poc-strat/claude/crypto-poc-indicator-vic87s/terminal/public/data/snap'
async function snapshotFallback(name) {
  const res = await fetch(`${RAW}/plays_${name.toLowerCase()}.json?t=${Date.now()}`)
  if (!res.ok) throw new Error(`snapshot ${res.status}`)
  const d = await res.json()
  d.snapshot_age_min = Math.round((Date.now() - Date.parse(d.as_of_utc)) / 60_000)
  try {
    const c = await fetchChart(name === 'NQ' ? 'NQ=F' : 'ES=F', '1d', '1m')
    d.price_now = c.last
  } catch {
    d.price_now = null
  }
  return d
}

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

const asJson = process.argv.includes('--json')
const out = {}
for (const [name, h] of [
  ['NQ', nq],
  ['ES', es],
]) {
  try {
    out[name] = await call(h, `/api/${name.toLowerCase()}?view=plays`)
  } catch (err) {
    try {
      out[name] = { ...(await snapshotFallback(name)), live_error: err.message }
    } catch (e2) {
      out[name] = { error: `${err.message} · e sem snapshot (${e2.message})` }
    }
  }
}
if (process.argv.includes('--record')) {
  const file = path.join(import.meta.dirname, '..', 'public/data/history/session_plays.json')
  let hist = null
  try {
    hist = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    hist = null
  }
  // nunca regista a partir de uma cópia guardada: o registo pré-abertura tem de ser do momento
  for (const d of Object.values(out)) if (!d.error && !d.live_error) hist = appendSessionPlays(hist, d, Date.now())
  fs.writeFileSync(file, JSON.stringify(hist ?? { sessions: {} }))
  console.error(`registo: ${Object.keys(hist?.sessions ?? {}).length} sessões em history/session_plays.json (só grava antes das 9:30 ET)`)
}
if (asJson) {
  console.log(JSON.stringify(out, null, 2))
} else {
  for (const [name, d] of Object.entries(out)) {
    if (d.error) {
      console.log(`\n== ${name}: ERRO ${d.error}`)
      continue
    }
    const b = d.bias
    if (d.live_error)
      console.log(`\n!! ${name}: cálculo ao vivo falhou (${d.live_error}) -> SNAPSHOT de ${d.as_of_utc} (há ${d.snapshot_age_min} min) · preço agora ${d.price_now ?? '?'} (no snapshot ${d.price})`)
    console.log(`\n== ${name} ${d.price} · sessão ${d.session} (PD ${d.pd_session}) · janela ${d.window} · fonte ${d.source}`)
    console.log(`regime ${b.regime} (GEX ${d.gex_total_b}B) · VIX ${d.vix}`)
    console.log(`amplitude esperada ${b.expected_range_pts} pts (${b.expected_range_pct}%) vs mediana 20d ${b.median20_pct}% -> ${b.call}`)
    if (b.p_big_move != null) console.log(`P(|r|>1,5%) ${(b.p_big_move * 100).toFixed(0)}%`)
    console.log(`faixa esperada ${b.expected_low}-${b.expected_high} (âncora: ${b.anchor}) · overnight ${b.on_range?.join('-')} · vs fecho PD ${b.gap_pts} pts`)
    console.log(`ATR14 ${d.atr14} · k ${d.k} · ${b.sizing} · ${b.approach}`)
    console.log(`${d.etf} ${d.price_etf} · rácio ${d.ratio} · k ${d.k_etf} ${d.etf}`)
    console.log(`strikes GEX: ${d.gex_levels.map((g) => `${g.label} ${g.etf} (≈${g.pts})`).join(' · ')}`)
    console.log(`POCs (confluência): ${JSON.stringify(d.pocs)}${d.bias.at_level ? ` · PREÇO EM CIMA DE ${d.bias.at_level}` : ''}`)
    for (const p of d.plays) {
      console.log(
        `  [${p.grade}] ${p.side.toUpperCase()} ${p.level} (${p.type}) entrada ${p.entry_etf} ${p.etf} ≈ ${p.entry} · stop ${p.stop_etf} ≈ ${p.stop} (${p.stop_pts} pts) · TP1 ${p.tp1_etf} ≈ ${p.tp1} · TP2 ${p.tp2_etf ?? '—'} ≈ ${p.tp2 ?? '—'} ${p.tp2_name ?? ''} · ${p.contracts} ${p.micro} risco ${p.risk_usd}$ · dist ${p.dist_pts} pts${p.confluence.length ? ' · confluência ' + p.confluence.join(', ') : ''}${p.reachable ? '' : ' · FORA da amplitude esperada'}`,
      )
    }
  }
}
