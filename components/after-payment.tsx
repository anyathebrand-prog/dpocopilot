"use client";
// Back from Paystack with the client paid: count down, then open the client's Onboarding (or go now).
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export const ONBOARDING_DELAY = 10; // seconds

export function GoToOnboarding({ href }: { href: string }) {
  const router = useRouter();
  const [left, setLeft] = useState(ONBOARDING_DELAY);
  useEffect(() => {
    if (left <= 0) { router.replace(href); return; }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left, href, router]);
  return (
    <div className="row" style={{ alignItems: "center", marginTop: 12 }} role="status">
      <span>Next: onboarding. Taking you there in <b className="num">{Math.max(left, 0)}</b> second{left === 1 ? "" : "s"}…</span>
      <Link className="btn" href={href} replace>Go to Onboarding now</Link>
    </div>
  );
}
