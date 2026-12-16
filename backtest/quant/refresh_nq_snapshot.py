"""Refresca terminal/public/data/snap/nq.json (o fallback estatico que o
terminal mostra quando /api/nq falha) usando a mesma cadeia QQQ que o resto
da pipeline Python ja busca com sucesso (openbb_data.fetch_qqq_chain_df,
Cboe com fallback automatico para yfinance).

Porque este script existe: desde ~19-20/11 a Cboe bloqueia com 403 tambem o
IP dos runners do GitHub Actions (nao so o desta sessao) -- confirmado nos
logs do workflow "Refresh terminal data" (cdn-api.cboe.com respondeu 403 em
todas as corridas desde entao). O endpoint JS /api/nq (Vercel) e o
scripts/snapshot.mjs (que corre no mesmo workflow) chamam a Cboe direto, sem
fallback -- por isso nq.json ficou congelado em 2026-11-19T18:38:54Z mesmo
com o resto do site (BTC, velas, macro) a continuar a atualizar-se. O
useLive() do frontend so usa este snapshot quando /api/nq falha, por isso
mante-lo fresco por este caminho (que ja sabemos funcionar) e o fallback
mais fiavel enquanto o caminho JS nao tiver o mesmo fallback.

Replica a matematica de terminal/api/_lib/exposure.js e nq-analytics.js (a
mesma formula BS que gex_common.py, ver o docstring desse ficheiro) para
produzir um JSON no mesmo formato que buildCore()/a resposta de /api/nq.
Alguns campos secundarios (expected_moves, max_pain, pcr, premium_traded,
volume_strikes) sao um best-effort simplificado -- aceitavel porque isto e
um FALLBACK, nunca o caminho principal quando a API ao vivo responde.

Uso: python3 backtest/quant/refresh_nq_snapshot.py
"""
import datetime
import json
import math
import sys

from gex_common import (bs_charm, bs_vanna, call_put_walls, expiry_close_utc, find_zero_gamma,
                         strikes_by_abs_gex, total_dex_at_spot, total_gex_at_spot, dex_by_strike)
from nq_gex import fetch_nq_price
from openbb_data import fetch_qqq_chain_df
from vix import fetch_vix

MULT = 100.0
EXPOSURE_MAX_DTE = 21
OUT_PATH = "../../terminal/public/data/snap/nq.json"


def regime_label(gex_b):
    return "Negativo (maior volatilidade)" if gex_b < 0 else "Positivo (regime de pin/baixa volatilidade, extremo)" if gex_b > 1.5 else "Positivo (regime de pin/baixa volatilidade)"


def vix_reading_label(v):
    if v is None:
        return None
    if v < 15:
        return "Baixo/Complacente"
    if v < 20:
        return "Normal"
    if v < 30:
        return "Elevado/Cauteloso"
    return "Stress/Pânico"


def rnd(v, dp=2):
    if v is None or (isinstance(v, float) and (math.isnan(v) or math.isinf(v))):
        return None
    return round(v, dp)


def build_contracts(df, now):
    today = now.date()
    contracts = []
    for r in df.itertuples():
        expiration = r.expiration
        dte = (expiration - today).days
        T = (expiry_close_utc(expiration) - now).total_seconds() / (365.25 * 24 * 3600)
        if T <= 0:
            continue
        bid, ask = (r.bid or 0), (r.ask or 0)
        mid = (bid + ask) / 2 if bid > 0 and ask > 0 else (r.last_trade_price or 0)
        contracts.append({
            "strike": float(r.strike), "T": T, "iv": float(r.implied_volatility or 0),
            "oi": float(r.open_interest or 0), "cp": "C" if r.option_type == "call" else "P",
            "expiry": str(expiration), "dte": dte, "volume": float(r.volume or 0), "mid": mid,
        })
    return contracts


def vanna_by_strike(rows, spot, mult=1.0):
    agg = {}
    for r in rows:
        sign = 1.0 if r["cp"] == "C" else -1.0
        val = sign * bs_vanna(spot, r["strike"], r["T"], r["iv"]) * r["oi"] * 0.01 * spot * mult
        agg[r["strike"]] = agg.get(r["strike"], 0.0) + val
    return agg


def charm_by_strike(rows, spot, mult=1.0):
    agg = {}
    for r in rows:
        sign = 1.0 if r["cp"] == "C" else -1.0
        val = sign * bs_charm(spot, r["strike"], r["T"], r["iv"]) * r["oi"] * (-1 / 365) * spot * mult
        agg[r["strike"]] = agg.get(r["strike"], 0.0) + val
    return agg


def ladder_from_agg(agg, n):
    top = sorted(agg.items(), key=lambda kv: -abs(kv[1]))[:n]
    top.sort(key=lambda kv: kv[0])
    return [{"strike": k, "gex": round(v)} for k, v in top]


def max_pain(rows):
    strikes = sorted({r["strike"] for r in rows})
    best = None
    for k in strikes:
        payout = sum(r["oi"] * max(0, k - r["strike"] if r["cp"] == "C" else r["strike"] - k) for r in rows)
        if best is None or payout < best[1]:
            best = (k, payout)
    return best[0] if best else None


def put_call_ratio(rows, field):
    calls = sum(r.get(field, 0) for r in rows if r["cp"] == "C")
    puts = sum(r.get(field, 0) for r in rows if r["cp"] == "P")
    return calls, puts, (puts / calls if calls > 0 else None)


def atm_iv_straddle(rows, spot):
    if not rows:
        return None, None
    strike = min({r["strike"] for r in rows}, key=lambda s: abs(s - spot))
    at = [r for r in rows if r["strike"] == strike]
    ivs = [r["iv"] for r in at if r["iv"] > 0]
    call = next((r for r in at if r["cp"] == "C"), None)
    put = next((r for r in at if r["cp"] == "P"), None)
    iv = sum(ivs) / len(ivs) if ivs else None
    straddle = call["mid"] + put["mid"] if call and call["mid"] > 0 and put and put["mid"] > 0 else None
    return iv, straddle


def main():
    now = datetime.datetime.utcnow()
    now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")

    # o snapshot.mjs (caminho JS, com fallback Cboe -> Nasdaq desde 16/12) ja
    # escreveu um nq.json mais completo nesta mesma corrida: nao o substituir
    try:
        with open(OUT_PATH) as f:
            prev = json.load(f)
        age = (now - datetime.datetime.strptime(prev["level"]["as_of_utc"], "%Y-%m-%dT%H:%M:%SZ")).total_seconds()
        if age < 15 * 60:
            print(f"nq.json ja e fresco (ha {age / 60:.0f} min, escrito pela API) -- nada a fazer.")
            return
    except (OSError, KeyError, ValueError):
        pass

    print("A buscar cadeia QQQ...", file=sys.stderr)
    df, qqq_spot = fetch_qqq_chain_df()
    all_contracts = build_contracts(df, now)
    rows_iv = [r for r in all_contracts if r["iv"] > 0]
    exposure_rows = [r for r in rows_iv if r["iv"] > 0.01 and r["oi"] > 0 and 0 <= r["dte"] <= EXPOSURE_MAX_DTE]
    if len(exposure_rows) < 200:
        print(f"AVISO: so {len(exposure_rows)} contratos validos (<200), a abortar sem escrever.", file=sys.stderr)
        sys.exit(1)
    zero_dte_rows = [r for r in exposure_rows if r["dte"] == 0]
    flow_rows = [r for r in exposure_rows if r["T"] > 1 / 365.25]

    nq_price = fetch_nq_price()
    ratio = (nq_price / qqq_spot) if nq_price else None
    to_nq = lambda q: round(q * ratio) if (ratio and q is not None) else None
    ref = lambda q: (f"{q:.1f} QQQ" + (f" (~{round(q*ratio):,} NQ)" if ratio else "")) if q is not None else None

    try:
        vix_closes = fetch_vix()
        vix_val = rnd(vix_closes[-1], 2) if vix_closes else None
        vix_prev = vix_closes[-2] if vix_closes and len(vix_closes) >= 2 else None
        vix_chg_pct = rnd((vix_val - vix_prev) / vix_prev * 100, 1) if vix_val is not None and vix_prev else None
    except Exception:
        vix_val, vix_chg_pct = None, None

    gex_total = total_gex_at_spot(exposure_rows, qqq_spot, MULT)
    gex_total_b = rnd(gex_total / 1e9, 3)
    dex_total_b = rnd(total_dex_at_spot(exposure_rows, qqq_spot, MULT) / 1e9, 2)
    call_wall, put_wall = call_put_walls(exposure_rows, qqq_spot, MULT)
    flips = find_zero_gamma(exposure_rows, qqq_spot, MULT)
    zero_gamma_qqq = min(flips, key=lambda f: abs(f - qqq_spot)) if flips else None

    dte0_dominant, dte0_dominant_ref = None, "Sem expiração nas próximas 24h"
    zero_dte = None
    if zero_dte_rows:
        zd_expiry = zero_dte_rows[0]["expiry"]
        zd_gex_b = rnd(total_gex_at_spot(zero_dte_rows, qqq_spot, MULT) / 1e9, 3)
        wall = strikes_by_abs_gex(zero_dte_rows, qqq_spot, MULT, top_n=1)
        cw0, pw0 = call_put_walls(zero_dte_rows, qqq_spot, MULT)
        all_zd = [r for r in all_contracts if r["expiry"] == zd_expiry]
        vol_c, vol_p, _ = put_call_ratio(all_zd, "volume")
        if wall:
            dte0_dominant, dte0_dominant_ref = to_nq(wall[0][0]), ref(wall[0][0])
        zero_dte = {
            "expiry": zd_expiry, "gex_total_b": zd_gex_b,
            "gamma_wall_qqq": wall[0][0] if wall else None, "gamma_wall": dte0_dominant,
            "gamma_wall_gex": round(wall[0][1]) if wall else None,
            "call_resistance_qqq": cw0[0] if cw0 and cw0[1] > 0 else None,
            "put_support_qqq": pw0[0] if pw0 and pw0[1] < 0 else None,
            "volume_calls": int(vol_c), "volume_puts": int(vol_p),
            "strikes": ladder_from_agg({s: v for s, v in strikes_by_abs_gex(zero_dte_rows, qqq_spot, MULT, top_n=10)}, 10),
        }

    level = {
        "asset": "NQ", "as_of_utc": now_iso,
        "price": rnd(nq_price, 2) if nq_price is not None else to_nq(qqq_spot),
        "price_ref": f"QQQ {qqq_spot:.2f}", "price_qqq": rnd(qqq_spot, 2),
        "gex_total_b": gex_total_b, "gex_regime": regime_label(gex_total_b),
        "dex_total_b": dex_total_b,
        "call_wall": to_nq(call_wall[0]) if call_wall else None, "call_wall_ref": ref(call_wall[0]) if call_wall else None,
        "call_wall_qqq": call_wall[0] if call_wall else None,
        "put_wall": to_nq(put_wall[0]) if put_wall else None, "put_wall_ref": ref(put_wall[0]) if put_wall else None,
        "put_wall_qqq": put_wall[0] if put_wall else None,
        "zero_gamma": to_nq(zero_gamma_qqq) if zero_gamma_qqq else None, "zero_gamma_ref": ref(zero_gamma_qqq) if zero_gamma_qqq else None,
        "zero_gamma_qqq": rnd(zero_gamma_qqq, 1) if zero_gamma_qqq else None,
        "dte0_dominant": dte0_dominant, "dte0_dominant_ref": dte0_dominant_ref,
        "vix": vix_val, "vix_change_pct": vix_chg_pct, "vix_reading": vix_reading_label(vix_val),
    }

    gex_agg = {s: v for s, v in strikes_by_abs_gex(exposure_rows, qqq_spot, MULT, top_n=14)}
    dex_agg = {s: v for s, v in dex_by_strike(exposure_rows, qqq_spot, MULT, top_n=14)}
    vanna_agg = vanna_by_strike(flow_rows, qqq_spot, MULT)
    charm_agg = charm_by_strike(flow_rows, qqq_spot, MULT)

    lo, hi, steps = qqq_spot * 0.92, qqq_spot * 1.08, 80
    profile = []
    for i in range(steps + 1):
        s = lo + (hi - lo) * i / steps
        profile.append([rnd(s, 2), rnd(total_gex_at_spot(exposure_rows, s, MULT) / 1e9, 4)])

    by_expiry = {}
    for r in rows_iv:
        by_expiry.setdefault(r["expiry"], []).append(r)
    expiries_sorted = sorted(by_expiry.items())
    expected_moves = []
    picks = []
    if expiries_sorted:
        picks.append(expiries_sorted[0])
    weekly = next((e for e in expiries_sorted if datetime.date.fromisoformat(e[0]).weekday() == 4 and e[1][0]["dte"] >= 1), None)
    if weekly and weekly not in picks:
        picks.append(weekly)
    monthly = next((e for e in expiries_sorted if e[1][0]["dte"] >= 25), None)
    if monthly and monthly not in picks:
        picks.append(monthly)
    for expiry, grp in picks:
        iv, straddle = atm_iv_straddle(grp, qqq_spot)
        if not iv:
            continue
        T = grp[0]["T"]
        sigma_move = qqq_spot * iv * math.sqrt(T)
        expected_moves.append({
            "expiry": expiry, "dte": grp[0]["dte"], "atm_iv": rnd(iv * 100, 2), "straddle": rnd(straddle, 2),
            "sigma_move": rnd(sigma_move, 2), "upper": rnd(qqq_spot + sigma_move, 2), "lower": rnd(qqq_spot - sigma_move, 2),
        })

    nearest_expiry_rows = [r for r in (expiries_sorted[0][1] if expiries_sorted else []) if r["oi"] > 0]
    max_pain_qqq = max_pain(nearest_expiry_rows) if nearest_expiry_rows else None
    _, _, pcr_oi = put_call_ratio(nearest_expiry_rows, "oi")
    vol_c_all, vol_p_all, pcr_volume = put_call_ratio(all_contracts, "volume")
    premium_calls = sum((r["volume"] or 0) * (r["mid"] or 0) * MULT for r in all_contracts if r["cp"] == "C")
    premium_puts = sum((r["volume"] or 0) * (r["mid"] or 0) * MULT for r in all_contracts if r["cp"] == "P")

    band_lo, band_hi = qqq_spot * 0.92, qqq_spot * 1.08
    vol_strike_agg = {}
    for r in all_contracts:
        if not r["volume"] or r["strike"] < band_lo or r["strike"] > band_hi:
            continue
        a = vol_strike_agg.setdefault(r["strike"], {"calls": 0, "puts": 0})
        a["calls" if r["cp"] == "C" else "puts"] += r["volume"]
    top_vol = sorted(vol_strike_agg.items(), key=lambda kv: -(kv[1]["calls"] + kv[1]["puts"]))[:12]
    top_vol.sort(key=lambda kv: kv[0])
    volume_strikes = [{"strike": k, "calls": int(v["calls"]), "puts": int(v["puts"])} for k, v in top_vol]

    out = {
        "level": level,
        "meta": {
            "ratio": rnd(ratio, 4), "spot_qqq_delayed": rnd(qqq_spot, 2),
            "spot_basis": "futuros" if nq_price else "chain_python",
            "quote_time_utc": now.isoformat() + "Z", "contracts": len(exposure_rows),
            "prev_close_qqq": rnd(float(df["prev_close"].dropna().iloc[0]), 2) if "prev_close" in df.columns and not df["prev_close"].dropna().empty else None,
            "iv30": None, "iv30_change": None,
        },
        "gex_strikes": ladder_from_agg(gex_agg, 14),
        "dex_strikes": ladder_from_agg(dex_agg, 14),
        "vanna_strikes": ladder_from_agg(vanna_agg, 14),
        "charm_strikes": ladder_from_agg(charm_agg, 14),
        "flows": {
            "vanna_per_volpt_b": rnd(sum(vanna_by_strike(flow_rows, qqq_spot, MULT).values()) / 1e9, 3),
            "charm_per_day_b": rnd(sum(charm_by_strike(flow_rows, qqq_spot, MULT).values()) / 1e9, 3),
        },
        "profile": profile,
        "zero_gammas_qqq": [rnd(f, 1) for f in flips],
        "zero_dte": zero_dte,
        "expected_moves": expected_moves,
        "max_pain_qqq": max_pain_qqq,
        "max_pain_expiry": expiries_sorted[0][0] if expiries_sorted else None,
        "pcr_oi": rnd(pcr_oi, 2),
        "pcr_volume": rnd(pcr_volume, 2),
        "volume_total": {"calls": int(vol_c_all), "puts": int(vol_p_all)},
        "premium_traded": {"calls": round(premium_calls), "puts": round(premium_puts)},
        "volume_strikes": volume_strikes,
    }

    with open(OUT_PATH, "w") as f:
        json.dump(out, f, separators=(",", ":"), ensure_ascii=False)
    print(f"OK: nq.json escrito. as_of_utc={now_iso}, gex_total_b={gex_total_b}, price={level['price']}, contratos={len(exposure_rows)}")


if __name__ == "__main__":
    main()
