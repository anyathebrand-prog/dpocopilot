"use client";
// The guided tour: opens each step's page, spotlights the step's target and explains it in a card.
// It moves on by itself (a progress bar runs out; hovering the card holds it) and can be paused, stepped back and forward, or skipped.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Pause, Play, X, Compass } from "lucide-react";
import { VicFace } from "./vic-face";
import type { TourStep } from "@/lib/tour";
import { finishTour } from "@/lib/tour-actions";
import "./tour.css";

const AT = "dpoc-tour-step"; // sessionStorage: the step showing, so a reload carries on where it was
const DONE = "dpoc-tour-done"; // sessionStorage: finished or skipped in this tab (until the server's record reaches the page)
const START = "dpoc-tour-start"; // window event from Take the tour on Help
const GAP = 14, PAD = 6;

/** How long a step stays up when playing: longer text, longer step. */
const duration = (s: TourStep) => Math.min(14000, Math.max(5500, 2500 + s.body.length * 42));

export function Tour({ steps, autoStart }: { steps: TourStep[]; autoStart: boolean }) {
  const [i, setI] = useState<number | null>(null);
  const [playing, setPlaying] = useState(true);
  const [ready, setReady] = useState(false); // the step's page is open and its target looked for
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const target = useRef<HTMLElement | null>(null), card = useRef<HTMLDivElement>(null), pushed = useRef<number | null>(null);
  const path = usePathname(), router = useRouter();

  const begin = useCallback((at: number) => {
    pushed.current = null;
    setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    setI(at);
  }, []);

  // Carry on after a reload, start by itself for someone who hasn't seen it, or start from Help.
  useEffect(() => {
    const saved = Number(sessionStorage.getItem(AT) ?? NaN);
    if (Number.isInteger(saved) && saved >= 0 && saved < steps.length) begin(saved);
    else if (autoStart && !sessionStorage.getItem(DONE)) begin(0);
    const go = () => { sessionStorage.removeItem(DONE); begin(0); };
    window.addEventListener(START, go);
    return () => window.removeEventListener(START, go);
  }, [steps.length, autoStart, begin]);

  const end = useCallback(() => {
    setI(null); setReady(false); target.current = null;
    sessionStorage.removeItem(AT); sessionStorage.setItem(DONE, "1");
    finishTour().catch(() => {});
  }, []);
  const next = useCallback(() => {
    if (i === null) return;
    pushed.current = null;
    if (i + 1 < steps.length) setI(i + 1); else end();
  }, [i, steps.length, end]);
  const back = useCallback(() => { if (i) { pushed.current = null; setI(i - 1); } }, [i]);

  // Open the step's page, then find what it points at.
  useEffect(() => {
    if (i === null) return;
    sessionStorage.setItem(AT, String(i));
    const st = steps[i];
    setReady(false);
    if (st.path && path !== st.path && pushed.current !== i) { pushed.current = i; router.push(st.path); return; } // runs again once the page changes
    let tries = 0, t: ReturnType<typeof setTimeout>;
    const find = () => {
      const el = st.target ? document.querySelector<HTMLElement>(st.target) : null;
      if (st.target && !el && tries++ < 30) { t = setTimeout(find, 100); return; }
      const d = el?.closest("details");
      if (d && !d.open) d.open = true; // the sidebar menu on a phone
      el?.scrollIntoView({ block: "nearest" });
      target.current = el && el.getClientRects().length ? el : null; // not shown on this screen: the card goes in the middle
      setRect(target.current?.getBoundingClientRect() ?? null);
      setReady(true);
    };
    find();
    return () => clearTimeout(t);
  }, [i, path, steps, router]);

  // Follow the target when the page scrolls or the window resizes.
  useEffect(() => {
    if (!ready) return;
    const update = () => setRect(target.current?.getBoundingClientRect() ?? null);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [ready]);

  // Place the card beside the target (right, then below, then above), kept on screen.
  useLayoutEffect(() => {
    const c = card.current;
    if (!ready || !c) return;
    const w = c.offsetWidth, h = c.offsetHeight, W = window.innerWidth, H = window.innerHeight;
    const clamp = (v: number, max: number) => Math.max(GAP, Math.min(v, max - GAP));
    if (!rect) { setPos({ top: Math.max(GAP, (H - h) / 2), left: Math.max(GAP, (W - w) / 2) }); return; }
    if (rect.right + PAD + GAP + w <= W - GAP) setPos({ left: rect.right + PAD + GAP, top: clamp(rect.top + rect.height / 2 - h / 2, H - h) });
    else if (rect.bottom + PAD + GAP + h <= H - GAP) setPos({ top: rect.bottom + PAD + GAP, left: clamp(rect.left + rect.width / 2 - w / 2, W - w) });
    else setPos({ top: Math.max(GAP, rect.top - PAD - GAP - h), left: clamp(rect.left + rect.width / 2 - w / 2, W - w) });
  }, [ready, rect, i]);

  useEffect(() => { if (ready) card.current?.focus({ preventScroll: true }); }, [ready, i]);

  useEffect(() => {
    if (i === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") end();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [i, end, next, back]);

  if (i === null) return null;
  const st = steps[i], last = i === steps.length - 1;
  return createPortal(
    <div className="tour" aria-live="polite">
      <div className={`tour-shade${ready && rect ? "" : " full"}`} />
      {ready && rect && <div className="tour-spot" style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }} />}
      {ready && (
        <div ref={card} className="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body" tabIndex={-1}
          style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden" }}>
          <div className="tour-head">
            <span className="tour-count"><VicFace size={34} />Vic · Step {i + 1} of {steps.length}</span>
            <button type="button" className="tour-x" onClick={end} aria-label="Skip the tour"><X aria-hidden /></button>
          </div>
          <h2 id="tour-title">{st.title}</h2>
          <p id="tour-body">{st.body}</p>
          <div className="tour-bar" aria-hidden>
            <span key={i} className={playing ? "" : "held"} style={{ animationDuration: `${duration(st)}ms` }} onAnimationEnd={() => playing && next()} />
          </div>
          <div className="tour-foot">
            <button type="button" className="tour-btn ghost" onClick={end}>Skip tour</button>
            <span className="tour-ctl">
              <button type="button" className="tour-btn icon" onClick={back} disabled={i === 0} aria-label="Back"><ArrowLeft aria-hidden /></button>
              <button type="button" className="tour-btn icon" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>{playing ? <Pause aria-hidden /> : <Play aria-hidden />}</button>
              <button type="button" className="tour-btn" onClick={next}>{last ? "Finish" : <>Next<ArrowRight aria-hidden /></>}</button>
            </span>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

/** Take the tour (Help): starts the tour from the first step. */
export function StartTour() {
  return (
    <button type="button" className="btn" onClick={() => window.dispatchEvent(new Event(START))}>
      <Compass aria-hidden style={{ width: 16, height: 16, marginRight: 6, verticalAlign: "-3px" }} />Take the tour
    </button>
  );
}
