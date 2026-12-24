import { getJson } from '../api/_lib/http.js'
const H = { accept: 'application/json, text/plain, */*', origin: 'https://www.nasdaq.com', referer: 'https://www.nasdaq.com/' }
for (const q of ['realtime-trades?limit=20&fromTime=09:30', 'realtime-trades?limit=100000&fromTime=10:00', 'realtime-trades?limit=5', 'info?assetclass=etf']) {
  try {
    const j = await getJson(`https://api.nasdaq.com/api/quote/QQQ/${q}`, { headers: H })
    console.log('==', q, 'linhas', j.data?.rows?.length, JSON.stringify(j).slice(0, 900))
  } catch (e) { console.log('==', q, e.message) }
}
