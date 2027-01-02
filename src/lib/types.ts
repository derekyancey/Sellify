export interface Base { $id: string; $createdAt: string }

export interface Site extends Base {
  name: string;
  domain?: string;             // e.g. example.com (optional: a store can be created before it has a URL)
  currency: string;            // ISO code, e.g. USD
  cloudflareZoneId?: string;
  hostingSiteId?: string;
  gscProperty?: string;        // e.g. sc-domain:example.com or https://example.com/
  ga4PropertyId?: string;      // numeric GA4 property id
  // Email (Resend). Nothing is sent until ownerEmail is set and emailStatus is "verified".
  ownerEmail?: string;         // where order alerts go + reply-to for customer emails
  senderName?: string;         // "Northline Coffee"
  senderAddress?: string;      // orders@northlinecoffee.com
  emailDomainId?: string;
  emailStatus?: EmailStatus;
  emailReceipts?: boolean;
  emailOwnerAlerts?: boolean;
  emailShipping?: boolean;
  feedProductPath?: string;    // product page path for shopping feeds; default /products/{handle} (Shopify's)
  shopifyDomain?: string;      // the Shopify store this one moved from, e.g. moonbear.shop (for the URL check)
  themeId?: string;            // the storefront theme this store uses (folder under public/themes), e.g. "moonbear"
}
export type EmailStatus = "none" | "pending" | "verified" | "failed";

export type ProductStatus = "active" | "draft" | "archived" | "unlisted";
export interface ProductImage { src: string; alt?: string | null; original?: string }
export interface Variant {
  id: string; title: string; options?: Record<string, string>; sku?: string | null; price: number; compareAtPrice?: number | null;
  inventory: number; tracked?: boolean; barcode?: string | null; grams?: number; requiresShipping?: boolean; taxable?: boolean;
  costPerItem?: number | null; image?: string | null;
  /** This variant's own download (overrides the product's file). File ID in the private R2 deliverables bucket. */
  deliverableFileId?: string | null; deliverableName?: string | null;
}
export interface Product extends Base {
  siteId: string;
  title: string;
  /** Short descriptor shown under the title in small type, e.g. "Title Presets" under "Replica 3". */
  subtitle?: string;
  description?: string;
  price: number;
  compareAtPrice?: number;
  sku?: string;
  inventory: number;
  status: ProductStatus;
  imageUrl?: string;
  // richer catalog data (imported from Shopify, or edited here)
  handle?: string; vendor?: string; productType?: string; tags?: string[];
  images?: ProductImage[]; variants?: Variant[]; seoTitle?: string; seoDescription?: string;
  tracksInventory?: boolean; costPerItem?: number; externalId?: string; source?: string;
  templateSuffix?: string;      // which theme product template renders this product ("" = the default), like Shopify's template suffix
  /** Digital delivery: File ID in the private R2 deliverables bucket (never a URL) and its file name. */
  deliverableFileId?: string; deliverableName?: string;
  /** Bundle: buying it delivers each of these products' download files. */
  bundleProductIds?: string[];
  /** "All access" bundle: delivers every product with a download file, including ones added after the purchase. */
  bundleAll?: boolean;
}

/** A bundle delivers other products (a chosen list, or all access). */
export const isBundle = (p: Pick<Product, "bundleAll" | "bundleProductIds">) => !!p.bundleAll || !!p.bundleProductIds?.length;

/** The download file a variant delivers: its own file, else the product's. */
export const deliverableFor = (p: Product, v?: Variant | null): { fileId: string; name?: string | null } | null =>
  v?.deliverableFileId ? { fileId: v.deliverableFileId, name: v.deliverableName }
    : p.deliverableFileId ? { fileId: p.deliverableFileId, name: p.deliverableName } : null;

/** True when some variant of the product has nothing to deliver. */
export const missingDeliverable = (p: Product) =>
  !isBundle(p) && !p.deliverableFileId && !(p.variants?.length && p.variants.every(v => v.deliverableFileId));

/** One purchased digital line item (written by the checkout function). */
export interface Download extends Base {
  siteId: string;
  orderId: string;
  productId: string;
  variantId?: string;
  customerEmail?: string;
  downloadCount: number;
  maxDownloads: number;
  expiresAt?: string;
  createdAt?: string;
  lastDownloadAt?: string;
  revokedAt?: string;
  /** Set when the record was delivered by a bundle: the bundle's product ID. */
  bundleId?: string;
}

export interface Customer extends Base {
  siteId: string;
  name: string;
  email?: string;               // a few imported customers only have a phone / Shopify ID
  phone?: string;
  ordersCount: number;
  totalSpent: number;
  acceptsMarketing?: boolean;   // only these customers receive campaigns
  lastOrderAt?: string;
  welcomedAt?: string;
  winbackAt?: string;
  firstName?: string; lastName?: string; acceptsSms?: boolean; address?: Address | null; tags?: string[]; note?: string;
  taxExempt?: boolean; unsubscribedAt?: string; externalId?: string; source?: string;
}
export interface Address { name?: string | null; company?: string | null; address1?: string | null; address2?: string | null; city?: string | null;
  province?: string | null; provinceCode?: string | null; zip?: string | null; country?: string | null; countryCode?: string | null; phone?: string | null }

export type AutomationType = "abandoned_cart" | "welcome" | "winback";
export interface Automation extends Base {
  siteId: string;
  type: AutomationType;
  enabled: boolean;
  delayHours?: number;
  templateId?: string;
  subject?: string;
  lastRunAt?: string;
  sentCount: number;
}

export type FinancialStatus = "pending" | "paid" | "partially_refunded" | "refunded" | "voided";
export type FulfillmentStatus = "unfulfilled" | "partial" | "fulfilled" | "cancelled";
export type PaymentProvider = "manual" | "stripe" | "paypal" | "shopify" | "free";
export interface LineItem { productId: string | null; variantId?: string | null; title: string; quantity: number; price: number; sku?: string | null; discount?: number | null }
export interface Order extends Base {
  siteId: string;
  number: number;
  customerId?: string;
  customerName: string;
  customerEmail: string;
  items: LineItem[];
  total: number;
  financialStatus: FinancialStatus;
  fulfillmentStatus: FulfillmentStatus;
  paymentProvider?: PaymentProvider;
  paymentRef?: string;              // Stripe PaymentIntent id or PayPal capture id
  discountCode?: string;
  discountAmount?: number;
  // imported order details
  placedAt?: string; externalId?: string; subtotal?: number; shippingTotal?: number; taxTotal?: number; refundedAmount?: number;
  cancelledAt?: string; currency?: string; billingAddress?: Address | null; shippingAddress?: Address | null;
  paymentMethod?: string; source?: string; tags?: string[];
}

/** Title and subtitle as one line ("Replica 3 - Title Presets"), for orders, receipts, feeds and dropdowns. */
export const fullTitle = (p: { title: string; subtitle?: string | null }) => p.subtitle ? `${p.title} - ${p.subtitle}` : p.title;

/** When the order was placed: the original Shopify date for imported orders. */
export const orderDate = (o: Order) => o.placedAt || o.$createdAt;

export type CollectionField = "title" | "productType" | "vendor" | "tag" | "price" | "compareAtPrice" | "inventory" | "variantTitle" | "sku" | "status";
export type CollectionOp = "is" | "is_not" | "contains" | "not_contains" | "starts_with" | "ends_with" | "empty" | "not_empty" | "eq" | "neq" | "gt" | "lt";
export interface CollectionCondition { field: CollectionField; op: CollectionOp; values: string[] }
export interface CollectionRules { match: "all" | "any"; conditions: CollectionCondition[] }
export type CollectionSort = "manual" | "best-selling" | "title-asc" | "title-desc" | "price-desc" | "price-asc" | "created-desc" | "created-asc";
export interface Collection extends Base {
  siteId: string;
  title: string;
  handle: string;
  description?: string;
  /** Products in display order. For smart collections this is recalculated from `rules` whenever products change. */
  productIds: string[];
  type?: "manual" | "smart";     // missing on older rows = manual
  rules?: CollectionRules | null; // smart collections only
  sortOrder?: CollectionSort;
  imageUrl?: string;
  published?: boolean;           // false hides it from the storefront
  seoTitle?: string;
  seoDescription?: string;
}

export type DiscountType = "percent" | "fixed";
export interface Discount extends Base {
  siteId: string;
  code: string;                 // stored uppercase
  type: DiscountType;
  value: number;                // 10 = 10% or $10
  minSubtotal?: number;
  usageLimit?: number;
  usedCount: number;
  startsAt?: string;
  endsAt?: string;
  active: boolean;
}

export type SegmentField = "totalSpent" | "ordersCount" | "acceptsMarketing" | "daysSinceCreated" | "email" | "tags";
export type SegmentOp = "gt" | "lt" | "eq" | "contains";
export interface SegmentRule { field: SegmentField; op: SegmentOp; value: string }
export interface Segment extends Base { siteId: string; name: string; rules: SegmentRule[] }

export interface EmailTemplate extends Base {
  siteId: string;
  name: string;
  subject: string;
  html: string;                 // final, inlined HTML
  design?: string;              // GrapesJS project JSON, for re-editing
  kind?: "receipt" | "shipped" | "owner_alert";   // set for the store's order emails; empty for marketing templates
}

export type CampaignStatus = "draft" | "sending" | "sent" | "failed";
export interface Campaign extends Base {
  siteId: string;
  name: string;
  subject: string;
  templateId: string;
  segmentId: string;            // a saved segment id or a built-in key
  status: CampaignStatus;
  sentCount: number;
  sentAt?: string;
  error?: string;
}

export interface Checkout extends Base {
  siteId: string;
  provider: "stripe" | "paypal";
  providerRef?: string;
  items: { productId: string; title: string; quantity: number; price: number }[];
  total: number;
  currency?: string;
  status: "open" | "completed" | "expired";
  email?: string;
  discountCode?: string;
  recoveryEmailedAt?: string;
}

/** How a store shows up across the web: icons, logos and the default social-share card. One row per store. Public-read, since the storefront Worker reads it. */
export const BRANDING_SLOTS = ["favicon", "appleTouchIcon", "logo", "logoDark", "ogImage"] as const;
export type BrandingSlot = typeof BRANDING_SLOTS[number];
export interface Branding extends Base, Partial<Record<BrandingSlot, string>> {
  siteId: string;
  themeColor?: string;          // browser toolbar colour on mobile, e.g. #111827
  shareTitle?: string;          // default title when a page is shared and has none of its own
  shareDescription?: string;    // default description for search results and social cards
}

/** A URL redirect, like Shopify's (Online Store → Navigation → URL redirects). `path` is normalised (see lib/urls.ts). */
export interface Redirect extends Base {
  siteId: string;
  path: string;                 // /products/old-handle (lower case, no host, no trailing slash; query kept)
  target: string;               // /products/new-handle or a full https:// URL
  source?: "shopify" | "auto" | "manual";
}

/** A blog post at /blogs/{blogHandle}/{handle}, as on Shopify. */
export interface Article extends Base {
  siteId: string;
  blogHandle: string;           // e.g. "news"
  blogTitle?: string;           // e.g. "Blog"
  handle: string;
  title: string;
  bodyHtml?: string;
  summaryHtml?: string;
  author?: string;
  tags?: string[];
  imageUrl?: string;
  publishedAt?: string;
  published?: boolean;          // false = hidden from the storefront
  seoTitle?: string;
  seoDescription?: string;
  externalId?: string; source?: string;
}

/** A page at /pages/{handle}, as on Shopify. */
export interface Page extends Base {
  siteId: string;
  handle: string;
  title: string;
  bodyHtml?: string;
  publishedAt?: string;
  published?: boolean;
  seoTitle?: string;
  seoDescription?: string;
  externalId?: string; source?: string;
}

/** One document of a store's design, made in the theme editor: "theme" (colors, fonts, header, footer), "index" or "product[.suffix]".
 *  `theme_designs` holds what is published (public-read: the storefront draws it), `theme_drafts` what is still being worked on (admins only).
 *  No row = the theme's own file under public/themes/<id>/. */
export interface ThemeDoc extends Base { siteId: string; themeId: string; name: string; data: string }

export type Intent = "transactional" | "commercial" | "informational" | "navigational";
export interface SerpResult { position: number; domain: string; title?: string | null; url: string }
/** A search term the store wants to be found for. Rankings are filled in by "Check rankings" (SEO → Competitors). */
export interface Keyword extends Base {
  siteId: string;
  keyword: string;              // lower case
  path?: string | null;         // the page that should rank for it, e.g. /products/replica-3
  intent?: Intent | null;
  position?: number | null;     // the store's place on Google; empty after a check = not in the first 30
  rankUrl?: string | null;
  volume?: number | null; difficulty?: number | null; cpc?: number | null;
  results?: SerpResult[] | null; // the top 10 at the last check
  checkedAt?: string | null;
}

export type TableName = "sites" | "products" | "orders" | "customers" | "collections" | "discounts" | "segments" | "templates" | "campaigns" | "checkouts" | "automations"
  | "redirects" | "articles" | "pages" | "downloads" | "branding" | "theme_designs" | "theme_drafts" | "keywords";
interface TableMap {
  sites: Site; products: Product; orders: Order; customers: Customer; collections: Collection; discounts: Discount;
  segments: Segment; templates: EmailTemplate; campaigns: Campaign; checkouts: Checkout; automations: Automation;
  redirects: Redirect; articles: Article; pages: Page; downloads: Download; branding: Branding;
  theme_designs: ThemeDoc; theme_drafts: ThemeDoc; keywords: Keyword;
}
export type RowOf<T extends TableName> = TableMap[T];
