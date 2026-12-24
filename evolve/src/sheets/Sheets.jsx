// Bottom sheets: log menu and the small forms. One open at a time.
import React, { useState } from "react";
import { useApp } from "../ctx.js";
import { Sheet, Field, Seg, Chips, Icon, Note, DateInput } from "../ui.jsx";
import { sb } from "../lib/api.js";
import { fmtDate, fmtNum } from "../lib/i18n.js";
import { coerceNumber } from "../lib/core.js";
import { localISO, addDays, dayRow } from "../lib/body.js";
import ScanForm from "./ScanForm.jsx";
import { Account, InviteForm, ProfileForm } from "./Account.jsx";
import SwapSheet from "./Swap.jsx";
import Setup from "./Setup.jsx";
import AddExercise from "./AddExercise.jsx";
import WatchSync from "./WatchSync.jsx";
import { myMeals, saveMeal, deleteMeal, usedMeal } from "../lib/meals.js";
import { itemsFor, addItem, removeItem } from "../lib/foodlog.js";
import Entries from "./Entries.jsx";
import FoodLog from "./FoodLog.jsx";
import ExerciseInfo from "./ExerciseInfo.jsx";
import Summary from "./Summary.jsx";
import Weekly from "./Weekly.jsx";
import Weeks from "./Weeks.jsx";
import Reading from "./Reading.jsx";
import Move from "./Move.jsx";
import { readingProblem } from "../lib/readings.js";

function DayPicker({ value, onChange }) {
  const { t } = useApp();
  const today = localISO(), yest = addDays(today, -1);
  return (
    <div className="grid2" style={{ gridTemplateColumns: "auto auto minmax(0,1fr)", alignItems: "center" }}>
      <button type="button" className="chip sm" aria-pressed={value === today} onClick={() => onChange(today)}>{t("today")}</button>
      <button type="button" className="chip sm" aria-pressed={value === yest} onClick={() => onChange(yest)}>{t("yesterday")}</button>
      <DateInput className="sm" value={value} max={today} onChange={(e) => onChange(e.target.value || today)} aria-label={t("date")} />
    </div>
  );
}

// The + button (and Home's "+ Add"): only what you add by hand. (Weigh-ins live in
// Body, workouts in Train, the watch's burn in Account → Apple Watch.)
function LogMenu() {
  const { t, rtl, openSheet } = useApp();
  const items = [
    ["kcal", "tFuel", "tFuelSub", () => openSheet("fuel", { fromLog: true })],
    ["cm", "tMeasure", "tMeasureSub", () => openSheet("measure", { fromLog: true })],
    ["IB", "tScan", "tScanSub", () => openSheet("scan", { fromLog: true })],
  ];
  return (
    <div className="add-list">
      {items.map(([badge, title, sub, fn], i) => (
        <button key={title} type="button" className={`add-row${i === 0 ? " hl" : ""}`} onClick={fn}>
          <span className="badge">{badge}</span>
          <span className="grow col" style={{ gap: 2, alignItems: "flex-start" }}><span className="t">{t(title)}</span><span className="s">{t(sub)}</span></span>
          <Icon name="next" size={18} flip={rtl} color="var(--muted)" />
        </button>
      ))}
    </div>
  );
}

function WeighForm() {
  const { t, user, refresh, savedReading, readingAt, closeSheet, toast } = useApp();
  const [w, setW] = useState("");
  const [date, setDate] = useState(localISO());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    const v = coerceNumber(w), bad = readingProblem({ weight: v });
    setErr(bad ? t(bad) : "");
    if (bad) return;
    setBusy(true);
    const { error } = await sb.insert("weight_entries", { user_id: user.id, date, weight: v, ...readingAt() }, { optional: ["created_at"] });
    setBusy(false);
    if (error) return;
    await refresh(); toast(savedReading(date)); closeSheet();
  };
  return (
    <>
      <Field label={t("weightKg")}><input className="input" inputMode="decimal" autoFocus value={w} onChange={(e) => setW(e.target.value)} placeholder="85.1" /></Field>
      <Field label={t("date")}><DayPicker value={date} onChange={setDate} /></Field>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn primary lg" onClick={save} disabled={busy || !coerceNumber(w)}>{busy ? t("saving") : t("save")}</button>
      <div className="small muted">{t("weighTip")}</div>
    </>
  );
}

function MeasureForm() {
  const { t, user, refresh, closeSheet, toast } = useApp();
  const keys = ["waist", "chest", "hips", "arms", "thighs"];
  const [f, setF] = useState({});
  const [date, setDate] = useState(localISO());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    const row = { user_id: user.id, date };
    keys.forEach((k) => { row[k] = coerceNumber(f[k]) || 0; });
    if (!keys.some((k) => row[k] > 0)) { setErr(t("needValue")); return; }
    setBusy(true);
    const { error } = await sb.insert("measurements", row);
    setBusy(false);
    if (error) return;
    await refresh(); toast(t("saved")); closeSheet();
  };
  return (
    <>
      <div className="grid2">
        {keys.map((k) => (
          <Field key={k} label={`${t(k)} (${t("cm")})`}><input className="input" inputMode="decimal" value={f[k] || ""} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} /></Field>
        ))}
        <Field label={t("date")} span><DayPicker value={date} onChange={setDate} /></Field>
      </div>
      {err && <div className="err">{err}</div>}
      <button className="btn primary lg" onClick={save} disabled={busy}>{busy ? t("saving") : t("save")}</button>
      <div className="small muted">{t("measureTip")}</div>
    </>
  );
}

// Your saved meals: one tap adds one (with Undo); "Edit" removes them.
export function MealChips({ date, onAdded, limit }) {
  const { t, changeDay, refresh, toast } = useApp();
  const [, setRev] = useState(0);
  const meals = myMeals();            // read fresh each time: a meal saved in the sheet shows up right away
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!meals.length) return null;
  const add = async (meal) => {
    if (busy) return;
    setBusy(true);
    const { error } = await changeDay(date, (d) => ({ kcal: d.kcal + (meal.kcal || 0), protein: d.protein + (meal.protein || 0) }));
    setBusy(false);
    if (error) return;
    usedMeal(meal.name);
    const itemId = addItem(date, { kcal: meal.kcal, protein: meal.protein, name: meal.name });
    refresh();
    // Undo takes out the entry as it is by then (it may have been corrected or deleted meanwhile).
    toast(t("mealAdded", { name: meal.name }), { label: t("undo"), run: async () => {
      const it = itemsFor(date).find((x) => x.id === itemId);
      if (!it || (await changeDay(date, (d) => ({ kcal: d.kcal - it.kcal, protein: d.protein - it.protein }))).error) return;
      removeItem(date, itemId); refresh();
    } });
    onAdded?.();
  };
  const shown = limit ? meals.slice(0, limit) : meals;
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row between">
        <span className="label" style={{ margin: 0 }}>{t("myMeals")}</span>
        {!limit && <button className="link" style={{ minHeight: 0, padding: 0 }} onClick={() => setEdit((e) => !e)}>{edit ? t("done") : t("edit")}</button>}
      </div>
      <div className="meal-chips">
        {shown.map((m) => (
          <button key={m.name} type="button" className="meal-chip" disabled={busy} onClick={() => (edit ? null : add(m))} aria-label={`${t("add")} ${m.name}`}>
            <span className="n">{m.name}</span>
            <span className="k">{m.kcal ? `${m.kcal} ${t("kcal")}` : ""}{m.kcal && m.protein ? " · " : ""}{m.protein ? `${m.protein} ${t("g")}` : ""}</span>
            {edit && <span className="x" role="button" aria-label={`${t("del")} ${m.name}`} onClick={(e) => { e.stopPropagation(); deleteMeal(m.name); setRev((r) => r + 1); }}><Icon name="close" size={12} stroke={3} /></span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function FuelForm({ ctx }) {
  const { t, data, derived, changeDay, refresh, closeSheet, openSheet, toast } = useApp();
  const [date, setDate] = useState(ctx?.date || localISO());
  const [mode, setMode] = useState("add");
  const [k, setK] = useState("");
  const [p, setP] = useState("");
  const [asMeal, setAsMeal] = useState(false);
  const [mealName, setMealName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [, setRev] = useState(0);
  const row = dayRow(data.days, date) || {};
  const curK = coerceNumber(row.kcal_in) || 0, curP = coerceNumber(row.protein_g) || 0;
  const tg = derived.targets;
  const save = async () => {
    const dk = coerceNumber(k), dp = coerceNumber(p);
    if (dk == null && dp == null) return;
    setBusy(true); setErr("");
    const next = await changeDay(date, (d) => (mode === "add" ? { kcal: d.kcal + (dk || 0), protein: d.protein + (dp || 0) } : { kcal: dk ?? d.kcal, protein: dp ?? d.protein }));
    setBusy(false);
    if (next.error) { setErr(next.error); return; }
    if (asMeal && mealName.trim() && mode === "add") saveMeal({ name: mealName, kcal: dk || 0, protein: dp || 0 });
    addItem(date, mode === "add"
      ? { kcal: dk || 0, protein: dp || 0, name: asMeal ? mealName : "" }
      : { kcal: next.kcal, protein: next.protein, kind: "set", was: next.was });
    refresh(); toast(asMeal && mealName.trim() && mode === "add" ? t("mealSaved", { name: mealName.trim() }) : t("saved"));
    if (ctx?.backTo) openSheet(ctx.backTo.name, ctx.backTo.opts); else closeSheet();
  };
  return (
    <>
      <div className="small sub">{t("fuelIntro")}</div>
      {ctx?.entries && <Entries date={date} />}
      <MealChips date={date} onAdded={() => setRev((r) => r + 1)} />
      <Seg options={[["add", t("modeAdd")], ["set", t("modeSet")]]} value={mode} onChange={setMode} label={t("fuelSheet")} />
      <div className="grid2">
        <Field label={t("fieldKcal")}><input className="input" inputMode="numeric" value={k} onChange={(e) => setK(e.target.value)} placeholder={mode === "set" && curK ? String(curK) : "650"} /></Field>
        <Field label={t("fieldProtein")}><input className="input" inputMode="numeric" value={p} onChange={(e) => setP(e.target.value)} placeholder={mode === "set" && curP ? String(curP) : "45"} /></Field>
      </div>
      {mode === "add" && (
        <>
          <button type="button" className="chip sm" aria-pressed={asMeal} onClick={() => setAsMeal((x) => !x)} style={{ alignSelf: "flex-start" }}>★ {t("saveAsMeal")}</button>
          {asMeal && <input className="input" value={mealName} onChange={(e) => setMealName(e.target.value)} placeholder={t("mealNamePh")} aria-label={t("mealNamePh")} />}
        </>
      )}
      <Field label={t("forDay")}><DayPicker value={date} onChange={setDate} /></Field>
      <div className="small muted">{t("soFar", { k: fmtNum(curK), p: fmtNum(curP) })}{tg?.kcal ? ` · ${t("targetsLine", { k: fmtNum(derived.targetOn(date).kcal), p: fmtNum(tg.protein) })}` : ""}</div>
      <button className="btn primary lg" onClick={save} disabled={busy}>{busy ? t("saving") : t("save")}</button>
      {err && <div className="err" role="alert">{err}</div>}
      {!ctx?.entries && <Entries date={date} />}
      <button className="link" style={{ alignSelf: "center" }} onClick={() => openSheet("foodlog")}>{t("flOpen")}</button>
    </>
  );
}

function BurnForm({ ctx }) {
  const { t, lang, data, refresh, closeSheet, toast, user, openSheet } = useApp();
  const [date, setDate] = useState(ctx?.date || addDays(localISO(), -1));
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const lastWatch = (data.days || []).filter((d) => d.burn_source === "watch" && d.burn_kcal).map((d) => d.date).sort().pop();
  const hasKey = !!data.profile?.sync_key_hash;
  const row = dayRow(data.days, date) || {};
  const save = async () => {
    const n = coerceNumber(v);
    if (!n || n < 300 || n > 12000) return;
    setBusy(true);
    // Only the burn columns: an upsert leaves the day's calories and protein as they are.
    const { error } = await sb.upsert("ev_days", { user_id: user.id, date, burn_kcal: Math.round(n), burn_source: "manual", updated_at: new Date().toISOString() }, "user_id,date");
    setBusy(false);
    if (error) return;
    await refresh(); toast(t("saved")); closeSheet();
  };
  return (
    <>
      {lastWatch && lastWatch < addDays(localISO(), -1) ? <Note kind="warn" icon="info">{t("autoStale", { date: fmtDate(lastWatch, lang) })}</Note>
        : lastWatch ? <Note>{t("autoOn", { date: fmtDate(lastWatch, lang) })}</Note>
        : hasKey ? <Note kind="plain" icon="watch">{t("autoWaiting")}</Note>
        : <Note kind="plain" icon="watch">{t("autoOff")}</Note>}
      {ctx?.backTo?.name !== "sync" && <button className="btn soft" onClick={() => openSheet("sync", { fromLog: true })}>{lastWatch && lastWatch < addDays(localISO(), -1) ? t("fixSync") : t("setupSync")}</button>}
      <div className="divider" />
      <Field label={t("manualBurn")}><input className="input" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} placeholder={row.burn_kcal ? String(row.burn_kcal) : "2780"} /></Field>
      <Field label={t("forDay")}><DayPicker value={date} onChange={setDate} /></Field>
      <button className="btn primary lg" onClick={save} disabled={busy || !coerceNumber(v)}>{busy ? t("saving") : t("save")}</button>
      <div className="small muted">{t("burnWhere")}</div>
    </>
  );
}

const TITLES = {
  log: "logTitle", weigh: "weighTitle", measure: "measureTitle", fuel: "fuelSheet", burn: "burnSheet", sync: "syncTitle",
  scan: "scanTitle", account: "accountSheet", invite: "inviteTitle", profile: "profileTitle", swap: "swapSheet", setup: "setupTitle", addEx: "addExTitle", exInfo: "exInfoTitle", summary: "sumTitle", weekly: "wkTitle", weeks: "wksTitle", foodlog: "flTitle", reading: "rdTitle", move: "moveTitle",
};

export default function Sheets() {
  const { t, lang, sheet, closeSheet, openSheet, rtl } = useApp();
  if (!sheet) return null;
  const back = sheet.fromLog ? () => openSheet(sheet.name === "sync" ? "burn" : "log")
    : sheet.fromAccount ? () => openSheet("account")
    : sheet.backTo ? () => openSheet(sheet.backTo.name, sheet.backTo.opts)
    : null;
  const body = {
    log: <LogMenu />, weigh: <WeighForm />, measure: <MeasureForm />, fuel: <FuelForm ctx={sheet} key={sheet.date || "today"} />, burn: <BurnForm ctx={sheet} key={sheet.date || "yesterday"} />, sync: <WatchSync />,
    scan: <ScanForm />, account: <Account />, invite: <InviteForm />, profile: <ProfileForm />, swap: <SwapSheet ctx={sheet} />, setup: <Setup />, addEx: <AddExercise ctx={sheet} />, exInfo: <ExerciseInfo ctx={sheet} />, summary: <Summary ctx={sheet} />, weekly: <Weekly ctx={sheet} key={sheet.week?.key || "latest"} />, weeks: <Weeks />, foodlog: <FoodLog />, reading: <Reading ctx={sheet} key={sheet.date} />, move: <Move key={sheet.back ? "back" : "go"} />,
  }[sheet.name];
  return (
    <Sheet title={t(TITLES[sheet.name] || "logTitle", { date: fmtDate(sheet.date, lang) })} onClose={closeSheet} onBack={back} closeLabel={t("close")} backLabel={t("back")} rtl={rtl}>
      {body}
    </Sheet>
  );
}

export { DayPicker, Chips };
