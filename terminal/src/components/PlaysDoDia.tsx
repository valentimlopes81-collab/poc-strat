import type { Play, PlaysResp } from '../api'
import { playsAtPrice, playWindow, type PlayWindow, type Quote } from '../lib/livePrice'
import { fmtDayMonth, nyNow } from '../lib/time'
import type { LiveState } from '../lib/useLive'

const fmt = (v: number | null | undefined, dp = 0) =>
  v == null ? '—' : v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })
const pct = (v: number | null | undefined, dp = 0) => (v == null ? '—' : `${(v * 100).toFixed(dp)}%`)

const WINDOW_LABEL: Record<PlayWindow, { text: string; cls: string }> = {
  pre: { text: 'PRÉ-ABERTURA · plays armadas para 9:30–11:30 ET', cls: 'text-term-amber border-term-amber' },
  open: { text: 'JANELA ABERTA · 9:30–11:30 ET', cls: 'text-term-green border-term-green' },
  expired: { text: 'SESSÃO ANTERIOR · à espera dos níveis de hoje', cls: 'text-term-amber border-term-amber' },
  closed: { text: 'JANELA FECHADA · sem novas entradas hoje', cls: 'text-term-muted border-term-border' },
}

function Kv({ k, v, cls = '' }: { k: string; v: string; cls?: string }) {
  return (
    <div className="flex justify-between gap-2 py-0.5 border-b border-term-border/60 last:border-0">
      <span className="text-term-muted">{k}</span>
      <span className={`text-right ${cls}`}>{v}</span>
    </div>
  )
}

function BiasBox({ d }: { d: PlaysResp }) {
  const b = d.bias
  const neg = d.gex_total_b != null && d.gex_total_b < 0
  const w = WINDOW_LABEL[playWindow(d.session, nyNow(Date.now()))]
  return (
    <div className="text-[11px]">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="text-term-text text-[13px] font-semibold">{d.asset}</span>
        <span className="text-term-text">{fmt(d.price, 2)}</span>
        <span className="text-term-muted">
          {d.etf} {fmt(d.price_etf, 2)} · rácio {d.ratio?.toFixed(2) ?? '—'}
        </span>
        <span className={`px-1.5 py-0.5 border text-[10px] ${neg ? 'border-term-red text-term-red' : 'border-term-green text-term-green'}`}>
          {b.regime} · GEX {d.gex_total_b != null ? `${d.gex_total_b > 0 ? '+' : ''}${d.gex_total_b.toFixed(2)}B` : '—'}
        </span>
        <span className={`px-1.5 py-0.5 border text-[10px] ${w.cls}`}>{w.text}</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
        <div>
          <Kv k="Amplitude esperada" v={`${fmt(b.expected_range_pts)} pts (${b.expected_range_pct?.toFixed(2) ?? '—'}%)`} cls="text-term-amber" />
          <Kv k="Mediana 20d" v={`${b.median20_pct?.toFixed(2) ?? '—'}%`} />
          <Kv k="Bias numérica (pré-registo)" v={b.call ?? '—'} cls="text-term-amber" />
          {b.p_big_move != null && <Kv k="P(|r| > 1,5%) hoje" v={pct(b.p_big_move)} />}
          <Kv k="Faixa esperada" v={`${fmt(b.expected_low)} – ${fmt(b.expected_high)}`} />
        </div>
        <div>
          <Kv k="Tamanho" v={b.sizing} cls={neg ? 'text-term-red' : ''} />
          <Kv k="Abordagem" v={b.approach} />
          <Kv k="ATR14 · k" v={`${fmt(d.atr14)} · ${fmt(d.k)} pts (${d.k_etf?.toFixed(2) ?? '—'} ${d.etf})`} />
          <Kv k="Overnight" v={b.on_range ? `${fmt(b.on_range[0])} – ${fmt(b.on_range[1])}` : '—'} />
          <Kv k={`vs fecho PD (${fmtDayMonth(d.pd_session)})`} v={b.gap_pts != null ? `${b.gap_pts > 0 ? '+' : ''}${fmt(b.gap_pts)} pts` : '—'} cls={b.gap_pts != null ? (b.gap_pts >= 0 ? 'text-term-green' : 'text-term-red') : ''} />
        </div>
      </div>
      {b.at_level && (
        <div className="mt-2 text-term-amber">
          ⚑ {d.price_time_utc ? 'No momento do cálculo o preço estava' : 'Preço'} em cima de {b.at_level}: sem lado até sair ≥ k ({fmt(d.k)} pts) — aí vale a regra do regime (
          {neg ? 'quebra + reteste' : 'fade do regresso'}).
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-term-muted">
        {(Array.isArray(d.gex_levels) ? d.gex_levels : []).map((g) => (
          <span key={g.key}>
            {g.label}{' '}
            <b className="text-term-text">
              {g.etf} {d.etf}
            </b>{' '}
            ≈ {fmt(g.pts)}
          </span>
        ))}
        {Object.entries(d.pocs ?? {}).map(([k, v]) => (
          <span key={k}>
            {k} {fmt(v)} <i>(confluência)</i>
          </span>
        ))}
      </div>
    </div>
  )
}

function Price({ label, etf, pts, unit, cls, extra }: { label: string; etf: number | null; pts: number | null; unit: string; cls: string; extra?: string }) {
  return (
    <div>
      <div className="text-[10px] text-term-muted">{label}</div>
      <div className={`text-[13px] ${cls}`}>
        {etf == null ? '—' : etf.toFixed(2)} <span className="text-[10px] text-term-muted">{unit}</span>
      </div>
      <div className="text-[10px] text-term-muted">≈ {fmt(pts)}</div>
      {extra && <div className="text-[10px] text-term-muted truncate">{extra}</div>}
    </div>
  )
}

function PlayCard({ p, maxRisk }: { p: Play; maxRisk: number }) {
  const long = p.side === 'long'
  const sideCls = long ? 'text-term-green border-term-green' : 'text-term-red border-term-red'
  const over = p.risk_usd > maxRisk
  return (
    <div className={`border ${p.crossed ? 'border-term-amber/50' : 'border-term-border'} p-2 text-[11px] ${p.reachable || p.crossed ? '' : 'opacity-60'}`}>
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <span className={`px-1 border text-[10px] ${p.grade === 'A' ? 'border-term-amber text-term-amber' : 'border-term-border text-term-muted'}`}>{p.grade}</span>
        <span className={`px-1.5 border font-semibold ${sideCls}`}>{long ? 'LONG' : 'SHORT'}</span>
        <span className="text-term-text font-semibold">{p.level}</span>
        <span className="text-term-muted">· {p.type}</span>
        {p.confluence.length > 0 && <span className="text-term-amber">+ {p.confluence.join(', ')}</span>}
        <span className="ml-auto text-term-muted">
          a {fmt(Math.abs(p.dist_pts))} pts ({p.dist_atr?.toFixed(2) ?? '—'} ATR){!p.reachable && ' · fora da amplitude esperada'}
        </span>
      </div>
      {p.crossed && <div className="text-term-amber">⚠ O preço já passou este nível desde o cálculo: o lado desta play pode ter deixado de fazer sentido.</div>}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-x-3 gap-y-1 my-1.5">
        <Price label="ENTRADA" etf={p.entry_etf} pts={p.entry} unit={p.etf} cls="text-term-text" />
        <Price label="STOP" etf={p.stop_etf} pts={p.stop} unit={p.etf} cls="text-term-red" extra={`${fmt(p.stop_pts)} pts`} />
        <Price label="TP1 (1R)" etf={p.tp1_etf} pts={p.tp1} unit={p.etf} cls="text-term-green" />
        <Price label="TP2" etf={p.tp2_etf} pts={p.tp2} unit={p.etf} cls="text-term-green" extra={p.tp2_name ?? 'sem zona seguinte'} />
        <div>
          <div className="text-[10px] text-term-muted">TAMANHO</div>
          <div className="text-term-text text-[13px]">
            {p.contracts} {p.micro}
          </div>
          <div className={`text-[10px] ${over ? 'text-term-red' : 'text-term-muted'}`}>
            risco {p.risk_usd} ${over ? ` > ${maxRisk} $: saltar ou reduzir` : ''}
          </div>
        </div>
      </div>
      <div className="text-term-muted">
        <span className="text-term-text">Gatilho:</span> {p.trigger}
      </div>
      <div className="text-term-muted mt-0.5">
        {p.p_reaction != null && p.ev_r != null
          ? `Edge medido: reação ${pct(p.p_reaction)} vs placebo 45% · ${p.ev_r > 0 ? '+' : ''}${p.ev_r.toFixed(2)}R por toque`
          : 'Edge deste nível ainda não medido contra placebo (o terminal está a recolher a amostra).'}
        {p.confluence.length > 0 && ` POC a ≤ k (${p.confluence.join(', ')}): o PD POC reagiu em 62% no paper.`}
      </div>
      {p.caveat && <div className="text-term-amber mt-0.5">⚠ {p.caveat}</div>}
    </div>
  )
}

function AssetPlays({ state, quote }: { state: LiveState<PlaysResp>; quote: Quote | null }) {
  const raw = state.data && Array.isArray(state.data.plays) && 'etf' in state.data ? state.data : null
  const d = raw && playsAtPrice(raw, quote)
  if (!d) return <div className="text-[11px] text-term-muted p-2">{state.error ? `Sem plays: ${state.error}` : 'a calcular plays…'}</div>
  const ageMin = Math.max(0, Math.round((Date.now() - Date.parse(d.as_of_utc)) / 60_000))
  const stale = state.source === 'snapshot' || ageMin > 20
  return (
    <div className="p-1">
      {stale && (
        <div className="mb-1.5 border border-term-amber/60 bg-term-amber/10 text-term-amber text-[10px] px-2 py-1">
          ⚠ Níveis de opções de {new Date(d.as_of_utc).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} (há {ageMin < 120 ? `${ageMin} min` : `${Math.round(ageMin / 60)} h`}).{' '}
          {d.price_time_utc ? 'O preço e as distâncias são recentes (~10 min).' : 'O preço e as distâncias são dessa hora: confirma no gráfico antes de usar.'}
        </div>
      )}
      <BiasBox d={d} />
      <div className="mt-2 flex flex-col gap-1.5">
        {d.plays.length ? d.plays.map((p) => <PlayCard key={p.id} p={p} maxRisk={d.risk_usd} />) : <div className="text-[11px] text-term-muted">Sem níveis negociáveis perto do preço.</div>}
      </div>
      <div className="mt-1 text-[10px] text-term-muted">
        calculado {new Date(d.as_of_utc).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · fonte opções {d.source}
        {state.source === 'snapshot' && ' · cópia guardada (API indisponível)'}
      </div>
    </div>
  )
}

export function PlaysDoDia({ nq, es, nqQuote, esQuote }: { nq: LiveState<PlaysResp>; es: LiveState<PlaysResp>; nqQuote: Quote | null; esQuote: Quote | null }) {
  return (
    <div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <AssetPlays state={nq} quote={nqQuote} />
        <AssetPlays state={es} quote={esQuote} />
      </div>
      <details className="mt-2 text-[10px] text-term-muted">
        <summary className="cursor-pointer">Como são construídas (paper "O edge do NQ visto pela econometria")</summary>
        <ul className="list-disc pl-4 mt-1 space-y-0.5">
          <li>Amplitude: ln(amp) = a + 0,107·neg + 0,834·ln VIX(t−1) + 0,260·ln amp(t−1); constante recalibrada nos últimos 250 dias, smearing de Duan; seg/sex −7%.</li>
          <li>P(|r|&gt;1,5%) no NQ: logit −9,505 + 0,172·neg + 2,745·ln VIX − 0,020·|r(t−1)|. O GEX mexe pouco aqui: o VIX faz o trabalho pesado.</li>
          <li>Entradas nos strikes de GEX do {'QQQ/SPY'}: 0DTE primeiro (Gamma Wall, Call Resistance, Put Support), depois Call/Put Wall e zero-gamma. Convertidos para NQ/ES com o rácio ao vivo; strikes a menos de k uns dos outros juntam-se numa play.</li>
          <li>PD POC e ON POC (62% / 59% de reação no paper, placebo 45%) só sobem a nota como confluência. VAH/VAL ficam de fora.</li>
          <li>Stop e TP1 em k = 0,10 × ATR14, a barreira com que o edge dos níveis foi medido; em gamma negativo o stop passa a 2k e o tamanho cai para metade.</li>
          <li>Gamma positivo: fade do 1.º toque no strike. Gamma negativo: só quebra + reteste. Janela 9:30–11:30 ET. Risco por trade: 250 $ (1% de 25.000 $).</li>
          <li>O GEX não prevê direção (Sharpe ≈ 0): estas plays usam-no para tamanho e filtro, nunca como gatilho isolado.</li>
        </ul>
      </details>
    </div>
  )
}
