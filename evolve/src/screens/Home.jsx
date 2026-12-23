// Home: today's workout on the body, today's calories and protein, and progress
// vs time for weight, body fat and Muscle Mass.
import React, { useMemo, useState } from "react";
import { useApp } from "../ctx.js";
import { Icon, Ring } from "../ui.jsx";
import { fmtDate, fmtNum, joinList, burnLine } from "../lib/i18n.js";
import { KEYS, LABEL, sinceLast, judged, goalSummary, daysLeft } from "../lib/goalview.js";
import { localISO, addDays, dayRow, arrival } from "../lib/body.js";
import { coerceNumber } from "../lib/core.js";
import { MealChips } from "../sheets/Sheets.jsx";
import { GROUPS, MUSCLE_NAMES, logExerciseId } from "../lib/exercises.js";
import { slotMuscles, musclesOf } from "../lib/muscles.js";
import { planDayFor, nextPlanDay, slotMinutes, WEEKDAYS_FULL } from "../lib/plan.js";
import { store } from "../lib/api.js";
import { sessionFromPlanDay, exCount } from "./Train.jsx";
import BodyStage from "./BodyStage.jsx";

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
  const keys = KEYS;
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
    const left = daysLeft(goal, t);
    const dirName = { lose: "goalLose", gain: "goalGain", recomp: "goalRecomp", maintain: "goalMaintain" }[targets?.direction || "maintain"];
    const { text: summary, eta: when } = goalSummary({ tracks, goal, t, lang }), eta = when ?? t("etaUnknown");

    // One date under the rings for the ▼▲ changes ("your previous reading" when they differ).
    const chDates = [...new Set(keys.map((k) => sinceLast(tracks[k])?.date).filter(Boolean))];
    const chCaption = chDates.length ? `▼▲ ${chDates.length === 1 ? t("vsLast", { date: fmtDate(chDates[0], lang) }) : t("vsPrevReading")}` : "";

    goalCard = (
      <div className="card">
        <div className="row between">
          <span className="col" style={{ gap: 0 }}><span className="card-title">{t("progressTitle")}</span><span className="small sub">{t(dirName)}</span></span>
          {left && <span className={`tag ${left.n < 0 ? "bad" : "ok"}`}>{left.text}</span>}
        </div>
        <div className="rings">
          {keys.map((k) => {
            const tr = tracks[k];
            const p = tr?.pace, early = !judged(tr);
            const has = tr?.curr != null;
            const ch = sinceLast(tr);
            // Inside the ring: where you are, and under it where you're heading.
            // The ring's fill and colour show how far along you are.
            const toward = tr?.target != null ? <><span aria-hidden="true">{lang === "ar" ? "←" : "→"}</span> {fmtNum(tr.target, 1)} {unitOf(k)}</> : unitOf(k);
            return (
              <div className="ring-col" key={k}>
                <Ring value={has ? fmtNum(tr.curr, 1) : "—"} unit={toward} progress={p?.progress} time={p && !early ? p.elapsed ?? 0 : undefined} color={STATUS_COLOR[paceColor(p)] || "var(--surface3)"} />
                <span className="row small strong" style={{ gap: 5, color: "var(--text2)", whiteSpace: "nowrap" }}><span className="dot" style={{ background: COLOR[k] }} />{t(LABEL[k])}</span>
                {p && (
                  <span className="ring-pct">
                    <span className="sr-only">{t("legendActual")} </span>
                    {early ? <b style={{ color: "var(--sub)" }}>{t("gcToGo", { v: `${fmtNum(p.remaining, 1)}${k === "bodyFat" ? "%" : ` ${unitOf(k)}`}` })}</b>
                      : <b className="ltr" style={{ color: STATUS_COLOR[paceColor(p)] }}>{Math.round(p.progress)}%</b>}
                    {/* The plan shows as the grey ring only; screen readers still hear it. */}
                    {!early && <span className="sr-only"> · {t("legendPlanned")} {Math.round(p.elapsed ?? 0)}%</span>}
                  </span>
                )}
                {ch ? (
                  <b className="ring-ch" style={{ color: ch.color }}>{ch.d === 0 ? "=" : ch.d < 0 ? "▼" : "▲"} {fmtNum(Math.abs(ch.d), 1)}{k === "bodyFat" ? "%" : ` ${unitOf(k)}`}</b>
                ) : !has ? <span className="small muted">{t("noReading")}</span> : null}
              </div>
            );
          })}
        </div>
        {/* Outer ring and its % = where you are on the way; inner grey ring = where the plan has you by today (once the pace is judged). */}
        <div className="legend">
          {keys.some((k) => judged(tracks[k])) && <>
            <span><span style={{ width: 14, height: 5, borderRadius: 3, background: "var(--accent)" }} />{t("legendActual")}</span>
            <span><span style={{ width: 14, height: 4, borderRadius: 2, background: "var(--sub)" }} />{t("legendPlanned")}</span>
          </>}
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
    : planDay ? { date: today, source: "plan", name: planDay.name, slots: sessionFromPlanDay(planDay, data.logs), done: {} } : null;
  const slots = active?.slots || [];
  const lit = useMemo(() => {
    const p = new Set(), sec = new Set();
    const add = (m) => { m.primary.forEach((k) => p.add(k)); m.secondary.forEach((k) => sec.add(k)); };
    slots.forEach((x) => add(slotMuscles(x)));
    // …and whatever was already logged today, wherever it was logged from.
    (data.logs || []).forEach((l) => { if (String(l.date).slice(0, 10) === today) { const id = logExerciseId(l); if (id) add(musclesOf(id)); } });
    return { primary: [...p], secondary: [...sec].filter((k) => !p.has(k)) };
  }, [slots, data.logs, today]);   // eslint-disable-line react-hooks/exhaustive-deps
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
    <BodyStage muscles={lit} actions={<>
      <button type="button" className="btn primary lg glow hero-go" onClick={() => setTab("train")}><Icon name="play" size={18} color="currentColor" style={{ fill: "currentColor" }} />{go}</button>
      {active && !setsDone && <button type="button" className="icon-btn hero-alt" aria-label={t("changeMuscles")} title={t("changeMuscles")} onClick={changeMuscles}><Icon name="sliders" size={20} /></button>}
    </>}>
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
    </BodyStage>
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
