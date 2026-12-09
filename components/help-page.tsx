import { GUIDES, guideBody } from "@/lib/guide";
import { StartTour } from "./tour";
import { AskVic } from "./vic";

const dl = (who: "firm" | "client", format: "pdf" | "doc") => `/export?kind=guide&who=${who}&format=${format}`;

/** Help: the "How DPO Copilot works" guide on screen, with PDF and Word downloads. Firm users can also download the client guide to share. */
export function HelpPage({ who }: { who: "firm" | "client" }) {
  const g = GUIDES[who];
  return (
    <>
      <h1 style={{ fontSize: 28 }}>How DPO Copilot works</h1>
      <p>{g.intro}</p>
      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="row" style={{ alignItems: "center" }}>
          <span style={{ flex: "1 1 220px" }}><b>Vic, your guide</b><span className="meta" style={{ display: "block" }}>{who === "firm"
            ? "Ask Vic to walk you through importing or adding a client and each part of its file, or take a short tour of the workspace that moves on by itself."
            : "Ask Vic to help with your onboarding questions or show you around the portal page by page, or take a short tour that moves on by itself."}</span></span>
          <AskVic />
          <StartTour />
        </div>
      </section>
      <section className="panel" style={{ marginBottom: 24 }}>
        <div className="row" style={{ alignItems: "center" }}>
          <b style={{ flex: "1 1 220px" }}>{who === "firm" ? "Workspace guide (DPCO and Solo DPO)" : "Portal guide"}</b>
          <a className="btn" href={dl(who, "pdf")} target="_blank">Download PDF</a>
          <a className="btn secondary" href={dl(who, "doc")}>Download Word</a>
        </div>
        {who === "firm" && (
          <div className="row" style={{ alignItems: "center", marginTop: 12 }}>
            <span style={{ flex: "1 1 220px" }}><b>Client portal guide</b><span className="meta" style={{ display: "block" }}>To share with your clients&apos; contacts.</span></span>
            <a className="btn secondary" href={dl("client", "pdf")} target="_blank">Download PDF</a>
            <a className="btn secondary" href={dl("client", "doc")}>Download Word</a>
          </div>
        )}
      </section>
      <nav aria-label="Guide contents" className="meta" style={{ marginBottom: 16 }}>
        {g.sections.map((s, i) => <span key={s.title}>{i > 0 && " · "}<a href={`#g-${i + 1}`}>{s.title}</a></span>)}
      </nav>
      {/* Our own static guide text, escaped in guideBody. */}
      <div className="guide" dangerouslySetInnerHTML={{ __html: guideBody(g).replace(/<h2>(\d+)\./g, '<h2 id="g-$1">$1.') }} />
    </>
  );
}
