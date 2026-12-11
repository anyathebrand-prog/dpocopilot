import { redirect } from "next/navigation";
import { getUser, home } from "@/lib/auth";
import { signOut } from "@/lib/auth-actions";
import { Banner } from "@/components/ui";
import "@/components/console.css";
import { INSTALL } from "@/lib/install";

/** Where a team member, or a client contact of the firm's clients, lands when the Secretary has archived the firm. */
export default async function FirmArchived() {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (!u.firm_archived) redirect(home(u));
  return (
    <div className="cx" style={{ maxWidth: 640, margin: "48px auto", padding: "0 16px" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small static PNG */}
      <img src={INSTALL.logo} alt={INSTALL.name} style={{ height: 36, marginBottom: 24 }} />
      <h1 style={{ marginTop: 0 }}>{u.kind === "contact" ? "Portal access is paused" : "This workspace is archived"}</h1>
      <Banner kind="warn">
        <b>{u.firm_name}</b>&apos;s workspace on {INSTALL.name} has been archived, so you can&apos;t sign in to it for now. Nothing has been deleted.{" "}
        {u.kind === "contact"
          ? <>Contact {u.firm_name} directly, including to report a data breach.</>
          : <>To have it restored, contact {INSTALL.name}.</>}
      </Banner>
      <form action={signOut} style={{ marginTop: 16 }}><button className="btn secondary" type="submit">Sign out</button></form>
    </div>
  );
}
