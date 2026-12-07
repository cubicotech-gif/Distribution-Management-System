"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { useStore, useUser } from "@/lib/store";
import { Avatar, Empty, toast, useHydrated } from "@/components/ui";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function OpsHub() {
  const ready = useHydrated();
  const users = useStore((s) => s.users);
  const customers = useStore((s) => s.customers);
  const products = useStore((s) => s.products);
  const purchases = useStore((s) => s.purchases);
  const setPlan = useStore((s) => s.setRoutePlan);
  const move = useStore((s) => s.moveCustomer);
  const user = useUser();
  const by = user?.initials ?? "—";
  const [pick, setPick] = useState<Record<string, string>>({});
  const bookers = users.filter((u) => u.role === "booker");
  const cn = (id: string) => customers.find((c) => c.id === id)?.name ?? id;

  if (!ready) return <div className="grid h-full place-items-center text-ink3">Loading…</div>;

  const low = products.filter((p) => p.status !== "unlisted" && p.stock <= p.reorder);
  const open = purchases.filter((p) => p.status === "ordered" || p.status === "partial");
  const unplanned = customers.filter((c) => { const b = bookers.find((u) => u.id === c.bookerId); return b && !DAYS.some((d) => b.routePlan?.[d]?.includes(c.id)); });
  const ctn = (p: (typeof products)[number], n: number) => Math.floor(n / p.packSize);

  return (
    <div className="mx-auto flex h-full max-w-[1100px] flex-col gap-4 overflow-auto pb-6">
      <div><h1 className="text-[18px] font-bold">Operations hub</h1><p className="text-ink2">Everything that keeps the business running day to day: who visits which shop, what is on the shelf, what is coming from the factory. The back office works from this.</p></div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Link href="/planner" className="panel p-4 transition hover:border-accent"><div className="th">Low on stock</div><div className="num mt-1 text-2xl font-bold">{low.length}</div><div className="text-xs text-ink2">{low.length ? low.slice(0, 3).map((p) => p.name).join(", ") + (low.length > 3 ? "…" : "") : "All products above their reorder level"}</div></Link>
        <Link href="/receiving" className="panel p-4 transition hover:border-accent"><div className="th">Factory orders on the way</div><div className="num mt-1 text-2xl font-bold">{open.length}</div><div className="text-xs text-ink2">{open.length ? "Open the list to receive the delivery" : "Nothing pending from the factory"}</div></Link>
        <div className="panel p-4"><div className="th">Shops not on any day</div><div className="num mt-1 text-2xl font-bold">{unplanned.length}</div><div className="text-xs text-ink2">{unplanned.length ? unplanned.map((c) => c.name).join(", ") : "Every shop is on a booker's weekly route"}</div></div>
      </div>

      <section className="flex flex-col gap-3">
        <div className="text-[15px] font-semibold">Bookers and weekly routes</div>
        {bookers.length === 0 && <Empty title="No bookers yet" />}
        {bookers.map((b) => {
          const mine = customers.filter((c) => c.bookerId === b.id);
          return (
            <div key={b.id} className="panel">
              <div className="flex items-center gap-3 border-b border-line px-4 py-3"><Avatar initials={b.initials} size={28} /><div className="flex-1"><div className="font-semibold">{b.name}</div><div className="text-xs text-ink2">{mine.length} shop{mine.length === 1 ? "" : "s"}: {mine.map((c) => c.name).join(", ") || "none"}</div></div></div>
              <div className="divide-y divide-line">
                {DAYS.map((d) => {
                  const ids = (b.routePlan?.[d] ?? []).filter((id) => mine.some((c) => c.id === id));
                  const free = mine.filter((c) => !ids.includes(c.id));
                  const key = `${b.id}-${d}`;
                  return (
                    <div key={d} className="flex flex-wrap items-center gap-2 px-4 py-2">
                      <span className="th w-10">{d}</span>
                      {ids.length === 0 && <span className="text-xs text-ink3">Day off</span>}
                      {ids.map((id, i) => (
                        <span key={id} className="chip chip-info !gap-1">
                          <span className="num text-[10px] opacity-70">{i + 1}</span>{cn(id)}
                          <select aria-label={`Replace ${cn(id)} on ${d} for ${b.name}`} className="ml-1 w-14 bg-transparent text-[10px]" value="" onChange={(e) => { if (!e.target.value) return; setPlan(b.id, d, ids.map((x) => (x === id ? e.target.value : x))); toast(`${cn(e.target.value)} replaces ${cn(id)} on ${d}`); }}>
                            <option value="">Swap</option>{free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                          <button aria-label={`Remove ${cn(id)} from ${d} for ${b.name}`} className="opacity-70 hover:opacity-100" onClick={() => { setPlan(b.id, d, ids.filter((x) => x !== id)); toast(`${cn(id)} removed from ${d}`); }}><X size={11} /></button>
                        </span>
                      ))}
                      {free.length > 0 && (
                        <select aria-label={`Add shop on ${d} for ${b.name}`} className="field h-7 w-28 text-xs" value={pick[key] ?? ""} onChange={(e) => { if (!e.target.value) return; setPlan(b.id, d, [...ids, e.target.value]); setPick({ ...pick, [key]: "" }); toast(`${cn(e.target.value)} added on ${d}`); }}>
                          <option value="">+ Add shop</option>{free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
              {mine.length > 0 && bookers.length > 1 && (
                <div className="border-t border-line px-4 py-3">
                  <div className="th mb-2">Move a shop to another booker</div>
                  <div className="flex flex-wrap gap-2">
                    {mine.map((c) => (
                      <select key={c.id} aria-label={`Move ${c.name} to`} className="field h-8 w-52 text-xs" value="" onChange={(e) => { if (!e.target.value) return; move(c.id, e.target.value, by); toast(`${c.name} moved to ${users.find((u) => u.id === e.target.value)?.name}. They can place it on a day.`); }}>
                        <option value="">{c.name}: move to…</option>{bookers.filter((x) => x.id !== b.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>

      <section className="panel">
        <div className="flex items-center justify-between border-b border-line px-4 py-3"><div className="text-[15px] font-semibold">Stock on the shelf</div><Link href="/planner" className="btn h-8">Reorder planner <ArrowRight size={13} /></Link></div>
        <table className="w-full text-[12.5px]">
          <thead><tr className="th text-left"><th className="px-4 py-2">Product</th><th className="text-right">In stock</th><th className="text-right">Reorder at</th><th className="pr-4 text-right">Status</th></tr></thead>
          <tbody>{products.map((p) => { const isLow = p.stock <= p.reorder; return (
            <tr key={p.id} className="border-t border-line"><td className="px-4 py-2 font-medium">{p.name}</td><td className="num py-2 text-right font-semibold">{ctn(p, p.stock)} ctn</td><td className="num py-2 text-right text-ink2">{ctn(p, p.reorder)} ctn</td><td className="py-2 pr-4 text-right"><span className={`chip ${isLow ? "chip-warn" : "chip-ok"}`}>{isLow ? "Reorder" : "OK"}</span></td></tr>); })}</tbody>
        </table>
      </section>

      <section className="panel">
        <div className="flex items-center justify-between border-b border-line px-4 py-3"><div className="text-[15px] font-semibold">Factory orders</div><Link href="/receiving" className="btn h-8">Open orders and receiving <ArrowRight size={13} /></Link></div>
        {open.length === 0 ? <div className="px-4 py-6 text-center text-ink3">No open factory orders.</div> : open.map((p) => (
          <div key={p.id} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-0"><span className="num font-semibold">{p.folio}</span><span className="text-ink2">{p.supplier}</span><span className="num text-xs text-ink3">{p.lines.reduce((a, l) => a + l.ordered, 0)} ctn</span><span className="ml-auto text-xs text-ink2">Expected {new Date(p.expectedAt).toLocaleDateString()}</span><span className={`chip ${p.status === "partial" ? "chip-warn" : "chip-info"}`}>{p.status === "partial" ? "Part received" : "Ordered"}</span></div>
        ))}
      </section>
    </div>
  );
}
