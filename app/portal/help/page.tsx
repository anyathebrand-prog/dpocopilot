import { requireContact } from "@/lib/auth";
import { HelpPage } from "@/components/help-page";

export const metadata = { title: "Help" };

export default async function PortalHelp() {
  await requireContact();
  return <HelpPage who="client" />;
}
