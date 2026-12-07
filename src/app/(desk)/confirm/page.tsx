"use client";
import { useMemo, useState } from "react";
import { Printer, Truck } from "lucide-react";
import { useStore, useUser } from "@/lib/store";
import { ago, fmt, isExpired, pcsOf, sellable } from "@/lib/calc";
import { VEHICLES } from "@/lib/seed";
import { Avatar, Empty, Spinner, toast, useBusy } from "@/components/ui";
import Challan from "@/components/Challan";
import LoadSheet from "@/components/LoadSheet";
import MasterForm from "@/components/MasterForm";
import type { Order, Product, Trip } from "@/lib/types";

const REASONS = ["Not on the shelf", "Damaged", "Near or past expiry", "Counted short"];
function take(p: Product, pcs: number) {
  const out: { no: string; expiry: string; pcs: number; bin: string }[] = [];
  let need = pcs;
  for (const b of [...p.batches].sort((a, b) => a.expiry.localeCompare(b.expiry))) {
    if (need <= 0) break;
    if (isExpired(b.expiry)) continue;
    const t = Math.min(b.qty, need);
    out.push({ no: b.no, expiry: b.expiry, pcs: t, bin: b.bin }); need -= t;
  }
  return out;
}

export default function Confirm() {
  const orders = useStore((s) => s.orders);
  const customers = useStore((s) => s.customers);
  const products = useStore((s) => s.products);
  const users = useStore((s) => s.users);
  const trips = useStore((s) => s.trips);
  const confirm = useStore((s) => s.confirmAndLoad);
  const refuse = useStore((s) => s.refuseOrder);
  const user = useUser();
  const by = user?.initials ?? "—";
  const [busy, run] = useBusy();
  const queue = orders.filter((o) => o.status === "approved" && !o.pickHold);
  const [sel, setSel] = useState<string[] | null>(null); // null = everything
  const picked = sel ?? queue.map((o) => o.id);
  const [found, setFound] = useState<Record<string, Record<number, number>>>({});
  const [why, setWhy] = useState<Record<string, Record<number, string>>>({});
  const [vehicle, setVehicle] = useState(VEHICLES[0].no);
  const drivers = users.filter((u) => u.role === "delivery");
  const [driver, setDriver] = useState(drivers[0]?.id ?? "");
  const [refusing, setRefusing] = useState<Order | null>(null);
  const [docs, setDocs] = useState<{ trip: Trip; ids: string[] } | null>(null);
  const [sheet, setSheet] = useState<Trip | null>(null);
  const [challan, setChallan] = useState<Order | null>(null);
  const [err, setErr] = useState("");

  const cust = (o: Order) => customers.find((c) => c.id === o.customerId);
  const prod = (id: string) => products.find((p) => p.id === id)!;
  const defFound = (o: Order, i: number) => { const l = o.lines[i], p = prod(l.productId); const per = l.unit === "ctn" ? p.packSize : 1; return Math.min(l.qty, Math.floor(sellable(p) / per)); };
  const val = (o: Order, i: number) => found[o.id]?.[i] ?? defFound(o, i);
  const shortLines = (o: Order) => o.lines.map((l, i) => ({ l, i })).filter(({ l, i }) => val(o, i) < l.qty);
  const veh = VEHICLES.find((v) => v.no === vehicle)!;
  const ctnOf = (o: Order) => Math.max(1, Math.round(o.lines.reduce((a, l, i) => { const p = prod(l.productId); const q = val(o, i); return a + (l.unit === "ctn" ? q : q / p.packSize); }, 0)));
  const chosen = queue.filter((o) => picked.includes(o.id));
  const totalCtn = chosen.reduce((a, o) => a + ctnOf(o), 0);
  const over = totalCtn > veh.capacity;
  const missingReason = chosen.some((o) => shortLines(o).some(({ i }) => !why[o.id]?.[i]));
  const nothing = chosen.some((o) => o.lines.every((_, i) => val(o, i) <= 0));

  const submit = () => {
    if (!chosen.length) { setErr("Tick at least one order"); return; }
    if (nothing) { setErr("An order with nothing on the shelf must be refused instead, not loaded"); return; }
    if (missingReason) { setErr("Choose a reason for every short line"); return; }
    if (!driver) { setErr("Choose the delivery boy"); return; }
    setErr("");
    run(() => {
      const r = confirm(chosen.map((o) => ({ id: o.id, picked: Object.fromEntries(o.lines.map((_, i) => [i, val(o, i)])), reasons: why[o.id] ?? {} })), vehicle, driver, by);
      if (r) { setDocs({ trip: useStore.getState().trips.find((t) => t.id === r.tripId)!, ids: r.orderIds }); toast(`Challans and load sheet created for ${r.orderIds.length} order${r.orderIds.length > 1 ? "s" : ""}`); setSel(null); }
    });
  };

  const live = useMemo(() => trips.filter((t) => t.status !== "closed"), [trips]);

  return (
    <div className="grid h-full grid-cols-[1fr_minmax(340px,34%)] gap-3">
      <div className="flex min-h-0 flex-col gap-3 overflow-auto pr-1">
        <div><h1 className="text-[18px] font-bold">Confirm and load</h1><p className="text-ink2">Back office has approved these orders and already issued the invoices. Check each line against the physical stock. One confirm creates the challans and the load sheet together.</p></div>
        {queue.length === 0 && !docs && <Empty title="Nothing to confirm" hint="Approved orders from the back office show up here." />}
        {queue.map((o) => {
          const c = cust(o);
          const on = picked.includes(o.id);
          const sh = shortLines(o);
          return (
            <div key={o.id} className={`panel ${on ? "" : "opacity-60"}`}>
              <div className="flex items-center gap-3 border-b border-line px-4 py-3">
                <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" aria-label={`Include ${c?.name}`} checked={on} onChange={() => setSel(on ? picked.filter((x) => x !== o.id) : [...picked, o.id])} />
                <Avatar initials={users.find((u) => u.id === o.bookerId)?.initials ?? "—"} size={26} />
                <div className="min-w-0 flex-1"><div className="font-semibold">{c?.name}</div><div className="num text-[11px] text-ink3">{o.folio} · {o.invoiceNo} · approved {ago(o.trail.find((t) => t.status === "approved")?.at ?? o.createdAt)}</div></div>
                {sh.length > 0 && <span className="chip chip-warn">{sh.length} short</span>}
                <button className="btn h-8" onClick={() => setRefusing(o)}>Refuse</button>
              </div>
              <table className="w-full text-[12.5px]">
                <thead><tr className="th text-left"><th className="px-4 py-2">Product</th><th>Take from (batch · bin)</th><th className="text-right">Ordered</th><th className="w-28 pr-4 text-right">Found on shelf</th></tr></thead>
                <tbody>{o.lines.map((l, i) => {
                  const p = prod(l.productId); const per = l.unit === "ctn" ? p.packSize : 1;
                  const t = take(p, val(o, i) * per);
                  const short = val(o, i) < l.qty;
                  return (
                    <tr key={i} className="border-t border-line align-top">
                      <td className="px-4 py-2"><div className="font-medium">{p.name}</div>{l.isFree && <span className="chip chip-info !py-0 text-[10px]">Free goods</span>}</td>
                      <td className="num py-2 text-ink2">{t.length ? t.map((x) => `${x.bin} · ${x.no} (${x.expiry})`).join(", ") : "—"}</td>
                      <td className="num py-2 text-right font-semibold">{l.qty} {l.unit}</td>
                      <td className="py-2 pr-4 text-right">
                        <input className={`field num w-20 text-right font-bold ${short ? "field-err" : ""}`} type="number" min={0} max={l.qty} aria-label={`Found ${p.name}`} value={val(o, i)} onChange={(e) => setFound({ ...found, [o.id]: { ...found[o.id], [i]: Math.max(0, Math.min(l.qty, +e.target.value || 0)) } })} />
                        {short && <select className="field mt-1 h-8 w-full text-xs" aria-label={`Reason ${p.name}`} value={why[o.id]?.[i] ?? ""} onChange={(e) => setWhy({ ...why, [o.id]: { ...why[o.id], [i]: e.target.value } })}><option value="">Why short?</option>{REASONS.map((r) => <option key={r}>{r}</option>)}</select>}
                      </td>
                    </tr>);
                })}</tbody>
              </table>
              {sh.length > 0 && <div className="border-t border-line bg-[var(--warn-bg)] px-4 py-2 text-[12px] text-[var(--warn-fg)]">The invoice already issued is for the full order. The back office will correct it once you confirm, and the short quantity becomes a backorder.</div>}
            </div>
          );
        })}

        {live.length > 0 && (
          <div className="panel">
            <div className="border-b border-line px-4 py-3 text-[14px] font-semibold">Loads in progress</div>
            {live.map((t) => (
              <div key={t.id} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-0">
                <Truck size={16} className="text-ink3" /><span className="num font-semibold">{t.folio}</span><span className="num text-ink3">{t.vehicle}</span>
                <span className="text-xs text-ink2">{users.find((u) => u.id === t.driverId)?.name} · {t.orderIds.length} orders</span>
                <span className={`chip ml-auto ${t.status === "out" ? "chip-info" : t.loadedAt ? "chip-ok" : "chip-warn"}`}>{t.status === "out" ? "On the road" : t.loadedAt ? "Loaded" : "Being loaded"}</span>
                <button className="btn h-7" onClick={() => setSheet(t)}>Load sheet</button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="panel flex h-fit flex-col gap-3 p-4">
        <div className="text-[14px] font-semibold">Load sheet</div>
        <div className="text-xs text-ink2">{chosen.length} order{chosen.length === 1 ? "" : "s"} ticked · <b className="num text-ink">{totalCtn}</b> of {veh.capacity} cartons</div>
        <label className="block text-xs text-ink2">Vehicle<select className="field mt-1" value={vehicle} onChange={(e) => setVehicle(e.target.value)}>{VEHICLES.map((v) => <option key={v.no} value={v.no}>{v.no} · {v.label} · {v.capacity} ctn</option>)}</select></label>
        <label className="block text-xs text-ink2">Delivery boy<select className="field mt-1" value={driver} onChange={(e) => setDriver(e.target.value)}>{drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        {over && <div className="rounded-lg bg-[var(--bad-bg)] px-3 py-2 text-xs font-semibold text-[var(--bad-fg)]">{totalCtn} cartons is too much for this vehicle. Choose a bigger one or untick an order.</div>}
        {err && <div className="text-xs font-semibold text-[var(--bad-fg)]">{err}</div>}
        <button className="btn btn-primary h-11 w-full justify-center" disabled={busy || over || !chosen.length} onClick={submit}>{busy && <Spinner />} Confirm {chosen.length || ""} · print challans and load sheet</button>
        <div className="text-[11px] text-ink3">The loader loads from the printed sheet. The delivery boy confirms the load in his app and leaves the warehouse.</div>
        {docs && (
          <div className="rounded-xl border border-accent bg-accentwash p-3">
            <div className="text-[13px] font-bold">Ready to print · {docs.trip.folio}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn btn-primary h-8" onClick={() => setSheet(docs.trip)}><Printer size={13} /> Load sheet</button>
              {docs.ids.map((id) => { const o = orders.find((x) => x.id === id); return o ? <button key={id} className="btn h-8" onClick={() => setChallan(o)}><Printer size={13} /> {o.challanNo} · {cust(o)?.name?.split(" ")[0]}</button> : null; })}
            </div>
          </div>
        )}
      </div>

      {refusing && (
        <MasterForm<{ reason: string }> title={`Refuse ${cust(refusing)?.name}`} initial={{ reason: "" }} onClose={() => setRefusing(null)}
          fields={[{ key: "reason", label: "Why can't the warehouse supply this order?", required: true, wide: true, hint: "For example: stock on hold, goods damaged, wrong quantity booked" }]}
          footer={() => <div className="text-xs text-ink2">The invoice is withdrawn and the order goes back to the back office with your reason.</div>}
          onSave={(v) => { refuse(refusing.id, v.reason.trim(), by); setRefusing(null); toast("Order sent back to the back office"); }} />
      )}
      {sheet && <LoadSheet trip={sheet} onClose={() => setSheet(null)} />}
      {challan && <Challan o={challan} onClose={() => setChallan(null)} />}
    </div>
  );
}
