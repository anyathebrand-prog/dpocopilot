"use client";
import { useState } from "react";

/** Lines that count: blank lines and stray spaces don't. Matches how the server splits these lists. */
export const countLines = (s: string) => s.split("\n").filter((l) => l.trim()).length;

/** A one-item-per-line textarea that shows a live count of the items typed, e.g. "4 departments". */
export function LineCountTextarea({ name, defaultValue = "", rows = 4, placeholder, noun, plural, extra }: {
  name: string; defaultValue?: string; rows?: number; placeholder?: string;
  noun: string; plural?: string; extra?: string; // extra: a second count of the same number, e.g. "Data Protection Champion"
}) {
  const [n, setN] = useState(() => countLines(defaultValue));
  const id = `${name}-count`;
  return (
    <>
      <textarea name={name} rows={rows} defaultValue={defaultValue} placeholder={placeholder} aria-describedby={id} onChange={(e) => setN(countLines(e.currentTarget.value))} />
      <span id={id} className="meta" aria-live="polite" style={{ display: "block", marginTop: 4, fontWeight: 400 }}>
        <b>{n}</b> {n === 1 ? noun : plural ?? `${noun}s`}{extra && n > 0 ? ` · ${n} ${extra}${n === 1 ? "" : "s"}` : ""}
      </span>
    </>
  );
}
