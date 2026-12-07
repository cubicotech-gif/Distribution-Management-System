"use client";
import { Printer } from "lucide-react";
import { useStore } from "@/lib/store";
import { pcsOf } from "@/lib/calc";
import { Modal } from "./ui";
import type { Trip } from "@/lib/types";

/** The loader's paper: what goes on the truck, in loading order (last stop first). */
export default function LoadSheet({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const orders = useStore((s) => s.orders);
  const customers = useStore((s) => s.customers);
  const products = useStore((s) => s.products);
  const users = useStore((s) => s.users);
  const stops = trip.orderIds.map((id, i) => ({ o: orders.find((x) => x.id === id)!, stop: i + 1 })).filter((x) => x.o);
  const ctn = (o: (typeof stops)[number]["o"]) => o.cartons ?? 1;
  const totalCtn = stops.reduce((a, s) => a + ctn(s.o), 0);
  const sums = stops.flatMap((s) => s.o.lines).reduce<Record<string, number>>((m, l) => { const p = products.find((x) => x.id === l.productId); if (p) m[p.name] = (m[p.name] ?? 0) + pcsOf(l, p) / p.packSize; return m; }, {});
  return (
    <Modal open onClose={onClose} title={`Load sheet ${trip.folio}`} width={700}>
      <div className="printable rounded-xl border border-line bg-white p-6 text-[#16201b]">
        <div className="flex justify-between"><div><div className="text-lg font-bold tracking-wide">ZARIE DISTRIBUTORS</div><div className="text-xs text-[#4b5a52]">Load sheet · {trip.vehicle}</div></div><div className="text-right text-xs"><div className="num font-bold">{trip.folio}</div><div>{new Date(trip.createdAt).toLocaleDateString("en-GB")}</div></div></div>
        <div className="my-3 text-xs">Driver: <b>{users.find((u) => u.id === trip.driverId)?.name}</b> · Total <b className="num">{totalCtn} cartons</b></div>
        <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#8a968f]">Load in this order: last stop first, first stop nearest the door</div>
        <table className="mb-4 w-full text-xs">
          <thead><tr className="border-b border-[#d3d9d0] text-left text-[10px] uppercase tracking-wider text-[#8a968f]"><th className="py-1.5">Load #</th><th>Drop</th><th>Customer</th><th>Challan</th><th>Invoice</th><th className="text-right">Cartons</th><th className="pl-3">Loaded</th></tr></thead>
          <tbody>{[...stops].reverse().map(({ o, stop }, k) => { const c = customers.find((x) => x.id === o.customerId); return (
            <tr key={o.id} className="border-b border-[#e4e8e2]"><td className="num py-1.5 font-bold">{k + 1}</td><td className="num">Stop {stop}</td><td>{c?.name} · {c?.area}</td><td className="num">{o.challanNo}</td><td className="num">{o.invoiceNo ?? "—"}</td><td className="num text-right">{ctn(o)}</td><td className="pl-3">☐</td></tr>); })}</tbody>
        </table>
        <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#8a968f]">Total to load</div>
        <table className="w-full text-xs"><tbody>{Object.entries(sums).map(([n, q]) => <tr key={n} className="border-b border-[#e4e8e2]"><td className="py-1">{n}</td><td className="num text-right">{Math.round(q * 10) / 10} ctn</td></tr>)}</tbody></table>
        <div className="mt-8 text-[11px] text-[#8a968f]">Loaded by ____________ · Checked by ____________ · Driver ____________</div>
      </div>
      <div className="no-print mt-4 flex justify-end gap-2"><button className="btn" onClick={onClose}>Close</button><button className="btn btn-primary" onClick={() => window.print()}><Printer size={14} /> Print</button></div>
    </Modal>
  );
}
