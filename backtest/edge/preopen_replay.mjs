// Números pré-abertura (até às 9:15 ET, horário de inverno) para o replay: node preopen_replay.mjs 2026-12-04 neg
import {fetchChart} from '../../terminal/api/_lib/yahoo.js'
import * as P from '../../terminal/api/_lib/plays.js'
const day=process.argv[2],neg=process.argv[3]==='neg'
const now=Date.parse(day+'T14:15:00Z')
const [Q,N,D,V,S,E]=await Promise.all([fetchChart('QQQ','60d','5m'),fetchChart('NQ=F','60d','5m'),fetchChart('NQ=F','2y','1d'),fetchChart('^VIX','2y','1d'),fetchChart('SPY','60d','5m'),fetchChart('^VIX','60d','5m')])
const cut=c=>c.candles.filter(b=>b.time*1000<now)
const q=cut(Q),n=cut(N),s=cut(S),v5=cut(E)
const sq=P.splitSessions(q,now),sn=P.splitSessions(n,now),r=n.at(-1).close/q.at(-1).close
const f=v=>+v.toFixed(2),hl=x=>[Math.min(...x.map(b=>b.low)),Math.max(...x.map(b=>b.high))],vp=x=>P.volumeProfile(x)?.poc
console.log('QQQ PD',hl(sq.pd).map(f),'close',f(sq.pd.at(-1).close),'POC',f(vp(sq.pd)),'| ON',hl(sn.on).map(v=>f(v/r)),'POC',f(vp(sn.on)/r),'| last',f(q.at(-1).close),new Date(q.at(-1).time*1000).toISOString(),'NQ',n.at(-1).close,'ratio',r.toFixed(3),'SPY',f(s.at(-1).close))
const h=b=>new Date(b.time*1000).getUTCHours()
const on=sn.on;const asia=on.filter(b=>h(b)>=23||h(b)<8),lon=on.filter(b=>h(b)>=8&&h(b)<13),l830=on.filter(b=>b.time*1000>=Date.parse(day+'T13:20:00Z'))
for(const [k,x] of [['asia',asia],['londres',lon]]) console.log(k,hl(x).map(v=>f(v/r)))
console.log('desde 8:20',l830.map(b=>new Date(b.time*1000).toISOString().slice(11,16)+' '+f(b.low/r)+'-'+f(b.high/r)+' c'+f(b.close/r)).join(' | '))
const d=P.dailyBars(D.candles).filter(x=>x.date<day),v=P.dailyBars(V.candles).filter(x=>x.date<day)
console.log('k',(P.atr(d,14)/10/r).toFixed(2),'NQ dias',d.slice(-4).map(x=>x.date+' '+x.low+'-'+x.high+' '+x.close).join(' | '))
console.log('VIX',v.slice(-6).map(x=>x.date.slice(5)+' '+f(x.close)).join(' | '),'ma20',f(v.slice(-20).reduce((a,x)=>a+x.close,0)/20),'agora',f(v5.at(-1).close),new Date(v5.at(-1).time*1000).toISOString())
const e=P.expectedRange(d,v,{neg,weekday:new Date(day+'T12:00Z').getUTCDay()})
const p=P.bigMoveProb({neg,vix:e.vix,absRetLag:Math.abs(100*Math.log(d.at(-1).close/d.at(-2).close))})
console.log('bias',e.pct.toFixed(2),'med',e.median20.toFixed(2),'P',(p*100).toFixed(0)+'%')
