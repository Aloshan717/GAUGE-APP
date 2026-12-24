// EVOLVE — app shell: session, data, theme, language, navigation, sheets.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppCtx } from "./ctx.js";
import { store, auth, sb, setNotify, setApiLang, readAuthHash, isMissingTable } from "./lib/api.js";
import { queued, flush, onQueue, remapDone } from "./lib/queue.js";
import { fmtDate, makeT } from "./lib/i18n.js";
import { bornAt, countOnce, coerceNumber, countsFrom, goalStartDate, goalTime, goalTracks, goalsToDelete, lastSaved, newestGoal, newGoalTime, normalizeDate, savedSince, startsEmpty } from "./lib/core.js";
import { currentBody, maintenance, dailyTargets, dayTarget, burnByDate, dayRow, feasibility, consistency, coachTips, localISO } from "./lib/body.js";
import { goalKey } from "./lib/weekly.js";
import { BROUGHT } from "./sheets/Move.jsx";
import { Icon, Logo } from "./ui.jsx";
import SignIn, { SetPassword } from "./screens/SignIn.jsx";
import Home from "./screens/Home.jsx";
import Train from "./screens/Train.jsx";
import Body from "./screens/Body.jsx";
import Goal from "./screens/Goal.jsx";
import Planner from "./screens/Planner.jsx";
import Sheets from "./sheets/Sheets.jsx";
import { NewReportDot } from "./sheets/Weekly.jsx";

export const VERSION = "1.26.0";
const REFRESH_MS = 5 * 60 * 1000;   // reload data this often while the app is open

const bornKey = (uid) => `evolve_goalborn_${uid}`;
const EMPTY = { weights: [], inbody: [], measurements: [], logs: [], sessions: [], goal: null, goals: [], days: [], profile: null, plan: null, planRow: null };

function initialLang() {
  const s = store.get("evolve_lang");
  if (s === "ar" || s === "en") return s;
  return (navigator.language || "").toLowerCase().startsWith("ar") ? "ar" : "en";
}
function initialTheme() {
  const s = store.get("evolve_theme");
  if (s === "light" || s === "dark") return s;
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function Toast({ value, onDone }) {
  if (!value.action) return <div className="toast" role="status">{value}</div>;
  return (
    <div className="toast row" role="status" style={{ gap: 12 }}>
      <span>{value.msg}</span>
      <button className="toast-act" onClick={() => { value.action.run(); onDone(); }}>{value.action.label}</button>
    </div>
  );
}

export default function App() {
  const [lang, setLang] = useState(initialLang);
  const [theme, setTheme] = useState(initialTheme);
  // The 3D body on Home: lit in the app's green ("app"), or the neon lime "original". Per phone.
  const [bodyLook, setBodyLook] = useState(() => (store.get("evolve_body_look") === "original" ? "original" : "app"));
  const [hashAuth] = useState(() => readAuthHash());
  const [mode, setMode] = useState(() => {
    if (hashAuth?.error) return "expired";
    if (hashAuth?.type === "invite" || hashAuth?.type === "recovery") return hashAuth.type;
    return auth.hasSession() || hashAuth ? "app" : "signin";
  });
  const [user, setUser] = useState(() => store.json("evolve_user"));
  const [rows, setData] = useState(() => {   // as saved on the server
    const u = store.json("evolve_user");
    return (u && store.json(`evolve_cache_${u.id}`)) || EMPTY;
  });
  // What every screen reads. `mine`: the readings the goal in use counts (a new one starts empty).
  const data = useMemo(() => {
    const d = { ...rows, ...countOnce(rows.weights, rows.inbody) }, born = bornAt(rows.goals, rows.goal, store.json(bornKey(store.json("evolve_user")?.id)));
    return { ...d, mine: { weights: savedSince(d.weights, born), inbody: savedSince(d.inbody, born) } };
  }, [rows]);
  const [tab, setTabRaw] = useState("home");
  // A page with something unsaved puts a function here; it gets to ask before you leave.
  const leaveRef = useRef(null);
  const setTab = useCallback((next) => { if (leaveRef.current) leaveRef.current(next); else setTabRaw(next); }, []);
  const [sheet, setSheet] = useState(null);          // { name, ...opts }
  const [toastMsg, setToastMsg] = useState("");
  // Today's workout and the plan being reviewed survive a reload or app switch.
  const [trainSession, setTrainSessionRaw] = useState(() => store.json(`evolve_train_${store.json("evolve_user")?.id}`));
  const setTrainSession = useCallback((v) => setTrainSessionRaw((prev) => {
    const next = typeof v === "function" ? v(prev) : v;
    store.setJson(`evolve_train_${ownerRef.current}`, next);
    return next;
  }), []);
  const [planDraft, setPlanDraftRaw] = useState(() => store.json(`evolve_plandraft_${store.json("evolve_user")?.id}`));
  const setPlanDraft = useCallback((v) => setPlanDraftRaw((prev) => {
    const next = typeof v === "function" ? v(prev) : v;
    if (next) store.setJson(`evolve_plandraft_${ownerRef.current}`, next); else store.del(`evolve_plandraft_${ownerRef.current}`);
    return next;
  }), []);
  // The calorie target in use: it only changes at the weekly check-in (or a new goal).
  const [kcalLock, setKcalLockRaw] = useState(() => store.json(`evolve_kcal_lock_${store.json("evolve_user")?.id}`));
  const setKcalLock = useCallback((v) => { setKcalLockRaw(v); if (ownerRef.current) store.setJson(`evolve_kcal_lock_${ownerRef.current}`, v); }, []);
  const [banner, setBanner] = useState("");
  const [setupMissing, setSetupMissing] = useState(false);
  const ownerRef = useRef(user?.id || null);
  const t = useMemo(() => makeT(lang), [lang]);

  // Theme + language on <html>
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    store.set("evolve_theme", theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#f4f7f5" : "#0f1110");
  }, [theme]);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    store.set("evolve_lang", lang);
    setApiLang(lang);
  }, [lang]);

  // toast("Saved") or toast("Added", { label: "Undo", run }) — the action keeps it up longer.
  const toast = useCallback((msg, action) => { setToastMsg(action ? { msg, action } : msg); }, []);
  useEffect(() => { if (!toastMsg) return; const id = setTimeout(() => setToastMsg(""), toastMsg.action ? 6000 : Math.min(8000, Math.max(3200, toastMsg.length * 75))); return () => clearTimeout(id); }, [toastMsg]);
  useEffect(() => { setNotify((m) => setToastMsg(m)); }, []);

  // Change a day's calories and protein: change({ kcal, protein }) → the new totals.
  // Answers { error } or { kcal, protein, was }: what it is now and what it was.
  // One at a time, each from the totals the one before it left. What the server took is
  // shown at once, so a reload that fails afterwards can't bring the old total back.
  const daysRef = useRef(rows.days);
  daysRef.current = rows.days;
  const dayQueue = useRef(Promise.resolve());
  const changeDay = useCallback((date, change) => {
    const run = async () => {
      const uid = ownerRef.current, now = dayRow(daysRef.current, date) || {};
      const was = { kcal: coerceNumber(now.kcal_in) || 0, protein: coerceNumber(now.protein_g) || 0 }, next = change(was);
      const row = { user_id: uid, date, kcal_in: Math.max(0, Math.round(next.kcal)), protein_g: Math.max(0, Math.round(next.protein)), updated_at: new Date().toISOString() };
      const r = await sb.upsert("ev_days", row, "user_id,date");
      if (r.error === "setup") setSetupMissing(true);
      if (r.error) return { error: r.error === "setup" ? t("setupMissing") : r.error };
      loadRef.current.shown = ++loadRef.current.n;   // a load already under way still carries the old total
      const join = (days) => [...(days || []).filter((d) => normalizeDate(d?.date) !== date), { ...now, ...row, ...r.data }];
      daysRef.current = join(daysRef.current);
      if (ownerRef.current === uid) setData((d) => { const all = { ...d, days: join(d.days) }; store.setJson(`evolve_cache_${uid}`, all); return all; });
      return { error: null, kcal: row.kcal_in, protein: row.protein_g, was };
    };
    const p = dayQueue.current.then(run);
    dayQueue.current = p.catch(() => {});
    return p;
  }, [t]);

  // Session from an email link
  useEffect(() => {
    if (hashAuth?.access_token) {
      auth.save(hashAuth);
      history.replaceState(null, "", location.pathname);
    } else if (hashAuth?.error) {
      history.replaceState(null, "", location.pathname);
    }
  }, [hashAuth]);

  const signOutLocal = useCallback(() => {
    auth.clear();
    store.del("evolve_user");
    ownerRef.current = null;
    setUser(null);
    setData(EMPTY);
    setSheet(null);
    setTabRaw("home");
    setMode("signin");
  }, []);
  useEffect(() => { auth.onFatal = signOutLocal; return () => { auth.onFatal = null; }; }, [signOutLocal]);

  const loadUser = useCallback(async () => {
    const r = await sb.getUser();
    if (r.ok && r.body?.id) {
      const u = { id: r.body.id, email: r.body.email, name: r.body.user_metadata?.name || "" };
      store.setJson("evolve_user", u);
      if (ownerRef.current !== u.id) {
        if (ownerRef.current) setData(EMPTY);
        setTrainSessionRaw(store.json(`evolve_train_${u.id}`));
        setPlanDraftRaw(store.json(`evolve_plandraft_${u.id}`));
        setKcalLockRaw(store.json(`evolve_kcal_lock_${u.id}`));
      }
      ownerRef.current = u.id;
      setUser(u);
      return u;
    }
    return user;
  }, [user]);

  // A new goal deletes the one before it, with every version saved of it. Only once the new
  // one is on the server; without a connection it is done the next time the goals load.
  // "gone", "later" (no connection) or "kept" (the database doesn't allow it).
  const dropKey = (uid) => `evolve_goaldrop_${uid}`;
  const clearOldGoals = useCallback(async () => {
    const uid = ownerRef.current, newId = store.get(dropKey(uid));
    if (!newId) return "gone";
    const rows = await sb.select("goals", `user_id=eq.${uid}`, "created_at.desc");
    if (!Array.isArray(rows)) return "later";
    const ids = goalsToDelete(rows, newId), r = ids?.length ? await sb.delete("goals", ids, { quiet: true }) : { gone: 0 };
    if (r.network) return "later";
    store.del(dropKey(uid));
    if (!ids || r.error || r.gone < ids.length) return "kept";
    if (ownerRef.current === uid) setData((d) => {
      const next = { ...d, goals: rows.filter((g) => !ids.includes(g.id)) };
      store.setJson(`evolve_cache_${uid}`, next);
      return next;
    });
    return "gone";
  }, []);

  // Loads can overlap. One that began before the last one shown is dropped, so an
  // old answer never replaces newer data. Returns the goal it found.
  const loadRef = useRef({ n: 0, shown: 0 });
  const refresh = useCallback(async (uidArg) => {
    const uid = uidArg || ownerRef.current;
    if (!uid) return undefined;
    const n = ++loadRef.current.n;
    const f = `user_id=eq.${uid}`;
    const [weights, inbody, measurements, logs, goals, sessions, days, profiles, plans] = await Promise.all([
      sb.select("weight_entries", f),
      sb.select("inbody_scans", f),
      sb.select("measurements", f),
      sb.select("workout_logs", f),
      sb.select("goals", f, "created_at.desc"),
      sb.select("sessions", f),
      sb.select("ev_days", `${f}&limit=200`),
      sb.select("ev_profiles", f, null),
      sb.select("ev_plans", `${f}&limit=1`, "created_at.desc"),
    ]);
    if (ownerRef.current !== uid) return undefined;
    const goal = Array.isArray(goals) ? newestGoal(goals) : undefined;
    if (n < loadRef.current.shown) return goal;
    loadRef.current.shown = n;
    loadRef.current.last = goal && Array.isArray(inbody) ? { goal, inbody: countOnce(Array.isArray(weights) ? weights : [], inbody).inbody } : null;
    const keep = (r, prev) => (Array.isArray(r) ? r : prev);
    const evMissing = [days, profiles, plans].some((r) => !Array.isArray(r) && isMissingTable(r));
    setSetupMissing(evMissing);
    const failures = [weights, inbody, measurements, logs, goals, sessions].filter((r) => !Array.isArray(r));
    if (!failures.length) setBanner("");
    else if (failures.every((r) => r.network)) setBanner(t("offline"));
    else setBanner(t("loadFailed", { msg: failures.map((r) => r.message).join(" · ") }));
    setData((prev) => {
      const next = {
        weights: keep(weights, prev.weights), inbody: keep(inbody, prev.inbody), measurements: keep(measurements, prev.measurements),
        logs: keep(logs, prev.logs), sessions: keep(sessions, prev.sessions),
        goal: goal === undefined ? prev.goal : goal, goals: keep(goals, prev.goals),
        days: keep(days, evMissing ? [] : prev.days),
        profile: Array.isArray(profiles) ? profiles[0] || null : prev.profile,
        planRow: Array.isArray(plans) ? plans[0] || null : prev.planRow,
      };
      next.plan = next.planRow?.active === false ? null : next.planRow?.plan || null;
      store.setJson(`evolve_cache_${uid}`, next);
      return next;
    });
    if (goal && store.get(dropKey(uid))) clearOldGoals();   // couldn't be done when the new goal was saved
    return goal;
  }, [clearOldGoals, t]);

  // What to say once a reading is saved: also whether the goal counts it.
  const savedReading = useCallback((date) => {
    const { goal, inbody } = loadRef.current.last || {}, from = countsFrom(goal, inbody);
    if (!from || date > from) return t("saved");
    if (date < from) return t("savedBefore", { date: fmtDate(from, lang) });
    return from < goalStartDate(goal) ? t("savedCounts", { date: fmtDate(from, lang) }) : t("saved");
  }, [t, lang]);

  // Save a goal and put it to use: shown at once, then read back from the server to
  // be sure it is the one in use everywhere. { error } says why when it isn't. `at` (see
  // newGoalAt): a new goal, which starts empty and deletes the one before it (`old` says
  // whether that worked, see clearOldGoals).
  const lastGoalAt = Date.parse(data.goal?.created_at || "") || 0;
  const saveGoal = useCallback(async (row, { at } = {}) => {
    const uid = ownerRef.current;
    const r = await sb.insert("goals", { ...row, user_id: uid, created_at: at || goalTime(lastGoalAt) },   // always after the goal it replaces
      { optional: ["created_at", "target_muscle_kg", "start_date", "goal_type"], quiet: true });
    if (r.error) return { error: r.error === "setup" ? t("goalNotKept") : r.error };
    if (at && r.data?.id != null && !startsEmpty(r.data)) store.setJson(bornKey(uid), { id: r.data.id, at: Math.min(Date.parse(r.data.created_at || "") || Infinity, Date.parse(at)) - 3000 });
    loadRef.current.shown = ++loadRef.current.n;   // a load already under way still carries the old goal
    if (r.data?.id != null) setData((d) => ({ ...d, goal: r.data }));
    const inUse = await refresh();
    if (r.data?.id != null && inUse !== undefined && inUse?.id !== r.data.id) return { error: t("goalNotKept") };
    if (!at || r.data?.id == null) return { error: null, old: "kept" };
    store.set(dropKey(uid), String(r.data.id));
    return { error: null, old: await clearOldGoals() };
  }, [lastGoalAt, refresh, clearOldGoals, t]);
  // When a reading and a new goal are saved: after everything that is already here, also when
  // the phone's clock is behind. The goal counts readings by it.
  const lastAt = useMemo(() => Math.max(lastGoalAt, lastSaved(rows.weights, rows.inbody)), [lastGoalAt, rows]);
  const readingAt = useCallback(() => ({ created_at: new Date(Math.max(Date.now(), lastAt + 1000)).toISOString() }), [lastAt]);
  const newGoalAt = useCallback(() => newGoalTime(lastAt), [lastAt]);

  // Saved offline (no signal at the gym): send it as soon as we're online again.
  const [pending, setPending] = useState(() => queued(store.json("evolve_user")?.id).length);
  useEffect(() => onQueue(() => setPending(queued(ownerRef.current).length)), []);
  const flushQueue = useCallback(async () => {
    const uid = ownerRef.current;
    if (!uid || !queued(uid).length) return;
    const r = await flush(uid);
    if (r.sent) {
      setTrainSession((s) => (s ? remapDone(s, r.ids, r.left === 0) : s));
      if (r.refused.length) setToastMsg(r.refused[0]);
      refresh();
    }
    setPending(queued(uid).length);
  }, [refresh, setTrainSession]);

  // Just moved in from another icon: say what came back.
  useEffect(() => {
    const back = store.json(BROUGHT);
    if (mode === "app" && back?.count) { store.del(BROUGHT); setSheet({ name: "move", back }); }
  }, [mode]);

  useEffect(() => {
    if (mode !== "app") return;
    (async () => { const u = await loadUser(); if (u?.id) { refresh(u.id); flushQueue(); } })();
    // Reload when the app comes back to the foreground.
    const onVis = () => { if (document.visibilityState === "visible" && ownerRef.current) { refresh(); flushQueue(); } };
    const onOnline = () => flushQueue();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);
    const retry = setInterval(() => { if (queued(ownerRef.current).length) flushQueue(); }, 20000);
    // Open for a while (say at the gym): fetch again so the watch's newest burn — and
    // the calorie target that follows it — shows up without closing the app.
    const fresh = setInterval(() => { if (document.visibilityState === "visible" && ownerRef.current && navigator.onLine !== false) refresh(); }, REFRESH_MS);
    return () => { document.removeEventListener("visibilitychange", onVis); window.removeEventListener("online", onOnline); clearInterval(retry); clearInterval(fresh); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Profile language / theme follow the account across devices.
  useEffect(() => {
    const p = data.profile;
    if (p?.lang && (p.lang === "en" || p.lang === "ar") && !store.get("evolve_lang_local")) setLang(p.lang);
    if (p?.theme && (p.theme === "light" || p.theme === "dark") && !store.get("evolve_theme_local")) setTheme(p.theme);
  }, [data.profile]);

  const saveProfile = useCallback(async (patch) => {
    if (!ownerRef.current) return { error: "no user" };
    const row = { ...(data.profile || {}), ...patch, user_id: ownerRef.current, updated_at: new Date().toISOString() };
    const r = await sb.upsert("ev_profiles", row, "user_id");
    if (r.error === "setup") setSetupMissing(true);
    if (!r.error) setData((d) => ({ ...d, profile: r.data || row }));
    return r;
  }, [data.profile]);

  const changeLang = (l) => { setLang(l); store.set("evolve_lang_local", "1"); if (mode === "app") saveProfile({ lang: l }); };
  const changeTheme = (th) => { setTheme(th); store.set("evolve_theme_local", "1"); if (mode === "app") saveProfile({ theme: th }); };

  const changeBodyLook = (v) => { setBodyLook(v); store.set("evolve_body_look", v); };

  // Everything Home and Goal show, computed once.
  const derived = useMemo(() => {
    const now = Date.now();
    const body = currentBody({ weights: data.weights, scans: data.inbody });
    const tracks = goalTracks({ goal: data.goal, weights: data.mine.weights, scans: data.mine.inbody, now });
    const maint = maintenance({ profile: data.profile || {}, body, days: data.days, sessions: data.sessions, weights: data.weights, scans: data.inbody, now });
    const auto = dailyTargets({ goal: data.goal, body, maint, profile: data.profile || {}, now });
    const gk = goalKey(data.goal);
    const lock = auto?.kcal && kcalLock && kcalLock.goalKey === gk ? kcalLock : null;
    const targets = lock ? { ...auto, autoKcal: auto.kcal, kcal: lock.kcal, lock } : auto;
    const feas = feasibility({ goal: data.goal, body, profile: data.profile || {}, now });
    const fit = consistency({ goal: data.goal, body });
    const tips = coachTips({ goal: data.goal, body, targets, tracks, days: data.days, weights: data.weights, scans: data.inbody, now });
    // A day's calorie target from that day's burn (see dayTarget).
    const burns = burnByDate(data.days, data.sessions);
    const targetFor = (burn) => dayTarget({ targets, burn, bmr: maint?.bmr?.kcal, sex: data.profile?.sex });
    const targetOn = (date) => targetFor(burns.get(date));
    return { body, tracks, maint, targets, feas, fit, tips, goalKey: gk, targetFor, targetOn };
  }, [data, kcalLock]);

  // First time (or a new goal): lock today's target so it doesn't drift day to day.
  useEffect(() => {
    const tg = derived.targets;
    if (mode === "app" && ownerRef.current && tg?.kcal && !tg.lock && derived.goalKey) {
      setKcalLock({ kcal: tg.kcal, goalKey: derived.goalKey, since: localISO() });
    }
  }, [derived, mode, setKcalLock]);

  const openSheet = useCallback((name, opts = {}) => setSheet({ name, ...opts }), []);
  const closeSheet = useCallback(() => setSheet(null), []);

  const ctx = {
    t, lang, theme, rtl: lang === "ar", user, data, setData, derived, refresh, changeDay, saveGoal, newGoalAt, readingAt, saveProfile, setupMissing,
    tab, setTab, leaveRef, openSheet, closeSheet, sheet, toast, savedReading, changeLang, changeTheme, bodyLook, changeBodyLook, signOutLocal, version: VERSION,
    trainSession, setTrainSession, planDraft, setPlanDraft, pending, flushQueue, kcalLock, setKcalLock,
  };

  if (mode === "signin") return <AppCtx.Provider value={ctx}><SignIn onSignedIn={() => setMode("app")} /></AppCtx.Provider>;
  if (mode === "invite" || mode === "recovery" || mode === "expired") {
    return <AppCtx.Provider value={ctx}><SetPassword kind={mode} onDone={() => setMode("app")} onBack={() => setMode("signin")} /></AppCtx.Provider>;
  }

  const name = (data.profile?.display_name || user?.name || (user?.email || "").split("@")[0] || "").trim();
  const initial = (name[0] || "E").toUpperCase();

  if (tab === "planner") {
    return (
      <AppCtx.Provider value={ctx}>
        <Planner />
        {sheet && <Sheets />}
        {toastMsg && <Toast value={toastMsg} onDone={() => setToastMsg("")} />}
      </AppCtx.Provider>
    );
  }

  const NAV = [["home", "home", t("navHome")], ["train", "train", t("navTrain")], null, ["body", "body", t("navBody")], ["goal", "goal", t("navGoal")]];

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <header className="topbar">
          <div className="brand ltr"><Logo /><span>Evolve</span></div>
          <div className="top-actions">
            <button className="pill-btn" onClick={() => changeTheme(theme === "light" ? "dark" : "light")} aria-label={theme === "light" ? t("toDark") : t("toLight")}>
              <Icon name={theme === "light" ? "moon" : "sun"} size={17} />
            </button>
            <button className="pill-btn" onClick={() => changeLang(lang === "ar" ? "en" : "ar")} aria-label={t("langAria")}>{t("langBtn")}</button>
            <button className="avatar" onClick={() => openSheet("account")} aria-label={t("accountAria")}>{initial}</button>
          </div>
        </header>

        <main className="screen">
          {setupMissing && (
            <div className="banner" style={{ flexDirection: "column" }}>
              <span className="row top" style={{ gap: 8 }}><Icon name="info" size={16} color="var(--warn)" /><span>{t("setupMissing")}</span></span>
              <button className="btn primary sm" style={{ marginInlineStart: 0 }} onClick={() => openSheet("setup")}>{t("setupBtn")}</button>
            </div>
          )}
          {banner && <div className="banner"><Icon name="info" size={16} color="var(--warn)" /><span>{banner}</span></div>}
          {tab === "home" && <Home name={name} />}
          {tab === "train" && <Train />}
          {tab === "body" && <Body />}
          {tab === "goal" && <Goal />}
        </main>

        <nav className="nav">
          <div className="nav-inner">
            {NAV.map((n, i) => n ? (
              <button key={n[0]} className="nav-btn" aria-current={tab === n[0] ? "page" : undefined} onClick={() => { if (n[0] === tab) window.scrollTo(0, 0); else { setTab(n[0]); if (!leaveRef.current) window.scrollTo(0, 0); } }}>
                <span className="nav-ico"><Icon name={n[1]} size={22} />{n[0] === "goal" && <NewReportDot />}</span>{n[2]}
              </button>
            ) : (
              <div className="nav-fab-wrap" key={`fab${i}`}>
                <button className="fab" aria-label={t("navLog")} onClick={() => openSheet("log")}><Icon name="plus" size={26} stroke={2.6} /></button>
              </div>
            ))}
          </div>
        </nav>
      </div>
      {sheet && <Sheets />}
      {toastMsg && <Toast value={toastMsg} onDone={() => setToastMsg("")} />}
    </AppCtx.Provider>
  );
}
