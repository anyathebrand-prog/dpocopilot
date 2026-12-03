"use server";
// Saving a website and re-running its privacy check, from the client's workspace overview, the client portal and the
// DPCO's firm profile. The check runs before the page reloads (a few seconds), so the result is there when it does.
import { redirect } from "next/navigation";
import { requireClient, requireFirmRole, audit } from "@/lib/auth";
import { q } from "@/lib/db";
import { str, back, flash } from "@/lib/form";
import { websiteUrl } from "@/lib/site-text";
import { checkClientWebsite, checkFirmWebsite } from "@/lib/site-check";

const done = (to: string, r: { error?: string } | null) =>
  redirect(flash(to, r?.error ? `Website saved, but it couldn't be checked: ${r.error}` : r ? "Website checked" : "Website removed", r?.error ? "error" : "ok"));

/** Client's website: workspace members on the client, or the client's own contacts in the portal. */
export async function saveClientWebsite(fd: FormData) {
  const { user, client } = await requireClient(str(fd, "client_id"), { write: true, portal: true });
  const to = back(fd), raw = str(fd, "website"), url = raw ? websiteUrl(raw) : null;
  if (raw && !url) redirect(flash(to, "Enter the website like example.com or https://example.com.", "error"));
  if (url !== client.website) {
    await q("update clients set website = $2, website_check = null where id = $1", [client.id, url]);
    await audit(user, "update", "client", client.id, { client_id: client.id, details: { website: url } });
  }
  done(to, await checkClientWebsite(client.id));
}

/** The DPCO's own website (Firm Admin). */
export async function recheckFirmWebsite(fd: FormData) {
  const u = await requireFirmRole("firm_admin");
  done(back(fd), await checkFirmWebsite(u.firm_id));
}
