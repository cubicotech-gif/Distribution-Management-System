"use client";
import { CORE } from "@/lib/flow";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Route as RouteIcon, ClipboardList, Boxes, Truck, Wallet, LogOut, Moon, Sun, ChevronLeft, Minus, Plus, MapPin } from "lucide-react";
import { useStore, useUser } from "@/lib/store";
import { applySchemes, available, deliveryTag, creditUsedPct, fmt, lineNet, orderTotal, totals, ago, unitRate } from "@/lib/calc";
import type { Customer, Feedback, PriceList, Scheme, Line, Order, OrderStatus, Product, ReturnReason, Unit } from "@/lib/types";
import { Avatar, ConfirmHost, CreditMeter, Meter, StatusChip, Thumb, Toaster, statusLabel, ViewSwitch, toast, useHydrated, useViewMode } from "@/components/ui";
import { useTheme } from "@/components/AppShell";
import { InvoiceDoc } from "@/components/OrderDetail";

type Tab = "route" | "orders" | "stock" | "trip" | "collect";

export default function Mobile() {
  const ok = useHydrated();
  const user = useUser();
  const router = useRouter();
  const logout = useStore((s) => s.logout);
  const { t, toggle } = useTheme();
  const role = user?.role;
  const tabs: { k: Tab; l: string; icon: React.ReactNode }[] =
    role === "delivery"
      ? CORE
        ? [{ k: "trip", l: "Deliveries", icon: <Truck size={20} /> }, { k: "collect", l: "Collect", icon: <Wallet size={20} /> }]
        : [{ k: "trip", l: "Deliveries", icon: <Truck size={20} /> }, { k: "stock", l: "Stock", icon: <Boxes size={20} /> }]
      : role === "recovery"
      ? [{ k: "collect", l: "Collect", icon: <Wallet size={20} /> }, { k: "orders", l: "Invoices", icon: <ClipboardList size={20} /> }]
      : [{ k: "route", l: "Route", icon: <RouteIcon size={20} /> }, { k: "orders", l: "Orders", icon: <ClipboardList size={20} /> }, { k: "stock", l: CORE ? "Products" : "Stock", icon: <Boxes size={20} /> }];
  const [tab, setTab] = useState<Tab | null>(null);
  const [order, setOrder] = useState<string | null>(null); // customer id for new order
  const [custView, setCustView] = useState<string | null>(null); // customer page

  useEffect(() => {
    if (!ok) return;
    if (!user) router.replace("/login");
    else if (!["booker", "delivery", "recovery"].includes(user.role)) router.replace("/orders");
  }, [ok, user, router]);

  if (!ok || !user || !["booker", "delivery", "recovery"].includes(user.role)) return <div className="grid h-full place-items-center text-ink3">Loading…</div>;
  const cur = tab ?? tabs[0].k;

  if (custView && !order) return <CustomerM customerId={custView} onBack={() => setCustView(null)} onOrder={() => { setOrder(custView); setCustView(null); }} />;
  if (order) return <NewOrderM customerId={order} onBack={() => setOrder(null)} onDone={() => { setOrder(null); setTab("orders"); }} />;

  return (
    <>
      <header className="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-4 py-3">
        <Avatar initials={user.initials} size={34} />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[14px] font-bold">{user.name}</div>
          <div className="text-[11px] text-ink3">{user.title} · Lahore Depot</div>
        </div>
        <button className="p-2 text-ink2" onClick={toggle}>{t === "dark" ? <Sun size={18} /> : <Moon size={18} />}</button>
        <button className="p-2 text-ink2" onClick={() => { logout(); router.replace("/login"); }}><LogOut size={18} /></button>
      </header>
      <main className="min-h-0 flex-1 overflow-auto">
        {cur === "route" && <RouteView onStart={setOrder} onOpen={setCustView} />}
        {cur === "orders" && <OrdersView />}
        {cur === "stock" && <StockView />}
        {cur === "trip" && <TripView />}
        {cur === "collect" && <CollectView />}
      </main>
      <nav className="flex shrink-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]">
        {tabs.map((x) => (
          <button key={x.k} onClick={() => setTab(x.k)} className={`flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold ${cur === x.k ? "text-accent" : "text-ink3"}`}>
            {x.icon}{x.l}
          </button>
        ))}
      </nav>
      <Toaster />
      <ConfirmHost />
    </>
  );
}

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const JS_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const todayName = () => JS_DAY[new Date().getDay()];
const dateOf = (d: string) => { const now = new Date(); const diff = (WEEK.indexOf(d) - ((now.getDay() + 6) % 7)); const t = new Date(now); t.setDate(now.getDate() + diff); return t; };

function RouteView({ onStart, onOpen }: { onStart: (c: string) => void; onOpen: (c: string) => void }) {
  const user = useUser()!;
  const me = useStore((s) => s.users.find((u) => u.id === user.id)) ?? user;
  const allCustomers = useStore((s) => s.customers);
  const orders = useStore((s) => s.orders);
  const setPlan = useStore((s) => s.setRoutePlan);
  const [day, setDay] = useState(todayName());
  const [edit, setEdit] = useState(false);
  const mine = allCustomers.filter((c) => c.bookerId === user.id);
  const plan = me.routePlan ?? {};
  const ids = plan[day] ?? [];
  const customers = ids.map((id) => mine.find((c) => c.id === id)).filter((c): c is Customer => !!c);
  const isToday = day === todayName();
  const dayStart = dateOf(day); dayStart.setHours(0, 0, 0, 0);
  const dayEnd = dayStart.getTime() + 86400000;
  const done = (c: Customer) => orders.some((o) => o.customerId === c.id && o.bookerId === user.id && o.createdAt >= dayStart.getTime() && o.createdAt < dayEnd && o.status !== "cancelled");
  const visited = customers.filter(done).length;
  const next = isToday ? customers.find((c) => !done(c) && c.status === "active") : undefined;
  const unplanned = mine.filter((c) => !WEEK.some((d) => (plan[d] ?? []).includes(c.id)));
  return (
    <div className="p-4">
      <div className="mb-3">
        <div className="flex items-center justify-between">
          <div><div className="th">{isToday ? "Today's route" : `${day} route`}</div>
            <div className="text-[20px] font-bold leading-tight">{dateOf(day).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })}</div></div>
          <button className="btn h-9" onClick={() => setEdit(true)}>Edit plan</button>
        </div>
        <div className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Week">
          {WEEK.map((d) => (
            <button key={d} role="tab" aria-selected={day === d} onClick={() => setDay(d)} className={`flex h-14 w-12 shrink-0 flex-col items-center justify-center rounded-xl border text-[11px] font-semibold ${day === d ? "border-accent bg-accentsoft text-accent" : "border-line bg-panel text-ink2"}`}>
              <span>{d}</span><span className="num text-[15px] font-bold">{dateOf(d).getDate()}</span><span className="num text-[9.5px] font-medium text-ink3">{(plan[d] ?? []).length} shops</span>
            </button>
          ))}
        </div>
        {customers.length > 0 && <>
          <div className="mt-2 flex items-center justify-between text-xs text-ink2"><span><span className="num font-semibold text-ink">{visited}</span> of {customers.length} visits done</span></div>
          <div className="mt-1.5"><Meter pct={customers.length ? (visited / customers.length) * 100 : 0} /></div>
        </>}
        {unplanned.length > 0 && <div className="mt-2 rounded-xl border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12px] text-[var(--warn-fg)]">{unplanned.length} of your shops are not on any day: {unplanned.map((c) => c.name).join(", ")}. Tap Edit plan to place them.</div>}
      </div>
      <div className="space-y-2.5">
        {customers.map((c, i) => {
          const d = done(c);
          const blocked = c.status === "blocked";
          const isNext = next?.id === c.id;
          return (
            <div key={c.id} className={`panel p-3.5 ${isNext ? "border-accent" : ""} ${blocked ? "opacity-70" : ""}`} style={isNext ? { boxShadow: "inset 4px 0 0 var(--accent), var(--shadow)" } : undefined}>
              <div className="flex items-start gap-3">
                <button className="flex-1 text-left" onClick={() => onOpen(c.id)} aria-label={`Open ${c.name}`}>
                  <div className="text-[14.5px] font-semibold">{c.name}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-ink3"><MapPin size={12} /> {c.area} · {(0.4 + i * 0.7).toFixed(1)} km</div>
                  <div className="num mt-1 text-xs text-ink2">Bal Rs. {fmt(c.balance)}</div>
                  {(c.feedback ?? []).some((f) => f.status === "open") && <div className="mt-1 text-[11.5px] font-semibold text-[var(--warn-fg)]">{(c.feedback ?? []).filter((f) => f.status === "open").length} open complaint · tap to read</div>}
                </button>
                {blocked ? <span className="chip chip-bad">Blocked</span> : <span className={`chip ${d ? "chip-ok" : "chip-mute"}`}>{d ? "Ordered" : isToday ? "Pending" : "Planned"}</span>}
              </div>
              {blocked && <div className="mt-2 text-[11.5px] font-semibold text-[var(--bad-fg)]">{c.blockedReason}. Collect payment, then ask the office to unblock.</div>}
              {isToday && !blocked && (isNext || !d) && <button className={`btn mt-3 h-11 w-full justify-center text-[14px] ${isNext ? "btn-primary" : ""}`} onClick={() => onStart(c.id)}>{d ? "Add another order" : "Start order →"}</button>}
            </div>
          );
        })}
        {customers.length === 0 && <div className="p-8 text-center text-ink3">No shops planned for {day}. Tap Edit plan to add some.</div>}
      </div>
      {edit && <PlanEditor mine={mine} plan={plan} startDay={day} onClose={() => setEdit(false)} onSet={(d, list) => setPlan(user.id, d, list)} />}
    </div>
  );
}

function PlanEditor({ mine, plan, startDay, onClose, onSet }: { mine: Customer[]; plan: Record<string, string[]>; startDay: string; onClose: () => void; onSet: (d: string, ids: string[]) => void }) {
  const [day, setDay] = useState(startDay);
  const ids = plan[day] ?? [];
  const on = ids.map((id) => mine.find((c) => c.id === id)).filter((c): c is Customer => !!c);
  const off = mine.filter((c) => !ids.includes(c.id));
  const move = (i: number, dir: -1 | 1) => { const j = i + dir; if (j < 0 || j >= ids.length) return; const n = [...ids]; [n[i], n[j]] = [n[j], n[i]]; onSet(day, n); };
  return (
    <div className="fixed inset-0 z-[60] flex items-end bg-black/45" onClick={onClose}>
      <div className="mx-auto flex max-h-[88dvh] w-full max-w-[430px] flex-col rounded-t-2xl bg-bg" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Edit weekly plan">
        <div className="flex items-center border-b border-line px-4 py-3"><div className="flex-1 text-[16px] font-bold">My weekly plan</div><button className="btn btn-primary h-9" onClick={onClose}>Done</button></div>
        <div className="flex gap-1.5 overflow-x-auto px-4 py-3">
          {WEEK.map((d) => <button key={d} onClick={() => setDay(d)} className={`h-9 shrink-0 rounded-full border px-3.5 text-[12.5px] font-semibold ${day === d ? "border-accent bg-accentsoft text-accent" : "border-line bg-panel text-ink2"}`}>{d} · {(plan[d] ?? []).length}</button>)}
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-auto px-4 pb-4">
          <div className="th">Visit order on {day}</div>
          {on.length === 0 && <div className="py-3 text-center text-xs text-ink3">No shops on {day}. Add below.</div>}
          {on.map((c, i) => (
            <div key={c.id} className="panel flex items-center gap-2 p-2.5">
              <span className="num grid h-6 w-6 place-items-center rounded-full bg-accentsoft text-[11px] font-bold text-accent">{i + 1}</span>
              <div className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{c.name}</div>
              <button className="p-1.5 text-ink2 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${c.name} up`}>▲</button>
              <button className="p-1.5 text-ink2 disabled:opacity-30" disabled={i === on.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${c.name} down`}>▼</button>
              <select className="field h-9 w-24 text-xs" aria-label={`Move ${c.name} to another day`} value="" onChange={(e) => { const to = e.target.value; if (!to) return; onSet(day, ids.filter((x) => x !== c.id)); onSet(to, [...(plan[to] ?? []).filter((x) => x !== c.id), c.id]); toast(`${c.name} moved to ${to}`); }}>
                <option value="">Move to…</option>{WEEK.filter((d) => d !== day).map((d) => <option key={d}>{d}</option>)}
              </select>
              <button className="p-1.5 text-[var(--bad-fg)]" onClick={() => onSet(day, ids.filter((x) => x !== c.id))} aria-label={`Remove ${c.name} from ${day}`}>✕</button>
            </div>
          ))}
          {off.length > 0 && <div className="th pt-2">Add to {day}</div>}
          {off.map((c) => (
            <button key={c.id} className="panel flex w-full items-center gap-2 p-2.5 text-left active:bg-accentsoft" onClick={() => onSet(day, [...ids, c.id])} aria-label={`Add ${c.name} to ${day}`}>
              <span className="grid h-6 w-6 place-items-center rounded-full border border-line2 text-ink2">+</span><span className="flex-1 truncate text-[13.5px] font-semibold">{c.name}</span><span className="text-[11px] text-ink3">{c.area}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const TONE: Record<string, string> = { ok: "chip-ok", warn: "chip-warn", bad: "chip-bad", info: "chip-info", mute: "chip-mute" };

function CustomerM({ customerId, onBack, onOrder }: { customerId: string; onBack: () => void; onOrder: () => void }) {
  const user = useUser()!;
  const c = useStore((s) => s.customers.find((x) => x.id === customerId))!;
  const orders = useStore((s) => s.orders);
  const returns = useStore((s) => s.returns);
  const products = useStore((s) => s.products);
  const addFeedback = useStore((s) => s.addFeedback);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<Feedback["kind"]>("complaint");
  const [text, setText] = useState("");
  const [ref, setRef] = useState("");
  const [err, setErr] = useState("");
  const past = orders.filter((o) => o.customerId === c.id && o.status !== "cancelled").sort((a, b) => b.createdAt - a.createdAt);
  const fb = [...(c.feedback ?? [])].sort((a, b) => b.at - a.at);
  const save = () => {
    if (text.trim().length < 5) { setErr("Write a few words so the office understands"); return; }
    addFeedback(c.id, { kind, text: text.trim(), orderId: ref || undefined }, user.initials);
    setText(""); setRef(""); setErr(""); setAdding(false);
    toast(kind === "complaint" ? "Complaint sent to the back office" : "Saved");
  };
  return (
    <>
      <header className="shrink-0 border-b border-line bg-panel px-3 py-3">
        <div className="flex items-center gap-2"><button className="p-1.5" onClick={onBack} aria-label="Back"><ChevronLeft size={22} /></button>
          <div className="flex-1"><div className="text-[11px] text-ink3">{c.area} · {c.phone}</div><div className="text-[16px] font-bold leading-tight">{c.name}</div></div></div>
      </header>
      <main className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        <div className="panel p-3">
          <div className="flex justify-between text-xs"><span className="num">Balance Rs. {fmt(c.balance)}</span><span className="font-semibold text-ink2">{c.type === "credit" ? `${creditUsedPct(c)}% of limit used` : "Cash customer"}</span></div>
          {c.type === "credit" && <div className="mt-1.5"><Meter pct={creditUsedPct(c)} /></div>}
          {c.status === "blocked" && <div className="mt-2 text-[12px] font-semibold text-[var(--bad-fg)]">Blocked: {c.blockedReason}</div>}
          {c.termsNote && <div className="mt-2 text-[12px] text-ink2"><b>Terms:</b> {c.termsNote}</div>}
          {c.promise && <div className="mt-2 text-[12px] text-ink2">Promised Rs. {fmt(c.promise.amount)} by {c.promise.date}</div>}
        </div>

        <div className="flex gap-2">
          <button className="btn btn-primary h-11 flex-[2] justify-center" disabled={c.status === "blocked"} onClick={onOrder}>Start order →</button>
          <button className="btn h-11 flex-1 justify-center" onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "+ Note"}</button>
        </div>

        {adding && (
          <div className="panel space-y-2.5 p-3">
            <div className="flex gap-1.5">{(["complaint", "feedback", "note"] as const).map((k) => <button key={k} onClick={() => setKind(k)} className={`h-9 flex-1 rounded-lg border text-[12.5px] font-semibold capitalize ${kind === k ? "border-accent bg-accentsoft text-accent" : "border-line bg-panel text-ink2"}`}>{k}</button>)}</div>
            <select className="field h-11" aria-label="About which order" value={ref} onChange={(e) => setRef(e.target.value)}><option value="">Not about one order</option>{past.map((o) => <option key={o.id} value={o.id}>{o.invoiceNo ?? o.folio} · {new Date(o.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</option>)}</select>
            <textarea className="field min-h-[84px]" aria-label="Details" placeholder={kind === "complaint" ? "What went wrong?" : kind === "feedback" ? "What did the shopkeeper say?" : "Anything the next visit should know"} value={text} onChange={(e) => setText(e.target.value)} />
            {err && <div className="text-xs font-semibold text-[var(--bad-fg)]">{err}</div>}
            <button className="btn btn-primary h-11 w-full justify-center" onClick={save}>{kind === "complaint" ? "Send complaint to the office" : "Save"}</button>
          </div>
        )}

        <div>
          <div className="th mb-1.5">Complaints, feedback and notes</div>
          {fb.length === 0 && <div className="py-3 text-center text-xs text-ink3">Nothing written yet</div>}
          <div className="space-y-2">{fb.map((f) => (
            <div key={f.id} className="panel p-3 text-[12.5px]">
              <div className="flex items-center gap-2"><span className={`chip ${f.kind === "complaint" ? (f.status === "open" ? "chip-warn" : "chip-ok") : "chip-mute"} capitalize`}>{f.kind === "complaint" ? (f.status === "open" ? "Complaint · open" : "Complaint · resolved") : f.kind}</span><span className="num text-[11px] text-ink3">{ago(f.at)}{f.orderId ? ` · ${past.find((o) => o.id === f.orderId)?.invoiceNo ?? ""}` : ""}</span></div>
              <div className="mt-1.5">{f.text}</div>
              {f.reply && <div className="mt-1.5 rounded-lg bg-accentwash px-2.5 py-1.5 text-[12px]"><b>Office replied:</b> {f.reply.text}</div>}
              {f.kind === "complaint" && f.status === "open" && <div className="mt-1.5 text-[11.5px] text-ink3">Waiting for the back office to reply</div>}
            </div>))}</div>
        </div>

        <div>
          <div className="th mb-1.5">Previous orders</div>
          {past.length === 0 && <div className="py-3 text-center text-xs text-ink3">First order for this shop</div>}
          <div className="space-y-2">{past.map((o) => {
            const tag = deliveryTag(o, returns);
            return (
              <div key={o.id} className="panel overflow-hidden">
                <button className="flex w-full items-center gap-3 p-3 text-left" onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id}>
                  <div className="min-w-0 flex-1"><div className="num text-[13px] font-semibold">{o.invoiceNo ?? o.folio}</div><div className="text-[11px] text-ink3">{new Date(o.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · {ago(o.createdAt)}</div></div>
                  <div className="flex flex-col items-end gap-1"><span className="num text-[13px] font-semibold">{fmt(orderTotal(o))}</span><span className={`chip ${TONE[tag.tone]}`}>{tag.label}</span></div>
                </button>
                {open === o.id && <div className="border-t border-line bg-[var(--hover)] px-3 py-2 text-[12px]">{o.lines.map((l, k) => <div key={k} className="flex justify-between py-0.5"><span>{products.find((p) => p.id === l.productId)?.name}</span><span className="num font-semibold">{l.qty} {l.unit}</span></div>)}</div>}
              </div>
            );
          })}</div>
        </div>
      </main>
      <Toaster />
    </>
  );
}

function CatalogGrid({ products, onPick, mode, cat }: { products: Product[]; onPick?: (p: Product) => void; mode: "tiles" | "table" | "compact"; cat: string }) {
  const list = products.filter((p) => cat === "all" || p.category === cat);
  if (mode === "tiles")
    return (
      <div className="grid grid-cols-2 gap-2.5">
        {list.map((p) => {
          const a = Math.floor(available(p) / p.packSize);
          return (
            <button key={p.id} disabled={!!onPick && a === 0} onClick={() => onPick?.(p)} className="panel flex flex-col gap-2 p-3 text-left active:scale-[0.98] disabled:opacity-60">
              <div className="flex items-start justify-between"><Thumb p={p} size={44} /><span className={`chip num ${a === 0 ? "chip-bad" : a < p.reorder / p.packSize ? "chip-warn" : "chip-ok"}`}>{a === 0 ? "Out" : `${a} ctn`}</span></div>
              <div className="text-[13px] font-semibold leading-snug">{p.name}</div>{p.batches.some((b) => b.clearance) && <span className="chip chip-info self-start !py-0 text-[10px]">Short-expiry deal</span>}
              <div className="num mt-auto text-[15px] font-bold">{fmt(p.cartonPrice)}<span className="ml-1 text-[10px] font-medium text-ink3">/ctn</span></div>
            </button>
          );
        })}
      </div>
    );
  return (
    <div className="space-y-1.5">
      {list.map((p) => {
        const a = Math.floor(available(p) / p.packSize);
        return (
          <button key={p.id} disabled={!!onPick && a === 0} onClick={() => onPick?.(p)} className={`panel flex w-full items-center gap-3 text-left active:bg-accentsoft disabled:opacity-60 ${mode === "compact" ? "px-3 py-2" : "p-3"}`}>
            <Thumb p={p} size={mode === "compact" ? 26 : 38} />
            <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-semibold">{p.name}</div>{mode !== "compact" && <div className="num text-[11px] text-ink3">{p.category}</div>}</div>
            <div className="num text-[13px] font-bold">{fmt(p.cartonPrice)}</div>
            <span className={`chip num ${a === 0 ? "chip-bad" : "chip-ok"}`}>{a === 0 ? "Out" : `${a} ctn`}</span>
          </button>
        );
      })}
      {list.length === 0 && <div className="py-8 text-center text-ink3">Nothing here</div>}
    </div>
  );
}

function CatFilter({ products, cat, setCat }: { products: Product[]; cat: string; setCat: (c: string) => void }) {
  const cats = Array.from(new Set(products.map((p) => p.category))).sort();
  return (
    <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
      {["all", ...cats].map((c) => (
        <button key={c} onClick={() => setCat(c)} className={`h-8 shrink-0 rounded-full border px-3.5 text-[12.5px] font-semibold ${cat === c ? "border-accent bg-accentsoft text-accent" : "border-line bg-panel text-ink2"}`}>{c === "all" ? "All" : c}</button>
      ))}
    </div>
  );
}

function NewOrderM({ customerId, onBack, onDone }: { customerId: string; onBack: () => void; onDone: () => void }) {
  const user = useUser()!;
  const c = useStore((s) => s.customers.find((x) => x.id === customerId))!;
  const allProducts = useStore((s) => s.products);
  const products = allProducts.filter((p) => p.status === "active");
  const orders = useStore((s) => s.orders);
  const create = useStore((s) => s.createOrder);
  const schemes = useStore((s) => s.schemes);
  const lists = useStore((s) => s.priceLists);
  const [lines, setLines] = useState<Line[]>([]);
  const [q, setQ] = useState("");
  const [browse, setBrowse] = useState(false);
  const [cat, setCat] = useState("all");
  const [bview, setBview] = useViewMode("m-browse", "tiles");
  const [sheet, setSheet] = useState<Product | null>(null);
  const last = orders.find((o) => o.customerId === c.id && o.status !== "cancelled");
  const priced = applySchemes(schemes, lines, c.route);
  const t = totals(priced);
  const blocked = c.status === "blocked";
  const hits = q ? products.filter((p) => (p.name + p.code + p.barcode).toLowerCase().includes(q.toLowerCase())).slice(0, 5) : [];
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const add = (p: Product) => { setLines((ls) => ls.some((l) => l.productId === p.id) ? ls.map((l) => l.productId === p.id ? { ...l, qty: l.qty + 1 } : l) : [...ls, { productId: p.id, unit: "ctn", qty: 1, rate: unitRate(p, "ctn", c, lists), discPct: 0 }]); setQ(""); };
  const projected = c.balance + t.total;
  return (
    <>
      <header className="shrink-0 border-b border-line bg-panel px-3 py-3">
        <div className="flex items-center gap-2"><button className="p-1.5" onClick={onBack}><ChevronLeft size={22} /></button>
          <div className="flex-1"><div className="text-[11px] text-ink3">New order · {lists.find((l) => l.id === c.priceListId)?.name} prices</div><div className="text-[16px] font-bold leading-tight">{c.name}</div></div></div>
        <div className="mt-2 rounded-xl border border-line bg-panel2 p-2.5">
          <div className="flex justify-between text-xs"><span className="num">Bal Rs. {fmt(c.balance)}</span><span className={`font-semibold ${creditUsedPct(c) >= 70 ? "text-[var(--warn-fg)]" : "text-ink2"}`}>{c.type === "credit" ? `${creditUsedPct(c)}% used` : "Cash"}</span></div>
          {c.type === "credit" && <div className="mt-1.5"><Meter pct={creditUsedPct(c)} /></div>}
          {c.type === "credit" && projected > c.creditLimit && <div className="mt-1.5 text-[11.5px] font-semibold text-[var(--bad-fg)]">This order exceeds the credit limit. The desk will review it.</div>}
        </div>
        {blocked && <div className="mt-2 rounded-xl bg-[var(--bad-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--bad-fg)]">Blocked: {c.blockedReason}. You cannot book orders for this customer.</div>}
      </header>
      <main className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        <div className="flex gap-2">
          {last && <button className="btn h-11 flex-1 justify-center border-accent text-accent" onClick={() => setLines(last.lines.filter((l) => !l.isFree).map((l) => { const pr = allProducts.find((p) => p.id === l.productId); return { ...l, pickedQty: undefined, manualDisc: undefined, rate: pr ? unitRate(pr, l.unit, c, lists) : l.rate }; }))}>Repeat last order</button>}
          <button className="btn h-11 flex-1 justify-center" onClick={() => setBrowse(true)}>Browse catalog</button>
        </div>
        <div className="relative">
          <input className="field h-11 text-[14px]" placeholder="Search name, code or barcode…" value={q} onChange={(e) => setQ(e.target.value)} />
          {hits.length > 0 && <div className="panel absolute z-10 mt-1 w-full p-1">{hits.map((p) => (
            <button key={p.id} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2.5 text-left active:bg-accentsoft" onClick={() => { setSheet(p); setQ(""); }}>
              <Thumb p={p} size={30} /><span className="flex-1 font-medium">{p.name}</span><span className="chip chip-ok num">{Math.floor(available(p) / p.packSize)} ctn</span>
            </button>))}</div>}
        </div>
        {lines.length === 0 && <div className="py-10 text-center text-ink3">Search, browse the catalog, or repeat the last order</div>}
        {lines.map((l, i) => {
          const p = allProducts.find((x) => x.id === l.productId)!;
          const avCtn = Math.floor(available(p) / (l.unit === "ctn" ? p.packSize : 1));
          const low = l.qty > avCtn;
          return (
            <div key={i} className="panel p-3">
              <div className="flex items-center gap-3">
                <Thumb p={p} size={40} />
                <button className="min-w-0 flex-1 text-left" onClick={() => setSheet(p)} aria-label={`Edit ${p.name}`}><div className="truncate text-[14px] font-semibold">{p.name}</div><div className="num text-xs text-ink3">Rs. {fmt(l.rate)} / {l.unit}</div>{p.batches.some((b) => b.clearance) && <div className="text-[11px] font-semibold text-[var(--info-fg)]">Short-expiry deal: sell this first</div>}{priced[i].scheme && <div className="text-[11px] font-semibold text-accent">{priced[i].scheme}</div>}</button>
                <div className="num text-[14px] font-bold">{fmt(lineNet(priced[i]))}</div>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <div className="flex rounded-lg border border-line2 p-0.5 text-xs font-semibold">
                  {(["ctn", "pcs"] as Unit[]).map((u) => <button key={u} onClick={() => set(i, { unit: u, rate: unitRate(p, u, c, lists) })} className={`rounded-md px-2.5 py-1 uppercase ${l.unit === u ? "bg-accent text-accentink" : "text-ink2"}`}>{u}</button>)}
                </div>
                <span className={`chip num ${low ? "chip-warn" : "chip-ok"}`}>{low ? `Short · ${avCtn}` : `In stock ${avCtn}`}</span>
                <div className="ml-auto flex items-center gap-1">
                  <button className="grid h-10 w-10 place-items-center rounded-xl border border-line2 active:bg-panel2" onClick={() => l.qty <= 1 ? setLines(lines.filter((_, k) => k !== i)) : set(i, { qty: l.qty - 1 })}><Minus size={18} /></button>
                  <input className="num h-10 w-12 rounded-xl border border-line2 bg-panel text-center text-[16px] font-bold outline-none" type="number" inputMode="numeric" value={l.qty} onChange={(e) => set(i, { qty: Math.max(0, +e.target.value) })} />
                  <button className="grid h-10 w-10 place-items-center rounded-xl border border-line2 active:bg-panel2" onClick={() => set(i, { qty: l.qty + 1 })}><Plus size={18} /></button>
                </div>
              </div>
            </div>
          );
        })}
        {priced.filter((l) => l.isFree).map((l, i) => { const p = allProducts.find((x) => x.id === l.productId)!; return (
          <div key={`f${i}`} className="flex items-center gap-3 rounded-2xl border border-accent bg-accentwash p-3"><Thumb p={p} size={34} /><div className="flex-1"><div className="text-[13.5px] font-semibold">{p.name}</div><div className="text-[11px] font-semibold text-accent">{l.scheme}</div></div><span className="chip chip-info num">{l.qty} ctn FREE</span></div>); })}
      </main>
      <footer className="shrink-0 border-t border-line bg-panel p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <div className="mb-2 flex items-end justify-between"><span className="text-xs text-ink2"><span className="num font-semibold text-ink">{lines.length}</span> items · incl. 18% tax</span><span className="num text-[22px] font-bold text-accent">Rs. {fmt(t.total)}</span></div>
        <button className="btn btn-primary h-12 w-full justify-center text-[15px]" disabled={!lines.length || blocked}
          onClick={() => { create(c.id, lines.filter((l) => l.qty > 0), user.id); toast("Order submitted to Back Office"); onDone(); }}>Submit order →</button>
      </footer>
      {browse && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setBrowse(false)}>
          <div className="mx-auto flex h-[82dvh] w-full max-w-[430px] flex-col rounded-t-2xl bg-bg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-line bg-panel px-4 py-3 rounded-t-2xl"><div className="flex-1 text-[16px] font-bold">Catalog</div><ViewSwitch mode={bview} onChange={setBview} /><button className="btn h-8" onClick={() => setBrowse(false)}>Done</button></div>
            <div className="space-y-3 overflow-auto p-4"><CatFilter products={products} cat={cat} setCat={setCat} /><CatalogGrid products={products} cat={cat} mode={bview} onPick={(p) => setSheet(p)} /></div>
          </div>
        </div>
      )}
      {sheet && (
        <ProductSheet p={sheet} c={c} lists={lists} schemes={schemes} existing={lines.find((l) => l.productId === sheet.id)}
          onClose={() => setSheet(null)}
          onSave={(line, next) => {
            setLines((ls) => ls.some((l) => l.productId === line.productId) ? ls.map((l) => (l.productId === line.productId ? line : l)) : [...ls, line]);
            toast(`${sheet.name} added`); setSheet(null); if (!next) setBrowse(false);
          }} />
      )}
      <Toaster />
    </>
  );
}

function ProductSheet({ p, c, lists, schemes, existing, onClose, onSave }: { p: Product; c: Customer; lists: PriceList[]; schemes: Scheme[]; existing?: Line; onClose: () => void; onSave: (l: Line, next: boolean) => void }) {
  const [unit, setUnit] = useState<Unit>(existing?.unit ?? "ctn");
  const [qty, setQty] = useState<number>(existing?.qty ?? 1);
  const [disc, setDisc] = useState<string>(existing?.manualDisc ? String(existing.discPct) : "");
  const avCtn = Math.floor(available(p) / p.packSize);
  const avUnit = unit === "ctn" ? avCtn : available(p);
  const rate = unitRate(p, unit, c, lists);
  const manual = disc !== "" && !Number.isNaN(+disc);
  const base: Line = { productId: p.id, unit, qty: Math.max(0, qty), rate, discPct: manual ? Math.max(0, +disc) : 0, manualDisc: manual || undefined };
  const priced = applySchemes(schemes, [base], c.route);
  const main = priced[0];
  const free = priced.filter((l) => l.isFree);
  const limit = c.maxDiscount ?? 5;
  const err = qty <= 0 ? "Enter a quantity" : manual && (+disc < 0 || +disc > 20) ? "Discount must be between 0 and 20%" : "";
  const out = avUnit <= 0;
  return (
    <div className="fixed inset-0 z-[60] flex items-end bg-black/45" onClick={onClose}>
      <div className="mx-auto w-full max-w-[430px] rounded-t-2xl bg-bg p-4 pb-[max(16px,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={p.name}>
        <div className="flex items-start gap-3">
          <Thumb p={p} size={52} />
          <div className="min-w-0 flex-1"><div className="text-[16px] font-bold leading-tight">{p.name}</div><div className="num text-xs text-ink3">{p.code} · {p.packSize} per carton</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5"><span className={`chip num ${out ? "chip-bad" : qty > avUnit ? "chip-warn" : "chip-ok"}`}>{out ? "Out of stock" : `Available ${avUnit} ${unit}`}</span>{p.batches.some((b) => b.clearance) && <span className="chip chip-info">Short-expiry deal</span>}</div></div>
          <button className="p-1 text-ink3" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div><div className="th mb-1">Unit</div><div className="flex rounded-xl border border-line2 p-0.5 text-sm font-semibold">{(["ctn", "pcs"] as Unit[]).map((u) => <button key={u} onClick={() => setUnit(u)} className={`h-10 flex-1 rounded-lg uppercase ${unit === u ? "bg-accent text-accentink" : "text-ink2"}`}>{u}</button>)}</div></div>
          <div><div className="th mb-1">Price per {unit}</div><div className="num flex h-[46px] items-center text-[18px] font-bold">Rs. {fmt(rate)}</div></div>
        </div>
        <div className="mt-3"><div className="th mb-1">Quantity</div>
          <div className="flex items-center gap-2">
            <button className="grid h-12 w-12 place-items-center rounded-xl border border-line2 active:bg-panel2" onClick={() => setQty(Math.max(0, qty - 1))} aria-label="Less"><Minus size={20} /></button>
            <input className="num h-12 flex-1 rounded-xl border border-line2 bg-panel text-center text-[22px] font-bold outline-none" type="number" inputMode="numeric" autoFocus onFocus={(e) => e.target.select()} aria-label="Quantity" value={qty || ""} onChange={(e) => setQty(Math.max(0, +e.target.value))} />
            <button className="grid h-12 w-12 place-items-center rounded-xl border border-line2 active:bg-panel2" onClick={() => setQty(qty + 1)} aria-label="More"><Plus size={20} /></button>
          </div>
          {qty > avUnit && !out && <div className="mt-1 text-[11.5px] font-semibold text-[var(--warn-fg)]">More than the {avUnit} {unit} in stock. The office will approve only what is available.</div>}
        </div>
        <div className="mt-3"><div className="th mb-1">Discount % <span className="font-normal normal-case text-ink3">(leave empty for the scheme or none)</span></div>
          <input className="field num h-11 text-[16px]" type="number" inputMode="decimal" aria-label="Discount percent" placeholder={main.scheme ? `Scheme: ${main.discPct}%` : "0"} value={disc} onChange={(e) => setDisc(e.target.value)} />
          {manual && +disc > limit && +disc <= 20 && <div className="mt-1 text-[11.5px] font-semibold text-[var(--warn-fg)]">Above {limit}% needs the owner's approval</div>}
          {!manual && main.scheme && <div className="mt-1 text-[11.5px] font-semibold text-accent">{main.scheme}</div>}
          {free.map((f, i) => <div key={i} className="mt-1 text-[11.5px] font-semibold text-accent">+ {f.qty} {f.unit} free</div>)}
        </div>
        {err && <div className="mt-2 text-xs font-semibold text-[var(--bad-fg)]">{err}</div>}
        <div className="mt-4 flex items-end justify-between"><span className="text-xs text-ink2">Line total incl. tax</span><span className="num text-[22px] font-bold text-accent">Rs. {fmt(lineNet(main) * 1.18)}</span></div>
        <div className="mt-3 flex gap-2">
          <button className="btn h-12 flex-1 justify-center" disabled={!!err || out} onClick={() => onSave({ ...main, qty: Math.max(1, qty) }, true)}>Add &amp; next</button>
          <button className="btn btn-primary h-12 flex-[1.3] justify-center text-[15px]" disabled={!!err || out} onClick={() => onSave({ ...main, qty: Math.max(1, qty) }, false)}>{existing ? "Update line" : "Add to order"}</button>
        </div>
      </div>
    </div>
  );
}

const STAGES: { st: OrderStatus[]; l: string }[] = [
  { st: ["booked", "hold"], l: "Booked" }, { st: ["approved"], l: "Approved" }, { st: ["picked"], l: "Warehouse" }, { st: ["invoiced"], l: "On the road" }, { st: ["delivered", "paid"], l: "Delivered" },
];

function OrdersView() {
  const user = useUser()!;
  const orders = useStore((s) => s.orders);
  const customers = useStore((s) => s.customers);
  const users = useStore((s) => s.users);
  const products = useStore((s) => s.products);
  const trips = useStore((s) => s.trips);
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState<"active" | "done" | "all">("active");
  const isBooker = user.role === "booker";
  const mine = orders.filter((o) => (isBooker ? o.bookerId === user.id : ["invoiced", "delivered", "paid"].includes(o.status))).sort((a, b) => b.createdAt - a.createdAt);
  const isDone = (o: Order) => o.status === "delivered" || o.status === "paid" || o.status === "cancelled";
  const list = isBooker ? mine.filter((o) => (f === "all" ? true : f === "done" ? isDone(o) : !isDone(o))) : mine;
  const nActive = mine.filter((o) => !isDone(o)).length;
  const why = (o: Order) => {
    if (o.refused) return `Warehouse could not supply it: ${o.refused.reason}. The office will sort it out`;
    if (o.status === "hold") return o.needsOwner ? "Waiting for the owner to approve credit or discount" : "On hold with the back office. They will call you";
    if (o.status === "booked") return "Waiting for the back office to check the customer";
    if (o.status === "approved") return o.pickHold ? "Warehouse is holding it. Back office is checking the customer" : o.invoiceNo ? `Approved and invoiced (${o.invoiceNo}). Warehouse is checking the shelves` : "Warehouse is picking and packing";
    if (o.status === "picked") return o.invoiceFix ? "Warehouse supplied less. The office is correcting the invoice" : o.packed === false ? "Warehouse is packing" : "Packed. Back office will invoice it";
    if (o.status === "invoiced") return o.tripId && trips.find((t) => t.id === o.tripId)?.status === "out" ? "On the road to the customer" : "Confirmed by the warehouse. Truck is being loaded";
    if (o.status === "delivered") return "Delivered. Payment due";
    if (o.status === "paid") return "Delivered and paid";
    return "Cancelled";
  };
  return (
    <div className="space-y-2.5 p-4">
      <div className="text-[18px] font-bold">{isBooker ? "My orders" : "Invoices"}</div>
      {isBooker && (
        <div className="flex gap-2">
          {([["active", `In progress (${nActive})`], ["done", "Delivered"], ["all", "All"]] as const).map(([k, l]) => <button key={k} onClick={() => setF(k)} className={`btn h-9 flex-1 justify-center ${f === k ? "btn-primary" : ""}`}>{l}</button>)}
        </div>
      )}
      {list.map((o) => {
        const cur = Math.max(0, STAGES.findIndex((s) => s.st.includes(o.status)));
        const bad = o.status === "hold" || o.status === "cancelled";
        return (
          <div key={o.id} className="panel overflow-hidden">
            <button className="flex w-full items-center gap-3 p-3.5 text-left" onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id}>
              <div className="min-w-0 flex-1"><div className="truncate font-semibold">{customers.find((c) => c.id === o.customerId)?.name}</div><div className="num text-[11px] text-ink3">{o.invoiceNo ?? o.folio} · {ago(o.createdAt)}</div></div>
              <div className="flex flex-col items-end gap-1"><span className="num font-semibold">{fmt(orderTotal(o))}</span><StatusChip status={o.status} packed={o.packed} held={!!o.pickHold} /></div>
            </button>
            {isBooker && (
              <div className="px-3.5 pb-3">
                <div className="flex items-center">
                  {STAGES.map((s, i) => (
                    <div key={s.l} className="flex flex-1 items-center last:flex-none">
                      <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] font-bold ${i < cur || (i === cur && o.status === "paid") ? "bg-accent text-white" : i === cur ? (bad ? "bg-[var(--bad-fg)] text-white" : "bg-accent text-white ring-4 ring-[var(--accentsoft)]") : "bg-[var(--mute-bg)] text-ink3"}`}>{i < cur ? "✓" : i + 1}</span>
                      {i < STAGES.length - 1 && <span className={`mx-1 h-0.5 flex-1 rounded ${i < cur ? "bg-accent" : "bg-[var(--mute-bg)]"}`} />}
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 flex justify-between text-[9.5px] font-semibold uppercase tracking-wide text-ink3">{STAGES.map((s) => <span key={s.l}>{s.l}</span>)}</div>
                <div className={`mt-2 text-[12px] ${bad ? "font-semibold text-[var(--bad-fg)]" : "text-ink2"}`}>{why(o)}</div>
              </div>
            )}
            {open === o.id && (
              <div className="border-t border-line bg-[var(--hover)] px-3.5 py-3 text-[12px]">
                <div className="th mb-1">What happened</div>
                {[...o.trail].reverse().map((t, i) => (
                  <div key={i} className="flex justify-between gap-2 py-0.5"><span>{statusLabel(t.status)}<span className="text-ink3"> · {users.find((u) => u.initials === t.by)?.name ?? t.by}</span></span><span className="num text-ink3">{new Date(t.at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span></div>
                ))}
                {o.note && <div className="mt-1.5 italic text-ink2">Note: {o.note}</div>}
                <div className="th mb-1 mt-2">Items</div>
                {o.lines.map((l, k) => <div key={k} className="flex justify-between py-0.5"><span>{products.find((p) => p.id === l.productId)?.name}</span><span className="num font-semibold">{l.qty} {l.unit}</span></div>)}
              </div>
            )}
          </div>
        );
      })}
      {list.length === 0 && <div className="py-12 text-center text-ink3">{isBooker ? (f === "active" ? "Nothing in progress. Book an order from the Route tab." : "Nothing here yet") : "Nothing yet"}</div>}
    </div>
  );
}

function StockView() {
  const products = useStore((s) => s.products).filter((p) => p.status === "active");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [mode, setMode] = useViewMode("m-stock", "tiles");
  const list = products.filter((p) => (p.name + p.code + p.barcode).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between"><div className="text-[18px] font-bold">Catalog & stock</div><ViewSwitch mode={mode} onChange={setMode} /></div>
      <input className="field h-11 text-[14px]" placeholder="Search name, code or barcode…" value={q} onChange={(e) => setQ(e.target.value)} />
      <CatFilter products={list} cat={cat} setCat={setCat} />
      <CatalogGrid products={list} cat={cat} mode={mode} />
    </div>
  );
}

function TripView() {
  const orders = useStore((s) => s.orders);
  const customers = useStore((s) => s.customers);
  const products = useStore((s) => s.products);
  const trips = useStore((s) => s.trips);
  const deliver = useStore((s) => s.deliverOrder);
  const report = useStore((s) => s.reportReturn);
  const user = useUser()!;
  const [ret, setRet] = useState<string | null>(null);
  const [pid, setPid] = useState("");
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState<ReturnReason>("refused");
  const myTrips = trips.filter((t) => t.driverId === user.id && t.status !== "closed");
  const out = myTrips.filter((t) => t.status === "out");
  const stops = out.flatMap((t) => t.orderIds.map((id) => orders.find((o) => o.id === id)!)).filter(Boolean);
  const todo = stops.filter((o) => o.status === "invoiced");
  const done = stops.filter((o) => o.status !== "invoiced");
  const waiting = myTrips.filter((t) => t.status === "loading");
  const depart = useStore((s) => s.departTrip);
  const unassigned = orders.filter((o) => o.status === "invoiced" && !trips.some((t) => t.orderIds.includes(o.id)));
  const [invFor, setInvFor] = useState<string | null>(null);
  const rOrder = orders.find((o) => o.id === ret);
  return (
    <div className="space-y-3 p-4">
      <div><div className="th">Trip sheet · {out[0]?.folio ?? "no trip"}</div><div className="text-[20px] font-bold">{todo.length} deliveries to go</div></div>
      {waiting.map((t) => {
        const os = t.orderIds.map((id) => orders.find((o) => o.id === id)!).filter(Boolean);
        return (
          <div key={t.id} className="panel p-3.5">
            <div className="flex items-center justify-between"><div><div className="th">Loading at the warehouse</div><div className="num font-bold">{t.folio} · {t.vehicle}</div></div><span className="chip chip-warn">Being loaded</span></div>
            <div className="mt-2 divide-y divide-line text-[13px]">{[...os].reverse().map((o) => <div key={o.id} className="flex justify-between py-1.5"><span className="truncate">{customers.find((x) => x.id === o.customerId)?.name}<span className="num ml-2 text-[11px] text-ink3">{o.invoiceNo}</span></span><span className="num text-ink2">{o.cartons ?? "—"} ctn · {o.invoiceNo}</span></div>)}</div>
            <div className="mt-1 text-[11px] text-ink3">Listed in loading order. The last customer is loaded first, the first customer is loaded last.</div>
            {os.some((o) => o.invoiceFix) && <div className="mt-3 rounded-xl bg-[var(--warn-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--warn-fg)]">The warehouse supplied less for {os.filter((o) => o.invoiceFix).map((o) => customers.find((x) => x.id === o.customerId)?.name).join(", ")}. Wait for the office to correct the invoice, then you can leave.</div>}
            <button className="btn btn-primary mt-3 h-12 w-full justify-center text-[15px]" disabled={os.some((o) => o.invoiceFix)} onClick={() => { const r = depart(t.id, user.initials); toast(r.ok ? "Loaded. Trip started, drive safe" : r.reason ?? "Cannot leave yet"); }}>Goods are on my truck. Leave warehouse ✓</button>
          </div>
        );
      })}
      {unassigned.length > 0 && (
        <div className="panel p-3.5"><div className="th">Invoiced, waiting for a load sheet</div><div className="mt-1 text-[13px] text-ink2">{unassigned.length} invoice{unassigned.length > 1 ? "s" : ""} ready for delivery. The warehouse will create the load sheet and assign a truck.</div>
          <div className="mt-2 divide-y divide-line text-[13px]">{unassigned.map((o) => <div key={o.id} className="flex justify-between py-1.5"><span className="truncate">{customers.find((x) => x.id === o.customerId)?.name}</span><span className="num text-ink3">{o.invoiceNo}</span></div>)}</div></div>
      )}
      {todo.map((o, i) => {
        const c = customers.find((x) => x.id === o.customerId)!;
        return (
          <div key={o.id} className="panel p-3.5">
            <div className="flex items-start justify-between">
              <div className="flex gap-3"><span className="num grid h-7 w-7 place-items-center rounded-full bg-accentsoft text-[12px] font-bold text-accent">{i + 1}</span><div><div className="text-[15px] font-semibold">{c.name}</div><div className="flex items-center gap-1 text-[11.5px] text-ink3"><MapPin size={12} />{c.area} · {c.phone}</div></div></div>
              <span className="num text-xs text-ink2">{o.invoiceNo}</span>
            </div>
            <div className="mt-2 space-y-0.5 text-xs text-ink2">{o.lines.map((l, k) => <div key={k} className="flex justify-between"><span>{products.find((p) => p.id === l.productId)?.name}</span><span className="num font-semibold">{l.qty} {l.unit}</span></div>)}</div>
            <div className="mt-3 flex gap-2">
              <button className="btn h-12 justify-center px-4" onClick={() => setInvFor(o.id)}>Invoice</button>
              <button className="btn h-12 flex-1 justify-center" onClick={() => { setRet(o.id); setPid(o.lines[0].productId); setQty(1); }}>Return / refuse</button>
              <button className="btn btn-primary h-12 flex-[2] justify-center text-[15px]" onClick={() => { deliver(o.id, user.initials); toast("Delivered. KE will collect the signature"); }}>Delivered ✓</button>
            </div>
          </div>
        );
      })}
      {todo.length === 0 && out.length > 0 && <div className="py-8 text-center text-ink3">All stops done. Head back to the depot.</div>}
      {out.length === 0 && waiting.length === 0 && <div className="py-12 text-center text-ink3">No trip assigned. The warehouse creates a load sheet when invoices are ready.</div>}
      {done.length > 0 && <div className="th pt-2">Done</div>}
      {done.map((o) => <div key={o.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2.5 text-ink2"><span>{customers.find((c) => c.id === o.customerId)?.name}</span><StatusChip status={o.status} /></div>)}
      {invFor && orders.find((o) => o.id === invFor) && <InvoiceDoc o={orders.find((o) => o.id === invFor)!} onClose={() => setInvFor(null)} />}
      {rOrder && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setRet(null)}>
          <div className="mx-auto w-full max-w-[430px] space-y-3 rounded-t-2xl bg-panel p-4" onClick={(e) => e.stopPropagation()}>
            <div className="text-[16px] font-bold">Goods coming back</div>
            <select className="field h-11" value={pid} onChange={(e) => setPid(e.target.value)}>{rOrder.lines.map((l) => <option key={l.productId} value={l.productId}>{products.find((p) => p.id === l.productId)?.name}</option>)}</select>
            <div className="flex gap-2"><input className="field num h-11 flex-1 text-[16px] font-bold" type="number" inputMode="numeric" value={qty} onChange={(e) => setQty(Math.max(1, +e.target.value))} /><span className="grid place-items-center text-xs text-ink2">pcs</span>
              <select className="field h-11 flex-[2]" value={reason} onChange={(e) => setReason(e.target.value as ReturnReason)}>{["refused", "damaged", "expired", "wrong item", "old packaging"].map((r) => <option key={r}>{r}</option>)}</select></div>
            <button className="btn btn-primary h-12 w-full justify-center text-[15px]" onClick={() => { report(rOrder.id, pid, qty, reason, user.initials); toast("Return noted. Bring it back to the warehouse"); setRet(null); }}>Save return</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Signature({ onSave }: { onSave: (d: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [has, setHas] = useState(false);
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  return (
    <div>
      <canvas ref={ref} width={360} height={110} className="w-full touch-none rounded-xl border border-dashed border-line2 bg-white"
        onPointerDown={(e) => { drawing.current = true; const g = ref.current!.getContext("2d")!; const [x, y] = pos(e); g.beginPath(); g.moveTo(x, y); }}
        onPointerMove={(e) => { if (!drawing.current) return; const g = ref.current!.getContext("2d")!; const [x, y] = pos(e); g.lineWidth = 2; g.lineCap = "round"; g.strokeStyle = "#16201b"; g.lineTo(x, y); g.stroke(); setHas(true); }}
        onPointerUp={() => (drawing.current = false)} onPointerLeave={() => (drawing.current = false)} />
      <div className="mt-2 flex gap-2">
        <button className="btn h-10 flex-1 justify-center" onClick={() => { ref.current!.getContext("2d")!.clearRect(0, 0, 360, 110); setHas(false); }}>Clear</button>
        <button className="btn btn-primary h-10 flex-[2] justify-center" disabled={!has} onClick={() => onSave(ref.current!.toDataURL())}>Save signature</button>
      </div>
    </div>
  );
}

function CollectView() {
  const orders = useStore((s) => s.orders);
  const customers = useStore((s) => s.customers);
  const sign = useStore((s) => s.signOrder);
  const file = useStore((s) => s.fileOrder);
  const collect = useStore((s) => s.collect);
  const payments = useStore((s) => s.payments);
  const user = useUser()!;
  const [amt, setAmt] = useState<Record<string, number>>({});
  const trips = useStore((s) => s.trips);
  const mine = trips.filter((t) => (t.keId === user.id || t.driverId === user.id) && t.status !== "closed").flatMap((t) => t.orderIds);
  const open = useMemo(() => orders.filter((o) => mine.includes(o.id) && o.status === "delivered" && !o.filed), [orders, mine]); // eslint-disable-line react-hooks/exhaustive-deps
  const cash = payments.filter((p) => p.by === user.initials && p.mode === "cash" && Date.now() - p.at < 86400000).reduce((s, p) => s + p.amount, 0);
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-end justify-between"><div><div className="th">KE · recovery</div><div className="text-[20px] font-bold">{open.length} to sign & collect</div></div>
        <div className="text-right"><div className="th">Cash today</div><div className="num text-[16px] font-bold text-accent">Rs. {fmt(cash)}</div></div></div>
      {open.map((o) => {
        const c = customers.find((x) => x.id === o.customerId)!;
        const due = Math.round(orderTotal(o) - o.paid);
        const a = amt[o.id] ?? (c.type === "cash" ? due : 0);
        return (
          <div key={o.id} className="panel space-y-3 p-3.5">
            <div className="flex items-start justify-between"><div><div className="text-[15px] font-semibold">{c.name}</div><div className="num text-[11.5px] text-ink3">{o.invoiceNo} · {c.type === "credit" ? `Credit ${c.creditDays}d` : "Cash sale"}</div></div><span className="num font-bold">{fmt(due)}</span></div>
            {!o.signature ? (
              <div><div className="th mb-1.5">Customer signature on invoice</div><Signature onSave={(d) => { sign(o.id, d); toast("Signature saved"); }} /></div>
            ) : <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ok-fg)]">✓ Signed <img src={o.signature} alt="signature" className="h-8 rounded border border-line bg-white" /></div>}
            {o.signature && (
              <div className="flex items-center gap-2">
                <input className="field num h-11 flex-1 text-[16px] font-bold" type="number" inputMode="numeric" value={a} onChange={(e) => setAmt({ ...amt, [o.id]: Math.max(0, +e.target.value) })} />
                <button className="btn btn-primary h-11 px-5 text-[14px]" onClick={() => { if (a > 0) collect(o.customerId, Math.min(a, due), user.initials, o.id); if (a < due) file(o.id); toast(a > 0 ? "Payment collected" : "Invoice filed on credit"); }}>{a > 0 ? "Collect" : "File invoice"}</button>
              </div>
            )}
          </div>
        );
      })}
      {open.length === 0 && <div className="py-12 text-center text-ink3">Nothing waiting. Delivered orders appear here for signature and cash.</div>}
    </div>
  );
}
