// Goal: targets, is it realistic, give-me-the-date, daily calories/protein, coach, plan.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../ctx.js";
import { Icon, Seg, Note, DateInput, Sheet } from "../ui.jsx";
import { fmtDate, fmtNum, burnLine } from "../lib/i18n.js";
import { sb, store } from "../lib/api.js";
import { readingProblem, saveScan } from "../lib/readings.js";
import { coerceNumber, goalMuscleKg, musclePercent, countsFrom, goalTracks, normalizeDate } from "../lib/core.js";
import { feasibility, consistency, goalDirection, localISO } from "../lib/body.js";
import { weeklySets } from "../lib/plan.js";
import { reportPeriod } from "../lib/weekly.js";
import { NewReportCard } from "../sheets/Weekly.jsx";
import GoalProgress from "./GoalProgress.jsx";

const TAG = { ok: "tagOk", warn: "tagWarn", bad: "tagBad", done: "tagDone" };
const num = (s) => { const n = coerceNumber(s); return n == null ? null : n; };

export default function Goal() {
  const { t, lang, data, derived, user, saveGoal, newGoalAt, readingAt, refresh, toast, rtl, setTab, leaveRef, openSheet, setKcalLock } = useApp();
  const { body, targets, maint, tips } = derived;
  const today = derived.targetOn(localISO());   // today's target: your burn so far with your goal's deficit
  const goal = data.goal;
  const profile = data.profile || {};

  const fromGoal = (g) => ({
    w: g?.target_weight != null ? String(g.target_weight) : "",
    f: g?.target_body_fat != null ? String(g.target_body_fat) : "",
    m: goalMuscleKg(g, body.weight) != null ? String(goalMuscleKg(g, body.weight)) : "",
    d: g?.target_date || "",
    s: "",   // start date, once you pick one yourself
    sw: null, sf: null, sm: null,   // starting weight, body fat, muscle, once you type them
  });
  // Numbers you typed but haven't saved wait here, so leaving the page doesn't lose them.
  const draftKey = `evolve_goaldraft_${user?.id}`, goalId = goal?.id ?? null;
  const kept = () => { const k = store.json(draftKey); return k?.draft && k.goalId === goalId ? k : null; };
  const [draft, setDraft] = useState(() => kept()?.draft || fromGoal(goal));
  const [mode, setMode] = useState(() => kept()?.mode || "date");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [planChoice, setPlanChoice] = useState(() => store.get("evolve_plan_choice"));
  const [restored, setRestored] = useState(() => !!kept());   // the app was closed before saving
  // "New goal": the same form, empty. The goal in use stays until the new one is saved.
  const [isNew, setIsNew] = useState(() => !!kept()?.isNew);
  const cur = isNew ? null : goal;   // the goal this form changes
  const reset = () => { const k = kept(); setIsNew(!!k?.isNew); setDraft(k?.draft || fromGoal(goal)); setMode(k?.mode || "date"); setRestored(!!k); };
  useEffect(() => { reset(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [goalId]);

  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const draftGoal = useMemo(() => ({
    target_weight: num(draft.w), target_body_fat: num(draft.f), target_muscle_kg: num(draft.m),
    target_date: mode === "date" ? draft.d || null : null,
  }), [draft, mode]);
  const hasTarget = draftGoal.target_weight != null || draftGoal.target_body_fat != null || draftGoal.target_muscle_kg != null;

  // A changed goal is a new goal: it starts today unless you pick another day, and
  // readings from before its start no longer count. An untouched one keeps its start.
  const today0 = localISO(), oldStart = countsFrom(cur, data.mine.inbody);
  const was = fromGoal(cur);
  const changed = !cur || mode === "auto" || draft.d !== was.d || ["w", "f", "m"].some((k) => num(draft[k]) !== num(was[k]));
  const start = draft.s || (changed ? today0 : oldStart || today0);
  const fresh = start !== (oldStart || today0);

  // The numbers it starts from: the goal's reading of that day (or the closest one), unless you
  // type others. A new goal starts empty: only what you type.
  const opens = useMemo(() => {
    if (isNew) return { sw: { v: "" }, sf: { v: "" }, sm: { v: "" } };
    const tr = goalTracks({ goal: changed || fresh ? { ...draftGoal, start_date: start, created_at: new Date().toISOString() } : cur, weights: data.mine.weights, scans: data.mine.inbody });
    const of = (x, digits) => ({ v: x.start != null ? String(+Number(x.start).toFixed(digits)) : "", date: x.start != null ? normalizeDate(x.points[0]?.date) : null });
    return { sw: of(tr.weight, 2), sf: of(tr.bodyFat, 1), sm: of(tr.muscle, 1) };
  }, [isNew, changed, fresh, start, cur, draftGoal, data.mine]);
  const own = (k) => num(draft[k]) != null && num(draft[k]) !== num(opens[k].v);
  const first = { sw: num(own("sw") ? draft.sw : opens.sw.v), sf: num(own("sf") ? draft.sf : opens.sf.v), sm: num(own("sm") ? draft.sm : opens.sm.v) };
  const typed = own("sw") || own("sf") || own("sm");
  // Typed for today, they are where you are now.
  const now = !typed || first.sw == null || (!isNew && start < (body.weightDate || "")) ? body : {
    ...body, weight: first.sw, bodyFat: first.sf, muscleKg: first.sm, ffmAny: first.sf != null ? first.sw * (1 - first.sf / 100) : body.ffmAny,
    scan: { ...body.scan, weight: first.sw, body_fat: first.sf, muscle_kg: first.sm },
  };

  const feas = feasibility({ goal: { ...draftGoal, target_date: draftGoal.target_date || "2999-01-01" }, body: now, profile });
  const feasDated = draftGoal.target_date ? feasibility({ goal: draftGoal, body: now, profile }) : null;
  const fit = consistency({ goal: draftGoal, body: now });
  const earliest = feas?.earliest;
  const unsaved = cur ? changed || fresh || typed : hasTarget || typed || !!draft.d || !!draft.s;
  useEffect(() => {
    if (unsaved) store.setJson(draftKey, { goalId, draft, mode, isNew });
    else if (kept()) store.del(draftKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unsaved, draft, mode, isNew]);
  const undo = () => { store.del(draftKey); setErr(""); reset(); };
  const tried = useRef(null);   // the starting numbers of a new goal that are saved while the goal itself isn't yet
  const aside = useRef(null);   // changes to the goal in use that weren't saved yet: back if the new one is cancelled
  const show = (neu, k) => { setIsNew(neu); setDraft(k?.draft || fromGoal(neu ? null : goal)); setMode(k?.mode || "date"); setErr(""); setRestored(false); window.scrollTo(0, 0); };
  const openNew = () => { aside.current = unsaved ? { draft, mode } : null; show(true); };
  const closeNew = () => { store.del(draftKey); show(false, aside.current); aside.current = null; };

  // Leaving with an unsaved goal asks first.
  const [leaving, setLeaving] = useState(null);
  const saveRef = useRef(null);
  const toSave = () => saveRef.current?.scrollIntoView({ block: "center" });
  useEffect(() => { leaveRef.current = unsaved ? setLeaving : null; return () => { leaveRef.current = null; }; }, [unsaved, leaveRef]);
  const leave = () => { leaveRef.current = null; setTab(leaving); window.scrollTo(0, 0); };

  const fail = (msg) => { setErr(msg); setLeaving(null); setTimeout(toSave, 0); return false; };
  const save = async () => {   // true once the new goal is in use
    setErr("");
    if (!hasTarget) return fail(t("goalNeedOne"));
    const date = mode === "auto" ? earliest : draft.d;
    if (!date || date <= localISO()) return fail(t("goalNeedDate"));
    if (start > localISO()) return fail(t("goalStartLate"));
    if (typed) {
      if (first.sw == null) return fail(t("goalStartWeight"));
      if (readingProblem({ weight: first.sw, bodyFat: first.sf, muscleKg: first.sm })) return fail(t("goalStartOff"));
    }
    setSaving(true);
    // Typed starting numbers are a reading of the start day. Saved first: without them the goal
    // isn't. A new goal is saved at a time just before them, so they are the first it counts;
    // trying again after an error doesn't save the same numbers twice.
    const what = String([start, first.sw, first.sf, first.sm]), again = isNew && tried.current?.what === what;
    const at = isNew ? (again ? tried.current.at : newGoalAt()) : undefined;
    if (typed && !again) {
      const stamp = isNew ? { created_at: new Date(Date.parse(at) + 1000).toISOString() } : readingAt();
      const weightOnly = !own("sf") && !own("sm") && (isNew || !data.mine.inbody.some((x) => normalizeDate(x.date) === start));
      const r = weightOnly ? await sb.insert("weight_entries", { user_id: user.id, date: start, weight: first.sw, ...stamp }, { optional: ["created_at"], quiet: true })
        : await saveScan({ userId: user.id, date: start, weight: first.sw, bodyFat: first.sf, muscleKg: first.sm, at: stamp, quiet: true });
      if (r.error) { setSaving(false); return fail(r.error); }
      if (isNew) tried.current = { what, at };
      await refresh();   // so the new goal shows with these numbers from the first moment
    }
    const dir = goalDirection({ ...draftGoal, target_date: date }, now);
    const tw = draftGoal.target_weight, tm = draftGoal.target_muscle_kg;
    const { error, old } = !changed && !fresh ? {} : await saveGoal({
      goal_type: dir === "lose" ? "cut" : dir === "gain" ? "build" : "recomp",
      start_date: start,
      target_date: date,
      target_weight: tw,
      target_body_fat: draftGoal.target_body_fat,
      target_muscle_kg: tm,
      target_muscle: tm != null ? musclePercent(tm, "kg", tw || now.weight) : null,
    }, { at });
    setSaving(false);
    if (error) return fail(error);
    store.del(draftKey);
    aside.current = tried.current = null;
    setIsNew(false);
    setDraft((d) => ({ ...d, s: "", sw: null, sf: null, sm: null }));
    setMode("date");
    toast(t(isNew ? { gone: "goalNewDone", later: "goalOldLater", kept: "goalOldKept" }[old] : "goalSaved", { date: fmtDate(start, lang) }));
    window.scrollTo(0, 0);   // the new goal's progress starts at the top
    return true;
  };

  // "Start my goal from this reading": the same goal, counted from that day. With changes
  // still unsaved in the form it joins them there; otherwise it is saved at once.
  const startFrom = async (day) => {
    if (unsaved) { setDraft((d) => ({ ...d, s: day, sw: null, sf: null, sm: null })); setTimeout(toSave, 0); return {}; }
    const { goal_type, target_date, target_weight, target_body_fat, target_muscle_kg, target_muscle } = goal;
    const r = await saveGoal({ goal_type, start_date: day, target_date, target_weight, target_body_fat, target_muscle_kg, target_muscle });
    if (!r.error) toast(t("goalSaved", { date: fmtDate(day, lang) }));
    return r;
  };

  const verdictText = (k, v) => {
    if (!v) return null;
    if (v.kind === "done") return t("vDone");
    if (!v.kind) return t("vNoDate");
    const w = fmtNum(feasDated?.weeks, 0);
    if (k === "weight") return t(v.diff < 0 ? "vLose" : "vGain", { d: fmtNum(Math.abs(v.diff), 1), w, p: fmtNum(v.pctPerWeek, 2) });
    if (k === "bodyFat") return t("vFat", { kg: fmtNum(v.fatKg, 1), w, kcal: fmtNum(v.deficit) });
    return t("vMuscle", { kg: fmtNum(v.gainKg, 1), w, pm: fmtNum(v.perMonth, 2), t: fmtNum(v.typical, 2) });
  };
  const LABELS = { weight: "mWeight", bodyFat: "mFat", muscle: "mMuscle" };
  const COLORS = { weight: "var(--accent)", bodyFat: "var(--fat)", muscle: "var(--muscle)" };

  // Daily plan
  const srcs = [];
  if (body.ffm) srcs.push(t("srcInbody"));
  else if (maint?.formula) srcs.push(t("srcFormula"));
  if (maint?.watch) srcs.push(t("srcWatch"));
  if (maint?.adaptive) srcs.push(t("srcAdaptive"));
  const ws = data.plan ? weeklySets(data.plan) : null;
  const saveLabel = t(isNew ? "goalNewSave" : "saveGoal");

  return (
    <>
      <div className="screen-head with-btn">
        <div><div className="sub">{t("goalSub")}</div><h1>{t(isNew ? "goalNew" : "goalTitle")}</h1></div>
        {goal && (isNew ? <button className="btn sm" onClick={closeNew} disabled={saving}>{t("cancel")}</button>
          : <button className="btn soft sm" onClick={openNew} disabled={saving}><Icon name="plus" size={16} stroke={2.4} />{t("goalNew")}</button>)}
      </div>
      {isNew && <div className="body sub">{t("goalNewText")}</div>}
      {restored && unsaved && !isNew && (
        <div className="card accent">
          <div className="strong">{t("goalDraftTitle")}</div>
          <div className="small sub">{[draftGoal.target_weight != null && `${t("mWeight")} ${fmtNum(draftGoal.target_weight, 1)} ${t("kg")}`, draftGoal.target_body_fat != null && `${t("mFat")} ${fmtNum(draftGoal.target_body_fat, 1)}%`, draftGoal.target_muscle_kg != null && `${t("mMuscleShort")} ${fmtNum(draftGoal.target_muscle_kg, 1)} ${t("kg")}`, (mode === "auto" ? earliest : draft.d) && fmtDate(mode === "auto" ? earliest : draft.d, lang)].filter(Boolean).join(" · ")}</div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary" style={{ flex: 1 }} onClick={save} disabled={saving}>{saving ? t("saving") : t("saveGoal")}</button>
            <button className="btn soft" style={{ flex: 1 }} onClick={toSave}>{t("goalReview")}</button>
          </div>
        </div>
      )}
      {!isNew && <GoalProgress onStart={startFrom} />}
      {!isNew && <NewReportCard />}
      {cur && <div className="card-title" style={{ padding: "6px 2px 0" }}>{t("editGoal")}</div>}
      <Seg options={[["date", t("modeDate")], ["auto", t("modeAuto")]]} value={mode} onChange={setMode} label={t("goalTitle")} />

      <div className="card">
        <div className="card-title">{t("yourTargets")}</div>
        <div className="grid2">
          <div className="pair-h">{t("gcStartLbl")}<small>{start === today0 ? t("startNow") : t("startOn", { date: fmtDate(start, lang) })}{isNew && ` ${t("optional")}`}</small></div>
          <div className="pair-h" style={{ color: "var(--accent-text)" }}>{t("gcGoalLbl")}<small>{t("goalTo")}</small></div>
        </div>
        {[["sw", "w", "tWeight", "84"], ["sf", "f", "tFat", "18.5"], ["sm", "m", "tMuscle", "65"]].map(([a, b, label, eg]) => (
          <div className="pair" key={b} role="group" aria-label={t(label)}>
            <span>{t(label)}</span>
            <div className="grid2">
              <div>
                <input className="input" inputMode="decimal" aria-label={`${t(label)} · ${t("gcStartLbl")}`} value={draft[a] ?? opens[a].v} onChange={set(a)} onBlur={() => draft[a] === "" && setDraft((d) => ({ ...d, [a]: null }))} />
                {!own(a) && opens[a].date && opens[a].date !== start && <span className="hint">{t("startRead", { date: fmtDate(opens[a].date, lang) })}</span>}
              </div>
              <div><input className="input" inputMode="decimal" aria-label={`${t(label)} · ${t("gcGoalLbl")}`} value={draft[b]} onChange={set(b)} placeholder={isNew ? "" : eg} /></div>
            </div>
          </div>
        ))}
        <div className="pair" role="group" aria-label={t("date")}>
          <span>{t("date")}</span>
          <div className="grid2">
            <DateInput aria-label={t("tStart")} value={start} max={today0} onChange={set("s")} />
            {mode === "date" ? <DateInput aria-label={t("tDate")} value={draft.d} min={today0} onChange={set("d")} />
              : <span className="input fixed" aria-label={t("tDate")}>{earliest && hasTarget ? fmtDate(earliest, lang) : "—"}</span>}
          </div>
        </div>
        {/* Right under the boxes; while they are on screen and unsaved, it is too */}
        <div ref={saveRef} className={`save-bar${unsaved ? " on" : ""}`}>
          {err && <div className="err" role="alert">{err}</div>}
          <button className={`btn ${cur && !unsaved ? "ghost" : "primary"} lg`} onClick={save} disabled={saving || (!!cur && !unsaved)}>
            {saving ? t("saving") : cur && !unsaved ? <><Icon name="check" size={18} stroke={2.4} />{t("goalIsSaved")}</> : mode === "auto" && earliest ? `${saveLabel} · ${fmtDate(earliest, lang)}` : saveLabel}
          </button>
          {isNew && <div className="small sub">{t("goalNewWipes")}</div>}
          {unsaved && cur && (
            <div className="row between small">
              <span className="sub">{t("goalUnsaved")}</span>
              <button type="button" className="link" style={{ minHeight: 0, padding: 0, flex: "none" }} onClick={undo} disabled={saving}>{t("goalUndo")}</button>
            </div>
          )}
        </div>
        {fresh && (
          <div className="note plain" style={{ flexDirection: "column" }}>
            <span><strong>{t("startFresh", { date: fmtDate(start, lang) })}</strong> {cur && t("startOld")}</span>
            <div className="chips">
              {cur && oldStart && <button type="button" className="chip sm" onClick={() => setDraft((d) => ({ ...d, s: oldStart }))}>{t("startKeep", { date: fmtDate(oldStart, lang) })}</button>}
              {start !== today0 && <button type="button" className="chip sm" onClick={() => setDraft((d) => ({ ...d, s: today0 }))}>{t("startToday")}</button>}
            </div>
          </div>
        )}
        {fit && (fit.ok ? (
          <Note><strong>{t("fitTitle")}</strong> {t("fitText", { w: fmtNum(draftGoal.target_weight, 1), f: fmtNum(draftGoal.target_body_fat, 1), ffm: fmtNum(fit.ffm, 1), m: fmtNum(fit.expected, 1), tm: fmtNum(draftGoal.target_muscle_kg, 1) })}</Note>
        ) : (
          <div className="note warn" style={{ flexDirection: "column" }}>
            <span><strong>{t("misfitTitle")}</strong> {t("misfitText", { w: fmtNum(draftGoal.target_weight, 1), f: fmtNum(draftGoal.target_body_fat, 1), m: fmtNum(fit.expected, 1), tm: fmtNum(draftGoal.target_muscle_kg, 1) })}</span>
            <div className="chips">
              <button className="chip sm" onClick={() => setDraft((d) => ({ ...d, w: String(fit.altWeight) }))}>{t("useV", { v: `${fmtNum(fit.altWeight, 1)} ${t("kg")}` })}</button>
              {fit.altFat > 3 && fit.altFat < 45 && <button className="chip sm" onClick={() => setDraft((d) => ({ ...d, f: String(fit.altFat) }))}>{t("useV", { v: `${fmtNum(fit.altFat, 1)}%` })}</button>}
              <button className="chip sm" onClick={() => setDraft((d) => ({ ...d, m: String(fit.altMuscle) }))}>{t("useV", { v: `${fmtNum(fit.altMuscle, 1)} ${t("kg")}` })}</button>
            </div>
          </div>
        ))}
      </div>

      {mode === "date" && hasTarget && feasDated && (
        <div className="card">
          <div className="card-title">{t("realistic")}</div>
          {["weight", "bodyFat", "muscle"].filter((k) => feasDated[k]).map((k) => (
            <div key={k} className="col" style={{ gap: 4, paddingBottom: 10, borderBottom: "1px solid var(--line)" }}>
              <div className="row between">
                <span className="strong">{t(LABELS[k])}</span>
                {feasDated[k].kind && <span className={`tag ${feasDated[k].kind === "done" ? "ok" : feasDated[k].kind}`}>{t(TAG[feasDated[k].kind])}</span>}
              </div>
              <span className="small sub">{verdictText(k, feasDated[k])}</span>
            </div>
          ))}
          {feasDated.worst !== "ok" && earliest && (
            <>
              <div className="body">{t("suggestDate", { date: fmtDate(earliest, lang, "long") })}</div>
              <button className="btn soft" onClick={() => setDraft((d) => ({ ...d, d: earliest }))}>{t("useDate", { date: fmtDate(earliest, lang) })}</button>
            </>
          )}
        </div>
      )}

      {mode === "auto" && hasTarget && feas && (
        <div className="card">
          <div className="small strong sub">{t("earliest")}</div>
          <div className="num" style={{ fontSize: 42, color: "var(--accent-text)", lineHeight: 1 }}>{fmtDate(earliest, lang, "long")}</div>
          {["weight", "bodyFat", "muscle"].filter((k) => feas.byTarget[k]).map((k) => (
            <div key={k} className="row between small" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
              <span className="row strong" style={{ gap: 7 }}><span className="dot" style={{ background: COLORS[k] }} />{t(LABELS[k])}</span>
              <span className="sub">{fmtDate(feas.byTarget[k], lang)}</span>
            </div>
          ))}
          <div className="small muted">{t("earliestNote")}</div>
        </div>
      )}

      {leaving && (
        <Sheet title={t("goalLeaveTitle")} onClose={() => setLeaving(null)} closeLabel={t("close")} rtl={rtl}>
          {goal && <div className="body sub">{t("goalLeaveText")} {isNew && t("goalNewWipes")}</div>}
          <button className="btn primary lg" onClick={async () => { if (await save()) leave(); }} disabled={saving}>{saving ? t("saving") : saveLabel}</button>
          <button className="btn soft" onClick={() => { setLeaving(null); setTimeout(toSave, 0); }}>{t("goalKeepEditing")}</button>
          <button className="btn ghost" onClick={() => { store.del(draftKey); leave(); }} disabled={saving}>{t("goalLeave")}</button>
        </Sheet>
      )}

      {/* Training plan */}
      {isNew ? null : data.plan ? (
        <div className="card accent">
          <div className="row strong" style={{ color: "var(--accent-text)", fontSize: 15 }}><Icon name="check" size={18} stroke={2.4} />{t("planActiveTitle")}</div>
          <div className="body sub">{t("planSummary", { split: data.plan.splitName?.[lang === "ar" ? 1 : 0], n: data.plan.days.length, m: data.plan.minutes })}{ws ? ` · ${ws.min}–${ws.max} ${t("stSets")}` : ""}</div>
          <button className="btn" onClick={() => setTab("planner")}>{t("planEdit")}</button>
        </div>
      ) : planChoice === "no" ? (
        <div className="card">
          <div className="body sub">{t("planNoText")}</div>
          <button className="btn soft" onClick={() => { store.del("evolve_plan_choice"); setPlanChoice(null); setTab("planner"); }}>{t("planInstead")}</button>
        </div>
      ) : (
        <div className="card accent">
          <div className="row card-title" style={{ gap: 8 }}><Icon name="train" color="var(--accent)" />{t("planQ")}</div>
          <div className="small sub">{t("planQSub")}</div>
          <button className="btn primary" onClick={() => setTab("planner")}>{t("planYes")}</button>
          <button className="btn ghost" onClick={() => { store.set("evolve_plan_choice", "no"); setPlanChoice("no"); }}>{t("planNo")}</button>
        </div>
      )}

      {/* Daily plan */}
      {cur && targets && (
        <div className="card">
          <div className="card-title">{t("planDaily")}</div>
          {targets.kcal ? (
            <>
              <div className="grid2">
                <div className="box" style={{ borderTop: "2px solid var(--accent)" }}>
                  <div className="label">{t("calories")}</div>
                  <div><span className="num" style={{ fontSize: 30 }}>{fmtNum(targets.kcal)}</span> <span className="small muted">{t("kcal")}</span></div>
                  {targets.lock
                    ? <div className="small sub">{t("lockNote", { date: fmtDate(targets.lock.since, lang) })}</div>
                    : <div className="small sub">{t("calMath", { m: fmtNum(targets.maintenance), s: targets.adjust < 0 ? "−" : "+", d: fmtNum(Math.abs(targets.adjust)) })}</div>}
                </div>
                <div className="box" style={{ borderTop: "2px solid var(--muscle)" }}>
                  <div className="label">{t("protein")}</div>
                  <div><span className="num" style={{ fontSize: 30 }}>{fmtNum(targets.protein)}</span> <span className="small muted">{t("g")}</span></div>
                  <div className="small sub">{t(targets.proteinBasis === "ffm" ? "basisFfm" : "basisBw")}</div>
                </div>
              </div>
              {today.live && <div className="small sub">{t("todayIs", { k: fmtNum(today.kcal), why: burnLine(today, t) })}</div>}
              {targets.floorHit && <Note kind="warn" icon="info">{t("floorNote")}</Note>}
              {targets.lock && targets.autoKcal && Math.abs(targets.autoKcal - targets.kcal) >= 50 && (
                <div className="row between small">
                  <span className="muted">{t("lockAuto", { k: fmtNum(targets.autoKcal) })}</span>
                  <button className="link" style={{ minHeight: 0, padding: 0 }} onClick={() => setKcalLock({ ...targets.lock, kcal: targets.autoKcal, shift: 0, since: localISO() })}>{t("lockUse")}</button>
                </div>
              )}
              <button className="btn soft sm" onClick={() => openSheet("weekly", { week: reportPeriod(localISO()) })}>{t("wkOpenGoal")}</button>
              {srcs.length > 0 && <div className="small muted">{t("from", { list: srcs.join(" + ") })}</div>}
            </>
          ) : (
            <>
              <div className="small sub">{t("needProfile")}</div>
              <button className="btn soft" onClick={() => openSheet("profile")}>{t("addProfile")}</button>
            </>
          )}
        </div>
      )}

      {/* Coach */}
      {cur && tips?.length > 0 && (
        <div className="card warn">
          <div className="row strong" style={{ color: "var(--accent-text)", gap: 7 }}><Icon name="bolt" size={16} />{t("coach")}</div>
          {tips.map((tip) => (
            <div key={tip.key} className="body" style={{ color: "var(--text2)" }}>
              {tip.key === "rescan" && tip.params.days == null ? t("tip_rescanNone") : t(`tip_${tip.key}`, { ...tip.params, rate: tip.params.rate != null ? fmtNum(tip.params.rate, 2) : "" })}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
