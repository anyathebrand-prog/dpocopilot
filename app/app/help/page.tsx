import { requireFirm } from "@/lib/auth";
import { HelpPage } from "@/components/help-page";

export const metadata = { title: "Help" };

export default async function Help() {
  await requireFirm();
  return <HelpPage who="firm" />;
}
