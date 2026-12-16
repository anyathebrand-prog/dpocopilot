import { sendCarReminders } from "@/lib/reminders";
import { generateRenewalNotices } from "@/lib/renewal-notices";
import { sendSubscriptionReminders } from "@/lib/subscription";
import { checkNdpcUpdates } from "@/lib/ndpc-updates";

// Call once a day (e.g. 08:00 WAT) from any scheduler: Vercel Cron, system cron, or `curl -H "authorization: Bearer $CRON_SECRET"`.
// ponytail: a plain HTTP trigger; move to the pg-boss deadline scheduler (TRD §5) when more reminder types arrive.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret ? req.headers.get("authorization") === `Bearer ${secret}` : process.env.NODE_ENV !== "production";
  if (!allowed) return new Response("Unauthorized", { status: 401 });
  return Response.json({ car: await sendCarReminders(), renewals: await generateRenewalNotices(), subscriptions: await sendSubscriptionReminders(), ndpc: await checkNdpcUpdates() }); // renewals: from 1 November, once a year; ndpc: new posts and documents on ndpc.gov.ng, emailed to the Secretary
}
