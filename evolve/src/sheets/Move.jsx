// Move to a new Home Screen icon: everything kept only on this phone goes into one
// file from the old icon, and comes back from it in the new one (see lib/carry.js).
import React, { useCallback, useEffect, useState } from "react";
import { useApp } from "../ctx.js";
import { Seg, Icon, Note } from "../ui.jsx";
import { appUrl, store } from "../lib/api.js";
import { fmtNum } from "../lib/i18n.js";
import { localISO } from "../lib/body.js";
import { queued } from "../lib/queue.js";
import { shareOrSave } from "../lib/pdf.js";
import { makeCopy, readCopy, bringBack } from "../lib/carry.js";

export const BROUGHT = "evolve_brought";   // what came back, shown once the app has opened again with it
const ITEMS = [["photos", "camera"], ["meals", "flame"], ["own", "train"], ["food", "edit"]];

function Counts({ count }) {
  const { t } = useApp();
  return <div className="card tight">{ITEMS.filter(([k]) => count[k]).map(([k, icon]) => (
    <div key={k} className="list-row"><span className="row" style={{ gap: 10 }}><Icon name={icon} size={18} color="var(--accent-text)" />{t(`mv_${k}`)}</span><span className="num" style={{ fontSize: 18 }}>{fmtNum(count[k])}</span></div>
  ))}</div>;
}
const some = (c) => !!c && ITEMS.some(([k]) => c[k]);

export default function Move() {
  const { t, user, flushQueue, sheet, closeSheet } = useApp();
  const [side, setSide] = useState(sheet?.side || null);   // out = from the old icon, in = into the new one
  const [made, setMade] = useState(null);                  // { blob, count, photosLost } | { waiting: n }
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const back = sheet?.back;

  // The file is ready before the button is pressed: the share sheet must follow the tap directly.
  const make = useCallback(async () => {
    setMade(null); setSaved(null);
    await flushQueue();   // sets saved without a connection belong in the account first
    const waiting = queued(user.id).length;
    if (waiting) { setMade({ waiting }); return; }
    await new Promise((r) => setTimeout(r, 60));
    const m = await makeCopy(user.id);
    setMade(m); setSide((s) => s || (some(m.count) || m.photosLost ? "out" : "in"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);
  useEffect(() => { if (!back) make(); }, [back, make]);

  const save = async () => { setSaved(await shareOrSave(made.blob, `evolve-${localISO()}.json`, { title: "Evolve" })); };
  const pick = async (file) => {
    if (!file) return;
    setErr(""); setBusy(true);
    let r;
    try { r = readCopy(await file.text(), user.id); } catch { r = { error: "carryCut" }; }
    if (r.error) { setErr(t(r.error)); setBusy(false); return; }
    const res = await bringBack(r.copy, user.id);
    store.setJson(BROUGHT, res);
    location.reload();   // every screen starts again with what came back
  };
  const copyLink = async () => { try { await navigator.clipboard.writeText(appUrl()); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* blocked */ } };

  if (back) {
    const bad = back.lost.photos || back.lost.other;
    return (
      <>
        {bad ? <Note kind="bad" icon="info">{t(back.lost.photos ? "mvLostPhotos" : "mvLostOther", { n: fmtNum(back.lost.photos) })}</Note> : <Note>{t("mvBack")}</Note>}
        {some(back.count) && <Counts count={back.count} />}
        {!bad && <div className="body sub">{t("mvBackNext")}</div>}
        <button className="btn primary lg" onClick={closeSheet}>{t("done")}</button>
      </>
    );
  }
  const now = side || (made?.waiting ? "out" : null);
  return (
    <>
      <div className="body sub">{t("mvIntro")}</div>
      {now && <Seg options={[["out", t("mvOut")], ["in", t("mvIn")]]} value={now} onChange={setSide} label={t("moveTitle")} />}
      {(!now || (now === "out" && !made)) && <div className="small muted center">{t("mvMaking")}</div>}
      {now === "out" && made?.waiting && (
        <>
          <Note kind="warn" icon="info">{t("mvWaiting", { n: fmtNum(made.waiting) })}</Note>
          <button className="btn soft" onClick={make}>{t("mvRetry")}</button>
        </>
      )}
      {now === "out" && made?.blob && (
        <>
          {some(made.count) ? <><span className="label">{t("mvOnly")}</span><Counts count={made.count} /></> : !made.photosLost && <Note>{t("mvNothing")}</Note>}
          {made.photosLost && <Note kind="bad" icon="info">{t("mvPhotosLost")}</Note>}
          <button className="btn primary lg" onClick={save}><Icon name="file" size={18} />{t("mvSave")}</button>
          <div className="small muted">{t(made.count.photos ? "mvPrivate" : "mvToFiles")}</div>
          {saved === "cancelled" && <div className="err" role="status">{t("mvNotSaved")}</div>}
          {saved === "needs-tap" && <div className="err" role="status">{t("mvAgain")}</div>}
          <div className="card tight">
            <span className="strong">{t("mvThen")}</span>
            <ol className="mv-steps">{t("mvSteps").map((s) => <li key={s}>{s}</li>)}</ol>
            <button className="btn soft" onClick={copyLink}><Icon name="copy" size={17} />{copied ? t("copied") : t("mvLink")}</button>
          </div>
        </>
      )}
      {now === "in" && (
        <>
          <div className="body sub">{t("mvInSub")}</div>
          <label className="btn primary lg" aria-disabled={busy}><Icon name="file" size={18} />{busy ? t("mvBringing") : t("mvPick")}
            <input type="file" accept=".json,application/json" hidden disabled={busy} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {err && <div className="err" role="alert">{err}</div>}
        </>
      )}
    </>
  );
}
