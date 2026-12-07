"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { BINS, CUSTOMERS, GRNS, HANDOVERS, LEDGER, NOTES, ORDERS, PAYMENTS, PRICE_LISTS, PRODUCTS, PURCHASES, RETURNS, ROUTES, SCHEMES, SUPPLIERS, TRIPS, USERS } from "./seed";
import { accepted, good, receivedSoFar } from "./grn";
import { DOCK, HOLD, binUsed } from "./locations";
import { ADJ_CODES } from "./types";
import { lineDelta } from "./counts";
import { CORE } from "./flow";
import { applySchemes, available, isExpired, orderDue, sellable, orderTotal, pcsOf, totals, unpaidOrders } from "./calc";
import type {
  Activity, Allocation, Approval, Customer, Feedback, Line, Order, OrderStatus, Payment, Product, PurchaseOrder,
  AdjCode, CreditNote, Handover, Bin, ChangeEntry, CountLine, CountSession, Destruction, Disposition, EntryKind, Grn, GrnLine, PriceChange, PriceList, ProductStatus, ReturnNote, ReturnReason, Role, Route, Scheme, StockAdj, StockEntry, StockMove, Supplier, SupplierReturn, Trip, User,
} from "./types";

const uid = () => Math.random().toString(36).slice(2, 9);
export const MAX_DISCOUNT = 5; // % above which the owner must approve
export const PRICE_LIMIT = 10; // % price change above which the owner must approve
export const ADJ_LIMIT = 20000;
export const NOTE_LIMIT = 25000; // Rs: credit and debit notes above this need the owner // Rs. stock-count variance above which the owner must approve

const cloneP = (ps: Product[]) => ps.map((p) => ({ ...p, batches: p.batches.map((b) => ({ ...b })) }));

/** Take pcs from the earliest-expiry batches first. Mutates the (cloned) product. */
function fefo(p: Product, pcs: number): { batch: string; expiry: string; pcs: number; bin: string }[] {
  const out: { batch: string; expiry: string; pcs: number; bin: string }[] = [];
  let need = pcs;
  for (const b of [...p.batches].sort((a, b) => a.expiry.localeCompare(b.expiry))) {
    if (need <= 0) break;
    if (isExpired(b.expiry)) continue; // expired stock is never picked
    const take = Math.min(b.qty, need);
    if (take > 0) { b.qty -= take; need -= take; out.push({ batch: b.no, expiry: b.expiry, pcs: take, bin: b.bin }); }
  }
  p.batches = p.batches.filter((b) => b.qty > 0);
  p.stock = p.batches.reduce((s, b) => s + b.qty, 0);
  return out;
}
function addBatch(p: Product, no: string, expiry: string, pcs: number, bin: string = DOCK) {
  const ex = p.batches.find((b) => b.no === no && b.bin === bin);
  if (ex) ex.qty += pcs; else p.batches.push({ id: uid(), no, expiry, qty: pcs, bin, receivedAt: Date.now() });
  p.stock = p.batches.reduce((s, b) => s + b.qty, 0);
}

function initialProducts(): Product[] {
  const ps = cloneP(PRODUCTS);
  for (const o of ORDERS) {
    if (o.status === "approved") {
      for (const l of o.lines) {
        const p = ps.find((x) => x.id === l.productId)!;
        p.reserved += pcsOf(l, p);
      }
    }
  }
  return ps;
}

const seedState = () => ({
  users: USERS,
  products: initialProducts(),
  customers: CUSTOMERS.map((c) => ({ ...c })),
  orders: ORDERS.map((o) => ({ ...o, lines: o.lines.map((l) => ({ ...l })), trail: [...o.trail] })),
  purchases: PURCHASES.map((p) => ({ ...p, lines: p.lines.map((l) => ({ ...l })) })),
  grns: GRNS.map((g) => ({ ...g, lines: g.lines.map((l) => ({ ...l })) })) as Grn[],
  payments: [...PAYMENTS] as Payment[],
  returns: RETURNS.map((r) => ({ ...r })) as ReturnNote[],
  trips: TRIPS.map((t) => ({ ...t })) as Trip[],
  schemes: SCHEMES.map((s) => ({ ...s })) as Scheme[],
  supplierReturns: [] as SupplierReturn[],
  adjustments: [] as StockAdj[],
  approvals: [] as Approval[],
  priceHistory: [] as PriceChange[],
  routes: ROUTES.map((r) => ({ ...r })) as Route[],
  priceLists: PRICE_LISTS.map((l) => ({ ...l, overrides: { ...l.overrides } })) as PriceList[],
  suppliers: SUPPLIERS.map((x) => ({ ...x })) as Supplier[],
  bins: BINS.map((b) => ({ ...b })) as Bin[],
  moves: [] as StockMove[],
  ledger: LEDGER.map((e) => ({ ...e })) as StockEntry[],
  destructions: [] as Destruction[],
  counts: [] as CountSession[],
  handovers: HANDOVERS.map((h) => ({ ...h, ackBy: [...h.ackBy] })) as Handover[],
  notes: NOTES.map((n) => ({ ...n })) as CreditNote[],
  changeLog: [] as ChangeEntry[],
  activity: [] as Activity[],
  seq: 43,
});

interface State {
  userId: string | null;
  users: User[];
  products: Product[];
  customers: Customer[];
  orders: Order[];
  purchases: PurchaseOrder[];
  grns: Grn[];
  payments: Payment[];
  returns: ReturnNote[];
  trips: Trip[];
  schemes: Scheme[];
  supplierReturns: SupplierReturn[];
  adjustments: StockAdj[];
  approvals: Approval[];
  priceHistory: PriceChange[];
  routes: Route[];
  priceLists: PriceList[];
  suppliers: Supplier[];
  bins: Bin[];
  moves: StockMove[];
  ledger: StockEntry[];
  destructions: Destruction[];
  counts: CountSession[];
  handovers: Handover[];
  notes: CreditNote[];
  changeLog: ChangeEntry[];
  activity: Activity[];
  seq: number;

  login: (id: string) => void;
  logout: () => void;
  reset: () => void;

  // sales cycle
  createOrder: (customerId: string, lines: Line[], bookerId: string, note?: string) => string;
  updateOrderLines: (id: string, lines: Line[]) => void;
  approveOrder: (id: string, by: string, ownerOverride?: boolean) => { ok: boolean; reasons?: string[] };
  holdOrder: (id: string, by: string) => void;
  approvePartial: (id: string, by: string) => { ok: boolean; reason?: string; backorder?: string };
  requestInvoiceCancel: (id: string, reason: string, by: string) => { ok: boolean; reason?: string };
  issueNote: (n: { kind: "credit" | "debit"; customerId: string; orderId?: string; base: number; taxPct: number; reason: string; by: string }) => CreditNote;
  restoreOrder: (id: string, status: OrderStatus, by: string) => void;
  cancelOrder: (id: string, by: string) => void;
  pickOrder: (id: string, picked: Record<number, number>, reasons: Record<number, string>, by: string, stats?: { scan: number; manual: number }) => void;
  addHandover: (text: string, important: boolean, by: string) => void;
  ackHandover: (id: string, by: string) => void;
  packOrder: (id: string, cartons: number, note: string, by: string) => void;
  holdPick: (id: string, reason: string, by: string) => void;
  releasePick: (id: string, by: string) => void;
  pickWave: (orderIds: string[], by: string) => { done: number; short: number };
  invoiceOrder: (id: string, by: string) => void;
  invoiceAll: (by: string) => number;

  // dispatch
  createTrip: (orderIds: string[], vehicle: string, driverId: string, keId: string, by: string) => void;
  dispatchTrip: (id: string, by: string) => void;
  settleTrip: (id: string, counted: number, by: string, diff?: { reason: string; who: string }) => void;
  deliverOrder: (id: string, by: string) => void;
  signOrder: (id: string, dataUrl: string) => void;
  fileOrder: (id: string) => void;

  // money
  collect: (customerId: string, amount: number, by: string, orderId?: string, mode?: Payment["mode"], cheque?: { no: string; bank: string; date: string }) => void;
  chequeAction: (ids: string[], action: "deposit" | "clear" | "bounce", by: string, note?: string) => string | undefined;
  setRoutePlan: (userId: string, day: string, customerIds: string[]) => void;
  moveCustomer: (customerId: string, toBookerId: string, by: string) => void;
  addFeedback: (customerId: string, f: { kind: Feedback["kind"]; text: string; orderId?: string }, by: string) => void;
  resolveFeedback: (customerId: string, id: string, reply: string, by: string) => void;
  confirmAndLoad: (entries: { id: string; picked: Record<number, number>; reasons: Record<number, string> }[], vehicle: string, driverId: string, by: string) => { tripId: string; orderIds: string[] } | undefined;
  refuseOrder: (id: string, reason: string, by: string) => void;
  reissueInvoice: (id: string, by: string) => { ok: boolean; reason?: string };
  departTrip: (tripId: string, by: string) => { ok: boolean; reason?: string };
  confirmLoaded: (tripId: string, by: string) => void;
  setPromise: (customerId: string, date: string, amount: number, by: string) => void;
  addFollowUp: (customerId: string, text: string, by: string) => void;

  // returns
  reportReturn: (orderId: string, productId: string, qtyPcs: number, reason: ReturnReason, by: string) => void;
  receiveReturn: (id: string, countedPcs: number, note: string, photo: string | undefined, by: string) => void;
  gradeReturn: (id: string, disposition: Disposition, credit: boolean, by: string) => void;
  requestDestruction: (productId: string, qtyPcs: number, reason: string, by: string) => void;
  completeDestruction: (id: string, witness: string, method: string, by: string) => void;
  createSupplierReturn: (productId: string, qtyPcs: number, reason: string, by: string) => void;

  // stock in
  createPO: (supplier: string, lines: { productId: string; ordered: number }[], newItems?: NewItem[], expectedAt?: number) => void;
  registerArrival: (poId: string, info: { deliveryNote: string; vehicle: string; driver: string }, by: string) => string;
  updateGrnLine: (grnId: string, idx: number, patch: Partial<GrnLine>) => void;
  fillGrnExpected: (grnId: string) => void;
  submitGrn: (grnId: string, by: string) => void;
  sendBackGrn: (grnId: string, note: string) => void;
  approveGrn: (grnId: string, by: string) => void;
  closePoShort: (poId: string, note: string) => void;
  releaseQuarantine: (productId: string, batchId: string, action: "release" | "reject", by: string) => void;
  scanGrn: (grnId: string, code: string) => { ok: boolean; name?: string };
  applyAdjustment: (a: { productId: string; deltaPcs: number; code: AdjCode; reason: string; by: string; bin?: string; batch?: string; sessionId?: string; counted?: number }) => StockAdj;
  issueStock: (productId: string, pcs: number, code: AdjCode, note: string, by: string) => StockAdj | undefined;
  startCount: (productIds: string[] | "all", mode: "cycle" | "full", by: string) => string;
  setCountLine: (sessionId: string, idx: number, patch: Partial<CountLine>) => void;
  submitCount: (sessionId: string) => void;
  discardCount: (sessionId: string) => void;
  postCount: (sessionId: string, by: string) => { applied: number; pending: number };

  // owner
  approveRequest: (id: string, by: string) => void;
  rejectRequest: (id: string, by: string) => void;

  // masters
  upsertProduct: (p: Product, by?: string) => void;
  setProductStatus: (id: string, status: ProductStatus) => void;
  deleteProduct: (id: string) => boolean;
  applyPrices: (changes: { productId: string; newPrice: number }[], by: string, note: string) => { applied: number; pending: number };
  bulkPrice: (ids: string[], pct: number, by: string) => { applied: number; pending: number };
  importProducts: (rows: ImportRow[], by: string) => { added: number; updated: number; pending: number };
  upsertCustomer: (c: Customer) => void;
  deleteCustomer: (id: string) => boolean;
  setCustomerStatus: (ids: string[], status: "active" | "blocked", reason?: string) => void;
  moveCustomers: (ids: string[], routeName: string) => void;
  upsertRoute: (r: Route) => void;
  deleteRoute: (id: string) => boolean;
  upsertPriceList: (l: PriceList) => void;
  deletePriceList: (id: string) => boolean;
  moveStock: (o: { productId: string; batch: string; from: string; to: string; qtyPcs: number; kind: "putaway" | "transfer"; reason: string; by: string; force?: boolean }) => { ok: boolean; reason?: string };
  markClearance: (productId: string, batch: string, on: boolean) => void;
  batchToDamaged: (productId: string, batch: string, reason: string, kind: "supplier-return" | "write-off", by: string) => void;
  quarantineBatch: (productId: string, batch: string, reason: string, by: string) => void;
  upsertBin: (b: Bin) => void;
  setBinBlocked: (code: string, blocked: boolean, note?: string) => void;
  deleteBin: (code: string) => boolean;
  upsertSupplier: (x: Supplier) => void;
  deleteSupplier: (id: string) => boolean;
  upsertScheme: (s: Scheme) => void;
  deleteScheme: (id: string) => void;
  setBookerTarget: (id: string, target: number) => void;
}

export interface NewItem { name: string; brand: string; packSize: number; costPrice: number; ordered: number }
export interface ImportRow { code: string; name?: string; brand?: string; supplier?: string; packSize?: number; cartonPrice?: number; costPrice?: number; reorder?: number; leadDays?: number; bin?: string }

const log = (s: State, text: string): Activity[] => [{ id: uid(), at: Date.now(), text }, ...s.activity].slice(0, 80);
const aud = (s: State, entity: ChangeEntry["entity"], text: string): ChangeEntry[] => [
  { id: uid(), at: Date.now(), by: s.users.find((u) => u.id === s.userId)?.initials ?? "—", entity, text }, ...s.changeLog,
].slice(0, 300);
type NewEntry = { productId: string; kind: EntryKind; batch: string; from?: string; to?: string; qty: number; pcs: number; ref: string; note?: string; orderId?: string };
const led = (s: State, by: string, es: NewEntry[]): StockEntry[] => [...es.map((e) => ({ ...e, id: uid(), at: Date.now(), by })), ...s.ledger].slice(0, 3000);
const c0 = (s: State, id: string) => s.customers.find((c) => c.id === id)?.name ?? "";
const noteEffect = (c: Customer, kind: "credit" | "debit", amount: number): Customer =>
  c.type !== "credit" ? c : { ...c, balance: kind === "credit" ? Math.max(0, c.balance - amount) : c.balance + amount };
const stamp = (o: Order, status: OrderStatus, by: string) => [...o.trail, { status, at: Date.now(), by }];

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      userId: typeof window !== "undefined" ? (() => { try { return sessionStorage.getItem("dms-user"); } catch { return null; } })() : null,
      ...seedState(),

      login: (id) => { try { sessionStorage.setItem("dms-user", id); } catch {} set({ userId: id }); },
      logout: () => { try { sessionStorage.removeItem("dms-user"); } catch {} set({ userId: null }); },
      reset: () => set({ ...seedState() }),

      createOrder: (customerId, lines, bookerId, note) => {
        const s = get();
        const booker = s.users.find((u) => u.id === bookerId);
        const id = `o${s.seq}`;
        const cust = s.customers.find((x) => x.id === customerId);
        if (cust?.status === "blocked") return "";
        const priced = applySchemes(s.schemes, lines, cust?.route);
        const o: Order = {
          id, folio: `SO-${1000 + s.seq}`, customerId, bookerId, lines: priced, status: "booked", createdAt: Date.now(),
          trail: [{ status: "booked", at: Date.now(), by: booker?.initials ?? "—" }], paid: 0, note,
        };
        const c = s.customers.find((x) => x.id === customerId);
        set({ orders: [o, ...s.orders], seq: s.seq + 1, activity: log(s, `${booker?.name ?? "Desk"} booked ${o.folio} for ${c?.name}`) });
        return id;
      },

      updateOrderLines: (id, lines) =>
        set((st) => {
          const o = st.orders.find((x) => x.id === id);
          if (!o) return {};
          const c = st.customers.find((x) => x.id === o.customerId);
          const old = o.lines.filter((l) => !l.isFree);
          const forced = new Set<number>();
          const prepared = lines.filter((l) => !l.isFree).map((l, i) => {
            if (old[i] && old[i].qty === l.qty && old[i].unit === l.unit && !l.manualDisc) { forced.add(i); return { ...l, manualDisc: true }; }
            return l;
          });
          const res = applySchemes(st.schemes, prepared, c?.route).map((l, i) => (forced.has(i) && !l.isFree ? { ...l, manualDisc: undefined } : l));
          const who = st.users.find((u) => u.id === st.userId)?.initials ?? "—";
          const changes: string[] = [];
          res.forEach((l, i) => {
            const before = old[i]; if (!before || l.isFree) return;
            const nm = st.products.find((p) => p.id === l.productId)?.name ?? "";
            if (before.qty !== l.qty) changes.push(`${nm}: quantity ${before.qty} → ${l.qty}`);
            if (before.discPct !== l.discPct) changes.push(`${nm}: discount ${before.discPct}% → ${l.discPct}%`);
          });
          return { orders: st.orders.map((x) => (x.id === id ? { ...x, lines: res, edits: changes.length ? [...(x.edits ?? []), ...changes.map((text) => ({ at: Date.now(), by: who, text }))] : x.edits } : x)) };
        }),

      approveOrder: (id, by, ownerOverride = false) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o) return { ok: false };
        const c = s.customers.find((x) => x.id === o.customerId);
        const reasons: string[] = [];
        const total = orderTotal(o);
        if (c && c.type === "credit" && c.balance + total > c.creditLimit) reasons.push(`Over credit limit by Rs. ${Math.round(c.balance + total - c.creditLimit).toLocaleString()}`);
        if (c && c.type === "credit" && c.oldestDue > c.creditDays + 14) reasons.push(`Oldest invoice ${c.oldestDue} days unpaid`);
        const maxDisc = Math.max(0, ...o.lines.map((l) => l.discPct));
        const lim = c?.maxDiscount ?? MAX_DISCOUNT;
        if (maxDisc > lim) reasons.push(`Discount ${maxDisc}% is above ${c?.maxDiscount !== undefined ? "this customer's" : "the"} ${lim}% limit`);

        if (reasons.length && !ownerOverride) {
          const exists = s.approvals.some((a) => a.kind === "order" && a.refId === id && a.status === "pending");
          set({
            orders: s.orders.map((x) => (x.id === id ? { ...x, status: "hold", needsOwner: reasons, trail: stamp(x, "hold", by) } : x)),
            approvals: exists ? s.approvals : [{
              id: uid(), kind: "order", refId: id, text: `${o.folio} · ${c?.name}`, detail: reasons.join(" · "),
              amount: total, by, at: Date.now(), status: "pending",
            }, ...s.approvals],
            activity: log(s, `${o.folio} sent to owner for approval (${reasons[0]})`),
          });
          return { ok: false, reasons };
        }
        const products = cloneP(s.products);
        for (const l of o.lines) {
          const p = products.find((x) => x.id === l.productId)!;
          const av = available(p);
          p.reserved += Math.min(pcsOf(l, p), Math.max(0, av));
        }
        // Core flow: the invoice is issued the moment the order is approved. The warehouse confirms against the shelves afterwards.
        const invNo = `INV-${3000 + Number(o.folio.slice(3)) - 1000}`;
        const invNoFull = o.voided?.length ? `${invNo}-R${o.voided.length}` : invNo;
        const invTotal = totals(o.lines).total;
        set({
          products,
          orders: s.orders.map((x) => (x.id === id ? { ...x, status: "approved", needsOwner: undefined, refused: undefined, trail: stamp(x, "approved", by), ...(CORE ? { invoiceNo: invNoFull, invoicedAt: Date.now(), invoicedTotal: invTotal } : {}) } : x)),
          customers: CORE ? s.customers.map((x) => (x.id === o.customerId && x.type === "credit" ? { ...x, balance: x.balance + invTotal } : x)) : s.customers,
          activity: log(s, `${o.folio} approved by ${by}. Stock reserved${CORE ? `, invoice ${invNoFull} issued` : ""}`),
        });
        return { ok: true };
      },

      approvePartial: (id, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o || !(o.status === "booked" || (o.status === "hold" && !o.needsOwner))) return { ok: false, reason: "This order cannot be approved now" };
        const prods = cloneP(s.products);
        const keep: Line[] = [], back: Line[] = [];
        for (const l of o.lines.filter((x) => !x.isFree)) {
          const p = prods.find((x) => x.id === l.productId)!;
          const per = l.unit === "ctn" ? p.packSize : 1;
          const can = Math.floor(Math.min(pcsOf(l, p), available(p)) / per);
          if (can > 0) { keep.push({ ...l, qty: can }); p.reserved += can * per; }
          if (can < l.qty) back.push({ ...l, qty: l.qty - can, pickedQty: undefined, shortReason: undefined, scheme: undefined, isFree: undefined });
        }
        if (!keep.length) return { ok: false, reason: "Nothing is available right now" };
        if (!back.length) { const r = get().approveOrder(id, by); return { ok: r.ok, reason: r.reasons?.[0] }; }
        const c = s.customers.find((x) => x.id === o.customerId);
        const seq = s.seq;
        const bo: Order = {
          id: `o${seq}`, folio: `SO-${1000 + seq}`, customerId: o.customerId, bookerId: o.bookerId, lines: applySchemes(s.schemes, back, c?.route), status: "booked", createdAt: Date.now(),
          trail: [{ status: "booked", at: Date.now(), by: by }], paid: 0, backorderOf: o.folio, note: `Backorder of ${o.folio}: waiting for stock`,
        };
        set({
          orders: [bo, ...s.orders.map((x) => (x.id === id ? { ...x, lines: applySchemes(s.schemes, keep, c?.route), edits: [...(x.edits ?? []), { at: Date.now(), by, text: `Approved only what is in stock. The rest moved to backorder ${bo.folio}` }] } : x))],
          seq: seq + 1,
          activity: log(s, `${o.folio} approved for the available stock only. Backorder ${bo.folio} created`),
        });
        const r = get().approveOrder(id, by);
        return { ok: true, reason: r.ok ? undefined : r.reasons?.[0], backorder: bo.folio };
      },

      requestInvoiceCancel: (id, reason, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o || o.status !== "invoiced") return { ok: false, reason: "Only an invoice that has not been delivered can be cancelled. For delivered goods use a credit note." };
        const trip = s.trips.find((t) => t.id === o.tripId);
        if (trip && trip.status !== "loading") return { ok: false, reason: "The truck has already left. Ask the delivery team to bring the goods back." };
        if (o.cancelPending) return { ok: false, reason: "A cancellation request is already waiting for the owner" };
        const c = s.customers.find((x) => x.id === o.customerId);
        set({
          orders: s.orders.map((x) => (x.id === id ? { ...x, cancelPending: true } : x)),
          approvals: [{ id: uid(), kind: "invoice", refId: id, text: `Cancel invoice ${o.invoiceNo} · ${c?.name}`, detail: reason, amount: orderTotal(o), by, at: Date.now(), status: "pending" }, ...s.approvals],
          activity: log(s, `${by} asked to cancel ${o.invoiceNo}: ${reason}`),
        });
        return { ok: true };
      },

      issueNote: (n) => {
        const s = get();
        const amount = Math.round(n.base * (1 + n.taxPct / 100));
        const pend = amount > NOTE_LIMIT;
        const note: CreditNote = { id: uid(), folio: `${n.kind === "credit" ? "CN" : "DN"}-${5100 + s.notes.length + 1}`, kind: n.kind, customerId: n.customerId, orderId: n.orderId, base: n.base, taxPct: n.taxPct, amount, reason: n.reason, status: pend ? "pending" : "issued", by: n.by, at: Date.now() };
        const c = s.customers.find((x) => x.id === n.customerId);
        set({
          notes: [note, ...s.notes],
          customers: pend ? s.customers : s.customers.map((x) => (x.id === n.customerId ? noteEffect(x, n.kind, amount) : x)),
          approvals: pend ? [{ id: uid(), kind: "note", refId: note.id, text: `${n.kind === "credit" ? "Credit" : "Debit"} note ${note.folio} · ${c?.name}`, detail: n.reason, amount, by: n.by, at: Date.now(), status: "pending" }, ...s.approvals] : s.approvals,
          activity: log(s, `${n.by} ${pend ? "asked for" : "issued"} ${n.kind} note ${note.folio} for ${c?.name} (Rs. ${amount.toLocaleString()})${pend ? ", waiting for the owner" : ""}`),
        });
        return note;
      },

      restoreOrder: (id, status, by) =>
        set((s) => ({ orders: s.orders.map((o) => (o.id === id ? { ...o, status, needsOwner: undefined, trail: stamp(o, status, by) } : o)) })),

      holdOrder: (id, by) =>
        set((s) => ({ orders: s.orders.map((o) => (o.id === id ? { ...o, status: "hold", trail: stamp(o, "hold", by) } : o)) })),

      cancelOrder: (id, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o) return;
        const products = cloneP(s.products);
        if (o.status === "approved") {
          for (const l of o.lines) {
            const p = products.find((x) => x.id === l.productId)!;
            p.reserved = Math.max(0, p.reserved - pcsOf(l, p));
          }
        }
        set({
          products,
          orders: s.orders.map((x) => (x.id === id ? { ...x, status: "cancelled", needsOwner: undefined, trail: stamp(x, "cancelled", by) } : x)),
          approvals: s.approvals.map((a) => (a.kind === "order" && a.refId === id && a.status === "pending" ? { ...a, status: "rejected" } : a)),
        });
      },

      pickOrder: (id, picked, reasons, by, stats) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o) return;
        const products = cloneP(s.products);
        const allocation: Allocation[] = [];
        const picks: NewEntry[] = [];
        const lines: Line[] = [];
        o.lines.forEach((l, i) => {
          const p = products.find((x) => x.id === l.productId)!;
          const pq = Math.max(0, Math.min(picked[i] ?? l.qty, l.qty));
          p.reserved = Math.max(0, p.reserved - pcsOf(l, p));
          const got = fefo(p, pcsOf({ ...l, qty: pq }, p));
          got.forEach((g) => { allocation.push({ i: lines.length, ...g }); picks.push({ productId: p.id, kind: "pick", batch: g.batch, from: g.bin, qty: -g.pcs, pcs: g.pcs, ref: "", orderId: id }); });
          if (pq > 0) lines.push(withShort({ ...l, qty: pq, pickedQty: pq, orderedQty: l.qty }, l.qty, reasons[i]));
        });
        const challanNo = `DC-${2000 + Number(o.folio.slice(3)) - 1000}`;
        const custName = s.customers.find((c) => c.id === o.customerId)?.name;
        // whatever could not be picked becomes a backorder, so the customer still gets it later
        const shortLines: Line[] = [];
        o.lines.forEach((l, i) => { const pq = Math.max(0, Math.min(picked[i] ?? l.qty, l.qty)); if (pq < l.qty && !l.isFree) shortLines.push({ ...l, qty: l.qty - pq, pickedQty: undefined, shortReason: undefined, scheme: undefined }); });
        const route = s.customers.find((c) => c.id === o.customerId)?.route;
        const bo: Order | undefined = shortLines.length ? { id: `o${s.seq}`, folio: `SO-${1000 + s.seq}`, customerId: o.customerId, bookerId: o.bookerId, lines: applySchemes(s.schemes, shortLines, route), status: "booked", createdAt: Date.now(), trail: [{ status: "booked", at: Date.now(), by }], paid: 0, backorderOf: o.folio, note: `Backorder of ${o.folio}: short at picking` } : undefined;
        set({
          products,
          seq: bo ? s.seq + 1 : s.seq,
          ledger: led(s, by, picks.map((e) => ({ ...e, ref: challanNo, note: custName }))),
          orders: [...(bo ? [bo] : []), ...s.orders.map((x) => (x.id === id ? { ...x, lines, allocation, challanNo, pickedBy: by, pickStats: stats, status: "picked" as const, trail: stamp(x, "picked", by) } : x))],
          activity: log(s, `${challanNo} created for ${o.folio}. Batches allocated by expiry${bo ? `. Short items moved to backorder ${bo.folio}` : ""}`),
        });
      },

      addHandover: (text, important, by) =>
        set((s) => {
          const h = new Date().getHours();
          const shift: Handover["shift"] = h < 14 ? "Morning" : h < 22 ? "Evening" : "Night";
          return { handovers: [{ id: uid(), at: Date.now(), by, shift, text, important, ackBy: [by] }, ...s.handovers].slice(0, 100), activity: log(s, `${by} left a shift handover note${important ? " (important)" : ""}`) };
        }),
      ackHandover: (id, by) => set((s) => ({ handovers: s.handovers.map((h) => (h.id === id && !h.ackBy.includes(by) ? { ...h, ackBy: [...h.ackBy, by] } : h)) })),

      packOrder: (id, cartons, note, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o || o.status !== "picked") return;
        set({
          orders: s.orders.map((x) => (x.id === id ? { ...x, packed: true, cartons, packNote: note || undefined, packedBy: by, packedAt: Date.now() } : x)),
          activity: log(s, `${o.folio} packed and checked by ${by} (${cartons} carton${cartons === 1 ? "" : "s"}). Back office can invoice it`),
        });
      },
      holdPick: (id, reason, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o || o.status !== "approved") return;
        set({ orders: s.orders.map((x) => (x.id === id ? { ...x, pickHold: reason } : x)), activity: log(s, `${by} put the pick for ${o.folio} on hold: ${reason}`) });
      },
      releasePick: (id, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o) return;
        set({ orders: s.orders.map((x) => (x.id === id ? { ...x, pickHold: undefined } : x)), activity: log(s, `${by} released the pick for ${o.folio}`) });
      },
      pickWave: (orderIds, by) => {
        const s = get();
        const wave = `W-${100 + s.orders.filter((o) => o.wave).length + 1}`;
        let done = 0, shortLines = 0;
        const list = s.orders.filter((o) => orderIds.includes(o.id) && o.status === "approved" && !o.pickHold).sort((a, b) => a.createdAt - b.createdAt);
        for (const o of list) {
          const cur = get().products;
          const picked: Record<number, number> = {};
          const reasons: Record<number, string> = {};
          o.lines.forEach((l, i) => {
            const p = cur.find((x) => x.id === l.productId)!;
            const per = l.unit === "ctn" ? p.packSize : 1;
            const can = Math.floor(Math.min(pcsOf(l, p), sellable(p)) / per);
            picked[i] = can;
            if (can < l.qty) { reasons[i] = "Not enough on shelf"; shortLines++; }
          });
          get().pickOrder(o.id, picked, reasons, by);
          set((st) => ({ orders: st.orders.map((x) => (x.id === o.id ? { ...x, wave } : x)) }));
          done++;
        }
        set((st) => ({ activity: log(st, `${by} picked ${done} orders together as ${wave}. Sort the cartons by customer at packing`) }));
        return { done, short: shortLines };
      },
      invoiceOrder: (id, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o || o.status !== "picked" || !o.packed) return;
        const baseNo = `INV-${3000 + Number(o.folio.slice(3)) - 1000}`;
        const invoiceNo = o.voided?.length ? `${baseNo}-R${o.voided.length}` : baseNo;
        const total = totals(o.lines).total;
        set({
          customers: s.customers.map((x) => (x.id === o.customerId && x.type === "credit" ? { ...x, balance: x.balance + total } : x)),
          orders: s.orders.map((x) => (x.id === id ? { ...x, invoiceNo, status: "invoiced", trail: stamp(x, "invoiced", by) } : x)),
          activity: log(s, `${invoiceNo} issued for ${o.folio} (Rs. ${Math.round(total).toLocaleString()})`),
        });
      },

      invoiceAll: (by) => {
        const ids = get().orders.filter((o) => o.status === "picked" && o.packed).map((o) => o.id);
        ids.forEach((id) => get().invoiceOrder(id, by));
        return ids.length;
      },

      createTrip: (orderIds, vehicle, driverId, keId, by) => {
        const s = get();
        const id = `t${uid()}`;
        const trip: Trip = { id, folio: `TRIP-${99 + s.trips.length + 1}`, vehicle, driverId, keId, orderIds, status: "loading", createdAt: Date.now() };
        set({
          trips: [trip, ...s.trips],
          orders: s.orders.map((o) => (orderIds.includes(o.id) ? { ...o, tripId: id } : o)),
          activity: log(s, `${trip.folio} load sheet created by ${by} (${orderIds.length} invoices, ${vehicle})`),
        });
      },
      dispatchTrip: (id, by) =>
        set((s) => ({
          trips: s.trips.map((t) => (t.id === id ? { ...t, status: "out", dispatchedAt: Date.now(), seal: `SL-${10000 + Math.floor(Math.random() * 89999)}`, gatePass: `GP-${200 + s.trips.filter((x) => x.gatePass).length + 1}` } : t)),
          activity: log(s, `${s.trips.find((t) => t.id === id)?.folio} left the depot (${by})`),
        })),
      settleTrip: (id, counted, by, diff) => {
        const s = get();
        const t = s.trips.find((x) => x.id === id);
        if (!t) return;
        const expected = s.payments.filter((p) => p.tripId === id && p.mode === "cash").reduce((a, p) => a + p.amount, 0);
        set({
          trips: s.trips.map((x) => (x.id === id ? { ...x, status: "closed", closedAt: Date.now(), expectedCash: expected, countedCash: counted, settledBy: by, diffReason: diff?.reason, diffBy: diff?.who } : x)),
          activity: log(s, `${t.folio} settled by ${by}. Cash ${counted === expected ? "matched" : `differs by Rs. ${Math.round(counted - expected).toLocaleString()}${diff ? ` (${diff.reason}, ${diff.who})` : ""}`}`),
        });
      },

      deliverOrder: (id, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        set({
          orders: s.orders.map((x) => (x.id === id ? { ...x, status: "delivered", trail: stamp(x, "delivered", by) } : x)),
          activity: log(s, `${o?.folio} delivered to customer`),
        });
      },
      signOrder: (id, dataUrl) => set((st) => ({ orders: st.orders.map((o) => (o.id === id ? { ...o, signature: dataUrl } : o)) })),
      fileOrder: (id) => set((st) => ({ orders: st.orders.map((o) => (o.id === id ? { ...o, filed: true } : o)) })),

      collect: (customerId, amount, by, orderId, mode = "cash", cheque) => {
        const s = get();
        const c = s.customers.find((x) => x.id === customerId);
        if (!c || amount <= 0) return;
        let left = amount;
        const orders = s.orders.map((o) => ({ ...o }));
        const target = orderId ? orders.find((o) => o.id === orderId) : undefined;
        const queue = [
          ...(target ? [target] : []),
          ...unpaidOrders(orders, customerId).map((u) => orders.find((o) => o.id === u.id)!).filter((o) => o !== target),
        ];
        for (const o of queue) {
          if (left <= 0) break;
          const due = orderDue(o);
          const pay = Math.min(due, left);
          o.paid += pay; left -= pay;
          if (orderDue(o) <= 1 && o.status === "delivered") { o.status = "paid"; o.trail = stamp(o, "paid", by); }
        }
        const pay: Payment = { id: uid(), customerId, orderId, tripId: target?.tripId, amount, mode, at: Date.now(), by, cheque: mode === "cheque" ? { no: cheque?.no ?? "", bank: cheque?.bank ?? "", date: cheque?.date ?? new Date().toISOString().slice(0, 10), status: "received", statusAt: Date.now() } : undefined };
        set({
          payments: [pay, ...s.payments],
          orders,
          customers: s.customers.map((x) => {
            if (x.id !== customerId || x.type === "cash") return x;
            const bal = Math.max(0, x.balance - amount);
            return { ...x, balance: bal, oldestDue: bal === 0 ? 0 : x.oldestDue, promise: bal === 0 || (x.promise && amount >= x.promise.amount) ? undefined : x.promise };
          }),
          activity: log(s, `Rs. ${Math.round(amount).toLocaleString()} ${mode} received from ${c.name}`),
        });
      },

      chequeAction: (ids, action, by, note) => {
        const s = get();
        const sel = s.payments.filter((p) => ids.includes(p.id) && p.mode === "cheque");
        if (!sel.length) return undefined;
        const slipNo = action === "deposit" ? `DEP-${3100 + new Set(s.payments.map((p) => p.cheque?.slip).filter(Boolean)).size + 1}` : undefined;
        const next = action === "deposit" ? "deposited" : action === "clear" ? "cleared" : "bounced";
        let orders = s.orders;
        let customers = s.customers;
        for (const p of sel) {
          if (action !== "bounce") continue;
          // put the money back on the customer's account, newest paid invoice first
          let left = p.amount;
          orders = orders.map((o) => ({ ...o }));
          const paidOnes = orders.filter((o) => o.customerId === p.customerId && o.paid > 0).sort((a, b) => b.createdAt - a.createdAt);
          for (const o of paidOnes) { if (left <= 0) break; const back = Math.min(o.paid, left); o.paid -= back; left -= back; if (o.status === "paid" && orderDue(o) > 1) o.status = "delivered"; }
          customers = customers.map((x) => (x.id === p.customerId && x.type === "credit" ? { ...x, balance: x.balance + p.amount, oldestDue: Math.max(x.oldestDue, 1) } : x));
        }
        const names = sel.map((p) => s.customers.find((c) => c.id === p.customerId)?.name).filter(Boolean).join(", ");
        set({
          payments: s.payments.map((p) => (ids.includes(p.id) && p.mode === "cheque" ? { ...p, cheque: { no: p.cheque?.no ?? "", bank: p.cheque?.bank ?? "", date: p.cheque?.date ?? "", ...p.cheque, status: next, slip: slipNo ?? p.cheque?.slip, statusAt: Date.now(), note: note ?? p.cheque?.note } } : p)),
          orders, customers,
          activity: log(s, `${by} marked ${sel.length} cheque${sel.length > 1 ? "s" : ""} ${next}${slipNo ? ` (slip ${slipNo})` : ""}: ${names}${action === "bounce" ? ". Amount put back on the customer's account" : ""}`),
        });
        return slipNo;
      },

      setRoutePlan: (userId, day, customerIds) => {
        const s = get();
        set({ users: s.users.map((u) => (u.id === userId ? { ...u, routePlan: { ...(u.routePlan ?? {}), [day]: customerIds } } : u)) });
      },

      moveCustomer: (customerId, toBookerId, by) => {
        const s = get();
        const c = s.customers.find((x) => x.id === customerId);
        const to = s.users.find((u) => u.id === toBookerId);
        if (!c || !to || c.bookerId === toBookerId) return;
        const from = s.users.find((u) => u.id === c.bookerId);
        set({
          customers: s.customers.map((x) => (x.id === customerId ? { ...x, bookerId: toBookerId } : x)),
          // the shop leaves the old booker's weekly plan, and the new booker gets it to place on a day
          users: s.users.map((u) => (u.id === c.bookerId ? { ...u, routePlan: Object.fromEntries(Object.entries(u.routePlan ?? {}).map(([d, ids]) => [d, ids.filter((i) => i !== customerId)])) } : u)),
          changeLog: aud(s, "customer", `${c.name} moved from ${from?.name ?? "—"} to ${to.name}`),
          activity: log(s, `${by} moved ${c.name} from ${from?.name ?? "—"} to ${to.name}`),
        });
      },

      confirmAndLoad: (entries, vehicle, driverId, by) => {
        if (!entries.length) return undefined;
        const before = get().orders;
        const shortIds = new Set<string>();
        for (const e of entries) {
          const o = before.find((x) => x.id === e.id);
          if (!o) continue;
          if (o.lines.some((l, i) => (e.picked[i] ?? l.qty) < l.qty)) shortIds.add(e.id);
          get().pickOrder(e.id, e.picked, e.reasons, by, { scan: 0, manual: o.lines.length });
        }
        const ids = entries.map((e) => e.id);
        for (const id of ids) {
          const o = get().orders.find((x) => x.id === id);
          if (!o) continue;
          const ctn = Math.max(1, Math.round(o.lines.reduce((a, l) => { const p = get().products.find((x) => x.id === l.productId); return a + (p ? (l.unit === "ctn" ? l.qty : l.qty / p.packSize) : 0); }, 0)));
          get().packOrder(id, ctn, "", by);
        }
        get().createTrip(ids, vehicle, driverId, driverId, by);
        const st = get();
        const tripId = st.orders.find((o) => o.id === ids[0])?.tripId;
        set({
          orders: st.orders.map((o) => {
            if (!ids.includes(o.id)) return o;
            if (shortIds.has(o.id)) {
              const reason = Object.values(entries.find((e) => e.id === o.id)?.reasons ?? {}).filter(Boolean).join(", ") || "Warehouse supplied less than invoiced";
              return { ...o, invoiceFix: { at: Date.now(), by, reason } };
            }
            return { ...o, status: "invoiced" as const, trail: stamp(o, "invoiced", by) };
          }),
          activity: log(st, `${by} confirmed ${ids.length} order${ids.length > 1 ? "s" : ""} against the shelves. Challans and the load sheet were created together${shortIds.size ? `. ${shortIds.size} need an invoice correction` : ""}`),
        });
        return tripId ? { tripId, orderIds: ids } : undefined;
      },

      refuseOrder: (id, reason, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o || o.status !== "approved") return;
        const products = cloneP(s.products);
        for (const l of o.lines) { const p = products.find((x) => x.id === l.productId); if (p) p.reserved = Math.max(0, p.reserved - pcsOf(l, p)); }
        const total = o.invoicedTotal ?? 0;
        set({
          products,
          customers: s.customers.map((x) => (x.id === o.customerId && x.type === "credit" && total ? { ...x, balance: Math.max(0, x.balance - total) } : x)),
          orders: s.orders.map((x) => (x.id === id ? { ...x, status: "hold", invoiceNo: undefined, invoicedAt: undefined, invoicedTotal: undefined, refused: { at: Date.now(), by, reason }, voided: o.invoiceNo ? [...(x.voided ?? []), { invoiceNo: o.invoiceNo, at: Date.now(), by, reason: `Warehouse refused: ${reason}` }] : x.voided, trail: stamp(x, "hold", by) } : x)),
          activity: log(s, `${by} refused ${o.folio} at the warehouse: ${reason}. Invoice withdrawn, back to the office`),
        });
      },

      reissueInvoice: (id, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === id);
        if (!o || !o.invoiceFix) return { ok: false, reason: "This invoice does not need a correction" };
        const newTotal = totals(o.lines).total;
        const delta = newTotal - (o.invoicedTotal ?? newTotal);
        const prev = o.invoiceNo ?? "";
        const base = prev.replace(/-R\d+$/, "");
        const n = (o.voided?.length ?? 0) + 1;
        const invNo = `${base}-R${n}`;
        set({
          customers: s.customers.map((x) => (x.id === o.customerId && x.type === "credit" ? { ...x, balance: Math.max(0, x.balance + delta) } : x)),
          orders: s.orders.map((x) => (x.id === id ? { ...x, invoiceNo: invNo, invoicedTotal: newTotal, invoicedAt: Date.now(), invoiceFix: undefined, status: "invoiced", voided: [...(x.voided ?? []), { invoiceNo: prev, at: Date.now(), by, reason: o.invoiceFix!.reason }], trail: stamp(x, "invoiced", by) } : x)),
          activity: log(s, `${by} corrected ${prev} to ${invNo} (Rs. ${Math.round(Math.abs(delta)).toLocaleString()} ${delta < 0 ? "less" : "more"}) after the warehouse supplied less`),
        });
        return { ok: true };
      },

      departTrip: (tripId, by) => {
        const s = get();
        const t = s.trips.find((x) => x.id === tripId);
        if (!t) return { ok: false, reason: "Trip not found" };
        const waiting = t.orderIds.map((id) => s.orders.find((o) => o.id === id)).filter((o) => o?.invoiceFix);
        if (waiting.length) return { ok: false, reason: `The office is still correcting the invoice for ${waiting.map((o) => s.customers.find((c) => c.id === o!.customerId)?.name).join(", ")}` };
        get().confirmLoaded(tripId, by);
        get().dispatchTrip(tripId, by);
        return { ok: true };
      },

      addFeedback: (customerId, f, by) => {
        const s = get();
        const c = s.customers.find((x) => x.id === customerId);
        if (!c) return;
        const item: Feedback = { id: uid(), at: Date.now(), by, kind: f.kind, text: f.text, orderId: f.orderId, status: f.kind === "complaint" ? "open" : "resolved" };
        set({
          customers: s.customers.map((x) => (x.id === customerId ? { ...x, feedback: [item, ...(x.feedback ?? [])] } : x)),
          activity: log(s, `${by} logged ${f.kind === "complaint" ? "a complaint" : f.kind === "feedback" ? "feedback" : "a note"} for ${c.name}`),
        });
      },

      resolveFeedback: (customerId, id, reply, by) => {
        const s = get();
        set({ customers: s.customers.map((x) => (x.id === customerId ? { ...x, feedback: (x.feedback ?? []).map((f) => (f.id === id ? { ...f, status: "resolved", reply: { at: Date.now(), by, text: reply } } : f)) } : x)) });
      },

      confirmLoaded: (tripId, by) => {
        const s = get();
        const t = s.trips.find((x) => x.id === tripId);
        if (!t) return;
        set({ trips: s.trips.map((x) => (x.id === tripId ? { ...x, loadedBy: by, loadedAt: Date.now() } : x)), activity: log(s, `${by} confirmed ${t.folio} is loaded on the truck`) });
      },

      setPromise: (customerId, date, amount, by) => {
        const s = get();
        const c = s.customers.find((x) => x.id === customerId);
        if (!c) return;
        set({
          customers: s.customers.map((x) => (x.id === customerId ? { ...x, promise: { date, amount, by, at: Date.now() }, followUps: [{ at: Date.now(), by, text: `Promised Rs. ${Math.round(amount).toLocaleString()} by ${date}` }, ...(x.followUps ?? [])] } : x)),
          activity: log(s, `${by} noted promise to pay from ${c.name}: Rs. ${Math.round(amount).toLocaleString()} by ${date}`),
        });
      },

      addFollowUp: (customerId, text, by) => {
        const s = get();
        set({ customers: s.customers.map((x) => (x.id === customerId ? { ...x, followUps: [{ at: Date.now(), by, text }, ...(x.followUps ?? [])] } : x)) });
      },

      reportReturn: (orderId, productId, qtyPcs, reason, by) => {
        const s = get();
        const o = s.orders.find((x) => x.id === orderId);
        const p = s.products.find((x) => x.id === productId);
        if (!o || !p) return;
        const note: ReturnNote = {
          id: uid(), folio: `RT-${502 + s.returns.length}`, orderId, customerId: o.customerId, productId, qtyPcs, reason,
          status: "pending", by, at: Date.now(),
        };
        set({ returns: [note, ...s.returns], activity: log(s, `${note.folio}: ${qtyPcs} pcs of ${p.name} coming back (${reason})`) });
      },

      receiveReturn: (id, countedPcs, note, photo, by) => {
        const s = get();
        const r = s.returns.find((x) => x.id === id);
        if (!r || r.status !== "pending" || countedPcs <= 0 || countedPcs > r.qtyPcs) return;
        const p = s.products.find((x) => x.id === r.productId);
        set({
          returns: s.returns.map((x) => (x.id === id ? { ...x, status: "received", receivedQty: countedPcs, receivedAt: Date.now(), receivedBy: by, intakeNote: note || undefined, photo } : x)),
          activity: log(s, `${by} received ${countedPcs} pcs of ${p?.name} back at the dock (${r.folio})${countedPcs < r.qtyPcs ? `, ${r.qtyPcs - countedPcs} fewer than reported` : ""}`),
        });
      },

      gradeReturn: (id, disposition, credit, by) => {
        const s = get();
        const r = s.returns.find((x) => x.id === id);
        if (!r || r.status !== "received") return;
        const o = s.orders.find((x) => x.id === r.orderId);
        const l = o?.lines.find((x) => x.productId === r.productId);
        const p = s.products.find((x) => x.id === r.productId);
        if (!o || !l || !p) return;
        const qty = r.receivedQty ?? r.qtyPcs;
        const perPcs = (l.unit === "ctn" ? l.rate / p.packSize : l.rate) * (1 - l.discPct / 100) * 1.18;
        const value = credit ? Math.round(perPcs * qty) : 0;
        const products = cloneP(s.products);
        const pp = products.find((x) => x.id === r.productId)!;
        // put it back into the batch the customer originally got, when we know it
        const al = o.allocation?.find((a) => o.lines[a.i]?.productId === r.productId);
        const origBatch = al?.batch ?? `RET-${r.folio.slice(3)}`;
        const origExpiry = al?.expiry ?? pp.batches[0]?.expiry ?? "2027-06";
        const es: NewEntry[] = [];
        let destruction: Destruction | undefined;
        let approvals = s.approvals;
        if (disposition === "restock" || disposition === "deal") {
          addBatch(pp, origBatch, origExpiry, qty, DOCK);
          if (disposition === "deal") pp.batches.forEach((b) => { if (b.no === origBatch) b.clearance = true; });
          es.push({ productId: p.id, kind: "return", batch: origBatch, to: DOCK, qty, pcs: qty, ref: r.folio, note: `${c0(s, r.customerId)} · ${r.reason}${disposition === "deal" ? " · short-expiry deal" : ""}` });
        } else if (disposition === "supplier") {
          pp.damaged += qty;
          es.push({ productId: p.id, kind: "damaged", batch: origBatch, qty: 0, pcs: qty, ref: r.folio, note: `Customer return, to supplier · ${c0(s, r.customerId)}` });
        } else {
          destruction = { id: uid(), folio: `DS-${800 + s.destructions.length + 1}`, productId: p.id, qtyPcs: qty, reason: `Customer return: ${r.reason}`, source: "return", value: Math.round((p.costPrice / p.packSize) * qty), status: "pending", by, at: Date.now() };
          approvals = [{ id: uid(), kind: "destruction", refId: destruction.id, text: `Destroy: ${p.name} × ${qty} pcs`, detail: destruction.reason, amount: destruction.value, by, at: Date.now(), status: "pending" }, ...s.approvals];
          es.push({ productId: p.id, kind: "write-off", batch: origBatch, qty: 0, pcs: qty, ref: r.folio, note: "To be destroyed, waiting for owner approval" });
        }
        const c = s.customers.find((x) => x.id === r.customerId);
        set({
          products, approvals,
          destructions: destruction ? [destruction, ...s.destructions] : s.destructions,
          ledger: led(s, by, es),
          returns: s.returns.map((x) => (x.id === id ? { ...x, status: "graded", disposition, credit, value, gradedBy: by, gradedAt: Date.now() } : x)),
          customers: s.customers.map((x) => (x.id === r.customerId && x.type === "credit" && credit ? { ...x, balance: Math.max(0, x.balance - value) } : x)),
          orders: s.orders.map((x) => (x.id === r.orderId ? { ...x, returned: (x.returned ?? 0) + value } : x)),
          activity: log(s, `${r.folio} graded by ${by}: ${{ restock: "back to stock", deal: "back to stock as a short-expiry deal", supplier: "to the supplier pile", destroy: "to be destroyed" }[disposition]}. ${credit ? `Credit note Rs. ${value.toLocaleString()} for ${c?.name}` : "No credit to the customer"}`),
        });
      },

      requestDestruction: (productId, qtyPcs, reason, by) => {
        const s = get();
        const p = s.products.find((x) => x.id === productId);
        if (!p || qtyPcs <= 0 || qtyPcs > p.damaged) return;
        const d: Destruction = { id: uid(), folio: `DS-${800 + s.destructions.length + 1}`, productId, qtyPcs, reason, source: "damaged", value: Math.round((p.costPrice / p.packSize) * qtyPcs), status: "pending", by, at: Date.now() };
        set({
          products: s.products.map((x) => (x.id === productId ? { ...x, damaged: x.damaged - qtyPcs } : x)),
          destructions: [d, ...s.destructions],
          approvals: [{ id: uid(), kind: "destruction", refId: d.id, text: `Destroy: ${p.name} × ${qtyPcs} pcs`, detail: reason, amount: d.value, by, at: Date.now(), status: "pending" }, ...s.approvals],
          ledger: led(s, by, [{ productId, kind: "write-off", batch: "—", from: "Damaged pile", qty: 0, pcs: qtyPcs, ref: d.folio, note: `To be destroyed: ${reason}` }]),
          activity: log(s, `${by} asked to destroy ${qtyPcs} pcs of ${p.name} (${d.folio}). Waiting for owner approval`),
        });
      },
      completeDestruction: (id, witness, method, by) => {
        const s = get();
        const d = s.destructions.find((x) => x.id === id);
        if (!d || d.status !== "approved") return;
        const p = s.products.find((x) => x.id === d.productId);
        set({
          destructions: s.destructions.map((x) => (x.id === id ? { ...x, status: "done", doneAt: Date.now(), witness, method } : x)),
          ledger: led(s, by, [{ productId: d.productId, kind: "destroy", batch: "—", qty: 0, pcs: d.qtyPcs, ref: d.folio, note: `${method}, witnessed by ${witness}` }]),
          activity: log(s, `${d.folio}: ${d.qtyPcs} pcs of ${p?.name} destroyed (${method}, witness ${witness})`),
        });
      },

      createSupplierReturn: (productId, qtyPcs, reason, by) => {
        const s = get();
        const p = s.products.find((x) => x.id === productId);
        if (!p || qtyPcs <= 0 || qtyPcs > p.damaged) return;
        const value = Math.round((p.costPrice / p.packSize) * qtyPcs);
        const r: SupplierReturn = { id: uid(), folio: `DN-${600 + s.supplierReturns.length + 1}`, supplier: p.supplier, productId, qtyPcs, reason, value, at: Date.now() };
        set({
          supplierReturns: [r, ...s.supplierReturns],
          ledger: led(s, by, [{ productId, kind: "supplier-return", batch: "—", from: "Damaged pile", qty: 0, pcs: qtyPcs, ref: r.folio, note: `${p.supplier} · ${reason}` }]),
          products: s.products.map((x) => (x.id === productId ? { ...x, damaged: x.damaged - qtyPcs } : x)),
          activity: log(s, `${r.folio}: ${qtyPcs} pcs of ${p.name} returned to ${p.supplier} by ${by}`),
        });
      },

      createPO: (supplier, lines, newItems = [], expectedAt) => {
        const s = get();
        const created: Product[] = newItems.map((n, i) => ({
          id: `p${uid()}`, status: "unlisted", category: "General", barcode: "", code: `NEW-${s.products.length + i + 1}`, name: n.name, brand: n.brand || supplier.split(" ")[0],
          supplier, packSize: n.packSize, cartonPrice: 0, costPrice: n.costPrice, taxPct: 18, stock: 0, batches: [], damaged: 0, quarantine: [], reserved: 0,
          reorder: n.packSize * 5, leadDays: 5, bin: "", hue: Math.floor(Math.random() * 360),
        }));
        const all = [...lines, ...created.map((p, i) => ({ productId: p.id, ordered: newItems[i].ordered }))];
        const lead = s.suppliers.find((x) => x.name === supplier)?.leadDays ?? 5;
        set({
          products: [...created, ...s.products],
          purchases: [{ id: `po${uid()}`, folio: `PO-${7013 + s.purchases.length - 3}`, supplier, lines: all, status: "ordered", createdAt: Date.now(), expectedAt: expectedAt ?? Date.now() + lead * 86400000 }, ...s.purchases],
          activity: log(s, `Purchase order sent to ${supplier}${created.length ? ` (${created.length} new item${created.length > 1 ? "s" : ""} to be listed)` : ""}`),
        });
      },

      registerArrival: (poId, info, by) => {
        const s = get();
        const po = s.purchases.find((x) => x.id === poId);
        if (!po) return "";
        const id = `g${uid()}`;
        const g: Grn = {
          id, folio: `GRN-${9001 + s.grns.length}`, poId, supplier: po.supplier, ...info, status: "counting", arrivedAt: Date.now(), by,
          lines: po.lines.filter((l) => l.ordered - receivedSoFar(po, s.grns, l.productId, true) > 0).map((l) => ({ productId: l.productId, arrived: 0, rejected: 0, damaged: 0, held: 0, batch: "", expiry: "", reason: "" })),
        };
        set({ grns: [g, ...s.grns], activity: log(s, `${po.supplier} truck ${info.vehicle || ""} arrived (${g.folio}). Count started by ${by}`) });
        return id;
      },
      updateGrnLine: (grnId, idx, patch) => set((s) => ({ grns: s.grns.map((g) => (g.id === grnId ? { ...g, lines: g.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)) } : g)) })),
      fillGrnExpected: (grnId) => {
        const s = get();
        const g = s.grns.find((x) => x.id === grnId);
        const po = g && s.purchases.find((p) => p.id === g.poId);
        if (!g || !po) return;
        set({ grns: s.grns.map((x) => (x.id === grnId ? { ...x, lines: x.lines.map((l) => ({ ...l, arrived: Math.max(l.arrived, po.lines.find((p) => p.productId === l.productId)!.ordered - receivedSoFar(po, s.grns.filter((y) => y.id !== grnId), l.productId, true)) })) } : x)) });
      },
      scanGrn: (grnId, code) => {
        const s = get();
        const g = s.grns.find((x) => x.id === grnId);
        const c = code.trim().toLowerCase();
        const p = s.products.find((x) => x.code.toLowerCase() === c || (x.barcode && x.barcode === c));
        if (!g || !p) return { ok: false };
        const i = g.lines.findIndex((l) => l.productId === p.id);
        if (i < 0) return { ok: false, name: p.name };
        get().updateGrnLine(grnId, i, { arrived: g.lines[i].arrived + 1 });
        return { ok: true, name: p.name };
      },
      submitGrn: (grnId, by) => {
        const s = get();
        const g = s.grns.find((x) => x.id === grnId);
        if (!g) return;
        set({ grns: s.grns.map((x) => (x.id === grnId ? { ...x, status: "counted", countedAt: Date.now(), by, sentBack: undefined } : x)), activity: log(s, `${g.folio} counted by ${by}. Waiting for purchasing to approve`) });
      },
      sendBackGrn: (grnId, note) => {
        const s = get();
        const g = s.grns.find((x) => x.id === grnId);
        if (!g) return;
        set({ grns: s.grns.map((x) => (x.id === grnId ? { ...x, status: "counting", sentBack: note } : x)), activity: log(s, `${g.folio} sent back to the warehouse for a recount: ${note}`) });
      },
      approveGrn: (grnId, by) => {
        const s = get();
        const g = s.grns.find((x) => x.id === grnId);
        if (!g || g.status !== "counted") return;
        const products = cloneP(s.products);
        const es: NewEntry[] = [];
        for (const l of g.lines) {
          const p = products.find((x) => x.id === l.productId);
          if (!p) continue;
          const gd = good(l) * p.packSize;
          if (gd > 0) es.push({ productId: p.id, kind: "receipt", batch: l.batch.trim(), to: DOCK, qty: gd, pcs: gd, ref: g.folio, note: g.supplier });
          if (l.damaged > 0) es.push({ productId: p.id, kind: "damaged", batch: l.batch.trim() || "—", qty: 0, pcs: l.damaged * p.packSize, ref: g.folio, note: l.reason || "Damaged on arrival" });
          if (l.held > 0) es.push({ productId: p.id, kind: "hold", batch: l.batch.trim() || "HOLD", to: HOLD, qty: 0, pcs: l.held * p.packSize, ref: g.folio, note: l.reason || "Quality hold" });
          if (gd > 0) addBatch(p, l.batch.trim(), l.expiry, gd);
          p.damaged += l.damaged * p.packSize;
          if (l.held > 0) p.quarantine.push({ id: uid(), no: l.batch.trim() || "HOLD", expiry: l.expiry || "2027-12", qty: l.held * p.packSize, bin: HOLD });
        }
        const grns = s.grns.map((x) => (x.id === grnId ? { ...x, status: "approved" as const, approvedAt: Date.now() } : x));
        const po = s.purchases.find((x) => x.id === g.poId)!;
        const done = po.lines.every((l) => receivedSoFar(po, grns, l.productId) >= l.ordered);
        set({
          products, grns, ledger: led(s, by, es),
          purchases: s.purchases.map((x) => (x.id === po.id ? { ...x, status: done ? "complete" : "partial" } : x)),
          activity: log(s, `${g.folio} approved by ${by}. Good stock is live for bookers${done ? "" : ` (${po.folio} still has cartons to come)`}`),
        });
      },
      closePoShort: (poId, note) => {
        const s = get();
        const po = s.purchases.find((x) => x.id === poId);
        set({ purchases: s.purchases.map((x) => (x.id === poId ? { ...x, status: "closed", closedNote: note } : x)), activity: log(s, `${po?.folio} closed short: ${note}`) });
      },
      releaseQuarantine: (productId, batchId, action, by) => {
        const s = get();
        const products = cloneP(s.products);
        const p = products.find((x) => x.id === productId);
        const q = p?.quarantine.find((x) => x.id === batchId);
        if (!p || !q) return;
        p.quarantine = p.quarantine.filter((x) => x.id !== batchId);
        if (action === "release") addBatch(p, q.no, q.expiry, q.qty); else p.damaged += q.qty;
        set({ products, ledger: led(s, by, [action === "release" ? { productId, kind: "release", batch: q.no, from: HOLD, to: DOCK, qty: q.qty, pcs: q.qty, ref: "QC", note: "Released from quality hold" } : { productId, kind: "damaged", batch: q.no, from: HOLD, qty: 0, pcs: q.qty, ref: "QC", note: "Rejected from quality hold" }]), activity: log(s, `${by} ${action === "release" ? "released" : "rejected"} ${Math.round(q.qty / p.packSize * 10) / 10} ctn of ${p.name} (batch ${q.no}) from quality hold`) });
      },

      applyAdjustment: (a) => {
        const s = get();
        const p = s.products.find((x) => x.id === a.productId)!;
        const value = Math.round(Math.abs(a.deltaPcs) * (p.costPrice / p.packSize));
        const auto = value <= ADJ_LIMIT;
        const adj: StockAdj = { id: uid(), productId: a.productId, deltaPcs: a.deltaPcs, counted: a.counted ?? p.stock + a.deltaPcs, reason: a.reason, code: a.code, bin: a.bin, batch: a.batch, sessionId: a.sessionId, value, status: auto ? "applied" : "pending", by: a.by, at: Date.now() };
        const issue = a.code === "sample" || a.code === "internal" || a.code === "display";
        set({
          products: auto ? applyDelta(s.products, a.productId, a.deltaPcs, a.bin, a.batch) : s.products,
          adjustments: [adj, ...s.adjustments],
          ledger: auto ? led(s, a.by, [{ productId: a.productId, kind: issue ? "issue" : "adjustment", batch: a.batch ?? "—", from: a.deltaPcs < 0 ? a.bin : undefined, to: a.deltaPcs > 0 ? a.bin : undefined, qty: a.deltaPcs, pcs: Math.abs(a.deltaPcs), ref: "ADJ", note: `${ADJ_CODES[a.code]} · ${a.reason}` }]) : s.ledger,
          approvals: auto ? s.approvals : [{ id: uid(), kind: "adjustment", refId: adj.id, text: `${issue ? "Stock issue" : "Stock adjustment"}: ${p.name}`, detail: `${a.deltaPcs > 0 ? "+" : ""}${Math.round((a.deltaPcs / p.packSize) * 10) / 10} ctn · ${ADJ_CODES[a.code]} · ${a.reason}`, amount: value, by: a.by, at: Date.now(), status: "pending" }, ...s.approvals],
          activity: log(s, `${a.by}: ${ADJ_CODES[a.code]} on ${p.name} (${a.deltaPcs > 0 ? "+" : ""}${a.deltaPcs} pcs)${auto ? "" : ", sent to the owner"}`),
        });
        return adj;
      },
      issueStock: (productId, pcs, code, note, by) => {
        const p = get().products.find((x) => x.id === productId);
        if (!p || pcs <= 0 || pcs > p.stock) return undefined;
        return get().applyAdjustment({ productId, deltaPcs: -pcs, code, reason: note || ADJ_CODES[code], by });
      },
      startCount: (productIds, mode, by) => {
        const s = get();
        const list = (productIds === "all" ? s.products : s.products.filter((p) => productIds.includes(p.id))).filter((p) => p.batches.some((b) => b.qty > 0));
        const lines: CountLine[] = list.flatMap((p) => p.batches.filter((b) => b.qty > 0).map((b) => ({ productId: p.id, bin: b.bin, batch: b.no, expiry: b.expiry, systemPcs: b.qty })));
        const id = `c${uid()}`;
        set({
          counts: [{ id, folio: `CNT-${300 + s.counts.length + 1}`, mode, status: "counting", createdAt: Date.now(), by, lines }, ...s.counts],
          activity: log(s, `${by} started a ${mode === "full" ? "full stock take" : "count"} (${list.length} product${list.length === 1 ? "" : "s"}, ${lines.length} lines)`),
        });
        return id;
      },
      setCountLine: (sessionId, idx, patch) => set((s) => ({ counts: s.counts.map((c) => (c.id === sessionId ? { ...c, lines: c.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)) } : c)) })),
      submitCount: (sessionId) => set((s) => ({ counts: s.counts.map((c) => (c.id === sessionId ? { ...c, status: "review" } : c)) })),
      discardCount: (sessionId) => set((s) => ({ counts: s.counts.map((c) => (c.id === sessionId ? { ...c, status: "cancelled" } : c)), activity: log(s, `A count was cancelled`) })),
      postCount: (sessionId, by) => {
        const c = get().counts.find((x) => x.id === sessionId);
        if (!c || c.status !== "review") return { applied: 0, pending: 0 };
        let applied = 0, pending = 0;
        for (const l of c.lines) {
          const d = lineDelta(l);
          if (d === 0) continue;
          const adj = get().applyAdjustment({ productId: l.productId, deltaPcs: d, code: l.code ?? "miscount", reason: `Count ${c.folio}`, by, bin: l.bin, batch: l.batch, sessionId, counted: (l.recount ?? l.counted) });
          if (adj.status === "pending") pending++; else applied++;
        }
        const ids = new Set(c.lines.map((l) => l.productId));
        set((s) => ({
          counts: s.counts.map((x) => (x.id === sessionId ? { ...x, status: "posted", postedAt: Date.now() } : x)),
          products: s.products.map((p) => (ids.has(p.id) ? { ...p, lastCount: Date.now() } : p)),
          activity: log(s, `${by} posted ${c.folio}: ${applied} adjustment${applied === 1 ? "" : "s"} applied${pending ? `, ${pending} sent to the owner` : ""}`),
        }));
        return { applied, pending };
      },

      approveRequest: (id, by) => {
        const s = get();
        const a = s.approvals.find((x) => x.id === id);
        if (!a || a.status !== "pending") return;
        if (a.kind === "order") get().approveOrder(a.refId, by, true);
        else if (a.kind === "price") {
          const st = get();
          const ch = st.priceHistory.filter((c) => c.batchId === a.refId && c.status === "pending");
          set({
            products: st.products.map((p) => { const c = ch.find((x) => x.productId === p.id); return c ? { ...p, cartonPrice: c.newPrice } : p; }),
            priceHistory: st.priceHistory.map((c) => (c.batchId === a.refId && c.status === "pending" ? { ...c, status: "applied" } : c)),
          });
        } else if (a.kind === "destruction") {
          set({ destructions: get().destructions.map((d) => (d.id === a.refId ? { ...d, status: "approved" } : d)) });
        } else if (a.kind === "note") {
          const st = get();
          const n = st.notes.find((x) => x.id === a.refId);
          if (n) set({ notes: st.notes.map((x) => (x.id === n.id ? { ...x, status: "issued" } : x)), customers: st.customers.map((c) => (c.id === n.customerId ? noteEffect(c, n.kind, n.amount) : c)) });
        } else if (a.kind === "invoice") {
          const st = get();
          const o = st.orders.find((x) => x.id === a.refId);
          if (o) {
            const total = totals(o.lines).total;
            set({
              customers: st.customers.map((c) => (c.id === o.customerId && c.type === "credit" ? { ...c, balance: Math.max(0, c.balance - total) } : c)),
              orders: st.orders.map((x) => (x.id === o.id ? { ...x, status: "picked", invoiceNo: undefined, tripId: undefined, cancelPending: false, voided: [...(x.voided ?? []), { invoiceNo: o.invoiceNo ?? "", at: Date.now(), by: a.by, reason: a.detail }], trail: stamp(x, "picked", by) } : x)),
              trips: st.trips.map((t) => (t.id === o.tripId ? { ...t, orderIds: t.orderIds.filter((i) => i !== o.id) } : t)).filter((t) => !(t.status === "loading" && t.orderIds.length === 0)),
              activity: log(st, `${o.invoiceNo} cancelled with the owner's approval. ${o.folio} is back at the packing stage`),
            });
          }
        } else {
          const adj = s.adjustments.find((x) => x.id === a.refId);
          if (adj) {
            const issue = adj.code === "sample" || adj.code === "internal" || adj.code === "display";
            set({ products: applyDelta(get().products, adj.productId, adj.deltaPcs, adj.bin, adj.batch), ledger: led(get(), by, [{ productId: adj.productId, kind: issue ? "issue" : "adjustment", batch: adj.batch ?? "—", qty: adj.deltaPcs, pcs: Math.abs(adj.deltaPcs), ref: "ADJ", note: `${adj.code ? ADJ_CODES[adj.code] + " · " : ""}${adj.reason} (owner approved)` }]), adjustments: get().adjustments.map((x) => (x.id === adj.id ? { ...x, status: "applied" } : x)) });
          }
        }
        set((st) => ({ approvals: st.approvals.map((x) => (x.id === id ? { ...x, status: "approved" } : x)), activity: log(st, `Owner approved ${a.text}`) }));
      },
      rejectRequest: (id, by) => {
        const s = get();
        const a = s.approvals.find((x) => x.id === id);
        if (!a || a.status !== "pending") return;
        if (a.kind === "order") get().cancelOrder(a.refId, by);
        else if (a.kind === "note") set({ notes: s.notes.map((n) => (n.id === a.refId ? { ...n, status: "rejected" } : n)) });
        else if (a.kind === "invoice") set({ orders: s.orders.map((o) => (o.id === a.refId ? { ...o, cancelPending: false } : o)) });
        else if (a.kind === "price") set({ priceHistory: s.priceHistory.map((c) => (c.batchId === a.refId && c.status === "pending" ? { ...c, status: "rejected" } : c)) });
        else if (a.kind === "destruction") {
          const d = s.destructions.find((x) => x.id === a.refId);
          set({
            destructions: s.destructions.map((x) => (x.id === a.refId ? { ...x, status: "rejected" } : x)),
            products: d ? s.products.map((p) => (p.id === d.productId ? { ...p, damaged: p.damaged + d.qtyPcs } : p)) : s.products,
          });
        }
        else set({ adjustments: s.adjustments.map((x) => (x.id === a.refId ? { ...x, status: "rejected" } : x)) });
        set((st) => ({ approvals: st.approvals.map((x) => (x.id === id ? { ...x, status: "rejected" } : x)), activity: log(st, `Owner rejected ${a.text}`) }));
      },

      upsertProduct: (p, by = "—") => {
        const s = get();
        const old = s.products.find((x) => x.id === p.id);
        if (!old) {
          set({ products: [{ ...p, cartonPrice: 0 }, ...s.products], changeLog: aud(s, "product", `Added product ${p.name} (${p.code})`) });
          if (p.cartonPrice > 0) get().applyPrices([{ productId: p.id, newPrice: p.cartonPrice }], by, "Listed");
          return;
        }
        const { cartonPrice: newPrice, ...rest } = p;
        set({ products: s.products.map((x) => (x.id === p.id ? { ...x, ...rest, batches: x.batches, stock: x.stock, damaged: x.damaged, reserved: x.reserved } : x)), changeLog: aud(s, "product", `Edited ${p.name}`) });
        if (newPrice !== old.cartonPrice) get().applyPrices([{ productId: p.id, newPrice }], by, old.cartonPrice === 0 ? "Listed" : "Edited");
      },
      setProductStatus: (id, status) => set((s) => ({ products: s.products.map((x) => (x.id === id ? { ...x, status } : x)), changeLog: aud(s, "product", `${s.products.find((x) => x.id === id)?.name} set to ${status}`) })),
      deleteProduct: (id) => {
        const s = get();
        const p = s.products.find((x) => x.id === id);
        const used = !!p && (p.stock > 0 || p.damaged > 0 || s.orders.some((o) => o.lines.some((l) => l.productId === id)) || s.purchases.some((o) => o.lines.some((l) => l.productId === id)));
        if (!p || used) return false;
        set({ products: s.products.filter((x) => x.id !== id), schemes: s.schemes.filter((x) => x.productId !== id), changeLog: aud(s, "product", `Deleted product ${p.name}`) });
        return true;
      },
      applyPrices: (changes, by, note) => {
        const s = get();
        const batchId = uid();
        const now = Date.now();
        const entries: PriceChange[] = [];
        for (const c of changes) {
          const p = s.products.find((x) => x.id === c.productId);
          if (!p || c.newPrice === p.cartonPrice || c.newPrice < 0) continue;
          const pct = p.cartonPrice > 0 ? ((c.newPrice - p.cartonPrice) / p.cartonPrice) * 100 : 0;
          const big = p.cartonPrice > 0 && Math.abs(pct) > PRICE_LIMIT;
          entries.push({ id: uid(), batchId, productId: p.id, oldPrice: p.cartonPrice, newPrice: c.newPrice, pct, note, status: big ? "pending" : "applied", by, at: now });
        }
        const applied = entries.filter((e) => e.status === "applied");
        const pending = entries.filter((e) => e.status === "pending");
        if (!entries.length) return { applied: 0, pending: 0 };
        const names = (es: PriceChange[]) => es.slice(0, 3).map((e) => `${s.products.find((p) => p.id === e.productId)?.name}: ${e.oldPrice.toLocaleString()} → ${e.newPrice.toLocaleString()} (${e.pct > 0 ? "+" : ""}${e.pct.toFixed(1)}%)`).join(" · ") + (es.length > 3 ? ` · +${es.length - 3} more` : "");
        set({
          products: s.products.map((p) => { const e = applied.find((x) => x.productId === p.id); return e ? { ...p, cartonPrice: e.newPrice } : p; }),
          priceHistory: [...entries, ...s.priceHistory],
          approvals: pending.length ? [{
            id: uid(), kind: "price", refId: batchId,
            text: pending.length === 1 ? `Price change: ${s.products.find((p) => p.id === pending[0].productId)?.name}` : `Price update: ${pending.length} products`,
            detail: names(pending), amount: 0, by, at: now, status: "pending",
          }, ...s.approvals] : s.approvals,
          activity: log(s, `${by} changed prices on ${applied.length + pending.length} product${applied.length + pending.length > 1 ? "s" : ""}${pending.length ? ` (${pending.length} sent to owner)` : ""}`),
        });
        return { applied: applied.length, pending: pending.length };
      },
      bulkPrice: (ids, pct, by) => {
        const s = get();
        return get().applyPrices(
          ids.map((id) => ({ productId: id, newPrice: Math.round((s.products.find((p) => p.id === id)?.cartonPrice ?? 0) * (1 + pct / 100)) })),
          by, `Bulk ${pct > 0 ? "+" : ""}${pct}%`
        );
      },
      importProducts: (rows, by) => {
        const s = get();
        let added = 0, updated = 0;
        const priceChanges: { productId: string; newPrice: number }[] = [];
        let products = [...s.products];
        for (const r of rows) {
          const ex = products.find((p) => p.code.toLowerCase() === r.code.toLowerCase());
          if (ex) {
            updated++;
            products = products.map((p) => p.id === ex.id ? {
              ...p, name: r.name || p.name, brand: r.brand || p.brand, supplier: r.supplier || p.supplier,
              packSize: r.packSize || p.packSize, costPrice: r.costPrice ?? p.costPrice, reorder: r.reorder ?? p.reorder,
              leadDays: r.leadDays ?? p.leadDays, bin: r.bin ?? p.bin,
            } : p);
            if (r.cartonPrice !== undefined) priceChanges.push({ productId: ex.id, newPrice: r.cartonPrice });
          } else {
            added++;
            const id = `p${uid()}`;
            products = [{
              id, status: (r.cartonPrice ?? 0) > 0 ? "active" : "unlisted", category: "General", barcode: "", code: r.code, name: r.name || r.code, brand: r.brand || "", supplier: r.supplier || "",
              packSize: r.packSize || 12, cartonPrice: 0, costPrice: r.costPrice ?? 0, taxPct: 18, stock: 0, batches: [], damaged: 0, quarantine: [], reserved: 0,
              reorder: r.reorder ?? 120, leadDays: r.leadDays ?? 5, bin: r.bin ?? "", hue: Math.floor(Math.random() * 360),
            }, ...products];
            if ((r.cartonPrice ?? 0) > 0) priceChanges.push({ productId: id, newPrice: r.cartonPrice! });
          }
        }
        set({ products });
        const res = get().applyPrices(priceChanges, by, "Imported");
        set((st) => ({ activity: log(st, `${by} imported products: ${added} new, ${updated} updated`) }));
        return { added, updated, pending: res.pending };
      },
      upsertCustomer: (c) =>
        set((s) => {
          const rt = s.routes.find((r) => r.name === c.route);
          const n = { ...c, bookerId: rt?.bookerId ?? c.bookerId };
          const exists = s.customers.some((x) => x.id === c.id);
          return {
            customers: exists ? s.customers.map((x) => (x.id === c.id ? n : x)) : [n, ...s.customers],
            changeLog: aud(s, "customer", `${exists ? "Edited" : "Added"} customer ${c.name}`),
          };
        }),
      deleteCustomer: (id) => {
        const s = get();
        const c = s.customers.find((x) => x.id === id);
        if (!c || c.balance > 0 || s.orders.some((o) => o.customerId === id)) return false;
        set({ customers: s.customers.filter((x) => x.id !== id), changeLog: aud(s, "customer", `Deleted customer ${c.name}`) });
        return true;
      },
      setCustomerStatus: (ids, status, reason) =>
        set((s) => ({
          customers: s.customers.map((c) => (ids.includes(c.id) ? { ...c, status, blockedReason: status === "blocked" ? reason || "Blocked by back office" : undefined, holdLog: [...(c.holdLog ?? []), { at: Date.now(), by: s.users.find((u) => u.id === s.userId)?.initials ?? "—", action: status === "blocked" ? "hold" as const : "release" as const, reason: reason || (status === "blocked" ? "Blocked by back office" : "Released") }] } : c)),
          changeLog: aud(s, "customer", `${status === "blocked" ? "Blocked" : "Unblocked"} ${ids.length} customer${ids.length > 1 ? "s" : ""}${reason ? ` (${reason})` : ""}`),
        })),
      moveCustomers: (ids, routeName) =>
        set((s) => {
          const rt = s.routes.find((r) => r.name === routeName);
          if (!rt) return {};
          return {
            customers: s.customers.map((c) => (ids.includes(c.id) ? { ...c, route: rt.name, bookerId: rt.bookerId } : c)),
            changeLog: aud(s, "route", `Moved ${ids.length} customer${ids.length > 1 ? "s" : ""} to ${rt.name}`),
          };
        }),
      upsertRoute: (r) =>
        set((s) => {
          const old = s.routes.find((x) => x.id === r.id);
          const customers = s.customers.map((c) => (c.route === (old?.name ?? r.name) ? { ...c, route: r.name, bookerId: r.bookerId } : c));
          return {
            routes: old ? s.routes.map((x) => (x.id === r.id ? r : x)) : [...s.routes, r],
            customers,
            changeLog: aud(s, "route", `${old ? "Edited" : "Added"} route ${r.name}`),
          };
        }),
      deleteRoute: (id) => {
        const s = get();
        const r = s.routes.find((x) => x.id === id);
        if (!r || s.customers.some((c) => c.route === r.name)) return false;
        set({ routes: s.routes.filter((x) => x.id !== id), changeLog: aud(s, "route", `Deleted route ${r.name}`) });
        return true;
      },
      upsertPriceList: (l) =>
        set((s) => ({
          priceLists: s.priceLists.some((x) => x.id === l.id) ? s.priceLists.map((x) => (x.id === l.id ? l : x)) : [...s.priceLists, l],
          changeLog: aud(s, "price list", `Saved price list ${l.name} (${l.adjustPct > 0 ? "+" : ""}${l.adjustPct}%, ${Object.keys(l.overrides).length} overrides)`),
        })),
      deletePriceList: (id) => {
        const s = get();
        const l = s.priceLists.find((x) => x.id === id);
        if (!l || id === "pl1" || s.customers.some((c) => c.priceListId === id)) return false;
        set({ priceLists: s.priceLists.filter((x) => x.id !== id), changeLog: aud(s, "price list", `Deleted price list ${l.name}`) });
        return true;
      },
      moveStock: ({ productId, batch, from, to, qtyPcs, kind, reason, by, force }) => {
        const s = get();
        const dest = s.bins.find((b) => b.code === to);
        const src = s.products.find((x) => x.id === productId);
        if (!dest || !src) return { ok: false, reason: "Bin not found" };
        if (from === to) return { ok: false, reason: "Choose a different bin" };
        if (dest.blocked) return { ok: false, reason: `${to} is blocked` };
        if (dest.zone === "R") return { ok: false, reason: "The dock is for arrivals only" };
        const row = src.batches.find((b) => b.no === batch && b.bin === from);
        if (!row || row.qty < qtyPcs || qtyPcs <= 0) return { ok: false, reason: "Not enough stock in the source bin" };
        const free = dest.capacity - binUsed(s.products, to);
        if (qtyPcs / src.packSize > free + 0.001 && !force) return { ok: false, reason: `${to} only has room for ${Math.floor(free)} more cartons` };
        const products = cloneP(s.products);
        const p = products.find((x) => x.id === productId)!;
        const r = p.batches.find((b) => b.no === batch && b.bin === from)!;
        r.qty -= qtyPcs;
        p.batches = p.batches.filter((b) => b.qty > 0);
        addBatch(p, batch, r.expiry, qtyPcs, to);
        const landed = p.batches.find((b) => b.no === batch && b.bin === to);
        if (landed) { landed.clearance = r.clearance; landed.receivedAt = landed.receivedAt ?? r.receivedAt; }
        const mv: StockMove = { id: uid(), at: Date.now(), by, kind, productId, batch, qty: qtyPcs, from, to, reason };
        set({
          products, moves: [mv, ...s.moves].slice(0, 400),
          ledger: led(s, by, [{ productId, kind, batch, from, to, qty: 0, pcs: qtyPcs, ref: kind === "putaway" ? "PUTAWAY" : "MOVE", note: reason }]),
          activity: log(s, `${by} ${kind === "putaway" ? "put away" : "moved"} ${Math.round((qtyPcs / src.packSize) * 10) / 10} ctn of ${src.name} (${batch}) ${from} → ${to}`),
        });
        return { ok: true };
      },
      markClearance: (productId, batch, on) =>
        set((s) => ({ products: s.products.map((p) => (p.id === productId ? { ...p, batches: p.batches.map((b) => (b.no === batch ? { ...b, clearance: on } : b)) } : p)), changeLog: aud(s, "product", `${on ? "Marked" : "Cleared"} short-expiry deal on batch ${batch}`) })),
      batchToDamaged: (productId, batch, reason, kind, by) => {
        const s = get();
        const products = cloneP(s.products);
        const p = products.find((x) => x.id === productId);
        if (!p) return;
        const rows = p.batches.filter((b) => b.no === batch);
        const pcs = rows.reduce((a, b) => a + b.qty, 0);
        if (!pcs) return;
        p.batches = p.batches.filter((b) => b.no !== batch);
        p.stock = p.batches.reduce((a, b) => a + b.qty, 0);
        p.damaged += pcs;
        set({
          products,
          ledger: led(s, by, [{ productId, kind: kind === "write-off" ? "write-off" : "supplier-return", batch, from: rows.map((r) => r.bin).join(", "), qty: -pcs, pcs, ref: kind === "write-off" ? "WRITE-OFF" : "EXPIRY", note: reason }]),
          activity: log(s, `${by} moved batch ${batch} of ${p.name} (${Math.round(pcs / p.packSize)} ctn) to the damaged pile: ${reason}`),
        });
      },
      quarantineBatch: (productId, batch, reason, by) => {
        const s = get();
        const products = cloneP(s.products);
        const p = products.find((x) => x.id === productId);
        if (!p) return;
        const rows = p.batches.filter((b) => b.no === batch);
        const pcs = rows.reduce((a, b) => a + b.qty, 0);
        if (!pcs) return;
        const expiry = rows[0].expiry;
        p.batches = p.batches.filter((b) => b.no !== batch);
        p.stock = p.batches.reduce((a, b) => a + b.qty, 0);
        p.quarantine.push({ id: uid(), no: batch, expiry, qty: pcs, bin: HOLD });
        set({
          products,
          ledger: led(s, by, [{ productId, kind: "recall", batch, from: rows.map((r) => r.bin).join(", "), to: HOLD, qty: -pcs, pcs, ref: "RECALL", note: reason }]),
          activity: log(s, `${by} put batch ${batch} of ${p.name} (${Math.round(pcs / p.packSize)} ctn) on quality hold: ${reason}`),
        });
      },
      upsertBin: (b) =>
        set((s) => {
          const exists = s.bins.some((x) => x.code === b.code);
          return { bins: exists ? s.bins.map((x) => (x.code === b.code ? b : x)) : [...s.bins, b], changeLog: aud(s, "bin", `${exists ? "Edited" : "Added"} bin ${b.code} (capacity ${b.capacity} ctn)`) };
        }),
      setBinBlocked: (code, blocked, note) =>
        set((s) => ({ bins: s.bins.map((b) => (b.code === code ? { ...b, blocked, note: blocked ? note : b.note } : b)), changeLog: aud(s, "bin", `${blocked ? "Blocked" : "Unblocked"} bin ${code}${note ? ` (${note})` : ""}`) })),
      deleteBin: (code) => {
        const s = get();
        if (code === DOCK || code === HOLD || binUsed(s.products, code) > 0) return false;
        set({ bins: s.bins.filter((b) => b.code !== code), changeLog: aud(s, "bin", `Deleted bin ${code}`) });
        return true;
      },
      upsertSupplier: (x) =>
        set((s) => {
          const old = s.suppliers.find((y) => y.id === x.id);
          return {
            suppliers: old ? s.suppliers.map((y) => (y.id === x.id ? x : y)) : [...s.suppliers, x],
            products: s.products.map((p) => (p.supplier === (old?.name ?? x.name) ? { ...p, supplier: x.name, leadDays: x.leadDays } : p)),
            changeLog: aud(s, "supplier", `${old ? "Edited" : "Added"} supplier ${x.name}`),
          };
        }),
      deleteSupplier: (id) => {
        const s = get();
        const x = s.suppliers.find((y) => y.id === id);
        if (!x || s.products.some((p) => p.supplier === x.name)) return false;
        set({ suppliers: s.suppliers.filter((y) => y.id !== id), changeLog: aud(s, "supplier", `Deleted supplier ${x.name}`) });
        return true;
      },
      upsertScheme: (sc) =>
        set((s) => ({
          schemes: s.schemes.some((x) => x.id === sc.id) ? s.schemes.map((x) => (x.id === sc.id ? sc : x)) : [sc, ...s.schemes],
          changeLog: aud(s, "scheme", `Saved scheme on ${s.products.find((p) => p.id === sc.productId)?.name}`),
        })),
      deleteScheme: (id) => set((s) => ({ schemes: s.schemes.filter((x) => x.id !== id), changeLog: aud(s, "scheme", "Deleted a scheme") })),
      setBookerTarget: (id, target) => set((s) => ({ users: s.users.map((u) => (u.id === id ? { ...u, target } : u)) })),
    }),
    {
      name: "zarie-dms-v16",
      version: 16,
      // The signed-in user belongs to this tab only; the business data is shared by every tab.
      partialize: (s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== "userId")) as unknown as State,
    }
  )
);

function withShort(l: Line, ordered: number, reason?: string): Line {
  return l.qty < ordered ? { ...l, shortReason: reason || "Not enough on shelf" } : l;
}

function applyDelta(products: Product[], productId: string, delta: number, bin?: string, batch?: string) {
  const ps = cloneP(products);
  const p = ps.find((x) => x.id === productId)!;
  if (bin && batch) {
    const row = p.batches.find((b) => b.no === batch && b.bin === bin);
    if (delta > 0) { addBatch(p, batch, row?.expiry ?? p.batches.find((b) => b.no === batch)?.expiry ?? "2027-12", delta, bin); return ps; }
    if (row) {
      const take = Math.min(row.qty, -delta);
      row.qty -= take;
      p.batches = p.batches.filter((b) => b.qty > 0);
      p.stock = p.batches.reduce((s, b) => s + b.qty, 0);
      if (-delta > take) fefo(p, -delta - take);
      return ps;
    }
  }
  if (delta > 0) {
    const last = [...p.batches].sort((a, b) => b.expiry.localeCompare(a.expiry))[0];
    addBatch(p, last?.no ?? "ADJ", last?.expiry ?? "2027-12", delta, last?.bin ?? DOCK);
  } else fefo(p, -delta);
  return ps;
}

export const useUser = () => {
  const id = useStore((s) => s.userId);
  const users = useStore((s) => s.users);
  return users.find((u) => u.id === id) ?? null;
};

export const HOME: Record<Role, string> = {
  admin: "/dashboard",
  sales: "/dashboard",
  warehouse: "/dashboard",
  purchasing: "/dashboard",
  ops: "/ops",
  accounts: "/acct",
  booker: "/m",
  delivery: "/m",
  recovery: "/m",
};
export type { Role };

// Keep open tabs in step: when another tab changes the data, pick it up straight away.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === "zarie-dms-v16") useStore.persist.rehydrate();
  });
}
