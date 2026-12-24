// What you logged on a day, entry by entry. Tap one to correct its numbers or delete it;
// the day's totals (and everything that follows from them) move by the difference.
import React, { useState } from "react";
import { useApp } from "../ctx.js";
import { Field, Icon } from "../ui.jsx";
import { fmtDate, fmtNum } from "../lib/i18n.js";
import { coerceNumber } from "../lib/core.js";
import { dayRow } from "../lib/body.js";
import { itemsFor, updateItem, removeItem } from "../lib/foodlog.js";

function EditEntry({ date, it, onDone }) {
  const { t, changeDay, refresh, toast } = useApp();
  const [f, setF] = useState({ k: String(it.kcal), p: String(it.protein), name: it.name || "" });
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const num = (s) => { const n = s.trim() ? coerceNumber(s) : 0; return n == null ? null : Math.max(0, Math.round(n)); };
  const kcal = num(f.k), protein = num(f.p), name = f.name.trim();
  const same = kcal === it.kcal && protein === it.protein && name === (it.name || "");
  // The day first; the entry changes only once the server has the new total.
  const apply = async (dk, dp, then, msg) => {
    setBusy(true); setErr("");
    const { error } = dk || dp ? await changeDay(date, (d) => ({ kcal: d.kcal + dk, protein: d.protein + dp })) : { error: null };
    if (error) { setBusy(false); setErr(error); return; }
    then(); refresh(); toast(msg); onDone();
  };
  const save = () => apply(kcal - it.kcal, protein - it.protein, () => updateItem(date, it.id, { kcal, protein, name }), t("saved"));
  const back = it.was || { kcal: 0, protein: 0 };   // deleting "the day's total" brings back what it replaced
  const del = () => (armed ? apply(back.kcal - it.kcal, back.protein - it.protein, () => removeItem(date, it.id), t("flRemoved")) : setArmed(true));
  return (
    <div className="fl-edit">
      <div className="grid2">
        <Field label={t("fieldKcal")}><input className="input" inputMode="numeric" value={f.k} onChange={set("k")} /></Field>
        <Field label={t("fieldProtein")}><input className="input" inputMode="numeric" value={f.p} onChange={set("p")} /></Field>
      </div>
      {it.kind !== "set" && <Field label={t("flName")}><input className="input" value={f.name} onChange={set("name")} placeholder={t("flNamePh")} maxLength={60} /></Field>}
      {back.kcal > 0 && <div className="small muted">{t("flSetBack", { k: fmtNum(back.kcal) })}</div>}
      {err && <div className="err" role="alert">{err}</div>}
      <button type="button" className="btn primary" onClick={save} disabled={busy || same || kcal == null || protein == null || !(kcal || protein)}>{busy ? t("saving") : t("flSaveEdit")}</button>
      <div className="grid2">
        <button type="button" className="btn ghost" onClick={onDone} disabled={busy}>{t("cancel")}</button>
        <button type="button" className={`btn ${armed ? "danger" : "ghost"}`} onClick={del} onBlur={() => setArmed(false)} disabled={busy}><Icon name="trash" size={16} />{armed ? t("delQ") : t("del")}</button>
      </div>
    </div>
  );
}

// total: the day's sum on top instead of its date. empty: what to say when nothing was
// logged (left out: the list isn't shown then).
export default function Entries({ date, total: showTotal, empty }) {
  const { t, lang, data } = useApp();
  const [open, setOpen] = useState(null);
  const row = dayRow(data.days, date) || {}, total = coerceNumber(row.kcal_in) || 0;
  const items = itemsFor(date);   // read fresh each time: an entry made elsewhere shows up right away
  const earlier = Math.max(0, total - items.reduce((a, x) => a + x.kcal, 0));   // logged on another phone, or before entries were kept
  const time = (ms) => new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en-GB", { hour: "numeric", minute: "2-digit" }).format(new Date(ms));
  if (!items.length && !earlier) return empty ? <div className="small sub">{empty}</div> : null;
  return (
    <div className="fl-items">
      <div className="row between"><span className="label" style={{ margin: 0 }}>{showTotal ? t("flSum", { k: fmtNum(total), p: fmtNum(coerceNumber(row.protein_g) || 0) }) : t("flEntries", { date: fmtDate(date, lang) })}</span>{items.length > 0 && <span className="small muted">{t("flTapEdit")}</span>}</div>
      {items.map((it) => (it.id === open ? <EditEntry key={it.id} date={date} it={it} onDone={() => setOpen(null)} /> : (
        <button key={it.id} type="button" className="fl-item" onClick={() => setOpen(it.id)} aria-label={`${t("edit")}: ${it.name || t(it.kind === "set" ? "flSetTo" : "flAdded")}, ${fmtNum(it.kcal)} ${t("kcal")}`}>
          <span className="grow fl-what"><span className="strong">{it.name || t(it.kind === "set" ? "flSetTo" : "flAdded")}</span><span className="small muted">{time(it.at)}</span></span>
          <span className="fl-nums"><span className="strong">{fmtNum(it.kcal)} {t("kcal")}</span>{it.protein ? <span className="small muted">{t("flProG", { p: fmtNum(it.protein) })}</span> : null}</span>
          <Icon name="edit" size={16} color="var(--accent-text)" />
        </button>
      )))}
      {earlier > 0 && <div className="small muted">{t(items.length ? "flEarlier" : "flEarlierOnly", { k: fmtNum(earlier) })}</div>}
    </div>
  );
}
