// Home: today's workout on the body, today's calories and protein, and progress
// vs time for weight, body fat and Muscle Mass.
import React, { useMemo, useState } from "react";
import { useApp } from "../ctx.js";
import { Icon, Ring } from "../ui.jsx";
import { fmtDate, fmtNum, joinList, burnLine } from "../lib/i18n.js";
import { localISO, addDays, dayRow, arrival } from "../lib/body.js";
import { coerceNumber } from "../lib/core.js";
import { MealChips } from "../sheets/Sheets.jsx";
import { GROUPS, MUSCLE_NAMES, logExerciseId } from "../lib/exercises.js";
import { BODY3D } from "../lib/body3d.js";
import { slotMuscles, musclesOf, regionLevels, mainView } from "../lib/muscles.js";
import { planDayFor, nextPlanDay, slotMinutes, WEEKDAYS_FULL } from "../lib/plan.js";
import { store } from "../lib/api.js";
import { sessionFromPlanDay, exCount } from "./Train.jsx";

const COLOR = { weight: "var(--accent)", bodyFat: "var(--fat)", muscle: "var(--muscle)" };
const STATUS_COLOR = { ok: "var(--ok)", warn: "var(--warn)", bad: "var(--bad)", neutral: "var(--accent)" };
// Traffic light for a goal's progress, judged against the time gone: green on
// pace, yellow a bit behind, red behind (or the wrong way). The first fortnight
// is too early to call anyone behind, so there it stops at yellow.
const paceColor = (p) => {
  if (!p) return null;
  if (p.color !== "neutral") return p.color;
  return !p.elapsed || p.progress / p.elapsed >= 0.95 ? "ok" : "warn";
};
const BUCKET = { "On track": "ok", "Target reached": "done", "Slightly behind": "warn", Behind: "bad", "Wrong direction": "bad", "Date passed": "bad", "Just started": "early" };
const LABEL = { weight: "mWeight", bodyFat: "mFat", muscle: "mMuscle" };
const DAY = 86400000;

// Change since the reading before the latest one; green when it moves toward the goal.
function sinceLast(tr) {
  const pts = tr?.points || [];
  if (tr?.curr == null || tr?.prev == null || pts.length < 2) return null;
  const d = Math.round((tr.curr - tr.prev) * 10) / 10;
  const dir = Math.sign(tr.direction || 0);
  const color = d === 0 || !dir ? "var(--sub)" : Math.sign(d) === dir ? "var(--ok)" : "var(--bad)";
  return { d, date: pts[pts.length - 2].date, color };
}


// ── The body with today's muscles lit ──
// Our muscle regions → the parts of the drawn body (see lib/body3d.js).
const SLUG = {
  front: { "chest-upper": "chest", "chest-mid": "chest", "chest-lower": "chest", obliques: "obliques", "abs-upper": "abs", "abs-lower": "abs",
    "biceps-long": "biceps", "biceps-short": "biceps", brachialis: "biceps", "tri-long": "triceps", neck: "trapezius", "delt-front": "deltoids",
    "delt-side-f": "deltoids", abductors: "adductors", "quad-rf": "quadriceps", "quad-vm": "quadriceps", "quad-vl": "quadriceps", knees: "knees",
    calves: "calves", brachiorad: "forearm", "forearm-flex": "forearm" },
  back: { "traps-upper": "trapezius", "traps-mid": "trapezius", "traps-lower": "trapezius", "delt-rear": "deltoids", "delt-side-b": "deltoids",
    "lats-upper": "upper-back", "lats-lower": "upper-back", "tri-long": "triceps", "tri-lateral": "triceps", "tri-medial": "triceps",
    "lower-back": "lower-back", brachiorad: "forearm", "forearm-ext": "forearm", "glute-med": "gluteal", "glute-max": "gluteal", adductor: "adductors",
    "ham-upper": "hamstring", "ham-lower": "hamstring", calves: "calves", "left-soleus": "calves", "right-soleus": "calves" },
};
const SOFT = new Set(["head", "hair", "hands", "feet", "ankles"]);   // shaded more gently, so they don't shine
function slugLevels(muscles, view) {
  const out = {};
  for (const [r, lv] of Object.entries(regionLevels(muscles, view))) {
    const s = SLUG[view][r];
    if (s && out[s] !== "primary") out[s] = lv;
  }
  return out;
}
// Upper-body days show head to hips, leg days hips to feet, mixed days the whole body.
// (A cut-off figure fades out at its lower edge.)
function cropFor(body, lv) {
  const [ax, ay, aw, ah] = body.all;
  // Framed on the main muscles (helpers may fall outside the picture).
  const main = Object.keys(lv).filter((s) => lv[s] === "primary");
  let y0 = Infinity, y1 = -Infinity;
  for (const s of main.length ? main : Object.keys(lv)) { const b = body.box[s]; if (b) { y0 = Math.min(y0, b[1]); y1 = Math.max(y1, b[1] + b[3]); } }
  const pad = aw * 0.04;
  if (Number.isFinite(y0) && y1 <= ay + ah * 0.52) {   // up close, like a bust: head to the waist, hands out of the picture
    const bottom = Math.max(ay + ah * 0.46, y1 + ah * 0.04);
    return [ax + aw * 0.08, ay - pad, aw * 0.84, bottom - ay + pad];
  }
  if (Number.isFinite(y0) && y0 >= ay + ah * 0.4) {
    const top = Math.min(ay + ah * 0.37, y0 - pad);   // waist to feet, between the hands
    return [ax + aw * 0.23, top, aw * 0.54, ay + ah + pad - top];
  }
  return [ax - pad, ay - pad, aw + 2 * pad, ah + 2 * pad];
}
function BodyFigure({ muscles, view, height, sex }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const body = BODY3D[sex === "f" ? "f" : "m"][view];
  const lv = slugLevels(muscles, view);
  const box = cropFor(body, lv);
  const [vx, vy, vw, vh] = body.vb;
  const paths = (filter) => body.parts.filter(([s]) => filter(s)).flatMap(([s, ds]) => ds.map((d, i) => <path key={`${s}${i}`} d={d} />));
  // Light from the upper left, in front of the body: each muscle bulges and catches a highlight.
  const shade = (id, gloss) => (
    <filter id={id} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
      <feGaussianBlur in="SourceAlpha" stdDeviation="10" result="bump" />
      <feSpecularLighting in="bump" surfaceScale="7" specularConstant="1" specularExponent="24" style={{ lightingColor: "var(--fig-spec)" }} result="spec">
        <fePointLight x={vx + vw * 0.32} y={vy + vh * 0.1} z={vw * 0.58} />
      </feSpecularLighting>
      <feComposite in="spec" in2="SourceAlpha" operator="in" result="specIn" />
      <feDiffuseLighting in="bump" surfaceScale="7" diffuseConstant="1.1" lightingColor="#ffffff" result="diff"><feDistantLight azimuth="235" elevation="48" /></feDiffuseLighting>
      <feComposite in="diff" in2="SourceAlpha" operator="in" result="diffIn" />
      <feBlend in="SourceGraphic" in2="diffIn" mode="multiply" result="lit" />
      <feComposite in="specIn" in2="lit" operator="arithmetic" k2={gloss} k3="1" />
    </filter>
  );
  return (
    <svg viewBox={box.map((v) => Math.round(v)).join(" ")} className={box[1] > body.all[1] ? "cut-top" : box[3] < body.all[3] ? "cut" : undefined} style={{ height, width: (height * box[2]) / box[3] }} aria-hidden="true">
      <defs>
        <linearGradient id={`b${uid}`} x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" style={{ stopColor: "var(--fig-hi)" }} /><stop offset="1" style={{ stopColor: "var(--fig-lo)" }} /></linearGradient>
        <linearGradient id={`p${uid}`} x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" style={{ stopColor: "var(--fig-on-hi)" }} /><stop offset="0.5" style={{ stopColor: "var(--fig-on)" }} /><stop offset="1" style={{ stopColor: "var(--fig-on-lo)" }} /></linearGradient>
        {shade(`s${uid}`, "0.6")}
        {shade(`t${uid}`, "0.2")}
        <filter id={`g${uid}`} x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="16" /></filter>
      </defs>
      {/* The body's outline, dark, so the gaps between muscles read as creases */}
      <path d={body.outline} fill="var(--fig-seam)" stroke="var(--fig-seam)" strokeWidth="6" strokeLinejoin="round" />
      <g fill="var(--fig-on)" opacity="0.5" filter={`url(#g${uid})`}>{paths((s) => lv[s] === "primary")}</g>
      <g filter={`url(#t${uid})`} fill={`url(#b${uid})`}>{paths((s) => SOFT.has(s) && !(sex === "f" && s === "hair"))}</g>
      {sex === "f" && <g filter={`url(#t${uid})`} fill="var(--fig-hair)">{paths((s) => s === "hair")}</g>}
      <g filter={`url(#s${uid})`}>
        <g fill={`url(#b${uid})`}>{paths((s) => !lv[s] && !SOFT.has(s))}</g>
        <g fill={`url(#p${uid})`} opacity="0.5">{paths((s) => lv[s] === "secondary")}</g>
        <g fill={`url(#p${uid})`}>{paths((s) => lv[s] === "primary")}</g>
      </g>
    </svg>
  );
}

// The ring around what's left to eat: slow, layered colour that keeps moving.
function KcalRing({ value, label, over }) {
  return (
    <div className={`kring${over ? " over" : ""}`} role="img" aria-label={`${value} ${label}`}>
      <span className="kr-glow" /><span className="kr-main" /><span className="kr-s s1" /><span className="kr-s s2" /><span className="kr-s s3" />
      <div className="kr-core" aria-hidden="true">
        <Icon name="flame" size={18} color={over ? "var(--bad)" : "var(--cal)"} />
        <span className="num kr-v">{value}</span>
        <span className="kr-l">{label}</span>
      </div>
    </div>
  );
}

export default function Home() {
  const { t, lang, data, derived, openSheet, setTab, trainSession, setTrainSession } = useApp();
  const { tracks, targets } = derived;
  const goal = data.goal;
  const keys = ["weight", "bodyFat", "muscle"];
  const unitOf = (k) => (k === "bodyFat" ? "%" : t("kg"));

  // ── Goal card ──
  let goalCard;
  if (!goal) {
    goalCard = (
      <div className="card accent">
        <div className="row"><Icon name="goal" color="var(--accent)" /><span className="card-title">{t("noGoalTitle")}</span></div>
        <div className="body sub">{t("noGoalText")}</div>
        <button className="btn primary" onClick={() => setTab("goal")}>{t("setGoal")}</button>
      </div>
    );
  } else {
    const daysLeft = goal.target_date ? Math.ceil((new Date(goal.target_date + "T00:00:00") - Date.now()) / DAY) : null;
    const dirName = { lose: "goalLose", gain: "goalGain", recomp: "goalRecomp", maintain: "goalMaintain" }[targets?.direction || "maintain"];
    const buckets = { ok: [], done: [], warn: [], bad: [], early: [] };
    keys.forEach((k) => { const p = tracks[k]?.pace; if (p) buckets[BUCKET[p.status] || "early"].push(t(LABEL[k])); });
    const summary = [["done", "sumDone"], ["ok", "sumOk"], ["warn", "sumWarn"], ["bad", "sumBad"], ["early", "sumEarly"]]
      .filter(([b]) => buckets[b].length).map(([b, key]) => t(key, { list: joinList(buckets[b], t) })).join(" ");

    // When will all targets be reached at today's pace?
    const arr = keys.filter((k) => tracks[k]?.target != null && tracks[k]?.curr != null).map((k) => arrival(tracks[k]));
    let eta = t("etaUnknown");
    if (arr.length && arr.every((a) => a && (a.reached || a.date))) {
      const dates = arr.filter((a) => !a.reached).map((a) => a.date).sort();
      if (dates.length && goal.target_date) {
        const last = dates[dates.length - 1];
        const diff = Math.round((new Date(last) - new Date(goal.target_date)) / DAY);
        const when = Math.abs(diff) <= 3 ? t("etaOnTime") : diff > 0 ? t("etaLate", { n: diff }) : t("etaEarly", { n: -diff });
        eta = t("etaAll", { date: fmtDate(last, lang), when });
      } else if (!dates.length) eta = "";
    }

    // One date under the rings for the ▼▲ changes ("your previous reading" when they differ).
    const chDates = [...new Set(keys.map((k) => sinceLast(tracks[k])?.date).filter(Boolean))];
    const chCaption = chDates.length ? `▼▲ ${chDates.length === 1 ? t("vsLast", { date: fmtDate(chDates[0], lang) }) : t("vsPrevReading")}` : "";

    goalCard = (
      <div className="card">
        <div className="row between">
          <span className="col" style={{ gap: 0 }}><span className="card-title">{t("progressTitle")}</span><span className="small sub">{t(dirName)}</span></span>
          {daysLeft != null && <span className={`tag ${daysLeft < 0 ? "bad" : "ok"}`}>{daysLeft < 0 ? t("datePassed") : daysLeft === 1 ? t("oneDayLeft") : t("daysLeft", { n: daysLeft })}</span>}
        </div>
        <div className="rings">
          {keys.map((k) => {
            const tr = tracks[k];
            const p = tr?.pace;
            const has = tr?.curr != null;
            const ch = sinceLast(tr);
            // Inside the ring: where you are, and under it where you're heading.
            // The ring's fill and colour show how far along you are.
            const toward = tr?.target != null ? <><span aria-hidden="true">{lang === "ar" ? "←" : "→"}</span> {fmtNum(tr.target, 1)} {unitOf(k)}</> : unitOf(k);
            return (
              <div className="ring-col" key={k}>
                <Ring value={has ? fmtNum(tr.curr, 1) : "—"} unit={toward} progress={p?.progress} time={p ? p.elapsed ?? 0 : undefined} color={STATUS_COLOR[paceColor(p)] || "var(--surface3)"} />
                <span className="row small strong" style={{ gap: 5, color: "var(--text2)", whiteSpace: "nowrap" }}><span className="dot" style={{ background: COLOR[k] }} />{t(LABEL[k])}</span>
                {p && (
                  <span className="ring-pct">
                    <span className="sr-only">{t("legendActual")} </span><b style={{ color: STATUS_COLOR[paceColor(p)] }}>{Math.round(p.progress)}%</b>
                    {/* The plan shows as the grey ring only; screen readers still hear it. */}
                    <span className="sr-only"> · {t("legendPlanned")} {Math.round(p.elapsed ?? 0)}%</span>
                  </span>
                )}
                {ch ? (
                  <b className="ring-ch" style={{ color: ch.color }}>{ch.d === 0 ? "=" : ch.d < 0 ? "▼" : "▲"} {fmtNum(Math.abs(ch.d), 1)}{k === "bodyFat" ? "%" : ` ${unitOf(k)}`}</b>
                ) : !has ? <span className="small muted">{t("noReading")}</span> : null}
              </div>
            );
          })}
        </div>
        {/* Outer ring and its % = where you are on the way; inner grey ring = where the plan has you by today. */}
        <div className="legend">
          <span><span style={{ width: 14, height: 5, borderRadius: 3, background: "var(--accent)" }} />{t("legendActual")}</span>
          <span><span style={{ width: 14, height: 4, borderRadius: 2, background: "var(--sub)" }} />{t("legendPlanned")}</span>
          {chCaption && <span>{chCaption}</span>}
        </div>
        {(summary || eta) && (
          <div className="box col" style={{ gap: 6 }}>
            {summary && <div className="body">{summary}</div>}
            {eta && <div className="small sub">{eta}</div>}
          </div>
        )}
      </div>
    );
  }

  // ── Today's workout ──
  const today = localISO();
  const L = lang === "ar" ? 1 : 0;
  const planDay = data.plan ? planDayFor(data.plan) : null;
  const active = trainSession && trainSession.date === today && (trainSession.slots || []).length ? trainSession
    : planDay ? { date: today, source: "plan", name: planDay.name, slots: sessionFromPlanDay(planDay), done: {} } : null;
  const slots = active?.slots || [];
  const lit = useMemo(() => {
    const p = new Set(), sec = new Set();
    const add = (m) => { m.primary.forEach((k) => p.add(k)); m.secondary.forEach((k) => sec.add(k)); };
    slots.forEach((x) => add(slotMuscles(x)));
    // …and whatever was already logged today, wherever it was logged from.
    (data.logs || []).forEach((l) => { if (String(l.date).slice(0, 10) === today) { const id = logExerciseId(l); if (id) add(musclesOf(id)); } });
    return { primary: [...p], secondary: [...sec].filter((k) => !p.has(k)) };
  }, [slots, data.logs, today]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState(null);
  const [spin, setSpin] = useState(false);
  const shown = view || mainView(lit);
  const rotate = () => {
    if (spin) return;
    setSpin(true);
    setTimeout(() => setView(shown === "front" ? "back" : "front"), 220);
    setTimeout(() => setSpin(false), 460);
  };
  const chips = [...new Set(slots.map((x) => x.muscle || GROUPS[x.group]?.muscle).filter(Boolean))];
  const chipNames = chips.map((m) => (MUSCLE_NAMES[m] || [m, m])[L]);
  const totalSets = slots.reduce((a, x) => a + (x.sets || 0), 0);
  const setsDone = Object.values(active?.done || {}).reduce((a, l) => a + (l || []).filter(Boolean).length, 0);
  const minutes = Math.round(slots.reduce((a, x) => a + slotMinutes(x.sets, GROUPS[x.group]?.compound), 0) + 5);
  const next = data.plan && !active ? nextPlanDay(data.plan) : null;
  let title, line = null, go = t("startWorkout");
  if (active) {
    title = chipNames.length && chipNames.length <= 3 ? joinList(chipNames, t) : active.name ? active.name[L] : joinList(chipNames.slice(0, 3), t);
    if (chipNames.length > 3) line = chipNames.join(" · ");
    if (setsDone >= totalSets && totalSets) { go = t("seeWorkout"); line = t("sessionDone"); }
    else if (setsDone) { go = t("continueWorkout"); line = t("heroDone", { d: setsDone, n: totalSets }); }
  } else if (next) {
    title = t("restTitle");
    line = t("restNextLine", { name: next.day.name[L], day: WEEKDAYS_FULL[next.day.weekday][L] });
    go = t("trainAnyway");
  } else {
    title = t("pickMuscles");
    line = t("pickLine");
  }
  const setsTxt = (n) => t(n === 1 ? "nSets1" : n >= 3 && n <= 10 ? "nSetsFew" : "nSets", { n });
  // Pick other muscles today (the plan day stays for next week).
  const changeMuscles = () => {
    setTrainSession({ date: today, source: "pick", muscles: [], counts: {}, slots: [], done: {}, mode: store.get("evolve_train_mode") || "auto" });
    setTab("train");
  };

  const hero = (
    <section className="hero">
      <div className="hero-top">
        <span className="hero-side">{shown === "front" ? t("figFront") : t("figBack")}</span>
        <button type="button" className="hero-rot" onClick={rotate}><Icon name="rotate" size={16} />{t("rotate")}</button>
      </div>
      <div className={`hero-fig${spin ? " spin" : ""}`}><BodyFigure muscles={lit} view={shown} height={262} sex={data.profile?.sex} /></div>
      <div className="hero-text">
        <div className="hero-date"><i />{t("heroToday", { date: fmtDate(today, lang, "dm") })}</div>
        <h1 className="hero-title">{title}</h1>
        {line && <div className="hero-line">{line}</div>}
        {active && (
          <div className="hero-meta">
            <span><Icon name="clock" size={16} />{t("heroMin", { n: minutes })}</span>
            <span><Icon name="train" size={16} />{exCount(t, slots.length)}</span>
            <span><Icon name="layers" size={16} />{setsTxt(totalSets)}</span>
          </div>
        )}
        <div className="hero-actions">
          <button type="button" className="btn primary lg glow hero-go" onClick={() => setTab("train")}><Icon name="play" size={18} color="currentColor" style={{ fill: "currentColor" }} />{go}</button>
          {active && !setsDone && <button type="button" className="icon-btn hero-alt" aria-label={t("changeMuscles")} title={t("changeMuscles")} onClick={changeMuscles}><Icon name="sliders" size={20} /></button>}
        </div>
      </div>
    </section>
  );

  // ── Daily balance ──
  const row = dayRow(data.days, today) || {};
  const yesterday = addDays(today, -1);
  const lastWatch = (data.days || []).filter((d) => d.burn_source === "watch" && d.burn_kcal).map((d) => d.date).sort().pop();
  const kIn = coerceNumber(row.kcal_in) || 0, pIn = coerceNumber(row.protein_g) || 0;
  // Today's target follows today's burn from the watch (body + movement so far).
  const dt = derived.targetOn(today);
  const kLeft = dt.kcal ? Math.round(dt.kcal - kIn) : null;
  const pLeft = targets?.protein ? Math.round(targets.protein - pIn) : null;
  const meter = (icon, label, eaten, target, unit, color, grad, note) => (
    <div className="meter">
      <div className="row between" style={{ alignItems: "baseline", gap: 6 }}>
        <span className="meter-lbl"><Icon name={icon} size={15} color={color} />{label}</span>
        <span className="ltr meter-val"><b className="num">{fmtNum(eaten)}</b>{target ? <span> / {fmtNum(target)}</span> : null}</span>
      </div>
      <div className="meter-bar"><div style={{ width: `${target ? Math.max(0, Math.min(100, (eaten / target) * 100)) : 0}%`, background: grad }} /></div>
      {note ? <span className="meter-note">{note}</span> : null}
    </div>
  );
  const balanceCard = (
    <div className="card bal">
      <div className="row between">
        <span className="card-title">{t("balTitle")}</span>
        <button type="button" className="pill-add" onClick={() => openSheet("fuel")}><Icon name="plus" size={15} stroke={2.4} />{t("logFood")}</button>
      </div>
      <div className="bal-body">
        <div className="bal-rows">
          {meter("flame", t("calLabel"), kIn, dt.kcal, "kcal", "var(--cal)", "linear-gradient(90deg, var(--cal), var(--cal2))", burnLine(dt, t) || null)}
          {meter("egg", t("proLabel"), pIn, targets?.protein, "g", "var(--pro)", "linear-gradient(90deg, var(--pro), var(--pro2))",
            pLeft == null ? null : pLeft > 0 ? t("proLeftLine", { n: fmtNum(pLeft) }) : pLeft === 0 ? t("reachedFuel") : t("proOverLine", { n: fmtNum(-pLeft) }))}
        </div>
        <KcalRing value={fmtNum(kLeft == null ? kIn : Math.abs(kLeft))} label={kLeft == null ? t("kcalTodayLbl") : kLeft < 0 ? t("kcalOverLbl") : t("kcalLeftLbl")} over={kLeft != null && kLeft < 0} />
      </div>
      {!goal && <div className="small muted">{t("noTargets")}</div>}
      {goal && targets && !targets.kcal && (
        <div className="note warn"><Icon name="info" size={16} color="var(--warn)" /><span>{t("needProfile")} <button className="link" style={{ padding: 0, minHeight: 0 }} onClick={() => openSheet("profile")}>{t("addProfile")}</button></span></div>
      )}
      <MealChips date={today} row={row} limit={4} />
      <div className="row between small muted" style={{ gap: 8 }}>
        <span className="row" style={{ gap: 5 }}>
          {!lastWatch ? t("notSynced")
            : lastWatch < yesterday
              ? <button className="link" style={{ padding: 0, minHeight: 0, color: "var(--warn)", fontSize: "inherit" }} onClick={() => openSheet("sync")}><Icon name="info" size={14} color="var(--warn)" /> {t("syncedStale", { date: fmtDate(lastWatch, lang) })}</button>
              : <><Icon name="watch" size={14} color="var(--accent-text)" />{t("synced", { date: fmtDate(lastWatch, lang) })}</>}
        </span>
        <button className="link" style={{ padding: 0, minHeight: 32, fontSize: 12.5 }} onClick={() => openSheet("foodlog")}><Icon name="file" size={15} /> {t("flOpenShort")}</button>
      </div>
    </div>
  );

  return (
    <>
      {hero}
      {balanceCard}
      {goalCard}
    </>
  );
}
