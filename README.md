# Yancey

A Shopify-style admin for **all of your websites** in one place. Switch between sites from the top bar; each one gets:

| Section | Pages | Powered by (free tier) |
| --- | --- | --- |
| **Home** | KPIs, setup checklist, to-dos | Appwrite, GA4 |
| **Orders** | All orders (tick several to fulfil, mark paid, resend receipts, tag or delete; orders delivered fully by download are fulfilled automatically), Drafts, Abandoned checkouts (one-click recovery email) | Appwrite, Resend |
| **Products** | All products (tick several to list, unlist, draft, archive, tag, add to a collection or delete), Collections, Inventory (bulk stock), Free downloads (who got each free product, and who bought something later) | Appwrite |
| **Customers** | All customers (marketing opt-in; tick several to subscribe, unsubscribe, tag or delete), Segments (rule builder) | Appwrite |
| **Marketing** | Campaigns (send to a segment), Email designer (drag-and-drop), Automations (cart reminder, welcome, win-back) | [GrapesJS](https://github.com/GrapesJS/grapesjs) (BSD), Resend, Appwrite scheduled function |
| **Discounts** | Percent/fixed codes with minimums, limits, dates, applied at checkout | Stripe coupons, PayPal |
| **Content** | Files (images for products and emails), Blog posts, Pages, URL redirects (all on Shopify's paths) | Appwrite Storage, Appwrite |
| **Analytics** | GA4, Search Console | Google |
| **SEO** | Pages (preview, rename, hide or edit every page, with checks), Keywords (which page ranks for what, suggestions by intent), Competitors (who ranks for your keywords), Site audit (crawler, PageSpeed, sitemaps) | Search Console, Python crawler; competitors use [DataForSEO](https://dataforseo.com) (optional, pay per look-up) |
| **Finance** | Per-store sales, refunds, discounts, net and payment-method split, monthly chart, CSV for your accountant; Stripe/PayPal balances, fees and payouts | Yancey orders, Stripe + PayPal reporting APIs (read-only) |
| **Sales channels** | Online store (embed snippet), Google & YouTube and TikTok (product feed) | yancey.js, Merchant Center free listings |
| **Infrastructure** | Domain & DNS, Deploys | Cloudflare, Appwrite Sites |
| **Checkout** | Cards, Apple Pay, Google Pay, PayPal | Stripe Checkout, PayPal |

### Roadmap (shown in-app as "soon")

Each planned page already describes its free approach. In brief:

| Planned | Free approach |
| --- | --- |
| Shipping labels | Shippo / EasyPost APIs: pay per label, no monthly fee |
| Gift cards, Purchase orders, Transfers, Companies, Menus | Custom tables in Appwrite, no third-party cost |
| Attribution | UTM tags + GA4 source/medium joined with orders |
| Point of sale | Stripe Terminal / Tap to Pay (per transaction) |

```
 Browser (React + Vite + Tailwind, hosted on Appwrite Sites)
   │  Appwrite Web SDK (login session)
   ├──► Appwrite Database ── sites · products · orders · customers
   ├──► Appwrite Function "site-ops" (Python) ── Cloudflare · Appwrite Sites · Search Console · GA4 · crawler
   └──► PageSpeed Insights API (called directly, it's public)
```

API tokens only live on the Python function, never in the browser. The function only answers signed-in members of the `admins` team.

## Try it now (demo mode)

```bash
npm install
npm run dev
```

With no `VITE_APPWRITE_PROJECT_ID` set, the app runs on sample data for two stores, saved in your browser. Reset it under **Store settings**.

## Your setup: Yancey at realniggafoods.com

**realniggafoods.com hosts Yancey itself**, the way shopify.com hosts Shopify. You sign in there and see all of your websites as **stores**. Each store has its own **Store settings**, where you add or change its URL; a store can be created before it has one.

Everything runs on **Appwrite** (database, login, files, functions and hosting) plus **Cloudflare** (DNS). The domain is already on Cloudflare, so there's no Namecheap step:

1. **Host the dashboard on Appwrite Sites:** run `appwrite push sites` (the `yancey` site in `appwrite.json`: Vite, static, `npm run build`, output `dist`, fallback `index.html`). Or in the console use *Sites → Create site → Connect Git repository → this repo* with the same settings, which redeploys on every push. Add the `VITE_*` variables from `.env.example` under the site's *Settings → Environment variables*.
2. **Add the domain:** *Sites → yancey → Domains → Add domain* → `realniggafoods.com` (and `www.realniggafoods.com`). Appwrite shows the DNS record to create.
3. **Cloudflare → realniggafoods.com → DNS:** create the records Appwrite shows. Use a `CNAME` at the root, which Cloudflare flattens. Set them to **DNS only** (grey cloud) so Appwrite can issue the HTTPS certificate. Leave the MX, SPF, DMARC and Google verification records alone.
4. **Appwrite → Overview → Platforms:** add Web platforms for `realniggafoods.com`, `www.realniggafoods.com` and `localhost`.
5. Open https://realniggafoods.com, sign in, then **Add store** for each website and give each its URL under **Store settings**.

**Stores hosted on Appwrite Sites, too:** copy the CNAME target Appwrite shows into `APPWRITE_SITES_CNAME_TARGET` on the `site-ops` function. After that, each store's **Domain & DNS → Point to Appwrite Sites** adds the store's domain and `www` to its Appwrite site and creates the DNS-only CNAMEs in Cloudflare in one click.

Store emails (receipts, campaigns) are sent from each store's own domain, never from realniggafoods.com.

### Live configuration (as set up)

| Piece | Value |
| --- | --- |
| Appwrite project | `6afd3365001c9a7ecfc6` at `https://nyc.cloud.appwrite.io/v1` (free plan) |
| Dashboard | Appwrite site `6afd3429003b9012de47`, deploys from `main`, serving `realniggafoods.com` and `www.realniggafoods.com` |
| Functions | `site-ops` (admin-only, runs automations hourly) and `checkout` (public, at `https://checkout.realniggafoods.com`), both deploying from `main` |
| DNS (Cloudflare) | `@`, `www` and `checkout` are `CNAME appwrite.network` (DNS only); a CAA record lets Appwrite issue certificates; DMARC, SPF and Google verification are kept |
| Already set | site `VITE_*` variables, `ADMIN_TEAM_ID`, `APPWRITE_SITES_CNAME_TARGET`, `UNSUBSCRIBE_SECRET` (both functions), `CHECKOUT_PUBLIC_URL` |
| Still to add | `CLOUDFLARE_API_TOKEN`, `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` (site-ops); `RESEND_API_KEY`, Stripe and PayPal keys (both); `STRIPE_WEBHOOK_SECRET` (checkout); `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (both, for digital downloads); `DOWNLOAD_LINK_SECRET` (both: 32+ random characters that sign download links) |

Free-plan limits that shaped this: 2 functions, no cron (hourly interval instead), and 3 web platforms.

### MoonBear storefront: search engines, old URLs and analytics

- **Sitemap:** the Worker builds `https://moonbear.shop/sitemap.xml` from the catalog; `robots.txt` points to it. Submit it once in Search Console.
- **Old Shopify URLs:** renamed products and posts are rows in **Content → URL redirects**. URL *shapes* (`/blogs/blog/…`, `/product/…`, `/category/…`, `/en-ca/…`, `/cdn/shop/…` images) are handled by `legacyTarget` and `shopifyFile` in `storefront/worker.js`.
- **Images:** the engine asks for `/files/files/<id>/preview?width=400|800|1600`; the Worker makes each size once and keeps it in R2 under `resized/`.
- **GA4 events:** `page_view` (sent after the final title is set), `view_item`, `add_to_cart`, `begin_checkout`, `purchase`, `generate_lead` and `free_download` (free products), `search`, `page_not_found` (with `missing_path` and `came_from`).
- **Landing pages and waitlists:** a page whose content starts with `<div class="landing">` is shown full width with its own headline. Inside it, `<form data-waitlist="lunar-studio">` signs people up through the checkout function's `/waitlist` route: they become subscribers tagged `waitlist:lunar-studio` and get one confirmation email. Add new lists to `WAITLISTS` in `checkout/src/main.py`. To email only that list, pick the *Lunar Studio waitlist* audience in Campaigns.
- **Deploy order:** the Worker first (`cd storefront && npx wrangler deploy`), then merge to `main`, which ships the engine.

## Going live

### 1. Appwrite (database + login)
1. Create a project at [cloud.appwrite.io](https://cloud.appwrite.io). Under **Overview → Integrations → Platforms** add a **Web** platform for `localhost` and your dashboard's domain (`realniggafoods.com`).
2. Create an API key (**Overview → Integrations → API keys**) with the `databases`, `tables`, `teams` and `users` scopes, then run:
   ```bash
   pip install -r appwrite/requirements.txt
   APPWRITE_ENDPOINT=https://<region>.cloud.appwrite.io/v1 APPWRITE_PROJECT_ID=... APPWRITE_API_KEY=... \
   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-strong-password' python appwrite/setup.py
   ```
   This creates the tables and your login, and is safe to re-run. Then turn off public sign-ups under **Auth → Security** if you like (logins are created by you anyway).
3. Copy `.env.example` to `.env` and fill in the endpoint and project ID.

### 2. The Python functions (`site-ops` and `checkout`)

`python appwrite/deploy_functions.py` creates both from `appwrite.json`. Set `GIT_INSTALLATION_ID` and `GIT_REPOSITORY_ID` (from your site's Git settings) so they redeploy on every push.
Deploy it with the Appwrite CLI (`npm i -g appwrite-cli`, `appwrite login`, set `projectId` in `appwrite.json`, then `appwrite push functions`), or connect this repo in the console (**Functions → Create → Git**, runtime Python 3.12, root `appwrite/functions/site-ops`, entrypoint `src/main.py`, build command `pip install -r requirements.txt`, execute access `team:admins`, scope `teams.read`).

Set these function environment variables:

| Variable | Where to get it |
| --- | --- |
| `ADMIN_TEAM_ID` | `admins` (created by setup.py) |
| `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens → custom token with **Zone:Read, DNS:Edit, Cache Purge:Purge** for all zones (add **Zone:Edit** if you want "Add to Cloudflare") |
| `CLOUDFLARE_ACCOUNT_ID` | Only needed for "Add to Cloudflare"; shown on your Cloudflare dashboard sidebar |
| `APPWRITE_SITES_CNAME_TARGET` | The CNAME value Appwrite shows under *Sites → (site) → Domains → Add domain* |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | See below: lets each store connect its own Google account |
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | Optional, for SEO → Competitors, search volumes and related searches: the API login and password from [app.dataforseo.com](https://app.dataforseo.com). Paid per look-up; nothing runs on a schedule. Saved keywords need the `keywords` table, so re-run `setup.py` on older installs |

**Google (free): each store connects its own Google account.** Set this up once:
1. In [Google Cloud console](https://console.cloud.google.com), create a project and enable the **Google Search Console API**, **Google Analytics Data API** and **Google Analytics Admin API**.
2. Under **OAuth consent screen**, choose *External* and add yourself as the contact. Then click **Publish app** ("In production"). In *Testing* mode Google expires the connection every 7 days. For your own stores, the "unverified app" notice Google shows is fine; just click *Continue*.
3. Under **Credentials → Create credentials → OAuth client ID**, choose *Web application* and add the authorized redirect URI `https://realniggafoods.com/oauth/google` (plus `http://localhost:5173/oauth/google` for local development).
4. Put the client ID and secret on the `site-ops` function as `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` (mark the secret as *secret*), then redeploy it.
5. In Yancey, open each store's **Store settings → Connections → Connect Google account**, sign in with the account that owns that site's Analytics and Search Console, then pick its GA4 property and Search Console site from the lists.

Refresh tokens live in the `connections` table, which has no client permissions, so only `site-ops` can read them. Disconnecting revokes access at Google. Optionally, `GOOGLE_SERVICE_ACCOUNT_JSON` still works as a shared fallback for stores that don't connect an account.

### 3. Each store's domain → Cloudflare → Appwrite Sites
1. In Yancey, **Your stores → Add store**, then under **Store settings → Store URL** add the domain and click **Add to Cloudflare** (or **Find by domain** if it's already there).
2. If the domain is registered at Namecheap: **Domain List → Manage → Nameservers → Custom DNS**, and enter the two Cloudflare nameservers Yancey shows. Activation usually takes under an hour.
3. Pick the store's Appwrite site under **Connections**, then on **Domain & DNS** click **Point to Appwrite Sites**.

### 4. Host the dashboard on Appwrite Sites
`appwrite push sites` deploys the `yancey` site from `appwrite.json`. Or connect this repo under *Sites → Create site* so it redeploys on every push. Add the `VITE_*` variables from `.env.example` under the site's *Settings → Environment variables*, and add its domain as a Web platform in Appwrite. See "Your setup" above for realniggafoods.com.

## Taking payments: Stripe, Apple Pay, Google Pay, PayPal

```
 Storefront (yancey.js)                     checkout function (Python, public)            Stripe / PayPal
   cart ──► /stripe/session or /paypal/create ──► reprices the cart from Appwrite ──► hosted payment page
   ◄────────────────── redirect back to your success page ◄──────────────────────────────┘
   Stripe: webhook ──► /stripe/webhook (signature checked) ──┐
   PayPal: success page ──► /paypal/capture ─────────────────┴──► order + customer created, stock reduced
```

- **Stripe Checkout** covers cards, **Apple Pay** and **Google Pay** on one hosted page. Turn the wallets on in Stripe → Settings → Payment methods. Because the page is on Stripe's domain, there's no Apple Pay domain verification to do.
- **PayPal** uses the Orders v2 API with redirect-and-capture.
- Prices, stock, currency and the redirect domain are always checked on the server. Each order's ID is the checkout's ID, so a repeated webhook, capture or page reload can never create a second order.
- **Refunds:** the Refund button on an order sends the refund through Stripe or PayPal.

### Set up
1. **Run `python appwrite/setup.py` again.** It adds the `checkouts` table and the payment columns on orders.
2. **Deploy the `checkout` function** (`appwrite push functions`, or connect it in the console: root `appwrite/functions/checkout`, entrypoint `src/main.py`, execute access **Any**, scopes `rows.read` and `rows.write`). Set:

   | Variable | Where to get it |
   | --- | --- |
   | `UNSUBSCRIBE_SECRET` | Any long random string (same value on `site-ops`) |
   | `STRIPE_SECRET_KEY` | Stripe → Developers → API keys (start with `sk_test_…`) |
   | `STRIPE_WEBHOOK_SECRET` | Stripe → Developers → Webhooks → Add endpoint `https://<checkout function domain>/stripe/webhook`, events `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `checkout.session.expired`. Copy the `whsec_…` value. Each endpoint has its own secret: if more than one points at the webhook URL, put all of them here, comma-separated. |
   | `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | [developer.paypal.com](https://developer.paypal.com) → Apps & Credentials |
   | `PAYPAL_ENV` | `sandbox` while testing, `live` when you launch |
   | `SHIP_TO_COUNTRIES` | Optional, e.g. `US,CA`. Asks buyers for a shipping address. |
   | `ALLOWED_RETURN_HOSTS` | Optional extra hostnames allowed as success or cancel URLs |

   The function's domain is shown under the function's **Domains** tab in Appwrite.
3. **Enable refunds from the dashboard:** set `STRIPE_SECRET_KEY`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` and `PAYPAL_ENV` on the `site-ops` function too.
4. **On each storefront:** add the site's domain as a Web platform in Appwrite, then paste the snippet from **Store settings → Sell on your site**. `examples/storefront.html` is a complete starter page with a product grid, cart, and Stripe and PayPal buttons.

```js
await Yancey.products();                 // active products for this site
Yancey.cart.add(productId);              // cart lives in localStorage; listen for "yancey:cart"
await Yancey.checkout("stripe");         // or "paypal", which redirects to pay
const order = await Yancey.handleReturn(); // on your success page: confirms PayPal and clears the cart
```

**Test before launching:** use Stripe test mode (card `4242 4242 4242 4242`) and a PayPal sandbox buyer account. Then switch to live keys and `PAYPAL_ENV=live`.

## Email (receipts, order alerts, shipping notices)

Email is a setup step for each site (**Store settings → Email**, also linked from the checklist on the store's Home). **Nothing is sent until it's finished:**

1. **Your email:** where new-order alerts go and where customers' replies land. It's pre-filled from your login, but you must confirm it.
2. **Verify your domain:** Yancey registers the store's domain with [Resend](https://resend.com) (free: 3,000 emails/month, 100/day) and adds the DKIM/SPF records to Cloudflare for you. These go on `resend._domainkey` and `send.` subdomains, so your existing mailbox records (MX at the root) aren't touched.
3. **Test and choose:** send yourself a test, then toggle receipts, new-order alerts and shipping emails.

Setup: create a Resend account, make an API key with **Full access** (it needs to add domains), and set `RESEND_API_KEY` on **both** the `site-ops` and `checkout` functions. Then re-run `python appwrite/setup.py` to add the email columns.

`emails.py` exists in both function folders because each Appwrite function deploys on its own. Keep the two copies identical.

## Marketing email, discounts, files

- **Who gets marketing email:** only customers with **Subscribed** ticked, either opted in at checkout (`acceptsMarketing`) or set by you on the Customers page. Every campaign must include an `{{unsubscribe_url}}` link. Each recipient gets a signed one-click unsubscribe link plus a `List-Unsubscribe` header.
- **Function settings:**
  - Set `UNSUBSCRIBE_SECRET` (any long random string) on **both** functions.
  - Set `CHECKOUT_PUBLIC_URL` (the checkout function's domain) on `site-ops`.
  - Resend's free plan sends **100 emails a day**; the campaign screen warns you above that.
- **Discounts:** checked server-side at checkout. Stripe receives a one-off coupon for the exact amount, and PayPal gets a discount breakdown. Storefronts can preview codes with `Yancey.discount(code)`.
- **Files:** `setup.py` creates a public-read `files` bucket. Uploads appear in the email designer's image picker.
- **Cart recovery:** abandoned carts come from expired Stripe sessions (enable the `checkout.session.expired` webhook event) and from unpaid carts older than an hour. The reminder email links back with `?yancey_cart=…`, and `yancey.js` restores the cart from it.

Re-run `python appwrite/setup.py` after pulling: it adds the new tables (collections, discounts, segments, templates, campaigns), the new columns and the bucket.

## Digital downloads (private Cloudflare R2)

Download files for digital products are **not** in Appwrite Storage: the free plan allows one bucket, and `files` is public read.
They live in a private Cloudflare R2 bucket. A product (or a variant) stores only a file ID; the object is `<siteId>/<fileId>`.
Uploads go browser → R2 through a 15-minute presigned PUT signed by `site-ops` (admins only). Customers only ever get a
file through the checkout function's signed, expiring download link, which redirects to a presigned GET that lasts minutes.

One-time setup in the Cloudflare dashboard (account `7158a805…`):

1. **R2 → Create bucket** `sellify-deliverables`. Leave public access off: no r2.dev URL, no custom domain.
2. Bucket → **Settings → CORS policy**, so the dashboard can upload:
   ```json
   [{ "AllowedOrigins": ["https://realniggafoods.com", "https://www.realniggafoods.com"],
      "AllowedMethods": ["PUT"], "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
   ```
3. **R2 → Manage API tokens → Create API token**: *Object Read & Write*, applied to `sellify-deliverables` only.
4. In Appwrite, on **both** `site-ops` and `checkout` (Functions → Settings → Environment variables), add
   `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (from step 3) and `R2_BUCKET=sellify-deliverables`,
   then redeploy. These are secrets: never paste them in chat, code or git.

Optional: `DELIVERABLES_MAX_BYTES` caps upload size (default 5 GB, R2's single-upload limit).

**Download links.** After a paid order, the checkout function creates one `downloads` row per digital line item
(a product with a download file, or one that doesn't track stock) and signs a link with `DOWNLOAD_LINK_SECRET`:
7 days, 5 downloads. `GET /download?token=…` shows a confirmation page, so email link scanners can't use up downloads,
and the button uses one download and redirects to a 5-minute private R2 URL. Expired, used-up, replaced, refunded or
tampered links get 410/403 and never the file. Add **`charge.refunded`** to the Stripe webhook's events so refunds made
in Stripe also revoke links. Tests: `python appwrite/tests/test_downloads.py`.

## Bundles and All access

A product becomes a bundle under **Products → (product) → Bundle**:

- **Choose products:** search and add any number of products (`products.bundleProductIds`, a JSON list). A bundle inside a
  bundle counts as its products; repeats are delivered once. A product with no file yet shows as "coming soon" until it has one.
- **All access** (`products.bundleAll`): every active or unlisted product with a download file, other bundles excluded. It is
  worked out each time the buyer looks, so products added (or given a file) later appear in their account automatically.

After a paid order, a bundle line gets one `downloads` row per included product (`bundleId` = the bundle), each with the
usual signed link, limit and refund revocation. A bundle can also keep a file of its own, which is delivered as well.
The receipt shows a bundle as one line ("All access · 26 files") that opens the order's downloads page, and says the bundle
stays in the buyer's account. The thank-you page and **Account** list each file under the bundle, with a search box for long
bundles. The account page renews expired links in one bulk write. Tests: `python appwrite/tests/test_bundles.py`.

## Automations and product feeds

- **Automations** (`appwrite/functions/site-ops/src/automations.py`): the `site-ops` function runs every hour (`"interval": 60` in `appwrite.json`; the free plan allows hourly or longer, and cron needs a paid plan), and those scheduled runs send due automation emails. This keeps Yancey within Appwrite's free plan of 2 functions.
  - **Abandoned-cart reminder:** unpaid checkouts with an email, after N hours, within 7 days. Sent once, and skipped if the customer has bought since.
  - **Welcome email:** new subscribers, sent once.
  - **Win-back email:** subscribers whose last order is older than N days; once per gap between orders.
  - **Settings:** each one is switched on per site under **Marketing → Automations**, which also has *Preview due emails* (a dry run) and *Run now*. These use `site-ops`' `RESEND_API_KEY`, `UNSUBSCRIBE_SECRET`, `CHECKOUT_PUBLIC_URL` and optionally `AUTOMATION_MAX_PER_RUN` (default 50).
- **Product feed:** the checkout function serves `/feed.xml?site=<id>` in Google Merchant Center format, which TikTok, Pinterest and Meta also accept. Set `VITE_CHECKOUT_PUBLIC_URL` so the dashboard can show the URL. Set each site's product page path under **Sales channels → Google & YouTube**. Products without an image are left out, because Google requires one.
- **Shared code:** `appwrite/shared/` is the single source for code used by several functions. Run `python appwrite/sync_shared.py` after editing it, and `--check` before deploying.

## Storefront themes (MoonBear)

**Online store → Themes** shows a store's current theme with a live preview (desktop or phone, any page) using that store's own products, the theme library, and the theme's product templates with the products that use each. **Publish** makes a theme the store's current theme (`sites.themeId`). Each product picks its design under **Products → (product) → Page design** (`products.templateSuffix`, same idea as Shopify's template suffix; an unknown suffix falls back to the default product page).

- **Theme editor:** **Themes → Customize** opens the store's current design on the real page. Drag sections and blocks from **Add**, or move what's there on the page or in the list; double-click text to type; undo, hide, duplicate or delete anything; change the header, footer, colors and fonts; switch between desktop and phone; **+** beside the page menu copies a product page into a new design. Changes save as a draft by themselves, and shoppers see nothing until **Publish**.
  - **Storage:** one row per changed file (`theme`, `index`, `product`, `product.<suffix>`) and store: drafts in `theme_drafts` (team only), published ones in `theme_designs` (public read). No row means the theme's own file is used, so *Restore this page's original design* removes the row.
  - **Live store:** the Worker serves a published design in place of the theme's file, cached for 60 seconds. Code: `src/pages/theme/` (dashboard), `public/themes/engine/editor.js` (inside the page).
  - **Setup:** run `python appwrite/setup.py` for the two tables, then redeploy the Worker in `storefront/`.
- **Writing text:** product and collection descriptions, pages, posts and theme text use one editor (`src/components/RichTextEditor.tsx`) with headings, lists, links, pictures, videos, buttons, columns, questions, tables and highlighted boxes. It saves HTML and keeps markup it doesn't know; the `<>` button shows the HTML.
- **Themes are folders** in `public/themes/<id>/`: `theme.json` (logo, fonts, color schemes, header menu, footer), `templates/index.json`, `templates/product.json`, `templates/product.<suffix>.json`, and `store.json` (Appwrite endpoint, project and store id used when the theme runs on the store's own domain). `public/themes/engine/` draws any theme: sections (hero, marquee, layout groups, product list, collection pills/icons, layered slideshow, blog posts, FAQ accordions, main product, recommendations, slideshow, before/after) plus header, mega menu, cart drawer, search and checkout through `yancey.js`. Routes: `/`, `/products/<handle>`, `/collections/<handle>`, `/cart`.
- **MoonBear** (`public/themes/moonbear`) is rebuilt from moonbear.shop (the Shopify theme export of April 14, 2026): the home page and all 13 custom product templates (CINEFILM, Replica 2, Replica 3, Halation, Complete Access, Title Presets bundle 2026, ShotClub AI, Palette, Dream-er 2, Invoice, Best sellers, Analogue FX and the default), with the same fonts (Inter, Geist Mono), color schemes, layout values and content. It is the MoonBear store's current theme.
- **How it was imported:** `scripts/horizon_import.py` turns a page's rendered HTML into a template (`curl https://moonbear.shop/products/<handle> > page.html`, plus `<handle>.js` for the product's own title, description and images). It keeps the merchant's content and layout values, not Shopify's theme code; the store's own custom sections (ShotClub, before/after, AI blocks) keep their markup and styles. Re-run it after changing a page on Shopify.
- **Going live on the store's domain:** `python scripts/build_storefront.py moonbear dist-storefront/moonbear` writes a standalone site. Host it on Appwrite Sites (static, fallback file `index.html`), add the domain as a Web platform in Appwrite, then point the domain at it.
- **Media:** every theme image and video is in Appwrite Storage (`files` bucket, now allowing files up to 50 MB for the videos). After importing another Shopify page, run `python scripts/theme_media.py public/themes/<id>` with `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID` and `APPWRITE_API_KEY` set: it uploads any Shopify media the theme references (re-runs skip files already there) and rewrites the links.

## Moving from Shopify: Import data

Each store has **Import data** (sidebar, and the Import buttons on Products and Customers). Drop in Shopify exports: *Products → Export*, *Customers → Export*, *Orders → Export*, choosing "All" and CSV. Zips from Shopify's email are fine too. Yancey recognises each file, shows what's in it, and imports in the right order (products → customers → orders).

- **Safe to repeat / always latest:** products are matched by **handle**, customers by **email** (or Shopify ID if there's no email), and orders by **Shopify order ID**. Every record has a stable ID, and rows are written with Appwrite's bulk upsert, so uploading the same or a newer export updates existing records to the latest data. Nothing is duplicated.
- **Email subscribers:** "Accepts Email Marketing" becomes the customer's subscribed flag. A customers file can go into **several stores at once**, optionally **subscribers only**. Anyone who unsubscribed through Yancey (email link, or unticked on the Customers page) is **never re-subscribed** by an import.
- **Kept from Shopify:**
  - **Products:** variants with their own prices, SKUs and stock; every image; tags; vendor and type; SEO title and description; the "unlisted" status; and whether stock is tracked (digital products aren't).
  - **Orders:** original order numbers (new orders continue after the highest), original dates, line items linked to products and variants, subtotal, discounts, shipping, tax, refunds, cancellations, billing address and tags.
  - **Customers:** names, phone, default address, tags, SMS consent, order count and amount spent.
- **No side effects:** imports never send email or change stock.
- **Images:** step 3, "Copy images off Shopify", moves every product, variant and description image from Shopify's CDN into Appwrite Storage, in resumable ~20-second batches. Re-imports keep the copied images.

## Keeping your Shopify URLs (products, collections, blogs, pages)

Storefronts use **Shopify's paths**, so every old link, bookmark and Google result keeps working after the move:

| Shopify URL | Yancey | Storefront call |
| --- | --- | --- |
| `/products/{handle}` (also `/collections/{c}/products/{handle}`) | product handle (kept by the import) | `Yancey.product(handle)` |
| `/collections/{handle}`, `/collections/all` | collection handle | `Yancey.collection(handle)` |
| `/pages/{handle}` | **Content → Pages** | `Yancey.page(handle)` |
| `/blogs/{blog}`, `/blogs/{blog}/tagged/{tag}` | **Content → Blog posts** | `Yancey.blog(blog, { tag })` |
| `/blogs/{blog}/{handle}` | **Content → Blog posts** | `Yancey.article(blog, handle)` |
| anything that moved | **Content → URL redirects** | `Yancey.redirect()` |

`Yancey.route(location.pathname)` tells a storefront which of these a URL is, and `Yancey.urls.product(p)` (and `.collection`, `.page`, `.blog`, `.article`) builds links. Shopping feeds link to `/products/{handle}` too.

- **Check every URL:** *Content → URL redirects → Check against your Shopify store* reads the Shopify store's public sitemap (products, collections, pages, blogs, posts) and shows which URLs are served on the same path, redirected, or missing. Missing ones get a suggested redirect (the parent listing, as Shopify does), one by one or all at once.
- **Blog posts and pages:** *Import from Shopify* on each page copies them with their handles, dates, authors and SEO text. Links inside them that point at the Shopify domain become relative (`/products/…`), so they follow the store to its new domain. Pages always import in full. Shopify's public blog feed only lists each blog's **latest 30 posts**, so for older posts (and tags, images and SEO titles) set `SHOPIFY_ADMIN_TOKEN` on `site-ops`: Shopify admin → Settings → Apps → Develop apps → Create an app → Admin API scopes `read_content` and `read_online_store_navigation` → Install → copy the Admin API access token.
- **Redirects:** with the token, *Import Shopify's redirects* copies them all. Without it, export them in Shopify (Online Store → Navigation → URL redirects → Export) and use *Import CSV* there, or drop the file on **Import data**.
- **Handle changes:** editing a product, collection, post or page handle offers to redirect the old URL (on by default), as Shopify does. Redirects that pointed at the old URL are updated so there are no chains.
- **Real 301s:** `Yancey.redirect()` runs in the browser. For redirects that search engines see before the page loads, download **Cloudflare CSV** and upload it under Cloudflare → Rules → Bulk Redirects (free up to 10,000 URLs). If the store also changes domain, add one Cloudflare redirect rule from the old domain to the new one that keeps the path.

Re-run `python appwrite/setup.py` after pulling: it adds the `redirects`, `articles` and `pages` tables and the `shopifyDomain` store column.

## Finance

Each store's **Finance** page shows that store's sales, refunds, discounts, net and split by payment method. These come from Yancey's own orders, with a 30-day, 90-day or 1-year view and **Export for accountant** (CSV). Below that, **Payment accounts** shows your Stripe and PayPal balances, fees, refunds and recent payouts. Those are read-only, come from the processors, and are shared by every store that uses the account. They appear once `STRIPE_SECRET_KEY` / `PAYPAL_CLIENT_ID` + `PAYPAL_CLIENT_SECRET` are set on `site-ops`. PayPal's figures need the *Transaction search* permission on the PayPal app.

## Project layout
```
src/                       React dashboard
  lib/nav.ts               sidebar sections, sub-pages and the "planned" roadmap
  lib/segments.ts          segment rules engine
  lib/urls.ts              Shopify-style storefront paths, redirect path normalising
  lib/data.ts              data layer (Appwrite or demo) + calls to the Python function
  lib/demo.ts              sample data and mocked integration responses
  pages/                   one file per screen
  pages/theme/             drag-and-drop theme editor
public/yancey.js          storefront cart + checkout script (served by the dashboard)
public/themes/engine/      storefront theme engine (renders a theme's JSON templates)
public/themes/moonbear/    the MoonBear theme (moonbear.shop rebuilt)
scripts/horizon_import.py  converts a live Shopify page into a theme template
scripts/build_storefront.py packages a theme for a store's own domain
scripts/theme_media.py     moves a theme's Shopify images and videos into Appwrite Storage
examples/storefront.html   starter storefront page
appwrite/setup.py          creates the database schema, team and admin user
appwrite/shared/           code shared by functions (sync with appwrite/sync_shared.py)
appwrite/functions/site-ops/src/automations.py   scheduled cart / welcome / win-back emails
appwrite/functions/checkout/src/
  main.py                  public checkout routes + Stripe webhook
  payments.py              Stripe Checkout and PayPal Orders v2
  store.py                 cart pricing, idempotent order creation
appwrite/functions/site-ops/src/
  main.py                  router, auth check, Cloudflare + Appwrite Sites hosting
  shopify_urls.py          Shopify URL check, blog/page import, redirect import
  google_apis.py           Search Console + GA4
  crawler.py               SEO crawler
```
