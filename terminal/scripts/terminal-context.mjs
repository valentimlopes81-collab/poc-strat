// O resto do terminal, em texto, para o briefing: o que os painéis mostram e a escada
// base não traz. Cada bloco falha sozinho e diz que falhou, para nunca parecer que foi visto.
import { nyClock } from '../api/_lib/time.js'

const DATA = 'https://raw.githubusercontent.com/valentimlopes81-collab/poc-strat/claude/crypto-poc-indicator-vic87s/terminal/public/data'
const load = async (path) => {
  const res = await fetch(`${DATA}/${path}?t=${Date.now()}`)
  if (!res.ok) throw new Error(`${path}: ${res.status}`)
  return res.json()
}
const f = (v, dp = 2) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(dp))
const s = (v, dp = 2) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(dp)}`)
const m = (v) => `${s(v / 1e6, 1)}M`
const kc = (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}K` : String(v ?? 0))
const ago = (iso) => `${f((Date.now() - Date.parse(iso)) / 3600e3, 1)}h`
const top = (rows, key, n) => [...rows].sort((a, b) => Math.abs(b[key]) - Math.abs(a[key])).slice(0, n)

/**
 * Junta níveis a ≤ `width` do centro da zona. A ordem é pelo nº de famílias diferentes
 * (gamma, preço, atividade, volatilidade): três nomes para o mesmo strike de gamma contam uma vez.
 */
export function confluenceZones(levels, width) {
  const zones = []
  for (const l of levels.filter((x) => Number.isFinite(x.value)).sort((a, b) => a.value - b.value)) {
    const z = zones.at(-1)
    if (z && l.value - z.items[0].value <= width) z.items.push(l)
    else zones.push({ items: [l] })
  }
  return zones
    .map(({ items }) => ({ low: items[0].value, high: items.at(-1).value, families: new Set(items.map((i) => i.family)).size, items }))
    .sort((a, b) => b.families - a.families || b.items.length - a.items.length)
}

/** Primeira e última leitura de cada sessão regular. */
export function sessionPath(rows, key, n = 4) {
  const days = new Map()
  for (const r of rows) {
    const c = nyClock(r.t * 1000)
    if (!r[key] || c.weekday % 6 === 0 || c.minutes < 570 || c.minutes > 975) continue
    const d = days.get(c.date)
    if (d) d.last = r[key]
    else days.set(c.date, { date: c.date, first: r[key], last: r[key] })
  }
  return [...days.values()].slice(-n)
}

function range(bars, from, to) {
  // from/to em minutos de NY; a janela da Ásia passa a meia-noite
  const inWin = bars.filter((b) => {
    const { minutes } = nyClock(b.time * 1000)
    return from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to
  })
  return inWin.length ? [Math.min(...inWin.map((b) => b.low)), Math.max(...inWin.map((b) => b.high))] : [null, null]
}

export async function printContext({ out, core, on5m }) {
  const { price, ratio, k_qqq: k } = out.qqq
  const block = async (title, fn) => {
    try {
      console.log(`-- ${title}: ${await fn()}`)
    } catch (err) {
      console.log(`-- ${title}: INDISPONÍVEL (${err.message})`)
    }
  }
  console.log('\n== Resto do terminal')
  const asia = range(on5m, 19 * 60, 60).map((v) => v && v / ratio)
  const london = range(on5m, 2 * 60, 5 * 60).map((v) => v && v / ratio)

  if (core) {
    const L = core.level
    const z = core.zero_dte
    const by = z?.by_strike ?? []
    await block('Zonas de confluência (QQQ, por nº de famílias; família = gamma, preço, atividade, vol)', () => {
      const lv = []
      const add = (family, name, value) => value != null && lv.push({ family, name, value })
      add('gamma', 'Call Wall', L.call_wall_qqq)
      add('gamma', 'Put Wall', L.put_wall_qqq)
      add('gamma', 'zero-gamma', L.zero_gamma_qqq)
      for (const x of top(z?.strikes ?? [], 'gex', 6)) add('gamma', `0DTE ${m(x.gex)}`, x.strike)
      add('atividade', 'max pain', core.max_pain_qqq)
      for (const x of top(by.map((b) => ({ ...b, oi: b.call_oi + b.put_oi })), 'oi', 3)) add('atividade', `OI 0DTE ${kc(x.oi)}`, x.strike)
      for (const x of top(by.map((b) => ({ ...b, v: b.call_vol + b.put_vol })), 'v', 3)) add('atividade', `vol 0DTE ${kc(x.v)}`, x.strike)
      const st = out.gex.straddle_0dte
      add('vol', 'topo straddle', st?.upper)
      add('vol', 'fundo straddle', st?.lower)
      add('vol', 'fundo faixa paper', out.numeric_bias?.expected_range_qqq[0])
      add('vol', 'topo faixa paper', out.numeric_bias?.expected_range_qqq[1])
      const { pd, on } = out.qqq
      for (const [n, o] of [['PD', pd], ['ON', on]]) for (const key of ['low', 'high', 'close', 'poc']) add('preço', `${n} ${key}`, o[key])
      add('preço', 'Ásia low', asia[0])
      add('preço', 'Ásia high', asia[1])
      add('preço', 'Londres low', london[0])
      add('preço', 'Londres high', london[1])
      return confluenceZones(lv, k * 0.75)
        .filter((x) => x.families > 1)
        .slice(0, 8)
        .map((x) => `\n   ${f(x.low)}–${f(x.high)} (${s((x.low + x.high) / 2 - price)}) [${x.families}] ${x.items.map((i) => `${i.name} ${f(i.value)}`).join(' + ')}`)
        .join('')
    })
    await block('Strikes 0DTE junto ao preço (OI C/P · volume C/P; antes das 9:30 o volume é da sessão anterior)', () => {
      if (!by.length) throw new Error('sem by_strike')
      return [...by].filter((b) => Math.abs(b.strike - price) <= 4 * k).sort((a, b) => b.strike - a.strike)
        .map((b) => `\n   ${b.strike}: OI ${kc(b.call_oi)}/${kc(b.put_oi)} · vol ${kc(b.call_vol)}/${kc(b.put_vol)}`).join('')
    })
    await block('Gamma todas as expirações, maiores strikes', () => top(core.gex_strikes, 'gex', 8).sort((a, b) => b.strike - a.strike).map((x) => `${x.strike} (${m(x.gex)})`).join(' · '))
    await block('GEX se o preço mexer (perfil)', () => {
      const at = (p) => core.profile.reduce((a, b) => (Math.abs(b[0] - p) < Math.abs(a[0] - p) ? b : a))[1]
      return [-3, -2, -1, 0, 1, 2, 3].map((n) => `${f(price + n * k, 1)}: ${s(at(price + n * k))}B`).join(' · ')
    })
    await block('Fluxos de hedge', () => `DEX ${s(L.dex_total_b)}B · vanna ${s(core.flows.vanna_per_volpt_b)}B se a IV cair 1pt · charm ${s(core.flows.charm_per_day_b)}B por dia · prémio C/P $${f(core.premium_traded.calls / 1e6, 0)}M/$${f(core.premium_traded.puts / 1e6, 0)}M · PCR vol ${f(core.pcr_volume)}`)
    await block('Expected move', () => core.expected_moves.map((e) => `${e.expiry.slice(5)} ±${f(e.sigma_move)} (${f(e.lower)}–${f(e.upper)})`).join(' · '))
  } else console.log('-- Painéis de opções: INDISPONÍVEIS (sem GEX)')

  await block('Ásia / Londres (QQQ via NQ)', () => `${f(asia[0])}–${f(asia[1])} / ${f(london[0])}–${f(london[1])}`)
  await block('Migração dos níveis NQ (abertura → fecho de cada sessão)', async () =>
    sessionPath((await load('history/levels.json')).rows, 'nq')
      .map((d) => `\n   ${d.date.slice(5)}: GEX ${s(d.first.gex)}→${s(d.last.gex)}B · CW ${d.first.cw}→${d.last.cw} · PW ${d.first.pw}→${d.last.pw} · ZG ${d.first.zg}→${d.last.zg} · 0DTE ${d.first.w0}→${d.last.w0} · QQQ ${f(d.first.q)}→${f(d.last.q)}`).join(''))
  await block('Volatilidade', async () => {
    const [vol, hist, cross] = await Promise.all([load('snap/nq_vol.json'), load('history/vol.json'), load('snap/cross.json')])
    const days = Object.values(hist.days)
    const prev = days.filter((d) => nyClock(d.t * 1000).date < nyClock(Date.now()).date).at(-1)
    const near = (term, dte) => term?.reduce((a, b) => (Math.abs(b[0] - dte) < Math.abs(a[0] - dte) ? b : a))
    const p = near(prev?.term, 7)
    const n = near(vol.iv_term.rows.map((r) => [r.dte, r.atm_iv, r.rr25]), 7)
    const g = cross.vol?.garch_forecast?.[0]
    return `IV ATM ${vol.iv_term.rows.slice(0, 4).map((r) => `${r.dte}d ${f(r.atm_iv, 1)}%`).join(' · ')} · IV30 ${f(core?.meta.iv30, 1)}% · GARCH 1d ${f(g?.vol, 1)}% · realizada EWMA ${f(cross.vol?.ewma?.at(-1)?.value, 1)}% · skew 25Δ ~7d ${s(n?.[2], 1)} (dia anterior ${s(p?.[2], 1)}) · IV ~7d ${f(n?.[1], 1)}% (dia anterior ${f(p?.[1], 1)}%)`
  })
  await block('Net Drift QQQ 0DTE, última sessão gravada', async () => {
    const { day } = await load('flow/qqq_latest.json')
    const { points } = await load(`flow/qqq_${day}.json`)
    if (!points.length) throw new Error(`${day} sem pontos`)
    const hm = (t) => { const { minutes } = nyClock(t * 1000); return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}` }
    const at = (min) => points.filter((p) => nyClock(p.t * 1000).minutes <= min).at(-1)
    const line = (p) => `${hm(p.t)} calls ${m(p.call)} puts ${m(p.put)} QQQ ${f(p.spot)}`
    return `${day} · ${[at(630), at(690), at(840), points.at(-1)].filter(Boolean).map(line).join(' | ')} · volume líquido ${kc(Math.abs(points.at(-1).netVol))} ${points.at(-1).netVol < 0 ? 'para puts' : 'para calls'}`
  })
  await block('ES / SPY (confirma ou contradiz)', async () => {
    const es = await load('snap/es.json')
    const L = es.level
    return `há ${ago(L.as_of_utc)} · GEX ${s(L.gex_total_b)}B · SPY ${f(L.price_qqq)} · CW ${L.call_wall_qqq} · PW ${L.put_wall_qqq} · ZG ${L.zero_gamma_qqq} · 0DTE wall ${es.zero_dte?.gamma_wall_qqq ?? '—'}${core && L.gex_total_b < 0 !== core.level.gex_total_b < 0 ? ' · ⚠ regime CONTRÁRIO ao do NQ' : ' · mesmo regime do NQ'}`
  })
  await block('Cross-asset (1d / 5d · corr. 20d com NQ)', async () => {
    const x = await load('snap/cross.json')
    return x.assets.map((a) => `${a.label} ${s(a.chg_1d)}% / ${s(a.chg_5d)}% (${f(x.corr_20d[0][x.keys.indexOf(a.key)])})`).join(' · ')
  })
  await block('Calendário de hoje e COT', async () => {
    const mac = await load('snap/macro.json')
    const today = nyClock(Date.now()).date
    const ev = (mac.calendar ?? []).filter((e) => nyClock(Date.parse(e.date)).date === today)
      .map((e) => { const { minutes: n } = nyClock(Date.parse(e.date)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')} ET ${e.title} [${e.impact}] prev. ${e.forecast || '—'} ant. ${e.previous || '—'}${n >= 570 && n < 690 ? ' ⚠ NA JANELA' : ''}` })
    const c = mac.cot?.latest
    return `${ev.join(' | ') || 'sem eventos'} · COT leveraged ${s(c?.lf_net, 0)} (antes ${s(c?.lf_net_prev, 0)})`
  })
  await block('Registo da bias', async () => {
    const d = (await load('bias_diaria.json')).filter((x) => x.live && x.hit != null)
    return `ao vivo ${d.filter((x) => x.hit).length}/${d.length}`
  })
}
