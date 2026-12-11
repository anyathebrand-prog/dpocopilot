"use client";
// Vic, the guide. The first time a DPCO opens the dashboard Vic pops up and offers to import existing clients, add a new
// client or leave them to it. Then Vic follows them page by page: a card in the corner says what to do, and a pulsing ring
// marks the button or menu item to select next. Nothing is blocked: they use the page as normal and Vic keeps up.
// In the client portal Vic offers to help with the onboarding questions or show them around, page by page in menu order.
// The journey is kept per user in this browser (localStorage), so it carries on after Paystack or a reload.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Minus, X, Upload, UserPlus, Compass, ClipboardList } from "lucide-react";
import { VicFace } from "./vic-face";
import { CLIENT_MODULES, moduleAt, PORTAL_MODULES, portalModuleAt } from "@/lib/vic";
import { finishTour } from "@/lib/tour-actions";
import "./vic.css";

const OPEN = "dpoc-vic-open"; // window event: Help → Ask Vic
const TOUR = "dpoc-tour-start"; // window event that starts the workspace tour (components/tour.tsx)
const HUSH = "dpoc-vic-hush:"; // sessionStorage, per user: the welcome was answered in this tab (until the server's record reaches the page)
const MIN = "dpoc-vic-min:"; // sessionStorage, per user: the card is minimised

type Mode = "import" | "add" | "answers" | "walk"; // workspace: import, add; portal: answers (onboarding questions first), walk
type Journey = { mode: Mode; client?: string; last?: string };
type Step = { title: string; say: string; kicker?: string; ring?: string; next?: { label: string; href: string; mode?: Mode }; end?: boolean }; // next.mode: Next also changes the journey

const navLink = (href: string) => `.client-nav a[href="${href}"]`;
const sideLink = (href: string) => `.sidebar .nav a[href="${href}"]`;

/** The client portal: each page in menu order, ringing the next one in the menu. */
function portalStepFor(j: Journey, path: string): Step | null {
  const mod = portalModuleAt(path);
  if (!mod) return null;
  if (j.mode === "answers" && mod.path === "/portal/questionnaire") return { title: "Your onboarding questions", next: { label: "Show me around", href: "/portal", mode: "walk" },
    say: "Answer the questions about how your organisation uses personal data. Each section saves on its own, so you can stop and come back any time; your DPCO builds your data map from your answers. When you're ready, I'll show you around the rest of the portal." };
  const mods = PORTAL_MODULES.filter((x) => document.querySelector(sideLink(x.path))); // what this portal's menu shows
  const k = mods.indexOf(mod), nx = mods[k + 1];
  return {
    kicker: k >= 0 ? `Your portal · ${k + 1} of ${mods.length}` : "Your portal", title: mod.name,
    say: nx ? `${mod.say} Next, select ${nx.name}.` : `${mod.say} That's your whole portal: you know your way around now.`,
    ring: nx && sideLink(nx.path), next: nx && { label: nx.name, href: nx.path }, end: !nx,
  };
}

/** What Vic says on this page, from the journey, the address and what the page shows. Null: nothing to say here. */
function stepFor(j: Journey, path: string, sp: URLSearchParams): { step: Step | null; client?: string } {
  if (path === "/app/import") {
    if (sp.get("job")) {
      const pay = !!document.querySelector('[data-vic="import-confirm"] button[value="pay"]');
      return { step: { title: "Check your clients", ring: '[data-vic="import-confirm"]', say: pay
        ? "Here's what's in your file; rows with problems are skipped. Select Import and pay to start onboarding straight away, or Save without paying and pay later."
        : "Here's what's in your file; rows with problems are skipped. Select Import to bring in the rest." } };
    }
    if (sp.get("pay")) return { step: { title: "Pay to start onboarding", ring: '[data-vic="import-pay"]', say: "Select Pay next to a client. Paystack opens, and when you've paid you come straight back to that client to begin its onboarding." } };
    return { step: { title: "Import your clients", ring: '[data-vic="import-steps"]', say: "To import an existing list, choose “Clients and contacts”, download the template and upload it when you've filled it in." } };
  }
  if (path === "/app") {
    if (j.mode === "add" && !j.client) return { step: { title: "Add your client", ring: '[data-vic="add-client"]', say: "Let's add your first client. Select Add client.", next: { label: "Add client", href: "/app/clients/new" } } };
    return { step: { title: "Open a client", ring: '[data-vic="client-list"]', say: "Open a client to start its onboarding. A client marked Waiting for payment opens its checkout first: pay, and you can begin." } };
  }
  if (path === "/app/clients/new") return { step: { title: "Tell me about the client", ring: '[data-vic="create-client"]', say: "Fill in the client's name and sector and the number of departments or units (it sets the fee). Add the client's main contact so they can be invited to the portal. Then select Create client." } };

  const m = /^\/app\/clients\/([^/]+)(\/.*)?$/.exec(path);
  if (!m) return { step: null };
  const id = m[1], suffix = m[2] ?? "", base = `/app/clients/${id}`;
  const name = document.querySelector("main h1")?.textContent?.trim() || "Your client";
  const congrats = (first: { name: string; path: string } | undefined, ring: boolean): Step => ({
    title: "Congratulations!", say: `${name} is all set up. Now let's onboard them: select ${first?.name ?? "Onboarding"}.`,
    ring: ring && first ? navLink(base + first.path) : undefined, next: first && { label: first.name, href: base + first.path },
  });
  if (!document.querySelector(".client-nav")) { // the client isn't open yet: only its checkout shows
    if (document.querySelector('[data-vic="pay"]')) return { client: id, step: { title: "One last step: payment", ring: '[data-vic="pay"]', say: `Pay the onboarding fee to start ${name}. Don't want to pay now? That's fine: ${name} is saved, and you can pay later from Clients.` } };
    if (document.querySelector('[data-vic="paid"]')) return { client: id, step: { ...congrats(CLIENT_MODULES[0], false), say: `${name} is paid for and all set up. Now let's onboard them: I'm taking you to Onboarding.` } }; // just back from Paystack: the page moves on by itself
    if (document.querySelector('[data-vic="quote"]')) return { client: id, step: { title: "Waiting for the quote", say: `${name} is Extra Large, so it's priced by quote. You'll get an email when it's ready: pay it here and we'll carry on.` } };
    return { client: id, step: null };
  }
  const mods = CLIENT_MODULES.filter((x) => document.querySelector(navLink(base + x.path))); // what this client's menu shows
  if (suffix === "" || suffix === "/checkout") return { client: id, step: congrats(mods[0], true) };
  const mod = moduleAt(suffix);
  if (!mod) return { client: id, step: null };
  const k = mods.indexOf(mod), nx = mods[k + 1];
  return { client: id, step: {
    kicker: k >= 0 ? `${name} · ${k + 1} of ${mods.length}` : name, title: mod.name,
    say: nx ? `${mod.say} When you're ready, select ${nx.name}.` : `${mod.say} That's the whole of ${name}'s file: you know your way around now.`,
    ring: nx && navLink(base + nx.path), next: nx && { label: nx.name, href: base + nx.path }, end: !nx,
  } };
}

export function Vic({ who, area = "firm", canAdd = false, canImport = false, welcome: auto }: { who: string; area?: "firm" | "portal"; canAdd?: boolean; canImport?: boolean; welcome: boolean }) {
  const portal = area === "portal", home = portal ? "/portal" : "/app";
  const KEY = `dpoc-vic:${who}`, hush = HUSH + who, minKey = MIN + who;
  const path = usePathname(), params = useSearchParams(), router = useRouter(), search = params.toString();
  const [mounted, setMounted] = useState(false);
  const [journey, setJourney] = useState<Journey | null>(null);
  const [welcome, setWelcome] = useState(false);
  const [bye, setBye] = useState(false);
  const [min, setMin] = useState(false);
  const [step, setStep] = useState<Step | null>(null);
  const [looking, setLooking] = useState(false); // working out what to say on a page that's still loading
  const [rect, setRect] = useState<DOMRect | null>(null);
  const ring = useRef<HTMLElement | null>(null), first = useRef<HTMLButtonElement>(null);

  const save = useCallback((j: Journey | null) => {
    setJourney(j);
    if (j) localStorage.setItem(KEY, JSON.stringify(j)); else localStorage.removeItem(KEY);
  }, [KEY]);

  // Carry on a journey, or say hello on the dashboard to someone who hasn't answered yet. Help → Ask Vic says hello again.
  useEffect(() => {
    setMounted(true);
    let j: Journey | null = null;
    try { j = JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { /* start afresh */ }
    if (j?.mode) setJourney(j);
    else if (auto && window.location.pathname === home && !sessionStorage.getItem(hush)) setWelcome(true);
    setMin(sessionStorage.getItem(minKey) === "1");
    const open = () => { setBye(false); setWelcome(true); };
    window.addEventListener(OPEN, open);
    return () => window.removeEventListener(OPEN, open);
  }, [KEY, auto, hush, minKey, home]);

  // Work out what to say on this page. Pages stream in, so look again for a moment until what Vic points at is there.
  useEffect(() => {
    setStep(null);
    if (!journey) return;
    setLooking(true);
    let tries = 0, t: ReturnType<typeof setTimeout>;
    const clientPage = !portal && path.startsWith("/app/clients/") && path !== "/app/clients/new";
    const look = () => {
      if (clientPage && !document.querySelector('.client-nav, [data-vic="pay"], [data-vic="paid"], [data-vic="quote"]') && tries++ < 40) { t = setTimeout(look, 100); return; }
      const { step: st, client } = portal ? { step: portalStepFor(journey, path), client: undefined } : stepFor(journey, path, new URLSearchParams(search));
      const el = st?.ring ? document.querySelector<HTMLElement>(st.ring) : null;
      if (st?.ring && !el && tries++ < 40) { t = setTimeout(look, 100); return; }
      ring.current = el && el.getClientRects().length ? el : null; // hidden on this screen (a phone): no ring, the card's button still works
      if (!ring.current?.closest(".sidebar")) ring.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); // the side menu: don't pull the page up to it (phones)
      setRect(ring.current?.getBoundingClientRect() ?? null);
      setStep(st); setLooking(false);
      const last = path + (search ? `?${search}` : "");
      if (st && (journey.last !== last || (client && journey.client !== client))) save({ ...journey, last, client: client ?? journey.client });
    };
    look();
    return () => clearTimeout(t);
    // journey.client and .last are written here; following them would loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journey?.mode, path, search]);

  // Keep the ring on its target as the page scrolls or the window resizes.
  useEffect(() => {
    if (!step?.ring) return;
    const update = () => setRect(ring.current?.isConnected ? ring.current.getBoundingClientRect() : null);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [step]);

  const farewell = useCallback(() => {
    setWelcome(false); setStep(null); save(null); setBye(true);
    sessionStorage.setItem(hush, "1"); sessionStorage.removeItem(minKey);
  }, [save, hush, minKey]);
  useEffect(() => { if (!bye) return; const t = setTimeout(() => setBye(false), 3200); return () => clearTimeout(t); }, [bye]);

  const choose = (c: Mode | "tour" | "exit") => {
    finishTour().catch(() => {}); // answered: the welcome doesn't pop up by itself again
    sessionStorage.setItem(hush, "1");
    setWelcome(false);
    if (c === "exit") { farewell(); if (path !== home) router.push(home); return; }
    if (c === "tour") { save(null); window.dispatchEvent(new Event(TOUR)); return; }
    setMin(false); sessionStorage.removeItem(minKey);
    save({ mode: c });
    router.push(c === "import" ? "/app/import?type=clients_contacts" : c === "answers" ? "/portal/questionnaire" : home);
  };
  const minimise = (v: boolean) => { setMin(v); if (v) sessionStorage.setItem(minKey, "1"); else sessionStorage.removeItem(minKey); };

  useEffect(() => {
    if (!welcome) return;
    first.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") choose("exit"); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [welcome]);

  if (!mounted) return null;
  const R = 6;
  return createPortal(
    <>
      {welcome && (
        <div className="vic-modal">
          <div className="vic-welcome" role="dialog" aria-modal="true" aria-labelledby="vic-hi" aria-describedby="vic-intro">
            <VicFace size={124} className="vic-bob" />
            <h2 id="vic-hi">Hi, this is Vic.</h2>
            <p id="vic-intro">{portal ? "I'll be your Pilot. Welcome to your compliance portal! I presume you'll wish to do a couple of things."
              : `I'll be your Pilot. Welcome to DPO Copilot! ${canAdd ? "I presume you'll wish to do a couple of things." : "Would you like me to show you around?"}`}</p>
            {portal ? <div className="vic-choices">
              <button ref={first} type="button" className="vic-btn" onClick={() => choose("answers")}><ClipboardList aria-hidden />Answer the onboarding questions</button>
              <button type="button" className="vic-btn" onClick={() => choose("walk")}><Compass aria-hidden />Show me around</button>
              <button type="button" className="vic-btn quiet" onClick={() => choose("exit")}>Exit to dashboard</button>
            </div> : <div className="vic-choices">
              {canImport && <button ref={first} type="button" className="vic-btn" onClick={() => choose("import")}><Upload aria-hidden />Import existing clients</button>}
              {canAdd && <button ref={canImport ? undefined : first} type="button" className="vic-btn" onClick={() => choose("add")}><UserPlus aria-hidden />Add a new client</button>}
              {!canAdd && <button ref={first} type="button" className="vic-btn" onClick={() => choose("tour")}><Compass aria-hidden />Show me around</button>}
              <button type="button" className="vic-btn quiet" onClick={() => choose("exit")}>Exit to dashboard</button>
            </div>}
          </div>
        </div>
      )}

      {bye && (
        <div className="vic-card vic-bye" role="status">
          <div className="vic-top"><VicFace size={48} /><span className="vic-who"><b>Have a great day!</b><span>Call me back any time from Help → Ask Vic.</span></span></div>
        </div>
      )}

      {journey && step && !min && (
        <>
          {rect && <div className={`vic-ring${ring.current?.closest(".sidebar") ? " on-dark" : ""}`} aria-hidden style={{ top: rect.top - R, left: rect.left - R, width: rect.width + R * 2, height: rect.height + R * 2 }} />}
          <div key={path + step.title} className="vic-card" role="region" aria-label="Vic, your guide" aria-live="polite">
            <div className="vic-top">
              <VicFace size={48} />
              <span className="vic-who"><b>Vic</b><span>{step.kicker ?? "Your Pilot"}</span></span>
              <button type="button" className="vic-x" onClick={() => minimise(true)} aria-label="Minimise Vic"><Minus aria-hidden /></button>
              <button type="button" className="vic-x" onClick={farewell} aria-label="Close the guide"><X aria-hidden /></button>
            </div>
            <h2>{step.title}</h2>
            <p>{step.say}</p>
            <div className="vic-foot">
              <button type="button" className="vic-btn quiet" onClick={farewell}>Exit guide</button>
              {step.next ? <button type="button" className="vic-btn" onClick={() => { if (step.next!.mode) save({ ...journey, mode: step.next!.mode }); router.push(step.next!.href); }}>Next: {step.next.label}<ArrowRight aria-hidden /></button>
                : step.end ? <button type="button" className="vic-btn" onClick={farewell}>Finish</button> : null}
            </div>
          </div>
        </>
      )}

      {journey && step && min && (
        <button type="button" className="vic-pill" onClick={() => minimise(false)} aria-label="Open Vic, your guide"><VicFace size={40} /><span>Vic</span></button>
      )}

      {journey && !step && !looking && !welcome && journey.last && ( // somewhere Vic has nothing to say: offer the way back
        <span className="vic-pill-wrap">
          <button type="button" className="vic-pill" onClick={() => { minimise(false); router.push(journey.last!); }}><VicFace size={40} /><span>Back to the guide</span></button>
          <button type="button" className="vic-x" onClick={farewell} aria-label="Close the guide"><X aria-hidden /></button>
        </span>
      )}
    </>,
    document.body,
  );
}

/** Help → Ask Vic: Vic says hello again and offers the choices. */
export function AskVic() {
  return (
    <button type="button" className="btn" onClick={() => window.dispatchEvent(new Event(OPEN))}>
      <VicFace size={22} className="vic-inline" />Ask Vic
    </button>
  );
}
