import type { Article, Keyword, Page, Campaign, Checkout, Collection, Customer, Discount, Download, EmailTemplate, Order, Product, Site } from "./types";
import { starterTemplate } from "./emailStarter";

// Deterministic pseudo-random so demo numbers stay stable between reloads.
let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
const id = () => Math.floor(rand() * 1e12).toString(36) + Math.floor(rand() * 1e12).toString(36);
const ago = (days: number) => new Date(Date.now() - days * 864e5 - rand() * 864e5).toISOString();

export function buildDemo() {
  seed = 42;
  const sites: Site[] = [
    { $id: "site_coffee", $createdAt: ago(200), name: "Northline Coffee", domain: "northlinecoffee.com", currency: "USD", cloudflareZoneId: "demo-zone-1", hostingSiteId: "demo-host-1", gscProperty: "sc-domain:northlinecoffee.com", ga4PropertyId: "123456789",
      ownerEmail: "owner@example.com", senderName: "Northline Coffee", senderAddress: "orders@northlinecoffee.com", emailDomainId: "demo-dom-1", emailStatus: "verified",
      emailReceipts: true, emailOwnerAlerts: true, emailShipping: true },
    { $id: "site_candles", $createdAt: ago(120), name: "Ember & Wick", domain: "emberandwick.shop", currency: "USD", cloudflareZoneId: "demo-zone-2", hostingSiteId: "demo-host-2", gscProperty: "sc-domain:emberandwick.shop", ga4PropertyId: "987654321" },
  ];
  sites.push({ $id: "site_bakery", $createdAt: ago(3), name: "Fern & Flour Bakery", currency: "USD", emailStatus: "none" });
  const catalog: Record<string, [string, number][]> = {
    site_bakery: [],
    site_coffee: [["House Blend 12oz", 16], ["Ethiopia Yirgacheffe", 21], ["Cold Brew Pack", 24], ["Decaf Colombia", 18], ["Pour-Over Kit", 45], ["Ceramic Mug", 14]],
    site_candles: [["Cedar & Smoke Candle", 32], ["Fig Leaf Candle", 30], ["Travel Tin Set", 28], ["Wick Trimmer", 12], ["Matchbox Duo", 8]],
  };
  const first = ["Ava", "Liam", "Maya", "Noah", "Zoe", "Eli", "Iris", "Owen", "Nora", "Leo", "Ruby", "Jude"];
  const last = ["Park", "Diaz", "Chen", "Patel", "Brooks", "Nguyen", "Reed", "Kim", "Lopez", "Shaw"];

  const products: Product[] = [], customers: Customer[] = [], orders: Order[] = [];
  const collections: Collection[] = [], discounts: Discount[] = [], templates: EmailTemplate[] = [], campaigns: Campaign[] = [], checkouts: Checkout[] = [];
  for (const s of sites) {
    for (const [title, price] of catalog[s.$id]) {
      products.push({ $id: id(), $createdAt: ago(150), siteId: s.$id, title, price, compareAtPrice: rand() > 0.7 ? price + 6 : undefined,
        sku: title.split(" ").map(w => w[0]).join("").toUpperCase() + "-" + Math.floor(rand() * 900 + 100),
        inventory: Math.floor(rand() * 120), status: rand() > 0.85 ? "draft" : "active", description: "",
        imageUrl: title.includes("Mug") || title.includes("Matchbox") ? undefined : `https://placehold.co/600x600/e7e5e4/44403c?text=${encodeURIComponent(title.split(" ")[0])}` });
    }
    const siteProducts = products.filter(p => p.siteId === s.$id);
    const siteCustomers: Customer[] = Array.from({ length: siteProducts.length ? 18 : 0 }, () => {
      const name = `${pick(first)} ${pick(last)}`;
      return { $id: id(), $createdAt: ago(90), siteId: s.$id, name, email: name.toLowerCase().replace(" ", ".") + "@example.com", ordersCount: 0, totalSpent: 0, acceptsMarketing: rand() > 0.4 };
    });
    customers.push(...siteCustomers);
    let number = 1001;
    for (let d = 45; d >= 0 && siteProducts.length; d--) {
      const count = Math.floor(rand() * (s.$id === "site_coffee" ? 6 : 3));
      for (let i = 0; i < count; i++) {
        const c = pick(siteCustomers);
        const items = Array.from({ length: 1 + Math.floor(rand() * 2) }, () => {
          const p = pick(siteProducts);
          return { productId: p.$id, title: p.title, quantity: 1 + Math.floor(rand() * 2), price: p.price };
        });
        const total = items.reduce((t, li) => t + li.price * li.quantity, 0);
        const financialStatus = rand() > 0.94 ? "refunded" : rand() > 0.1 ? "paid" : "pending";
        const fulfillmentStatus = d > 3 ? "fulfilled" : rand() > 0.5 ? "fulfilled" : "unfulfilled";
        orders.push({ $id: id(), $createdAt: ago(d), siteId: s.$id, number: number++, customerId: c.$id, customerName: c.name, customerEmail: c.email ?? "",
          items, total, financialStatus, fulfillmentStatus, ...(rand() > 0.35
            ? { paymentProvider: "stripe" as const, paymentRef: "pi_demo" + id().slice(0, 10) }
            : { paymentProvider: "paypal" as const, paymentRef: "CAPDEMO" + id().slice(0, 8).toUpperCase() }) });
        if (financialStatus === "paid") { c.ordersCount++; c.totalSpent += total; }
      }
    }
  }
  for (const s of sites) {
    const sp = products.filter(p => p.siteId === s.$id);
    collections.push(
      { $id: id(), $createdAt: ago(60), siteId: s.$id, title: "Best sellers", handle: "best-sellers", description: "", productIds: sp.slice(0, 3).map(p => p.$id) },
      { $id: id(), $createdAt: ago(30), siteId: s.$id, title: "Gifts under $30", handle: "gifts-under-30", description: "", productIds: sp.filter(p => p.price < 30).map(p => p.$id),
        type: "smart", sortOrder: "price-asc", rules: { match: "all", conditions: [{ field: "price", op: "lt", values: ["30"] }] }, published: true });
    discounts.push(
      { $id: id(), $createdAt: ago(40), siteId: s.$id, code: "WELCOME10", type: "percent", value: 10, usedCount: 14, active: true },
      { $id: id(), $createdAt: ago(20), siteId: s.$id, code: "SAVE5", type: "fixed", value: 5, minSubtotal: 40, usageLimit: 100, usedCount: 100, active: true });
    if (!s.domain) continue;
    const tpl = { $id: id(), $createdAt: ago(15), siteId: s.$id, name: "New arrivals", subject: "Fresh from the shop 🎉", html: starterTemplate(s.name, `https://${s.domain}`) };
    templates.push(tpl);
    campaigns.push({ $id: id(), $createdAt: ago(10), siteId: s.$id, name: "October newsletter", subject: tpl.subject, templateId: tpl.$id, segmentId: "subscribers", status: "sent", sentCount: 11, sentAt: ago(10) });
    const cs = customers.filter(c => c.siteId === s.$id);
    for (let i = 0; i < (sp.length ? 4 : 0); i++) {
      const p = pick(sp), q = 1 + Math.floor(rand() * 2);
      checkouts.push({ $id: id(), $createdAt: ago(i + 0.2), siteId: s.$id, provider: rand() > 0.5 ? "stripe" : "paypal", items: [{ productId: p.$id, title: p.title, quantity: q, price: p.price }],
        total: p.price * q, currency: s.currency, status: i % 2 ? "expired" : "open", email: i === 3 ? undefined : pick(cs).email });
    }
  }
  // Free products, claimed as $0 orders; some of those people also bought something.
  const downloads: Download[] = [];
  const frees = ["Brewing Guide PDF", "Latte Art Poster"].map((title): Product => ({ $id: id(), $createdAt: ago(150), siteId: "site_coffee", title, price: 0, inventory: 0, status: "active",
    description: "", tracksInventory: false, deliverableFileId: id(), deliverableName: `${title}.zip` }));
  products.push(...frees);
  const buyers = customers.filter(c => c.siteId === "site_coffee");
  for (let i = 0; i < 64; i++) {
    const p = frees[rand() > 0.3 ? 0 : 1], repeat = rand() > 0.6 ? pick(buyers) : null, at = ago(Math.floor(rand() * rand() * 330));
    const name = repeat?.name ?? `${pick(first)} ${pick(last)}`, email = repeat?.email ?? `fan${i}@example.com`, orderId = id();
    orders.push({ $id: orderId, $createdAt: at, siteId: "site_coffee", number: 900 - i, customerId: repeat?.$id, customerName: name, customerEmail: email, total: 0,
      items: [{ productId: p.$id, title: p.title, quantity: 1, price: 0 }], financialStatus: "paid", fulfillmentStatus: "fulfilled", paymentProvider: "free" });
    if (i % 2) downloads.push({ $id: id(), $createdAt: at, siteId: "site_coffee", orderId, productId: p.$id, customerEmail: email, downloadCount: i % 6 === 1 ? 0 : 1 + (i % 3), maxDownloads: 5, createdAt: at, lastDownloadAt: at });
  }
  // Pages and posts, with the kinds of problems the SEO page looks for.
  const C = "site_coffee", txt = (s: string) => `<p>${s}</p>`;
  const pages: Page[] = [
    { $id: "pg_about", $createdAt: ago(90), siteId: C, handle: "about", title: "About us", published: true, seoDescription: "Small-batch coffee, freshly roasted and shipped to your door.",
      bodyHtml: txt("We roast coffee in small batches and ship it the same day. Every bag lists the farm, the harvest and the roast date, so you know what you're drinking.") },
    { $id: "pg_shipping", $createdAt: ago(80), siteId: C, handle: "shipping", title: "Shipping", published: true, seoDescription: "Small-batch coffee, freshly roasted and shipped to your door.", bodyHtml: txt("Orders ship within one day.") },
    { $id: "pg_wholesale", $createdAt: ago(5), siteId: C, handle: "wholesale", title: "Wholesale", published: false, bodyHtml: txt("Coming soon.") },
  ];
  const articles: Article[] = [
    { $id: "ar_brew", $createdAt: ago(40), siteId: C, blogHandle: "news", blogTitle: "Journal", handle: "how-to-brew-pour-over-coffee", title: "How to brew pour over coffee", published: true, publishedAt: ago(40), author: "Northline",
      seoTitle: "How to Brew Pour Over Coffee: Ratio, Grind and Timing Step by Step", seoDescription: "Learn how to brew pour over coffee at home: the right ratio, grind size and timing, with a simple recipe you can repeat every morning.",
      bodyHtml: `<h2>What you need</h2>${txt("A dripper, a filter, a kettle and fresh coffee. Our <a href='/products/pour-over-kit'>pour over kit</a> has it all.")}<h2>The recipe</h2>${txt("Use 20 g of coffee and 320 g of water just off the boil. Pour in circles and aim for three minutes.")}` },
    { $id: "ar_roast", $createdAt: ago(20), siteId: C, blogHandle: "news", blogTitle: "Journal", handle: "light-vs-dark-roast", title: "Light vs dark roast", published: true, publishedAt: ago(20), bodyHtml: txt("Light roasts taste brighter. Dark roasts taste fuller.") },
  ];
  const keywords: Keyword[] = [
    { $id: "kw_1", $createdAt: ago(9), siteId: C, keyword: "pour over kit", path: "/products/pour-over-kit", intent: "transactional", volume: 5400, difficulty: 34 },
    { $id: "kw_2", $createdAt: ago(9), siteId: C, keyword: "how to brew pour over coffee", path: "/blogs/news/how-to-brew-pour-over-coffee", intent: "informational", volume: 8100, difficulty: 41 },
  ];
  return { pages, articles, keywords, downloads, sites, products, customers, orders, collections, discounts, templates, campaigns, checkouts, segments: [] };
}

/* ---------- Mock responses for the Python "site-ops" function in demo mode ---------- */
const series = (days: number, base: number, spread: number) =>
  Array.from({ length: days }, (_, i) => {
    const d = new Date(Date.now() - (days - 1 - i) * 864e5).toISOString().slice(0, 10);
    return { date: d, value: Math.round(base + Math.sin(i / 3) * spread + rand() * spread) };
  });

export function demoOps(path: string, body: any): any {
  const domain = body?.domain || String(body?.property || "").replace(/^sc-domain:/, "").replace(/^https?:\/\//, "").replace(/\/$/, "") || "example.com";
  switch (path) {
    case "/email/setup": return { domainId: "demo-dom-" + id().slice(0, 5), status: "pending", addedToCloudflare: ["TXT resend._domainkey", "MX send", "TXT send"], alreadyPresent: [], records: demoEmailRecords(domain, "pending") };
    case "/email/status": return { status: "verified", records: demoEmailRecords(domain, "verified") };
    case "/email/test": return { ok: true, id: "em_demo", to: body.site?.ownerEmail };
    case "/email/order": return { ok: true, id: "em_demo" };
    case "/email/receipt": return { ok: true, id: "em_demo", to: body?.order?.customerEmail ?? "customer@example.com", links: 1, usedUp: [] };
    case "/email/order-test": return { ok: true, id: "em_demo", to: body.site?.ownerEmail };
    case "/automations/preview": return { dryRun: true, budgetLeft: 50, results: [
      { siteId: body.siteId, type: "abandoned_cart", eligible: 2, sent: 0 }, { siteId: body.siteId, type: "welcome", eligible: 3, sent: 0 }, { siteId: body.siteId, type: "winback", eligible: 1, sent: 0 }] };
    case "/automations/run": return { dryRun: false, budgetLeft: 44, results: [
      { siteId: body.siteId, type: "abandoned_cart", eligible: 2, sent: 2 }, { siteId: body.siteId, type: "welcome", eligible: 3, sent: 3 }, { siteId: body.siteId, type: "winback", eligible: 1, sent: 1 }] };
    case "/email/campaign": return { ok: true, sent: (body.recipients ?? []).length, failed: 0 };
    case "/email/recovery": return { ok: true, id: "em_demo" };
    case "/import/summary": return { products: 11, customers: 36, subscribers: 22, orders: 121, imagesOnShopify: 3 };
    case "/import/products": case "/import/orders": case "/import/customers": {
      const key = path.endsWith("products") ? "Handle" : path.endsWith("orders") ? "Name" : null;
      const n = key ? new Set((body.rows ?? []).map((r: any) => r[key])).size : (body.rows ?? []).length;
      return { records: n, added: n, updated: 0, problems: [], problemCount: 0,
        subscribers: path.endsWith("customers") ? (body.rows ?? []).filter((r: any) => /yes/i.test(r["Accepts Email Marketing"] ?? "")).length : undefined };
    }
    case "/import/images": return { copied: 3, reused: 0, failed: [], failedCount: 0, done: true, remaining: 0 };
    case "/finance/processors": return { days: body.days,
      stripe: { available: [{ currency: "USD", amount: 1284.5 }], pending: [{ currency: "USD", amount: 312.2 }],
        period: { USD: { gross: 3120, fees: 98.4, refunds: 64, net: 2957.6, payouts: 2600 } },
        payouts: [{ id: "po_1", amount: 1300, currency: "USD", status: "paid", arrival: ago(3).slice(0, 10) }, { id: "po_2", amount: 1300, currency: "USD", status: "in_transit", arrival: ago(-1).slice(0, 10) }] },
      paypal: { balances: [{ currency: "USD", available: 402.75, total: 402.75 }], period: { USD: { gross: 830, fees: 29.1, refunds: 0, net: 800.9 } } } };
    case "/payments/refund": return { ok: true, refundId: "re_demo", status: "succeeded" };
    case "/health": return { ok: true, integrations: { cloudflare: true, hosting: true, google: true, googleOAuth: true, stripe: true, paypal: true, email: true, seoData: true }, serviceAccountEmail: "yancey@your-project.iam.gserviceaccount.com" };
    case "/cloudflare/zone": return { id: body.zoneId, name: domain, status: "active", name_servers: ["ada.ns.cloudflare.com", "rob.ns.cloudflare.com"], original_name_servers: ["dns1.registrar-servers.com", "dns2.registrar-servers.com"], plan: { name: "Free Website" } };
    case "/cloudflare/zones/find": return { zones: [] };
    case "/cloudflare/zones/create": return { zone: { id: "demo-zone-" + id().slice(0, 6), status: "pending", name_servers: ["ada.ns.cloudflare.com", "rob.ns.cloudflare.com"] } };
    case "/cloudflare/dns/list": return { records: [
      { id: "r1", type: "CNAME", name: domain, content: "sites.appwrite.example", proxied: false, ttl: 1 },
      { id: "r2", type: "CNAME", name: `www.${domain}`, content: "sites.appwrite.example", proxied: false, ttl: 1 },
      { id: "r3", type: "MX", name: domain, content: "mx1.improvmx.com", priority: 10, proxied: false, ttl: 1 },
      { id: "r4", type: "TXT", name: domain, content: "v=spf1 include:spf.improvmx.com ~all", proxied: false, ttl: 1 },
    ] };
    case "/cloudflare/dns/create": case "/cloudflare/dns/update": return { record: { id: id(), ...body.record } };
    case "/cloudflare/dns/delete": return { ok: true };
    case "/cloudflare/purge": return { ok: true };
    case "/cloudflare/connect-hosting": return { created: [`CNAME ${domain}`, `CNAME www.${domain}`], domainsAdded: [domain, `www.${domain}`] };
    case "/hosting/sites": return { sites: [{ id: "demo-host-1", name: "Northline storefront", framework: "astro", status: "ready" }, { id: "demo-host-2", name: "Ember & Wick storefront", framework: "vite", status: "ready" }] };
    case "/hosting/site": return { id: body.siteId, name: "Storefront", framework: "astro", live: true, deploymentId: "d0", deployedAt: ago(1), repository: true, branch: "main",
      domains: [{ id: "r1", domain: `${body.siteId}.appwrite.network`, status: "verified", certificate: "generated" }] };
    case "/hosting/deployments": return { deployments: Array.from({ length: 8 }, (_, i) => ({ id: "d" + i, status: i === 2 ? "failed" : "ready", active: i === 0, branch: "main",
      message: pick(["Update homepage copy", "Add holiday collection", "Fix checkout button", "Bump deps", "New product photos"]), commit: id().slice(0, 7), createdAt: ago(i * 2), buildSeconds: 20 + Math.floor(rand() * 60), type: "vcs" })) };
    case "/hosting/redeploy": return { ok: true, deploymentId: "dnew" };
    case "/google/connection": return body.siteId === "site_coffee" ? { connected: true, email: "owner@example.com", available: true } : { connected: false, available: true };
    case "/google/oauth/start": return { url: `/oauth/google?code=demo&state=${body.siteId}` };
    case "/google/oauth/finish": return { siteId: body.state, email: "owner@example.com" };
    case "/google/disconnect": return { ok: true };
    case "/google/properties": return { ga4: [{ id: "123456789", name: "Northline Coffee", account: "Northline" }, { id: "987654321", name: "Ember & Wick", account: "Ember" }],
      gsc: [{ id: "sc-domain:northlinecoffee.com", permission: "siteOwner" }, { id: "sc-domain:emberandwick.shop", permission: "siteOwner" }] };
    case "/google/ga4": return {
      totals: { sessions: 8421, activeUsers: 6110, screenPageViews: 21950, conversions: 312, bounceRate: 0.41 },
      daily: series(28, 280, 60).map(r => ({ date: r.date, sessions: r.value, users: Math.round(r.value * 0.72) })),
      sources: [{ name: "Organic Search", sessions: 3610 }, { name: "Direct", sessions: 2140 }, { name: "Organic Social", sessions: 1320 }, { name: "Referral", sessions: 801 }, { name: "Email", sessions: 550 }],
      pages: [{ path: "/", views: 7210 }, { path: "/shop", views: 4402 }, { path: "/products/house-blend", views: 2210 }, { path: "/about", views: 990 }, { path: "/blog/brew-guide", views: 860 }],
    };
    case "/google/gsc": return {
      totals: { clicks: 2634, impressions: 98120, ctr: 0.0268, position: 18.4 },
      daily: series(28, 95, 25).map(r => ({ date: r.date, clicks: r.value, impressions: r.value * 37 })),
      queries: [
        { key: "best coffee subscription", clicks: 310, impressions: 9100, ctr: 0.034, position: 6.2 },
        { key: "ethiopia yirgacheffe beans", clicks: 244, impressions: 5300, ctr: 0.046, position: 4.1 },
        { key: "cold brew coffee pack", clicks: 190, impressions: 7800, ctr: 0.024, position: 9.8 },
        { key: "pour over kit", clicks: 120, impressions: 11200, ctr: 0.011, position: 14.5 },
        { key: domain.split(".")[0], clicks: 610, impressions: 1400, ctr: 0.43, position: 1.1 },
      ],
      pages: [
        { key: `https://${domain}/`, clicks: 900, impressions: 21000, ctr: 0.043, position: 7.3 },
        { key: `https://${domain}/shop`, clicks: 520, impressions: 18000, ctr: 0.029, position: 11.0 },
      ],
    };
    case "/google/gsc/sitemaps": return { sitemaps: [{ path: `https://${domain}/sitemap.xml`, lastSubmitted: ago(10), isPending: false, errors: 0, warnings: 1 }] };
    case "/google/gsc/submit-sitemap": return { ok: true };
    case "/google/gsc/keywords": return { rows: [
      { query: "pour over kit", page: `https://${domain}/products/pour-over-kit`, clicks: 120, impressions: 11200, position: 14.5 },
      { query: "pour over kit", page: `https://${domain}/blogs/news/how-to-brew-pour-over-coffee`, clicks: 14, impressions: 2100, position: 22.1 },
      { query: "buy ethiopia yirgacheffe beans", page: `https://${domain}/products/ethiopia-yirgacheffe`, clicks: 244, impressions: 5300, position: 4.1 },
      { query: "cold brew coffee pack", page: `https://${domain}/products/cold-brew-pack`, clicks: 190, impressions: 7800, position: 9.8 },
      { query: "best light roast coffee", page: `https://${domain}/blogs/news/light-vs-dark-roast`, clicks: 31, impressions: 3900, position: 11.6 },
      { query: "how long to brew pour over", page: `https://${domain}/blogs/news/how-to-brew-pour-over-coffee`, clicks: 88, impressions: 4600, position: 7.2 },
      { query: domain.split(".")[0], page: `https://${domain}/`, clicks: 610, impressions: 1400, position: 1.1 }] };
    case "/seo/rankings": return { cost: 0.03, keywords: (body.keywords as string[]).map((keyword, n) => {
      const sites = ["bluebarrel-demo.example", "brewguide-demo.example", "dailygrind-demo.example", "beanmarket-demo.example", "roastweekly-demo.example"];
      const results = sites.map((_, i) => { const d = i === 3 && n % 2 === 0 ? domain : sites[(i + n) % 5]; return { position: i + 1, domain: d, title: `${keyword} (sample result)`, url: `https://${d}/${keyword.replace(/ /g, "-")}` }; });
      return { keyword, position: n % 2 === 0 ? 4 : null, rankUrl: null, results, volume: 900 + n * 700, difficulty: 20 + n * 7, cpc: 1.2 };
    }) };
    case "/seo/ideas": case "/seo/competitor-keywords": return { domain, cost: 0.02, keywords: ([["buy coffee beans online", "transactional", 12100], ["best coffee subscription", "commercial", 9900], ["how to store coffee beans", "informational", 6600], ["pour over vs french press", "commercial", 2900], ["coffee gift set", "transactional", 8100], ["what is single origin coffee", "informational", 1900]] as const)
      .map(([keyword, intent, volume], i) => ({ keyword, intent, volume, difficulty: 25 + i * 6, cpc: 1.4, position: i + 2, url: `https://${domain}/${keyword.replace(/ /g, "-")}`, traffic: volume / 20 })) };
    case "/seo/competitors": return { cost: 0.02, competitors: [{ domain: "bluebarrel-demo.example", shared: 41, position: 12.4 }, { domain: "dailygrind-demo.example", shared: 28, position: 17.9 }] };
    case "/seo/crawl": return demoCrawl(domain);
    case "/urls/scan": {
      const urls = [
        { path: "/products/house-blend", type: "product", image: null, status: "same", to: null },
        { path: "/products/old-blend", type: "product", image: null, status: "missing", to: "/products/old-blend" },
        { path: "/collections/coffee", type: "collection", image: null, status: "redirect", to: "/collections/all" },
        { path: "/pages/about-us", type: "page", image: null, status: "missing", to: "/pages/about-us" },
        { path: "/blogs/news/brew-guide", type: "article", image: null, status: "missing", to: "/blogs/news/brew-guide" },
      ];
      return { domain: body.shopifyDomain, total: urls.length, counts: { same: 1, redirect: 1, missing: 3, broken_redirect: 0 }, urls };
    }
    case "/import/content": return { kind: body.kind, found: 0, written: 0, problems: [{ key: "demo", error: "Demo mode doesn't fetch from Shopify." }] };
    case "/import/redirects": return { received: body.rows?.length ?? 0, records: 0, written: 0, added: 0, updated: 0, problems: [{ key: "demo", error: "Demo mode doesn't save imports." }], problemCount: 1 };
    case "/import/shopify-redirects": throw new Error("Set SHOPIFY_ADMIN_TOKEN on the site-ops function, or upload Shopify's URL redirects export instead");
    default: throw new Error(`Demo mode has no mock for ${path}`);
  }
}

function demoEmailRecords(domain: string, status: string) {
  return [
    { type: "TXT", name: `resend._domainkey.${domain}`, value: "p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDdemo…", status, purpose: "DKIM" },
    { type: "MX", name: `send.${domain}`, value: "feedback-smtp.us-east-1.amazonses.com", priority: 10, status, purpose: "SPF" },
    { type: "TXT", name: `send.${domain}`, value: "v=spf1 include:amazonses.com ~all", status, purpose: "SPF" },
  ];
}

function demoCrawl(domain: string) {
  const pages = ["/", "/shop", "/about", "/contact", "/blog", "/blog/brew-guide", "/products/house-blend", "/products/old-blend", "/faq"].map((p, i) => ({
    url: `https://${domain}${p}`, status: p === "/products/old-blend" ? 404 : 200, title: p === "/faq" ? "" : `${p === "/" ? "Home" : p.split("/").pop()} | ${domain}`,
    titleLength: 28 + i * 3, metaDescription: i % 3 === 0 ? "" : "Small-batch, freshly roasted coffee shipped to your door.", h1: i === 4 ? [] : ["Heading"],
    canonical: `https://${domain}${p}`, wordCount: 150 + i * 90, depth: p === "/" ? 0 : p.split("/").length - 1, responseMs: 120 + i * 37, inlinks: 9 - i, noindex: false, imagesMissingAlt: i % 4,
  }));
  return { start: `https://${domain}/`, pagesCrawled: pages.length, pages, robotsTxt: true, sitemap: true,
    issues: summarizeIssues(pages) };
}
function summarizeIssues(pages: any[]) {
  return [
    { type: "error", issue: "Broken pages (4xx/5xx)", urls: pages.filter(p => p.status >= 400).map(p => p.url) },
    { type: "warning", issue: "Missing title", urls: pages.filter(p => !p.title).map(p => p.url) },
    { type: "warning", issue: "Missing meta description", urls: pages.filter(p => !p.metaDescription).map(p => p.url) },
    { type: "warning", issue: "Missing H1", urls: pages.filter(p => !p.h1.length).map(p => p.url) },
    { type: "notice", issue: "Images missing alt text", urls: pages.filter(p => p.imagesMissingAlt).map(p => p.url) },
  ].filter(i => i.urls.length);
}
