# Handover guide for the company's technical team

This is a working front end with demo data. The screens, the workflow and the business rules are done. A real database, real logins and server-side rules are not, and this guide says how to add them.

## 1. What is in the box
- Next.js 16 (App Router), React 19, TypeScript, Tailwind 4, zustand for state.
- Two surfaces: office screens under `src/app/(desk)` (desktop) and the field app at `src/app/m` (booker and delivery boy, phone).
- No backend, no API routes, no database. Today all data lives in the browser (`localStorage`, key `zarie-dms-v16`) and starts from `src/lib/seed.ts`.
- Roles: Owner, Back Office, Warehouse, Operations manager, Accounts, Booker, Delivery. Logins are a role picker, not real accounts.

## 2. Run it
```bash
npm install
npm run dev            # development, http://localhost:3000
npm run build && npm run start      # production
```
- **Core demo** (default): one booker, three customers, ten products. Everything else exists but is hidden.
- **Full demo**: build with `NEXT_PUBLIC_FULL_DEMO=1`.

## 3. Deploy on your own server
The build output is self-contained (`output: "standalone"`).

**Docker**
```bash
docker build -t zarie-dms .
docker run -d -p 3000:3000 --restart unless-stopped zarie-dms
```
**Plain Node (Linux)**: run `npm ci && npm run build`, then copy `.next/standalone` to the server, copy `.next/static` into `.next/static` beside `server.js`, copy `public/`, and start with `PORT=3000 node server.js` under systemd or pm2. Put nginx or Caddy in front for HTTPS.

Needs Node 20 or newer. The Dockerfile was written and its standalone server was started and checked with Node. The Docker image itself was not built in the authoring environment, so run the build once and report any problem.

## 4. Connect your database (the real work)
Everything in the app reads and writes through one store, `src/lib/store.ts`. Its roughly 90 actions are the business rules: credit checks, FEFO batch allocation, approval, invoicing, partial supply and backorders, invoice correction, trip settlement, cheques and so on. That file is the specification for the server.

Recommended approach:
1. **Pick the database.** PostgreSQL is a natural fit (the data is relational: orders, lines, batches, payments).
2. **Model the data from `src/lib/types.ts`.** Main tables: users, customers, products, batches, orders, order lines, allocations, trips, purchase orders, GRNs, payments (with cheque details), returns, credit/debit notes, stock entries and moves, approvals, activity and change log.
3. **Add a server layer** (Next.js route handlers, or a separate API). Move each store action into a server function that runs in a database transaction. Stock allocation, invoice numbers and credit checks must run on the server only, so two users cannot sell the same stock.
4. **Replace the persistence.** Remove the `persist` wrapper in `store.ts`, load data from the API, and call the API from each action. The screens can stay as they are.
5. **Real login.** Replace the role picker (`src/app/login`) with real accounts (passwords or your company single sign-on), sessions, and server-side permission checks per role. Today permissions are only hidden buttons and menus.
6. **Remove demo behaviour.** Delete "Reset demo data", the seed data and `CORE_USERS` in `src/lib/flow.ts`. Set `CORE` the way you want (the flow itself is not tied to it).

Suggested order: users and login, then customers and products, then orders through delivery, then payments and accounts, then purchasing and receiving.

## 5. Integrations to plan
Accounting software, SMS or WhatsApp for order and delivery messages, label and invoice printers (documents currently print from the browser), barcode scanners (the screens accept typed or scanned codes), and backups for the database.

## 6. Known limits of this version
- Data is per browser. Nothing is shared between users until step 4 above is done.
- No passwords, audit trail on the server, or rate limits.
- Currency is PKR and tax is a flat 18 percent, set in the code and seed data.
- Automated checks were browser scripts run by hand and are not in the repository. Add your own tests as the server is built.

## 7. Where things are
- Business rules: `src/lib/store.ts`, `src/lib/calc.ts`
- Types (data model): `src/lib/types.ts`
- Demo data: `src/lib/seed.ts`
- Demo mode switch and per-role menus: `src/lib/flow.ts`
- Office screens: `src/app/(desk)/*`; field app: `src/app/m/page.tsx`
- Shared pieces: `src/components/*`
- Status and flow notes: `docs/DEMO_READINESS.md`
