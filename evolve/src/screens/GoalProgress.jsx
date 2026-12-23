// Goal page, top («دفتر» style): one sentence on how it's going, a chart per metric (what
// you did vs. the dotted line the plan draws from start to goal), three columns (where you
// are, the change since your last entry, a bar from start to goal, what's left), and the
// readings behind it all: tap one to correct it, delete it or start from it.
import React, { useMemo, useState } from "react";
import { useApp } from "../ctx.js";
import { Icon } from "../ui.jsx";
import { fmtDate, fmtNum } from "../lib/i18n.js";
import { coerceNumber, dayReadings, movedFrom } from "../lib/core.js";
import { KEYS, LABEL, sinceLast, judged, goalSummary, daysLeft, goalReadings } from "../lib/goalview.js";

const SHORT = { weight: "mWeight", bodyFat: "mFat", muscle: "mMuscleShort" };
const STATUS = {
  "On track": ["gsOk", "var(--ok)"], "Target reached": ["stDone", "var(--ok)"], "Slightly behind": ["stSlight", "var(--warn)"],
  Behind: ["stBehind", "var(--bad)"], "Wrong direction": ["stWrong", "var(--bad)"], "Date passed": ["datePassed", "var(--bad)"],
};
const DAY = 86400000;
const ms = (iso) => new Date(String(iso).slice(0, 10) + "T00:00:00").getTime();

// A few round numbers for the side of the chart.
function ticks(lo, hi) {
  const span = hi - lo || 1;
  const step = [0.2, 0.5, 1, 2, 5, 10].find((s) => span / s <= 5) || 20;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(2));
  return out;
}

const SO_FAR = 0.42;   // the part of the chart the readings get in the first weeks

function Chart({ tr, k, unit }) {
  const { t, lang } = useApp();
  const rtl = lang === "ar";
  const W = 350, H = 206, L = 30, R = 6, T = 28, B = 30;
  const field = tr.field;
  // The readings since the goal began. The one it starts from may be a few days
  // older; it is drawn on the start date, so the chart begins with the goal.
  const startT = tr.startDate ? ms(tr.startDate) : null;
  let pts = (tr.points || []).map((p) => ({ t: Math.max(ms(p.date), startT ?? 0), v: coerceNumber(p[field]), date: p.date, scan: k !== "weight" || p.source === "scan" })).filter((p) => p.v != null);
  // Many readings: one dot a week (the week's last) so daily weigh-ins don't pile up; the latest always shows.
  if (pts.length > 14) {
    const first = pts[0], last = pts[pts.length - 1], wk = new Map();
    pts.forEach((p) => { const w = Math.floor((p.t - first.t) / (7 * DAY)); if (w > 0) wk.set(w, p); });
    pts = [first, ...wk.values()];
    if (pts[pts.length - 1] !== last) pts.push(last);
  }
  if (!pts.length) return <div className="small muted" style={{ padding: "20px 0", textAlign: "center" }}>{t("noTrend")}</div>;

  const first = pts[0], last = pts[pts.length - 1];
  const hasPlan = tr.target != null && tr.targetDate && tr.start != null && startT != null;
  const endT = tr.target != null && tr.targetDate ? ms(tr.targetDate) : last.t;
  const t0 = Math.min(first.t, startT ?? first.t), t1 = Math.max(endT, last.t, t0 + DAY);
  const vals = [...pts.map((p) => p.v), ...(tr.target != null ? [tr.target] : []), ...(tr.start != null ? [tr.start] : [])];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.08 || 1;
  lo -= pad; hi += pad;
  // A goal lasts months: its first weeks would be a sliver at the edge, and a one-kilo change a
  // vertical line. So the readings get two fifths of the chart until they fill that much by
  // themselves, and the dotted line shows the way from the latest one to the goal; the dates
  // underneath say which part is which. After that the dotted line is the plan from the start.
  const early = last.t > t0 && (last.t - t0) / (t1 - t0) < SO_FAR, ahead = early || last === first;
  const at = (tt) => (!early ? (tt - t0) / (t1 - t0) : tt <= last.t ? (SO_FAR * (tt - t0)) / (last.t - t0) : SO_FAR + ((1 - SO_FAR) * (tt - last.t)) / (t1 - last.t));
  const x = (tt) => L + 6 + at(tt) * (W - L - R - 12);
  const y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  // Arabic labels read right to left; anchors are given as the side the text grows from.
  const anc = (side) => ((side === "left") !== rtl ? "start" : "end");
  const dir = rtl ? "rtl" : "ltr";
  const val = (v) => `${fmtNum(v, 1)}${unit === "%" ? "%" : ` ${t("kg")}`}`;
  const down = tr.target != null && tr.start != null ? tr.target < tr.start : (tr.direction || 0) < 0;

  const gx = x(endT), gy = tr.target != null ? y(tr.target) : null;

  // Numbers on the first and the latest dot, and on those between when there's room, on the
  // side the line leaves free. The latest one stands toward the open part of the chart, and
  // above the flag when the two would meet.
  const nums = pts.map((q, i) => {
    const a = pts[i - 1], b = pts[i + 1];
    if (!b && a) {
      const xx = x(q.t), edge = xx > W - 60, up = y(q.v) - 11;
      const meets = down && gy != null && Math.abs(xx - gx) < 40 && up > gy - 24 && up < gy + 14;
      return { q, now: true, x: xx + (edge ? 6 : -4), y: !down ? y(q.v) + 22 : meets ? gy - 27 : up, anchor: edge ? "end" : "start" };
    }
    if (a && (pts.length > 5 || x(q.t) - x(a.t) < 30 || x(b.t) - x(q.t) < 30)) return null;
    const under = b ? b.v > q.v && !(a && a.v < q.v) : !down;
    return { q, now: !b, x: Math.max(x(q.t), L + 12), y: y(q.v) + (under ? 19 : -11), anchor: "middle" };
  }).filter(Boolean);

  // Along the bottom: the days of the first and latest reading in the first weeks, then month names, never touching.
  const marks = [];
  if (early || pts.length === 1) { marks.push({ xx: L + 1, left: true, label: fmtDate(first.date, lang) }); if (early) marks.push({ xx: x(last.t), label: fmtDate(last.date, lang) }); }
  let lastX = marks.length ? (early ? x(last.t) : L + 26) + 16 : -99;
  const d = new Date(t0); d.setDate(1); d.setHours(0, 0, 0, 0);
  if (d.getTime() < t0) d.setMonth(d.getMonth() + 1);
  for (; d.getTime() <= t1; d.setMonth(d.getMonth() + 1)) {
    const xx = x(d.getTime());
    if (xx - lastX < 46 || xx > W - 20 || (early && d.getTime() <= last.t)) continue;
    marks.push({ xx, label: new Intl.DateTimeFormat(rtl ? "ar" : "en-GB", { month: rtl ? "long" : "short" }).format(d) });
    lastX = xx;
  }
  const plan = hasPlan && [[x(ahead ? last.t : startT), y(ahead ? last.v : tr.start)], [gx, gy]];
  // Once the chart has room, a note on the last InBody scan before today's reading, under or
  // over the line, wherever nothing runs through it; nowhere free, no note.
  const scan = k === "weight" && !early && pts.length > 5 ? [...pts].reverse().find((q, i) => i > 0 && q.scan) : null;
  const note = scan && (down ? [1, -1] : [-1, 1]).map((v) => {
    const xx = Math.max(x(scan.t) - 16, L + 52);
    return { v, x: xx, y: y(scan.v) + (v > 0 ? 38 : -30), side: xx > x(scan.t) ? 1 : -1 };
  }).find((n) => n.y > 12 && n.y < H - B && ![pts.map((q) => [x(q.t), y(q.v)]), plan || []].some((ln) => ln.slice(1).some(([bx, by], i) => {
    const [ax, ay] = ln[i];
    for (let s = 0; s <= 1; s += 0.04) { const px = ax + (bx - ax) * s, py = ay + (by - ay) * s; if (Math.abs(px - n.x) < 42 && py > n.y - 12 && py < n.y + 5) return true; }
    return false;
  })));

  return (
    <div className="gp-chart ltr">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${t(LABEL[k])}: ${pts.map((q) => `${fmtDate(q.date, lang)} ${fmtNum(q.v, 1)}`).join(", ")}`}>
        {ticks(lo, hi).map((v) => (
          <g key={v}>
            <line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="var(--line2)" strokeWidth="1" />
            <text x="0" y={y(v) + 4} className="gp-ax">{fmtNum(v, 1)}</text>
          </g>
        ))}
        {marks.map((m) => <text key={m.label} x={m.xx} y={H - 4} textAnchor={m.left ? anc("left") : "middle"} className="gp-mo" direction={dir}>{m.label}</text>)}
        {plan && <line x1={plan[0][0]} y1={plan[0][1]} x2={gx} y2={gy} stroke="var(--plan)" strokeWidth="1.6" strokeDasharray="1.5 4" strokeLinecap="round" />}
        {pts.length > 1 && <polyline points={pts.map((q) => `${x(q.t).toFixed(1)},${y(q.v).toFixed(1)}`).join(" ")} fill="none" stroke="var(--text)" strokeWidth="2" strokeLinejoin="round" />}
        {pts.map((q) => (q === last
          ? <circle key={q.t} cx={x(q.t)} cy={y(q.v)} r="5" fill="var(--plan)" stroke="var(--bg)" strokeWidth="2" />
          : <circle key={q.t} cx={x(q.t)} cy={y(q.v)} r="3" fill="var(--bg)" stroke="var(--text)" strokeWidth="1.4" />))}
        {nums.map((n) => <text key={n.q.t} x={n.x} y={n.y} textAnchor={n.anchor} className={`gp-pt${n.now ? " now" : ""}`}>{fmtNum(n.q.v, 1)}</text>)}
        {note && (
          <g>
            <line x1={x(scan.t) + 2 * note.side} y1={y(scan.v) + 6 * note.v} x2={x(scan.t) + 14 * note.side} y2={y(scan.v) + 26 * note.v} stroke="var(--sub)" strokeWidth="0.8" />
            <text x={note.x} y={note.y} textAnchor="middle" className="gp-note" direction={dir}>{`InBody${rtl ? "\u200f" : ""} · ${fmtDate(scan.date, lang)}`}</text>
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

// From start to goal: the start line, a dot where you are, the goal at the far end. Moved the
// wrong way, the dot stands behind the start line.
function Way({ p, color, plan }) {
  if (!p) return <span className="gp-way" aria-hidden="true" />;
  const pos = p.away ? -1 : Math.round(p.progress);
  return (
    <span className="gp-way" aria-hidden="true" style={{ "--c": color }}>
      <span className="in">
        {pos > 0 && <i className="go" style={{ width: `${pos}%` }} />}
        {pos < 0 && <i className="off" />}
        <i className="line" />
        {plan && p.elapsed != null && <i className="tick" style={{ insetInlineStart: `${Math.round(p.elapsed)}%` }} />}
        <i className="dot" style={{ insetInlineStart: pos < 0 ? "calc(6px - var(--back))" : `${pos}%` }} />
      </span>
    </span>
  );
}

// The readings this goal counts, one row a day: the newest three and the ones it starts from
// (all with a tap). Below them, dimmed, the last two it no longer counts since its start was moved.
function Readings({ onStart }) {
  const { t, lang, rtl, data, derived, openSheet } = useApp();
  const { tracks } = derived;
  const [all, setAll] = useState(false);
  const { counted, before } = useMemo(() => goalReadings(dayReadings(data.mine.weights, data.mine.inbody), tracks, movedFrom(data.goals, data.goal, data.mine.inbody)),
    [data.mine, data.goals, data.goal, tracks]);
  if (!counted.length) return null;
  const few = all || counted.length <= 6, shown = few ? counted : counted.filter((r, i) => i < 3 || r.start);
  const row = (r, old) => (
    <button key={r.date} type="button" className={`gl-row${old ? " old" : ""}`} onClick={() => openSheet("reading", { date: r.date, onStart })}>
      <span className="gl-d">{fmtDate(r.date, lang)}{!old && r.start && <small>{t("gcStartLbl")}</small>}</span>
      {[["weight", r.weight], ["bodyFat", r.bodyFat], ["muscle", r.muscle]].map(([k, v]) => (
        <span key={k} className="gl-n ltr">{v == null ? "–" : `${fmtNum(v, 1)}${k === "bodyFat" ? "%" : ""}`}</span>
      ))}
      <Icon name="next" size={14} flip={rtl} color="var(--faint)" />
    </button>
  );
  return (
    <div className="gl">
      <div className="gl-row head"><b>{t("gcReads")}</b>{KEYS.map((k) => <span key={k}>{t(SHORT[k])}</span>)}<i /></div>
      {shown.slice(0, few ? undefined : 3).map((r) => row(r))}
      {!few && <button type="button" className="gl-more" onClick={() => setAll(true)}>{t("gcAll", { n: counted.length })}</button>}
      {!few && shown.slice(3).map((r) => row(r))}
      {before.length > 0 && <div className="gl-sep">{t("gcOld")}</div>}
      {before.map((r) => row(r, true))}
      <p className="gl-hint">{t("gcTap")}</p>
    </div>
  );
}

export default function GoalProgress({ onStart }) {
  const { t, lang, data, derived, openSheet } = useApp();
  const { tracks } = derived;
  const [tab, setTab] = useState("weight");
  const goal = data.goal;
  const unitOf = (k) => (k === "bodyFat" ? "%" : t("kg"));
  const summary = useMemo(() => {
    const s = goalSummary({ tracks, goal, t, lang }), left = daysLeft(goal, t);
    return [left && `${left.text}.`, s.text, s.eta].filter(Boolean).join(" ");
  }, [tracks, goal, lang, t]);

  if (!goal) return null;
  const tr = tracks[tab], none = KEYS.every((k) => tracks[k]?.curr == null);
  return (
    <section className="gp">
      {summary && <p className="gp-sum">{summary}</p>}
      {none && <button type="button" className="btn primary" style={{ marginBottom: 18 }} onClick={() => openSheet(tracks.bodyFat?.target != null || tracks.muscle?.target != null ? "scan" : "weigh")}><Icon name="plus" size={18} stroke={2.4} />{t("gcAdd")}</button>}
      {!none && <><div className="gp-tabs" role="tablist">
        {KEYS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t(SHORT[k])}</button>
        ))}
      </div>
      {tr ? <Chart tr={tr} k={tab} unit={tab === "bodyFat" ? "%" : "kg"} /> : null}
      <div className="gp-legend">
        <span><i className="l-act" />{t("gcActual")}</span>
        <span><i className="l-plan" />{t("gcPlan")}</span>
        {KEYS.some((k) => judged(tracks[k])) && <span><i className="l-now" />{t("gcPlanToday")}</span>}
      </div></>}
      <div className="gp-cols">
        {KEYS.map((k) => {
          const x = tracks[k], ch = sinceLast(x), p = x?.pace;
          // The first two weeks say how much is left; after that, how it's going.
          const [sKey, color] = (judged(x) && STATUS[p.status]) || [null, p?.away ? "var(--warn)" : "var(--ok)"];
          const u = k === "bodyFat" ? "%" : ` ${t("kg")}`;
          return (
            <button key={k} type="button" className="gp-col" aria-pressed={tab === k} onClick={() => setTab(k)}>
              <span className="gp-l">{t(SHORT[k])}</span>
              <span className="gp-v"><span className="gp-n">{x?.curr != null ? fmtNum(x.curr, 1) : "—"}</span> <span className="gp-u">{unitOf(k)}</span></span>
              <span className="gp-ch" title={ch ? fmtDate(ch.date, lang) : undefined}>
                {ch ? <><b className="ltr">{ch.d > 0 ? "+" : ch.d < 0 ? "−" : ""}{fmtNum(Math.abs(ch.d), 1)}{k === "bodyFat" ? "%" : ""}</b> {t("gcSinceLast")}</> : x?.curr != null ? t("gcFirst") : t("noReading")}
              </span>
              <Way p={p} color={color} plan={judged(x)} />
              <span className="gp-ends">
                <span>{t("gcStartLbl")} <b className="ltr">{x?.start != null ? fmtNum(x.start, 1) : "—"}</b></span>
                <span>{t("gcGoalLbl")} <b className="ltr">{x?.target != null ? fmtNum(x.target, 1) : "—"}</b></span>
              </span>
              {p && <span className="gp-st" style={{ color: sKey ? color : "var(--sub)" }}>{sKey ? t(sKey) : t("gcToGo", { v: `${fmtNum(p.remaining, 1)}${u}` })}</span>}
            </button>
          );
        })}
      </div>
      <Readings onStart={onStart} />
    </section>
  );
}
