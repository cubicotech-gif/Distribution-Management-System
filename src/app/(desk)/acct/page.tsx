"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useStore } from "@/lib/store";
import { fmt, overdueAmount } from "@/lib/calc";
import { Avatar, Empty, useHydrated } from "@/components/ui";

export default function AcctHub() {
  const ready = useHydrated();
  const payments = useStore((s) => s.payments);
  const customers = useStore((s) => s.customers);
  const trips = useStore((s) => s.trips);
  const users = useStore((s) => s.users);
  const orders = useStore((s) => s.orders);
  if (!ready) return <div className="grid h-full place-items-center text-ink3">Loading…</div>;

  const cheques = payments.filter((p) => p.mode === "cheque");
  const st = (p: (typeof cheques)[number]) => p.cheque?.status ?? "received";
  const sum = (xs: typeof cheques) => xs.reduce((a, p) => a + p.amount, 0);
  const inHand = cheques.filter((p) => st(p) === "received"), bounced = cheques.filter((p) => st(p) === "bounced");
  const toSettle = trips.filter((t) => t.status === "out");
  const owing = customers.filter((c) => c.balance > 0).sort((a, b) => b.balance - a.balance);
  const total = owing.reduce((a, c) => a + c.balance, 0);
  const since = Date.now() - 7 * 86400000;
  const recent = payments.filter((p) => p.at >= since);
  const people = Array.from(new Set(recent.map((p) => p.by)));
  const who = (init: string) => users.find((u) => u.initials === init)?.name ?? init;
  const row = (init: string) => { const xs = recent.filter((p) => p.by === init); const m = (k: string) => xs.filter((p) => p.mode === k).reduce((a, p) => a + p.amount, 0); return { init, cash: m("cash"), cheque: m("cheque"), online: m("online"), n: xs.length }; };

  return (
    <div className="mx-auto flex h-full max-w-[1100px] flex-col gap-4 overflow-auto pb-6">
      <div><h1 className="text-[18px] font-bold">Accounts hub</h1><p className="text-ink2">Money coming in: what each booker and delivery boy collected, cheques and bounces, and what each customer still owes. The back office reads its balances from here.</p></div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/accounts" className="panel p-4 transition hover:border-accent"><div className="th">Cheques in hand</div><div className="num mt-1 text-2xl font-bold">Rs. {fmt(sum(inHand))}</div><div className="text-xs text-ink2">{inHand.length} to deposit</div></Link>
        <Link href="/accounts" className="panel p-4 transition hover:border-accent"><div className="th">Bounced</div><div className={`num mt-1 text-2xl font-bold ${bounced.length ? "text-[var(--bad-fg)]" : ""}`}>Rs. {fmt(sum(bounced))}</div><div className="text-xs text-ink2">{bounced.length ? `${bounced.length} cheque(s) to chase` : "None"}</div></Link>
        <Link href="/settlements" className="panel p-4 transition hover:border-accent"><div className="th">Trips on the road</div><div className="num mt-1 text-2xl font-bold">{toSettle.length}</div><div className="text-xs text-ink2">Cash to count when they return</div></Link>
        <Link href="/recovery" className="panel p-4 transition hover:border-accent"><div className="th">Customers owe</div><div className="num mt-1 text-2xl font-bold">Rs. {fmt(total)}</div><div className="text-xs text-ink2">{owing.length} customer(s)</div></Link>
      </div>

      <section className="panel">
        <div className="border-b border-line px-4 py-3 text-[15px] font-semibold">Collections by person, last 7 days</div>
        {people.length === 0 ? <Empty title="No collections yet" hint="Payments taken by the delivery boy or recorded in Recovery appear here." /> : (
          <table className="w-full text-[12.5px]">
            <thead><tr className="th text-left"><th className="px-4 py-2">Collected by</th><th className="text-right">Cash</th><th className="text-right">Cheque</th><th className="text-right">Online</th><th className="pr-4 text-right">Payments</th></tr></thead>
            <tbody>{people.map((i) => { const r = row(i); return (
              <tr key={i} className="border-t border-line"><td className="px-4 py-2"><span className="flex items-center gap-2"><Avatar initials={i} size={22} />{who(i)}</span></td><td className="num py-2 text-right">{fmt(r.cash)}</td><td className="num py-2 text-right">{fmt(r.cheque)}</td><td className="num py-2 text-right">{fmt(r.online)}</td><td className="num py-2 pr-4 text-right">{r.n}</td></tr>); })}</tbody>
          </table>
        )}
      </section>

      <section className="panel">
        <div className="flex items-center justify-between border-b border-line px-4 py-3"><div className="text-[15px] font-semibold">Customers to settle</div><Link href="/recovery" className="btn h-8">Receive a payment <ArrowRight size={13} /></Link></div>
        {owing.length === 0 ? <div className="px-4 py-6 text-center text-ink3">Everyone is settled.</div> : (
          <table className="w-full text-[12.5px]">
            <thead><tr className="th text-left"><th className="px-4 py-2">Customer</th><th>Booker</th><th className="text-right">Owes</th><th className="pr-4 text-right">Overdue</th></tr></thead>
            <tbody>{owing.map((c) => { const od = overdueAmount(orders, c); return (
              <tr key={c.id} className="border-t border-line"><td className="px-4 py-2 font-medium">{c.name}</td><td className="py-2 text-ink2">{users.find((u) => u.id === c.bookerId)?.name ?? "—"}</td><td className="num py-2 text-right font-semibold">Rs. {fmt(c.balance)}</td><td className={`num py-2 pr-4 text-right ${od > 0 ? "font-semibold text-[var(--bad-fg)]" : "text-ink3"}`}>{od > 0 ? `Rs. ${fmt(od)}` : "—"}</td></tr>); })}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}
