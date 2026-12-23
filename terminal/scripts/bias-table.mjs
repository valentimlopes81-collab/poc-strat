// Turns the day-by-day bias log (backtest/backtest_bias_diaria.md) into
// public/data/bias_diaria.json for the site. Run by snapshot.mjs, so the
// table follows the log without anyone editing two files.
//
// Usage: node scripts/bias-table.mjs   (from terminal/)

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const num = (s) => Number(s.replace(',', '.'))

/** `year`: year of the newest row; dates in the log are dd/mm and go forward in time. */
export function parseBiasLog(md, year) {
  const days = []
  let live = false
  for (const line of md.split('\n')) {
    if (/^## Ao vivo/.test(line)) live = true
    const cells = line.split('|').map((c) => c.trim())
    const date = /^(\d{2})\/(\d{2})\b/.exec(cells[1] ?? '')
    const bias = /([\d,]+)\/([\d,]+)\s+(ABAIXO|ACIMA)\s*→\s*(?:([\d,]+)\s*(✅|❌)?)?/.exec(cells[4] ?? '')
    if (!date || !bias) continue
    const [, expected, median, call, real, mark] = bias
    days.push({
      mmdd: `${date[2]}-${date[1]}`,
      live,
      call,
      expected_pct: num(expected),
      median_pct: num(median),
      real_pct: real ? num(real) : null,
      hit: mark ? mark === '✅' : null,
    })
  }
  // walk back from the newest row: a later month than the row after it means the previous year
  let y = year
  for (let i = days.length - 1; i >= 0; i--) {
    if (i < days.length - 1 && days[i].mmdd > days[i + 1].mmdd && days[i].live === days[i + 1].live) y--
    days[i].date = `${y}-${days[i].mmdd}`
  }
  return days.map(({ mmdd, date, ...d }) => ({ date, ...d }))
}

export function writeBiasTable(root, now = Date.now()) {
  const md = fs.readFileSync(path.join(root, '../backtest/backtest_bias_diaria.md'), 'utf8')
  const days = parseBiasLog(md, new Date(now).getUTCFullYear())
  if (!days.length) throw new Error('nenhuma linha reconhecida em backtest_bias_diaria.md')
  fs.writeFileSync(path.join(root, 'public/data/bias_diaria.json'), JSON.stringify(days, null, 1) + '\n')
  return days.length
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  console.log(`bias_diaria.json: ${writeBiasTable(path.resolve(import.meta.dirname, '..'))} dias`)
}
