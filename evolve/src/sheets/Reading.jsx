// One day's reading, opened from the goal's list or from Body: correct its numbers or its
// day, delete it, or start the goal from it.
import React, { useMemo, useState } from "react";
import { useApp } from "../ctx.js";
import { Field, DateInput, Note } from "../ui.jsx";
import { fmtDate, fmtNum, joinList } from "../lib/i18n.js";
import { coerceNumber, dayReadings } from "../lib/core.js";
import { localISO } from "../lib/body.js";
import { KEYS } from "../lib/goalview.js";
import { changeReading, deleteReading, readingProblem } from "../lib/readings.js";

const str = (v, digits) => (v == null ? "" : String(+Number(v).toFixed(digits)));

export default function Reading({ ctx }) {
  const { t, lang, user, data, derived, refresh, closeSheet, toast, savedReading } = useApp();
  const from = ctx.onStart ? data.mine : data;   // opened from the goal: only what the goal counts
  const list = useMemo(() => dayReadings(from.weights, from.inbody), [from]);
  const [r] = useState(() => list.find((x) => x.date === ctx.date));   // as it was when opened
  const [f, setF] = useState(() => ({ date: r?.date, w: str(r?.weight, 2), f: str(r?.bodyFat, 1), m: str(r?.muscle, 1) }));
  const [busy, setBusy] = useState("");
  const [sure, setSure] = useState(false);
  const [err, setErr] = useState("");
  const [left, setLeft] = useState(null);    // the correction is saved, but these old rows are still there
  if (!r) return <div className="body sub">{t("rdGone")}</div>;

  const set = (k) => (e) => { setErr(""); setF((x) => ({ ...x, [k]: e.target.value })); };
  const weight = coerceNumber(f.w), bodyFat = coerceNumber(f.f), muscleKg = coerceNumber(f.m);
  const changed = f.date !== r.date || f.w !== str(r.weight, 2) || f.f !== str(r.bodyFat, 1) || f.m !== str(r.muscle, 1);
  const there = f.date !== r.date ? list.find((x) => x.date === f.date) : null;   // that day already has a reading
  const starts = data.goal && KEYS.every((k) => { const has = { weight: r.weight, bodyFat: r.bodyFat, muscle: r.muscle }[k]; return has == null || derived.tracks[k]?.points[0]?.date === r.date; });

  const run = async (name, work, done) => {
    setErr(""); setBusy(name);
    const res = await work();
    if (res?.left) { setLeft(res.left); await refresh(); }
    if (res?.error) { setBusy(""); setSure(false); setErr(res.left ? "" : res.error); return; }
    await done?.();
    closeSheet();
  };
  const saved = async () => { await refresh(); toast(savedReading(f.date)); };
  const save = () => {
    const bad = f.date ? readingProblem({ weight, bodyFat, muscleKg }) : "rdNeedDate";
    if (bad) { setErr(t(bad)); return; }
    // On the same day the new reading covers the old one on every screen, deleted or not.
    const covers = f.date === r.date && (r.bodyFat == null || bodyFat != null) && (r.muscle == null || muscleKg != null);
    run("save", async () => {
      const res = await changeReading({ userId: user.id, rows: [...r.rows, ...(there?.rows || [])], savedAt: Math.max(r.savedAt || 0, there?.savedAt || 0), date: f.date, weight, bodyFat, muscleKg });
      return res.left && covers ? { error: null } : res;
    }, saved);
  };
  const remove = () => run("del", () => deleteReading(r.rows), async () => { await refresh(); toast(t("deleted")); });

  if (left) return (
    <>
      <Note kind="warn" icon="info">{t("rdLeft", { date: fmtDate(r.date, lang) })}</Note>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn primary lg" onClick={() => run("left", () => deleteReading(left), saved)} disabled={!!busy}>{busy ? t("deleting") : t("rdLeftDel")}</button>
    </>
  );
  return (
    <>
      <div className="grid2">
        <Field label={t("date")}><DateInput value={f.date} max={localISO()} onChange={set("date")} /></Field>
        <Field label={t("tWeight")}><input className="input" inputMode="decimal" value={f.w} onChange={set("w")} /></Field>
        <Field label={t("tFat")}><input className="input" inputMode="decimal" value={f.f} onChange={set("f")} placeholder="—" /></Field>
        <Field label={t("tMuscle")}><input className="input" inputMode="decimal" value={f.m} onChange={set("m")} placeholder="—" /></Field>
      </div>
      {r.copyOf.length > 0 && <Note kind="plain" icon="info">{t("rdCopy", { list: joinList(r.copyOf.map((d) => fmtDate(d, lang)), t) })}</Note>}
      {there && <Note kind="warn" icon="info">{t("rdReplace", { date: fmtDate(there.date, lang), v: [`${fmtNum(there.weight, 1)} ${t("kg")}`, there.bodyFat != null && `${fmtNum(there.bodyFat, 1)}%`, there.muscle != null && `${fmtNum(there.muscle, 1)} ${t("kg")}`].filter(Boolean).join(" · ") })}</Note>}
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn primary lg" onClick={save} disabled={!changed || !!busy}>{busy === "save" ? t("saving") : t("save")}</button>
      {ctx.onStart && !changed && (starts
        ? <Note>{t("rdIsStart")}</Note>
        : <button className="btn soft" onClick={() => run("start", () => ctx.onStart(r.date))} disabled={!!busy}>{busy === "start" ? t("saving") : t("rdStart")}</button>)}
      {sure ? (
        <div className="grid2">
          <button className="btn danger" onClick={remove} disabled={!!busy}>{busy === "del" ? t("deleting") : t("rdDelYes")}</button>
          <button className="btn" onClick={() => setSure(false)} disabled={!!busy}>{t("cancel")}</button>
        </div>
      ) : <button className="btn ghost" onClick={() => { setErr(""); setSure(true); }} disabled={!!busy}>{t("rdDel")}</button>}
    </>
  );
}
