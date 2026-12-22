// The card at the top of Home: the 3D body with today's muscles lit, breathing
// and swaying. Drag to turn it, tap (or the button) for the other side.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../ctx.js";
import { Icon, MuscleMap } from "../ui.jsx";
import { store } from "../lib/api.js";
import { anatomy, sceneFor } from "../lib/anatomy3d.js";

const clamp = (v) => Math.max(-1, Math.min(1, v));

export default function BodyStage({ muscles, actions, children }) {
  const { t, bodyLook } = useApp();
  const holder = useRef(null), words = useRef(null);
  const live = useRef(null);   // the running loop: { tx: where the pointer leans it, time, redraw }
  const [flat, setFlat] = useState(false);   // this phone can't draw 3D
  const [paused, setPaused] = useState(() => {
    const saved = store.get("evolve_body_still");   // the person's own choice wins over the phone's setting
    return saved ? saved === "1" : !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  });
  const key = JSON.stringify(sceneFor(muscles));
  const scene = useMemo(() => JSON.parse(key), [key]);

  useEffect(() => {
    const el = holder.current;
    if (!el || flat) return undefined;
    try { anatomy.mount(el, scene, bodyLook); } catch (e) { console.warn("3D body:", e.message); setFlat(true); return undefined; }
    let raf = 0, last = 0, time = live.current?.time || 0, ax = 0, seen = true;
    const run = { tx: 0, get time() { return time; }, redraw: () => anatomy.draw(time, ax, paused) };
    live.current = run;
    const step = (now) => {
      raf = requestAnimationFrame(step);
      if (now - last < 30) return;
      time += Math.min(0.06, (now - last) / 1000); last = now;
      ax += (run.tx - ax) * 0.14;
      run.redraw();
    };
    // Nothing runs while paused, in the background or scrolled out of sight.
    const start = () => { cancelAnimationFrame(raf); last = performance.now(); if (!paused && seen && !document.hidden) raf = requestAnimationFrame(step); };
    // On leg days the whole body stands above the text, however many lines it has.
    const fit = () => {
      const free = el.getBoundingClientRect().bottom - words.current.getBoundingClientRect().top;
      el.parentNode.style.setProperty("--words", `${Math.round(free)}px`);
      anatomy.keepFree(free); anatomy.resize(); run.redraw();
    };
    const size = new ResizeObserver(fit);
    size.observe(el); size.observe(words.current);
    const eye = new IntersectionObserver(([e]) => { seen = e.isIntersecting; start(); });
    eye.observe(el);
    document.addEventListener("visibilitychange", start);
    fit(); start();
    return () => { cancelAnimationFrame(raf); size.disconnect(); eye.disconnect(); document.removeEventListener("visibilitychange", start); anatomy.unmount(el); };
  }, [scene, bodyLook, paused, flat]);

  const flip = () => { anatomy.turn(Math.PI, paused); live.current?.redraw(); };
  const grab = useRef(null);   // { x, moved } while a finger is down
  const dragged = useRef(0);
  const on = flat ? {} : {
    onPointerDown: (e) => { grab.current = { x: e.clientX, moved: 0 }; e.currentTarget.setPointerCapture?.(e.pointerId); },
    onPointerMove: (e) => {
      const g = grab.current, run = live.current;
      if (g) { const dx = e.clientX - g.x; anatomy.turn(dx * 0.021, true); g.x = e.clientX; g.moved += Math.abs(dx); run?.redraw(); }
      const b = e.currentTarget.getBoundingClientRect();
      if (run) run.tx = clamp(((e.clientX - b.x) / b.width) * 2 - 1);
    },
    onPointerUp: () => {
      if (grab.current?.moved > 5) dragged.current = performance.now() + 220;
      grab.current = null; if (live.current) live.current.tx = 0;
    },
    onPointerCancel: () => { grab.current = null; if (live.current) live.current.tx = 0; },
    onPointerLeave: () => { if (!grab.current && live.current) live.current.tx = 0; },
    onClick: () => { if (performance.now() >= dragged.current) flip(); },
  };
  const toggle = () => { store.set("evolve_body_still", paused ? "0" : "1"); setPaused(!paused); };

  return (
    <section className={`hero look-${flat ? "app" : bodyLook}${!flat && scene.zoom === 1 ? " whole" : ""}`}>
      <div className="stage">
        <div className="human" ref={holder}>{flat && <MuscleMap muscles={muscles} height={230} />}</div>
        <div className="nightfall" />
        {!flat && <>
          <button type="button" className="gestures" aria-label={t("bodyTurnHint")} {...on} />
          <button type="button" className="stage-btn round" aria-label={t(paused ? "motionPlay" : "motionPause")} title={t(paused ? "motionPlay" : "motionPause")} onClick={toggle}><Icon name={paused ? "play" : "pause"} size={16} /></button>
          <button type="button" className="stage-btn" onClick={flip}><Icon name="rotate" size={17} />{t("rotate")}</button>
        </>}
        <div className="hero-text" ref={words}>{children}</div>
      </div>
      <div className="hero-actions">{actions}</div>
    </section>
  );
}
