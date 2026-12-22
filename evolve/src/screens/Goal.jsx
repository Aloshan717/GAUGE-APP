// Goal: targets, is it realistic, give-me-the-date, daily calories/protein, coach, plan.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../ctx.js";
import { Icon, Seg, Field, Note, DateInput, Sheet } from "../ui.jsx";
import { fmtDate, fmtNum, burnLine } from "../lib/i18n.js";
import { store } from "../lib/api.js";
import { coerceNumber, goalMuscleKg, musclePercent, goalStartDate, goalTracks } from "../lib/core.js";
import { feasibility, consistency, goalDirection, localISO } from "../lib/body.js";
import { weeklySets } from "../lib/plan.js";
import { reportPeriod } from "../lib/weekly.js";
import { NewReportCard } from "../sheets/Weekly.jsx";
import GoalProgress from "./GoalProgress.jsx";

const TAG = { ok: "tagOk", warn: "tagWarn", bad: "tagBad", done: "tagDone" };
const num = (s) => { const n = coerceNumber(s); return n == null ? null : n; };

export default function Goal() {
  const { t, lang, data, derived, user, saveGoal, toast, rtl, setTab, leaveRef, openSheet, setKcalLock } = useApp();
  const { body, targets, maint, tips } = derived;
  const today = derived.targetOn(localISO());   // today's target: your burn so far with your goal's deficit
  const goal = data.goal;
  const profile = data.profile || {};

  const fromGoal = () => ({
    w: goal?.target_weight != null ? String(goal.target_weight) : "",
    f: goal?.target_body_fat != null ? String(goal.target_body_fat) : "",
    m: goalMuscleKg(goal, body.weight) != null ? String(goalMuscleKg(goal, body.weight)) : "",
    d: goal?.target_date || "",
    s: "",   // start date, once you pick one yourself
  });
  // Numbers you typed but haven't saved wait here, so leaving the page doesn't lose them.
  const draftKey = `evolve_goaldraft_${user?.id}`, goalId = goal?.id ?? null;
  const kept = () => { const k = store.json(draftKey); return k?.draft && k.goalId === goalId ? k : null; };
  const [draft, setDraft] = useState(() => kept()?.draft || fromGoal());
  const [mode, setMode] = useState(() => kept()?.mode || "date");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [planChoice, setPlanChoice] = useState(() => store.get("evolve_plan_choice"));
  const [restored, setRestored] = useState(() => !!kept());   // the app was closed before saving
  const reset = () => { const k = kept(); setDraft(k?.draft || fromGoal()); setMode(k?.mode || "date"); setRestored(!!k); };
  useEffect(() => { reset(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [goalId]);

  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const draftGoal = useMemo(() => ({
    target_weight: num(draft.w), target_body_fat: num(draft.f), target_muscle_kg: num(draft.m),
    target_date: mode === "date" ? draft.d || null : null,
  }), [draft, mode]);
  const feas = feasibility({ goal: { ...draftGoal, target_date: draftGoal.target_date || "2999-01-01" }, body, profile });
  const feasDated = draftGoal.target_date ? feasibility({ goal: draftGoal, body, profile }) : null;
  const fit = consistency({ goal: draftGoal, body });
  const hasTarget = draftGoal.target_weight != null || draftGoal.target_body_fat != null || draftGoal.target_muscle_kg != null;
  const earliest = feas?.earliest;

  // A changed goal is a new goal: it starts today unless you pick another day, and
  // readings from before its start no longer count. An untouched one keeps its start.
  const today0 = localISO(), oldStart = goalStartDate(goal);
  const was = fromGoal();
  const changed = !goal || ["w", "f", "m"].some((k) => num(draft[k]) !== num(was[k])) || (mode === "auto" ? earliest : draft.d) !== was.d;
  const start = draft.s || (changed ? today0 : oldStart || today0);
  const fresh = start !== (oldStart || today0);
  const unsaved = goal ? changed || fresh : hasTarget;
  useEffect(() => {
    if (unsaved) store.setJson(draftKey, { goalId, draft, mode });
    else if (kept()) store.del(draftKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unsaved, draft, mode]);
  const undo = () => { store.del(draftKey); setErr(""); reset(); };

  // Leaving with an unsaved goal asks first.
  const [leaving, setLeaving] = useState(null);
  const saveRef = useRef(null);
  const toSave = () => saveRef.current?.scrollIntoView({ block: "center" });
  useEffect(() => { leaveRef.current = unsaved ? setLeaving : null; return () => { leaveRef.current = null; }; }, [unsaved, leaveRef]);
  const leave = () => { leaveRef.current = null; setTab(leaving); window.scrollTo(0, 0); };
  const from = useMemo(() => {
    if (!fresh) return "";
    const tr = goalTracks({ goal: { ...draftGoal, start_date: start, created_at: today0 }, weights: data.weights, scans: data.inbody });
    return [["mWeight", tr.weight, ` ${t("kg")}`], ["mFat", tr.bodyFat, "%"], ["mMuscleShort", tr.muscle, ` ${t("kg")}`]].filter(([, x]) => x.start != null).map(([k, x, u]) => `${t(k)} ${fmtNum(x.start, 1)}${u}`).join(" · ");
  }, [fresh, start, today0, draftGoal, data.weights, data.inbody, t]);

  const fail = (msg) => { setErr(msg); setLeaving(null); setTimeout(toSave, 0); return false; };
  const save = async () => {   // true once the new goal is in use
    setErr("");
    if (!hasTarget) return fail(t("goalNeedOne"));
    const date = mode === "auto" ? earliest : draft.d;
    if (!date || date <= localISO()) return fail(t("goalNeedDate"));
    if (start > localISO()) return fail(t("goalStartLate"));
    setSaving(true);
    const dir = goalDirection({ ...draftGoal, target_date: date }, body);
    const tw = draftGoal.target_weight, tm = draftGoal.target_muscle_kg;
    const { error } = await saveGoal({
      goal_type: dir === "lose" ? "cut" : dir === "gain" ? "build" : "recomp",
      start_date: start,
      target_date: date,
      target_weight: tw,
      target_body_fat: draftGoal.target_body_fat,
      target_muscle_kg: tm,
      target_muscle: tm != null ? musclePercent(tm, "kg", tw || body.weight) : null,
    });
    setSaving(false);
    if (error) return fail(error);
    store.del(draftKey);
    setMode("date");
    toast(t("goalSaved", { date: fmtDate(start, lang) }));
    window.scrollTo(0, 0);   // the new goal's progress starts at the top
    return true;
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

  return (
    <>
      <div className="screen-head"><div className="sub">{t("goalSub")}</div><h1>{t("goalTitle")}</h1></div>
      {restored && unsaved && (
        <div className="card accent">
          <div className="strong">{t("goalDraftTitle")}</div>
          <div className="small sub">{[draftGoal.target_weight != null && `${t("mWeight")} ${fmtNum(draftGoal.target_weight, 1)} ${t("kg")}`, draftGoal.target_body_fat != null && `${t("mFat")} ${fmtNum(draftGoal.target_body_fat, 1)}%`, draftGoal.target_muscle_kg != null && `${t("mMuscleShort")} ${fmtNum(draftGoal.target_muscle_kg, 1)} ${t("kg")}`, (mode === "auto" ? earliest : draft.d) && fmtDate(mode === "auto" ? earliest : draft.d, lang)].filter(Boolean).join(" · ")}</div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary" style={{ flex: 1 }} onClick={save} disabled={saving}>{saving ? t("saving") : t("saveGoal")}</button>
            <button className="btn soft" style={{ flex: 1 }} onClick={toSave}>{t("goalReview")}</button>
          </div>
        </div>
      )}
      <GoalProgress />
      <NewReportCard />
      {goal && <div className="card-title" style={{ padding: "6px 2px 0" }}>{t("editGoal")}</div>}
      <Seg options={[["date", t("modeDate")], ["auto", t("modeAuto")]]} value={mode} onChange={setMode} label={t("goalTitle")} />

      <div className="card">
        <div className="card-title">{t("yourTargets")}</div>
        <div className="grid2">
          <Field label={t("tWeight")} hint={body.weight != null ? t("nowV", { v: fmtNum(body.weight, 1) }) : null}>
            <input className="input" inputMode="decimal" value={draft.w} onChange={set("w")} placeholder="84" />
          </Field>
          <Field label={t("tFat")} hint={body.bodyFat != null ? t("nowV", { v: `${fmtNum(body.bodyFat, 1)}%` }) : null}>
            <input className="input" inputMode="decimal" value={draft.f} onChange={set("f")} placeholder="18.5" />
          </Field>
          <Field label={t("tMuscle")} span={mode === "date"} hint={body.muscleKg != null ? t("nowV", { v: fmtNum(body.muscleKg, 1) }) : null}>
            <input className="input" inputMode="decimal" value={draft.m} onChange={set("m")} placeholder="65" />
          </Field>
          <Field label={t("tStart")}><DateInput value={start} max={today0} onChange={set("s")} /></Field>
          {mode === "date" && <Field label={t("tDate")}><DateInput value={draft.d} min={today0} onChange={set("d")} /></Field>}
        </div>
        {/* Right under the boxes; while they are on screen and unsaved, it is too */}
        <div ref={saveRef} className={`save-bar${unsaved ? " on" : ""}`}>
          {err && <div className="err" role="alert">{err}</div>}
          <button className={`btn ${goal && !unsaved ? "ghost" : "primary"} lg`} onClick={save} disabled={saving || (!!goal && !unsaved)}>
            {saving ? t("saving") : goal && !unsaved ? <><Icon name="check" size={18} stroke={2.4} />{t("goalIsSaved")}</> : mode === "auto" && earliest ? `${t("saveGoal")} · ${fmtDate(earliest, lang)}` : t("saveGoal")}
          </button>
          {unsaved && goal && (
            <div className="row between small">
              <span className="sub">{t("goalUnsaved")}</span>
              <button type="button" className="link" style={{ minHeight: 0, padding: 0, flex: "none" }} onClick={undo} disabled={saving}>{t("goalUndo")}</button>
            </div>
          )}
        </div>
        {fresh && (
          <div className="note plain" style={{ flexDirection: "column" }}>
            <span><strong>{t("startFresh", { date: fmtDate(start, lang) })}</strong> {from && t("startFrom", { list: from })} {goal && t("startOld")}</span>
            <div className="chips">
              {goal && oldStart && <button type="button" className="chip sm" onClick={() => setDraft((d) => ({ ...d, s: oldStart }))}>{t("startKeep", { date: fmtDate(oldStart, lang) })}</button>}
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
          {goal && <div className="body sub">{t("goalLeaveText")}</div>}
          <button className="btn primary lg" onClick={async () => { if (await save()) leave(); }} disabled={saving}>{saving ? t("saving") : t("saveGoal")}</button>
          <button className="btn soft" onClick={() => { setLeaving(null); setTimeout(toSave, 0); }}>{t("goalKeepEditing")}</button>
          <button className="btn ghost" onClick={() => { store.del(draftKey); leave(); }} disabled={saving}>{t("goalLeave")}</button>
        </Sheet>
      )}

      {/* Training plan */}
      {data.plan ? (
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
      {goal && targets && (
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
      {goal && tips?.length > 0 && (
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
