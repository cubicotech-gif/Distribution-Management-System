"use client";
import { useState } from "react";
import { useStore, useUser } from "@/lib/store";
import { ago } from "@/lib/calc";
import { Modal, toast } from "./ui";
import type { Customer } from "@/lib/types";

/** Everything a booker has written about a customer, with a reply box for the open complaints. */
export default function FeedbackModal({ c, onClose }: { c: Customer; onClose: () => void }) {
  const customer = useStore((s) => s.customers.find((x) => x.id === c.id)) ?? c;
  const orders = useStore((s) => s.orders);
  const users = useStore((s) => s.users);
  const resolve = useStore((s) => s.resolveFeedback);
  const user = useUser();
  const [reply, setReply] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const list = [...(customer.feedback ?? [])].sort((a, b) => (a.status === b.status ? b.at - a.at : a.status === "open" ? -1 : 1));
  return (
    <Modal open onClose={onClose} title={`Complaints and notes · ${c.name}`} width={560}>
      {list.length === 0 && <div className="py-6 text-center text-ink3">Nothing written for this customer yet.</div>}
      <div className="space-y-2.5">
        {list.map((f) => (
          <div key={f.id} className="rounded-xl border border-line p-3 text-[12.5px]">
            <div className="flex items-center gap-2">
              <span className={`chip capitalize ${f.kind === "complaint" ? (f.status === "open" ? "chip-warn" : "chip-ok") : "chip-mute"}`}>{f.kind === "complaint" ? (f.status === "open" ? "Open complaint" : "Resolved") : f.kind}</span>
              <span className="text-[11px] text-ink3">{users.find((u) => u.initials === f.by)?.name ?? f.by} · {ago(f.at)}{f.orderId ? ` · ${orders.find((o) => o.id === f.orderId)?.invoiceNo ?? ""}` : ""}</span>
            </div>
            <div className="mt-1.5">{f.text}</div>
            {f.reply && <div className="mt-1.5 rounded-lg bg-accentwash px-2.5 py-1.5"><b>Reply:</b> {f.reply.text} <span className="text-ink3">({f.reply.by}, {ago(f.reply.at)})</span></div>}
            {f.kind === "complaint" && f.status === "open" && (
              <div className="mt-2 flex gap-2">
                <input className="field flex-1" aria-label="Reply" placeholder="What was done about it?" value={reply[f.id] ?? ""} onChange={(e) => setReply({ ...reply, [f.id]: e.target.value })} />
                <button className="btn btn-primary" onClick={() => { const t = (reply[f.id] ?? "").trim(); if (t.length < 3) { setErr("Write what was done before resolving"); return; } setErr(""); resolve(c.id, f.id, t, user?.initials ?? "KH"); toast("Complaint resolved. The booker will see your reply"); }}>Resolve</button>
              </div>
            )}
          </div>
        ))}
      </div>
      {err && <div className="mt-2 text-xs font-semibold text-[var(--bad-fg)]">{err}</div>}
    </Modal>
  );
}
