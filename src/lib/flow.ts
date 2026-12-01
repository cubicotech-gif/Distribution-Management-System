// The demo runs in "core flow" mode by default: one booker, three customers, ten products and the single chain
// booker -> back office -> warehouse -> delivery -> invoice. Nothing else is deleted, it is only hidden from the UI.
// Build with NEXT_PUBLIC_FULL_DEMO=1 to bring the whole distributor back.
export const CORE = process.env.NEXT_PUBLIC_FULL_DEMO !== "1";

/** Screens each role can see in core mode. */
export const CORE_NAV: Record<string, string[]> = {
  admin: ["/dashboard", "/approvals", "/orders"],
  sales: ["/orders", "/invoices", "/customers"],
  warehouse: ["/pick", "/pack", "/dispatch", "/stock"],
};
export const inCore = (role: string, href: string) => !CORE || !CORE_NAV[role] || CORE_NAV[role].includes(href);
/** Logins shown on the sign-in screen in core mode. */
export const CORE_USERS = new Set(["u-admin", "u-sales", "u-wh", "u-b1", "u-d1"]);
export const CORE_HOME: Record<string, string> = { admin: "/dashboard", sales: "/orders", warehouse: "/pick", booker: "/m", delivery: "/m", recovery: "/m", purchasing: "/dashboard" };
