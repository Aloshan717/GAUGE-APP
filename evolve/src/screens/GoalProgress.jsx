// Goal page, top («دفتر» style): one sentence on how it's going, a chart per
// metric (what you did vs. the dotted line the plan draws from start to goal),
// then three columns: where you are, the change since your last entry, a bar from
// start to goal with today's plan as a tick, and the status.
import React, { useMemo, useState } from "react";
import { useApp } from "../ctx.js";
import { fmtDate, fmtNum, joinList } from "../lib/i18n.js";
import { arrival } from "../lib/body.js";
import { coerceNumber, scansBefore } from "../lib/core.js";

const KEYS = ["weight", "bodyFat", "muscle"];
const LABEL = { weight: "mWeight", bodyFat: "mFat", muscle: "mMuscle" };
const SHORT = { weight: "mWeight", bodyFat: "mFat", muscle: "mMuscleShort" };
const BUCKET = { "On track": "ok", "Target reached": "done", "Slightly behind": "warn", Behind: "bad", "Wrong direction": "bad", "Date passed": "bad", "Just started": "early" };
const STATUS = {
  "On track": ["gsOk", "var(--ok)"], "Target reached": ["stDone", "var(--ok)"], "Slightly behind": ["stSlight", "var(--warn)"],
  Behind: ["stBehind", "var(--bad)"], "Wrong direction": ["stWrong", "var(--bad)"], "Date passed": ["datePassed", "var(--bad)"], "Just started": ["stEarly", "var(--sub)"],
};
const DAY = 86400000;
const ms = (iso) => new Date(String(iso).slice(0, 10) + "T00:00:00").getTime();

// Change since the entry before the latest one; green when it moves toward the goal.
export function sinceLast(tr) {
  const pts = tr?.points || [];
  if (tr?.curr == null || tr?.prev == null || pts.length < 2) return null;
  const d = Math.round((tr.curr - tr.prev) * 10) / 10;
  const dir = Math.sign(tr.direction || 0);
  const color = d === 0 || !dir ? "var(--sub)" : Math.sign(d) === dir ? "var(--ok)" : "var(--bad)";
  return { d, date: pts[pts.length - 2].date, color };
}

// A few round numbers for the side of the chart.
function ticks(lo, hi) {
  const span = hi - lo || 1;
  const step = [0.2, 0.5, 1, 2, 5, 10].find((s) => span / s <= 5) || 20;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(2));
  return out;
}

function Chart({ tr, k, unit }) {
  const { t, lang } = useApp();
  const rtl = lang === "ar";
  const W = 350, H = 196, L = 30, R = 6, T = 26, B = 22;
  const field = tr.field;
  // The readings since the goal began. The one it starts from may be a few days
  // older; it is drawn on the start date, so the chart begins with the goal.
  const startT = tr.startDate ? ms(tr.startDate) : null;
  let pts = (tr.points || []).map((p) => ({ t: Math.max(ms(p.date), startT ?? 0), v: coerceNumber(p[field]), date: p.date, scan: k !== "weight" || p.source === "scan" })).filter((p) => p.v != null);
  // The last InBody scan before today's reading, for the little note on the weight chart.
  const scan = k === "weight" ? [...pts].reverse().find((q, i) => i > 0 && q.scan) : null;
  // Many readings: one dot a week (the week's last) so daily weigh-ins don't pile up; the latest always shows.
  if (pts.length > 8) {
    const first = pts[0], last = pts[pts.length - 1], wk = new Map();
    pts.forEach((p) => { const w = Math.floor((p.t - first.t) / (7 * DAY)); if (w > 0) wk.set(w, p); });
    pts = [first, ...wk.values()];
    if (pts[pts.length - 1] !== last) pts.push(last);
  }
  if (!pts.length) return <div className="small muted" style={{ padding: "20px 0", textAlign: "center" }}>{t("noTrend")}</div>;

  const hasPlan = tr.target != null && tr.targetDate && tr.start != null && startT != null;
  const endT = tr.targetDate ? ms(tr.targetDate) : pts[pts.length - 1].t;
  const t0 = Math.min(pts[0].t, startT ?? pts[0].t), t1 = Math.max(endT, pts[pts.length - 1].t, t0 + DAY);
  const vals = [...pts.map((p) => p.v), ...(tr.target != null ? [tr.target] : []), ...(tr.start != null ? [tr.start] : [])];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.08 || 1;
  lo -= pad; hi += pad;
  const x = (tt) => L + 6 + ((tt - t0) / (t1 - t0)) * (W - L - R - 12);
  const y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const last = pts[pts.length - 1];
  // Arabic labels read right to left; anchors are given as the side the text grows from.
  const anc = (side) => ((side === "left") !== rtl ? "start" : "end");
  const dir = rtl ? "rtl" : "ltr";
  const val = (v) => `${fmtNum(v, 1)}${unit === "%" ? "%" : ` ${t("kg")}`}`;
  const noteX = scan && Math.max(x(scan.t) - 16, L + 52), side = scan && noteX > x(scan.t) ? 1 : -1;
  const down = tr.target != null && tr.start != null ? tr.target < tr.start : (tr.direction || 0) < 0;

  // Month names along the bottom, never touching.
  const months = [];
  const d = new Date(t0); d.setDate(1); d.setHours(0, 0, 0, 0);
  if (d.getTime() < t0) d.setMonth(d.getMonth() + 1);
  let lastX = -99;
  for (; d.getTime() <= t1; d.setMonth(d.getMonth() + 1)) {
    const xx = x(d.getTime());
    if (xx - lastX < 46 || xx > W - 20) continue;
    months.push({ xx, label: new Intl.DateTimeFormat(rtl ? "ar" : "en-GB", { month: rtl ? "long" : "short" }).format(d) });
    lastX = xx;
  }
  const gx = x(endT), gy = tr.target != null ? y(tr.target) : null;

  return (
    <div className="gp-chart ltr">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${t(LABEL[k])}: ${pts.map((q) => `${fmtDate(q.date, lang)} ${fmtNum(q.v, 1)}`).join(", ")}`}>
        {ticks(lo, hi).map((v) => (
          <g key={v}>
            <line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="var(--line2)" strokeWidth="1" />
            <text x="0" y={y(v) + 4} className="gp-ax">{fmtNum(v, 1)}</text>
          </g>
        ))}
        {months.map((m) => <text key={m.label} x={m.xx} y={H - 3} textAnchor="middle" className="gp-mo" direction={dir}>{m.label}</text>)}
        {/* The plan: a straight dotted line from the start to the goal */}
        {hasPlan && <line x1={x(startT)} y1={y(tr.start)} x2={gx} y2={gy} stroke="var(--plan)" strokeWidth="1.6" strokeDasharray="1.5 4" strokeLinecap="round" />}
        {/* In the first week the readings stand close together, so the line between them stays light */}
        {pts.length > 1 && <polyline points={pts.map((q) => `${x(q.t).toFixed(1)},${y(q.v).toFixed(1)}`).join(" ")} fill="none" stroke="var(--text)" strokeWidth={last.t - pts[0].t < 7 * DAY ? 1 : 2} strokeOpacity={last.t - pts[0].t < 7 * DAY ? 0.5 : 1} strokeLinejoin="round" />}
        {pts.map((q, i) => (i === pts.length - 1
          ? <circle key={q.t} cx={x(q.t)} cy={y(q.v)} r="5" fill="var(--plan)" stroke="var(--bg)" strokeWidth="2" />
          : <circle key={q.t} cx={x(q.t)} cy={y(q.v)} r="3" fill="var(--bg)" stroke="var(--text)" strokeWidth="1.4" />))}
        {scan && (
          <g>
            <line x1={x(scan.t) + 2 * side} y1={y(scan.v) + (down ? 6 : -6)} x2={x(scan.t) + 14 * side} y2={y(scan.v) + (down ? 26 : -26)} stroke="var(--sub)" strokeWidth="0.8" />
            <text x={noteX} y={y(scan.v) + (down ? 38 : -30)} textAnchor="middle" className="gp-note" direction={dir}>{`InBody · ${fmtDate(scan.date, lang)}`}</text>
          </g>
        )}
        {/* The goal: a flag where the plan ends */}
        {gy != null && (
          <g>
            <line x1={gx} y1={gy} x2={gx} y2={gy - 22} stroke="var(--text)" strokeWidth="1" />
            <path d={`M${gx} ${gy - 22} l-14 4 l14 4z`} fill="var(--plan)" />
            <text x={gx + 2} y={down ? gy + 16 : gy - 28} textAnchor={anc("right")} className="gp-tag" direction={dir}>{`${val(tr.target)} · ${fmtDate(tr.targetDate, lang)}`}</text>
          </g>
        )}
      </svg>
    </div>
  );
}

// The readings this goal counts, with their dates: the first, then the latest ones.
function Readings({ tr, unit, onStart }) {
  const { t, lang, data } = useApp();
  const pts = tr.points || [], shown = pts.length > 4 ? [pts[0], null, ...pts.slice(-3)] : pts;
  const before = scansBefore(data.goal, data.inbody).slice(-2);
  if (!pts.length) return null;
  return (
    <div className="gp-reads">
      <ol aria-label={t("gcReads")}>
        {shown.map((p, i) => (p
          ? <li key={p.date}><b className="ltr">{fmtNum(p[tr.field], 1)}{unit}</b><span>{fmtDate(p.date, lang)}</span></li>
          : <li key="more" aria-hidden="true"><b>…</b></li>))}
      </ol>
      {before.length > 0 && (
        <div className="gp-before">
          <span>{t("gcBefore")}</span>
          {before.map((d) => <button key={d} type="button" className="chip sm" onClick={() => onStart(d)}>{fmtDate(d, lang)}</button>)}
        </div>
      )}
    </div>
  );
}

export default function GoalProgress({ onStart }) {
  const { t, lang, data, derived } = useApp();
  const { tracks } = derived;
  const [tab, setTab] = useState("weight");
  const goal = data.goal;
  const unitOf = (k) => (k === "bodyFat" ? "%" : t("kg"));

  const summary = useMemo(() => {
    const buckets = { ok: [], done: [], warn: [], bad: [], early: [] };
    KEYS.forEach((k) => { const p = tracks[k]?.pace; if (p) buckets[BUCKET[p.status] || "early"].push(t(LABEL[k])); });
    const head = [["done", "sumDone"], ["ok", "sumOk"], ["warn", "sumWarn"], ["bad", "sumBad"], ["early", "sumEarly"]]
      .filter(([b]) => buckets[b].length).map(([b, key]) => t(key, { list: joinList(buckets[b], t) })).join(" ");
    const arr = KEYS.filter((k) => tracks[k]?.target != null && tracks[k]?.curr != null).map((k) => arrival(tracks[k]));
    let eta = "";
    if (arr.length && arr.every((a) => a && (a.reached || a.date))) {
      const dates = arr.filter((a) => !a.reached).map((a) => a.date).sort();
      if (dates.length && goal?.target_date) {
        const lastD = dates[dates.length - 1];
        const diff = Math.round((new Date(lastD) - new Date(goal.target_date)) / DAY);
        const when = Math.abs(diff) <= 3 ? t("etaOnTime") : diff > 0 ? t("etaLate", { n: diff }) : t("etaEarly", { n: -diff });
        eta = t("etaAll", { date: fmtDate(lastD, lang), when });
      }
    }
    return [head, eta].filter(Boolean).join(" ");
  }, [tracks, goal?.target_date, lang, t]);

  if (!goal) return null;
  const tr = tracks[tab];
  return (
    <section className="gp">
      {summary && <p className="gp-sum">{summary}</p>}
      <div className="gp-tabs" role="tablist">
        {KEYS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t(SHORT[k])}</button>
        ))}
      </div>
      {tr ? <Chart tr={tr} k={tab} unit={tab === "bodyFat" ? "%" : "kg"} /> : null}
      <div className="gp-legend">
        <span><i className="l-act" />{t("gcActual")}</span>
        <span><i className="l-plan" />{t("gcPlan")}</span>
        <span><i className="l-now" />{t("gcPlanToday")}</span>
      </div>
      {tr && <Readings tr={tr} unit={tab === "bodyFat" ? "%" : ""} onStart={onStart} />}
      <div className="gp-cols">
        {KEYS.map((k) => {
          const x = tracks[k];
          const ch = sinceLast(x);
          const p = x?.pace;
          const [sKey, sBase] = p ? STATUS[p.status] || ["stEarly", "var(--sub)"] : [null, "var(--sub)"];
          // Moved away from the goal: a striped bar and by how much, even when it's early.
          const away = p?.away || 0, early = sKey === "stEarly";
          const sColor = away && early ? "var(--warn)" : sBase;
          return (
            <button key={k} type="button" className="gp-col" aria-pressed={tab === k} onClick={() => setTab(k)}>
              <span className="gp-l">{t(SHORT[k])}</span>
              <span className="gp-v"><span className="gp-n">{x?.curr != null ? fmtNum(x.curr, 1) : "—"}</span> <span className="gp-u">{unitOf(k)}</span></span>
              <span className="gp-ch" title={ch ? fmtDate(ch.date, lang) : undefined}>
                {ch ? <><b className="ltr">{ch.d > 0 ? "+" : ch.d < 0 ? "−" : ""}{fmtNum(Math.abs(ch.d), 1)}{k === "bodyFat" ? "%" : ""}</b> {t("gcSinceLast")}</> : x?.curr != null ? t("gcFirst") : t("noReading")}
              </span>
              <span className="gp-bar">
                <span className={`fill${away ? " away" : ""}`} style={{ width: `${p ? Math.min(100, Math.round(away ? p.awayPct : p.progress)) : 0}%`, "--c": sColor }} />
                {p?.elapsed != null && <span className="tick" style={{ insetInlineStart: `${Math.round(p.elapsed)}%` }} />}
              </span>
              <span className="gp-ends">
                <span>{t("gcStartLbl")} <b className="ltr">{x?.start != null ? fmtNum(x.start, 1) : "—"}</b></span>
                <span>{t("gcGoalLbl")} <b className="ltr">{x?.target != null ? fmtNum(x.target, 1) : "—"}</b></span>
              </span>
              {sKey && <span className="gp-st" style={{ color: sColor }}>{away && early ? t("gcAway", { v: `${fmtNum(away, 1)}${k === "bodyFat" ? "%" : ` ${t("kg")}`}` }) : early && x.points.length < 2 ? t("gcWait") : t(sKey)}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
