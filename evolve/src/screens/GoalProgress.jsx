// Goal page, top: one sentence on how it's going, a chart per metric (what you
// did vs. the straight line the plan draws from start to goal), and three tiles
// with where you are, the change since your last entry, the start and the goal.
import React, { useMemo, useState } from "react";
import { useApp } from "../ctx.js";
import { fmtDate, fmtNum, joinList } from "../lib/i18n.js";
import { arrival } from "../lib/body.js";
import { coerceNumber } from "../lib/core.js";

const KEYS = ["weight", "bodyFat", "muscle"];
const LABEL = { weight: "mWeight", bodyFat: "mFat", muscle: "mMuscle" };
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
  const step = [0.2, 0.5, 1, 2, 2.5, 5, 10].find((s) => span / s <= 4.5) || 20;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(2));
  return out;
}

function Chart({ tr, k, unit }) {
  const { t, lang } = useApp();
  const rtl = lang === "ar";
  const W = 340, H = 232, L = 30, R = 16, T = 30, B = 30;
  const field = tr.field;
  const now = Date.now();
  // The readings since the goal began (the starting reading may sit a few days before it).
  const startT = tr.startDate ? ms(tr.startDate) : null;
  const all = (tr.points || []).map((p) => ({ t: ms(p.date), v: coerceNumber(p[field]), date: p.date, scan: k !== "weight" || p.source === "scan" })).filter((p) => p.v != null);
  let pts = startT != null ? all.filter((p) => p.t >= startT - 14 * DAY) : all;
  if (startT != null && pts.length) {
    const firstIn = pts.findIndex((p) => p.t >= startT);
    const lead = firstIn > 0 ? firstIn - 1 : 0;   // keep only the one reading right before the start
    pts = pts.slice(firstIn === -1 ? Math.max(0, pts.length - 1) : lead);
  }
  if (!pts.length) return <div className="small muted" style={{ padding: "20px 0", textAlign: "center" }}>{t("noTrend")}</div>;

  const hasPlan = tr.target != null && tr.targetDate && tr.start != null && startT != null;
  const endT = tr.targetDate ? ms(tr.targetDate) : pts[pts.length - 1].t;
  const t0 = Math.min(pts[0].t, startT ?? pts[0].t), t1 = Math.max(endT, pts[pts.length - 1].t, t0 + DAY);
  const vals = [...pts.map((p) => p.v), ...(tr.target != null ? [tr.target] : []), ...(tr.start != null ? [tr.start] : [])];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.12 || 1;
  lo -= pad; hi += pad;
  const x = (tt) => L + ((tt - t0) / (t1 - t0)) * (W - L - R);
  const y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const last = pts[pts.length - 1];
  const p = tr.pace;
  const tone = p ? (STATUS[p.status] || [, "var(--sub)"])[1] : "var(--text)";
  // Text anchors read the same in both languages (Arabic text runs right to left).
  const anc = (side) => (side === "middle" ? "middle" : (side === "left") !== rtl ? "start" : "end");
  const dir = rtl ? "rtl" : "ltr";
  const unitTxt = unit === "%" ? "%" : ` ${t("kg")}`;
  const val = (v) => `${fmtNum(v, 1)}${unitTxt}`;

  // Month names along the bottom, never touching.
  const months = [];
  const d = new Date(t0); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setHours(0, 0, 0, 0);
  let lastX = -99;
  for (; d.getTime() <= t1; d.setMonth(d.getMonth() + 1)) {
    const xx = x(d.getTime());
    if (xx - lastX < 44 || xx > W - R - 12) continue;
    months.push({ xx, label: new Intl.DateTimeFormat(rtl ? "ar" : "en-GB", { month: rtl ? "long" : "short" }).format(d) });
    lastX = xx;
  }
  const planNow = hasPlan && now > startT && now < endT ? tr.start + ((now - startT) / (endT - startT)) * (tr.target - tr.start) : null;
  const latestScan = k === "weight" ? [...pts].reverse().find((q) => q.scan) : null;
  const sx = x(pts[0].t), sy = y(tr.start ?? pts[0].v);
  const gx = x(endT), gy = tr.target != null ? y(tr.target) : null;
  const above = (yy) => (yy - T > 16 ? yy - 9 : yy + 17);
  // Labels sit on the side away from the line: on a way down, the start above and the goal
  // below; on a way up, the reverse.
  const down = tr.target != null && tr.start != null ? tr.target < tr.start : (tr.direction || 0) < 0;

  return (
    <div className="gchart ltr">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${t(LABEL[k])}: ${pts.map((q) => `${fmtDate(q.date, lang)} ${fmtNum(q.v, 1)}`).join(", ")}`}>
        {ticks(lo, hi).map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="1" />
            <text x={L - 6} y={y(v) + 3.5} textAnchor="end" className="gc-ax">{fmtNum(v, 1)}</text>
          </g>
        ))}
        {months.map((m) => <text key={m.label} x={m.xx} y={H - 6} textAnchor="middle" className="gc-ax" direction={dir}>{m.label}</text>)}
        {hasPlan && <line x1={x(startT)} y1={y(tr.start)} x2={gx} y2={gy} stroke="var(--muted)" strokeWidth="1.4" strokeDasharray="4 4" />}
        {tr.target != null && <line x1={x(last.t)} y1={y(last.v)} x2={gx} y2={gy} stroke={tone} strokeWidth="1.6" strokeDasharray="1.5 4" strokeLinecap="round" />}
        {pts.length > 1 && <polyline points={pts.map((q) => `${x(q.t).toFixed(1)},${y(q.v).toFixed(1)}`).join(" ")} fill="none" stroke="var(--text)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
        {pts.slice(0, -1).map((q) => (q.scan && k === "weight"
          ? <rect key={q.t} x={x(q.t) - 3.4} y={y(q.v) - 3.4} width="6.8" height="6.8" rx="1.2" transform={`rotate(45 ${x(q.t)} ${y(q.v)})`} fill="var(--accent)" stroke="var(--surface)" strokeWidth="1.2" />
          : <circle key={q.t} cx={x(q.t)} cy={y(q.v)} r="2.6" fill="var(--text)" />))}
        {latestScan && latestScan !== last && (
          <text x={x(latestScan.t)} y={above(y(latestScan.v))} textAnchor="middle" className="gc-note" direction={dir}>{`InBody · ${fmtDate(latestScan.date, lang)}`}</text>
        )}
        {planNow != null && <circle cx={x(now)} cy={y(planNow)} r="4.2" fill="var(--surface)" stroke="var(--text)" strokeWidth="1.6" />}
        {/* Start */}
        {tr.start != null && (
          <g>
            <circle cx={sx} cy={sy} r="3.6" fill="var(--surface)" stroke="var(--muted)" strokeWidth="1.6" />
            <text x={sx - 2} y={down ? sy - 11 : sy + 19} textAnchor={anc("left")} className="gc-lbl" direction={dir}>{t("gcStart", { v: val(tr.start) })}</text>
          </g>
        )}
        {/* Goal: a flag at the target on the target date */}
        {gy != null && (
          <g>
            <path d={`M${gx} ${gy} v-17`} stroke="var(--text)" strokeWidth="1.6" />
            <path d={`M${gx} ${gy - 17} l-11 3.5 l11 3.5 z`} fill={tone} />
            <circle cx={gx} cy={gy} r="3" fill="var(--surface)" stroke="var(--text)" strokeWidth="1.6" />
            <text x={gx + 2} y={down ? gy + 19 : gy - 12} textAnchor={anc("right")} className="gc-lbl" direction={dir}>{`${t("gcGoalLbl")} ${val(tr.target)} · ${fmtDate(tr.targetDate, lang)}`}</text>
          </g>
        )}
        {/* Now */}
        <circle cx={x(last.t)} cy={y(last.v)} r="7" fill={tone} opacity="0.22" />
        <circle cx={x(last.t)} cy={y(last.v)} r="4.4" fill={tone} stroke="var(--surface)" strokeWidth="1.5" />
      </svg>
      <div className="gc-legend" dir={dir}>
        <span><i className="l-act" />{t("gcActual")}</span>
        {hasPlan && <span><i className="l-plan" />{t("gcPlan")}</span>}
        {planNow != null && <span><i className="l-now" />{t("gcPlanToday")}</span>}
      </div>
    </div>
  );
}

export default function GoalProgress() {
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
    return { head, eta };
  }, [tracks, goal?.target_date, lang, t]);

  if (!goal) return null;
  const tr = tracks[tab];
  return (
    <div className="card gprog">
      {summary.head && <div className="gp-head">{summary.head}</div>}
      {summary.eta && <div className="small sub">{summary.eta}</div>}
      <div className="gp-tabs" role="tablist">
        {KEYS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t(LABEL[k])}</button>
        ))}
      </div>
      {tr ? <Chart tr={tr} k={tab} unit={tab === "bodyFat" ? "%" : "kg"} /> : null}
      <div className="gp-tiles">
        {KEYS.map((k) => {
          const x = tracks[k];
          const ch = sinceLast(x);
          const p = x?.pace;
          const [sKey, sColor] = p ? STATUS[p.status] || ["stEarly", "var(--sub)"] : [null, null];
          return (
            <button key={k} type="button" className="gp-tile" aria-pressed={tab === k} onClick={() => setTab(k)}>
              <span className="gp-top">
                <span className="gp-l">{t(LABEL[k])}</span>
                {p && <b className="gp-pct ltr" style={{ color: sColor }}>{Math.round(p.progress)}%</b>}
              </span>
              <span className="gp-v"><span className="num">{x?.curr != null ? fmtNum(x.curr, 1) : "—"}</span> <span className="gp-u">{unitOf(k)}</span></span>
              {ch ? (
                <span className="gp-ch" title={fmtDate(ch.date, lang)}>
                  <b style={{ color: ch.color }}>{ch.d === 0 ? "=" : ch.d < 0 ? "▼" : "▲"} {fmtNum(Math.abs(ch.d), 1)}{k === "bodyFat" ? "%" : ` ${t("kg")}`}</b>
                  <span>{t("gcSinceLast")}</span>
                </span>
              ) : <span className="gp-ch muted">{x?.curr != null ? "—" : t("noReading")}</span>}
              {sKey && <span className="gp-st" style={{ color: sColor }}><i style={{ background: sColor }} />{t(sKey)}</span>}
              <span className="gp-se">
                <span>{t("gcStartLbl")} <b className="ltr">{x?.start != null ? fmtNum(x.start, 1) : "—"}</b></span>
                <span>{t("gcGoalLbl")} <b className="ltr">{x?.target != null ? fmtNum(x.target, 1) : "—"}</b></span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
