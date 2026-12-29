import { orderDate, type Download, type Order, type Product } from "./types";

export interface Claim {
  orderId: string; number: number; name: string; email: string; at: string;
  /** Times the file was fetched through a Yancey link; null when unknown (Shopify orders never told us). */
  opened: number | null;
}
export interface FreeProduct {
  key: string; title: string; product?: Product;
  /** Newest first, one per order. */
  claims: Claim[];
  people: number; last30: number; lastAt?: string;
}

const person = (o: Pick<Order, "customerEmail" | "customerName" | "$id">) => (o.customerEmail || o.customerName || o.$id).trim().toLowerCase();
export const personOf = (c: Claim) => (c.email || c.name || c.orderId).trim().toLowerCase();

/**
 * Who got each free product: every order line that cost nothing, plus free products nobody has taken yet.
 * People are counted by email, so someone who took the same thing twice is one person.
 */
export function freeDownloads(products: Product[], orders: Order[], downloads: Download[], since: string) {
  const byId = new Map(products.map(p => [p.$id, p]));
  const isFree = (p: Product) => (p.variants?.length ? p.variants.some(v => v.price === 0) : p.price === 0);
  const opened = new Map<string, number>();
  for (const d of downloads) { const k = `${d.orderId}|${d.productId}`; opened.set(k, (opened.get(k) ?? 0) + (d.downloadCount || 0)); }

  const rows = new Map<string, FreeProduct>();
  const row = (key: string, title: string, product?: Product) => {
    let r = rows.get(key);
    if (!r) rows.set(key, r = { key, title, product, claims: [], people: 0, last30: 0 });
    return r;
  };
  for (const p of products) if (isFree(p) && p.status !== "archived") row(p.$id, p.title, p);

  const live = orders.filter(o => !o.cancelledAt && o.financialStatus !== "voided" && o.financialStatus !== "pending");
  const everyone = new Map<string, string>(); // person → first free download
  let total = 0;
  for (const o of live) {
    const taken = new Set<string>();
    for (const li of o.items ?? []) {
      if (li.price !== 0) continue;
      const key = li.productId ?? `title:${li.title}`;
      if (taken.has(key)) continue;
      taken.add(key);
      const p = byId.get(key);
      row(key, p?.title ?? li.title, p).claims.push({ orderId: o.$id, number: o.number, name: o.customerName, email: o.customerEmail, at: orderDate(o), opened: opened.get(`${o.$id}|${li.productId}`) ?? null });
      total++;
    }
    if (taken.size) { const who = person(o), first = everyone.get(who); if (!first || orderDate(o) < first) everyone.set(who, orderDate(o)); }
  }
  for (const r of rows.values()) {
    r.claims.sort((a, b) => b.at.localeCompare(a.at));
    r.people = new Set(r.claims.map(personOf)).size;
    r.last30 = r.claims.filter(c => c.at >= since).length;
    r.lastAt = r.claims[0]?.at;
  }
  // Paid for something at the same time as, or after, their first free download.
  const bought = new Set(live.filter(o => o.total > 0 && (everyone.get(person(o)) ?? "~") <= orderDate(o)).map(person));
  return { products: [...rows.values()].sort((a, b) => b.people - a.people || a.title.localeCompare(b.title)), people: everyone.size, total, bought: bought.size };
}

/** Free downloads per calendar month, oldest first, ending with this month. */
export function byMonth(claims: Claim[], months = 12) {
  const now = new Date();
  const out = Array.from({ length: months }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (months - 1 - i), 1);
    return { key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleDateString(undefined, { month: "short" }), full: d.toLocaleDateString(undefined, { month: "long", year: "numeric" }), downloads: 0 };
  });
  const at = new Map(out.map(m => [m.key, m]));
  for (const c of claims) { const d = new Date(c.at), m = at.get(`${d.getFullYear()}-${d.getMonth()}`); if (m) m.downloads++; }
  return out;
}
