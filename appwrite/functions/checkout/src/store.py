"""Appwrite database access for the checkout function (uses the function's dynamic API key)."""
import datetime as dt
import hashlib
import json
import os

from appwrite.client import Client
from appwrite.exception import AppwriteException
from appwrite.id import ID
from appwrite.query import Query
from appwrite.services.tables_db import TablesDB

import downloads as dl
from errors import HttpError

DB = os.environ.get("APPWRITE_DATABASE_ID", "yancey")


def a(obj, key):
    """Read a field from an SDK model or a dict (row data lives under .data on models)."""
    if isinstance(obj, dict):
        return obj.get(key)
    data = getattr(obj, "data", None)
    if isinstance(data, dict) and key in data:
        return data[key]
    return getattr(obj, key.lstrip("$"), None)


def _variants(p):
    v = a(p, "variants")
    if isinstance(v, str):
        try:
            v = json.loads(v)
        except ValueError:
            v = []
    return v if isinstance(v, list) else []


def bundle_ids(p):
    """The product IDs a bundle includes (products.bundleProductIds holds a JSON list)."""
    v = a(p, "bundleProductIds")
    if isinstance(v, str):
        try:
            v = json.loads(v)
        except ValueError:
            v = []
    return [str(x) for x in v if x] if isinstance(v, list) else []


def is_bundle(p):
    """A bundle delivers other products: a chosen list, or every product in the store (bundleAll, "All access")."""
    return a(p, "bundleAll") is True or bool(bundle_ids(p))


BUYABLE = ("active", "unlisted")


class Store:
    def __init__(self, api_key):
        client = (Client().set_endpoint(os.environ["APPWRITE_FUNCTION_API_ENDPOINT"])
                  .set_project(os.environ["APPWRITE_FUNCTION_PROJECT_ID"]).set_key(api_key))
        self.db = TablesDB(client)

    # ------------------------------------------------------------- reads
    def site(self, site_id):
        try:
            return self.db.get_row(DB, "sites", site_id)
        except AppwriteException:
            raise HttpError("Unknown store", 404)

    def branding_logo(self, site_id):
        """The store's logo URL (admin: Content -> Branding), or None."""
        try:
            rows = self.db.list_rows(DB, "branding", queries=[Query.equal("siteId", site_id), Query.limit(1)]).rows
        except Exception:  # noqa: BLE001
            return None
        return (a(rows[0], "logo") or None) if rows else None

    def email_template(self, site_id, kind):
        """The store's own design for an order email (saved from the admin), or None to use the built-in one."""
        try:
            rows = self.db.list_rows(DB, "templates", queries=[Query.equal("siteId", site_id), Query.equal("kind", kind), Query.limit(1)]).rows
        except Exception:  # noqa: BLE001 - e.g. the table has no `kind` column yet
            return None
        return {"subject": a(rows[0], "subject"), "html": a(rows[0], "html")} if rows and a(rows[0], "html") else None

    def products(self, site_id, ids):
        rows = self.db.list_rows(DB, "products", queries=[Query.equal("siteId", site_id), Query.equal("$id", list(ids)), Query.limit(100)])
        return {a(r, "$id"): r for r in rows.rows}

    def site_products(self, site_id):
        """Every product of a store, {id: row} (paged: a catalog can be larger than one page)."""
        out, last = {}, None
        while True:
            q = [Query.equal("siteId", site_id), Query.limit(100)] + ([Query.cursor_after(last)] if last else [])
            rows = self.db.list_rows(DB, "products", queries=q).rows
            for r in rows:
                out[a(r, "$id")] = r
            if len(rows) < 100:
                return out
            last = a(rows[-1], "$id")

    def checkout(self, checkout_id):
        try:
            return self.db.get_row(DB, "checkouts", checkout_id)
        except AppwriteException:
            raise HttpError("Unknown checkout", 404)

    # ------------------------------------------------------------- cart -> priced line items (never trust client prices)
    def price_cart(self, site_id, items, code=None):
        if not isinstance(items, list) or not items or len(items) > 50:
            raise HttpError("Cart is empty")
        qty = {}
        for it in items:
            pid, q = str(it.get("productId", "")), int(it.get("quantity", 1))
            vid = str(it.get("variantId") or "") or None
            if not pid or q < 1 or q > 100:
                raise HttpError("Invalid cart item")
            qty[(pid, vid)] = qty.get((pid, vid), 0) + q
        products = self.products(site_id, {pid for pid, _ in qty})
        lines = []
        for (pid, vid), q in qty.items():
            p = products.get(pid)
            if not p or a(p, "status") not in ("active", "unlisted"):  # unlisted = hidden from lists, still buyable by link
                raise HttpError("A product in your cart is no longer available", 409)
            variants = _variants(p)
            v = None
            if variants:
                v = next((x for x in variants if x.get("id") == vid), None) if vid else (variants[0] if len(variants) == 1 else None)
                if v is None:
                    raise HttpError(f"Choose an option for {a(p, 'title')}" if not vid else f"That option of {a(p, 'title')} is no longer available", 409)
            tracked = a(p, "tracksInventory") is not False
            stock = (v.get("inventory", 0) if v else a(p, "inventory")) or 0
            if tracked and stock < q:
                raise HttpError(f"Only {max(0, stock)} of {a(p, 'title')} left in stock", 409)
            price = float(v["price"]) if v else float(a(p, "price"))
            title = a(p, "title") + (f" - {a(p, 'subtitle')}" if a(p, "subtitle") else "") + (f" - {v['title']}" if v and v.get("title") and v["title"] != "Default Title" else "")
            lines.append({"productId": pid, "variantId": v["id"] if v else None, "title": title, "quantity": q, "price": round(price, 2),
                          "imageUrl": (v or {}).get("image") or a(p, "imageUrl") or None, "tracked": tracked})
        subtotal = round(sum(l["price"] * l["quantity"] for l in lines), 2)
        discount = self.discount(site_id, code, subtotal) if code else None
        total = round(subtotal - (discount["amount"] if discount else 0), 2)
        total = max(total, 0.0)  # a free product or a 100% code: the route sends these to the free checkout
        return {"lines": lines, "subtotal": subtotal, "discount": discount, "total": total}

    def discount(self, site_id, code, subtotal):
        """Validate a discount code server-side. Returns {id, code, amount} or raises a friendly error."""
        code = str(code).strip().upper()
        rows = self.db.list_rows(DB, "discounts", queries=[Query.equal("siteId", site_id), Query.equal("code", code), Query.limit(1)]).rows
        d = rows[0] if rows else None
        now = dt.datetime.now(dt.timezone.utc)
        when = lambda v: dt.datetime.fromisoformat(str(v).replace("Z", "+00:00")) if v else None
        if not d or not a(d, "active"):
            raise HttpError(f"{code} isn't a valid discount code", 404)
        starts, ends = when(a(d, "startsAt")), when(a(d, "endsAt"))
        if (starts and starts > now) or (ends and ends < now):
            raise HttpError(f"{code} isn't active right now", 409)
        if a(d, "usageLimit") and (a(d, "usedCount") or 0) >= a(d, "usageLimit"):
            raise HttpError(f"{code} has been fully used", 409)
        if a(d, "minSubtotal") and subtotal < float(a(d, "minSubtotal")):
            raise HttpError(f"{code} needs an order of at least {float(a(d, 'minSubtotal')):.2f}", 409)
        value = float(a(d, "value"))
        amount = round(subtotal * value / 100, 2) if a(d, "type") == "percent" else min(value, subtotal)
        return {"id": a(d, "$id"), "code": code, "amount": round(amount, 2)}

    # ------------------------------------------------------------- writes
    def create_checkout(self, site_id, provider, cart, currency, email=None, accepts_marketing=False):
        d = cart["discount"] or {}
        row = self.db.create_row(DB, "checkouts", ID.unique(), {
            "siteId": site_id, "provider": provider, "items": json.dumps(cart["lines"]), "total": cart["total"],
            "currency": currency, "status": "open", "email": email or None, "acceptsMarketing": bool(accepts_marketing),
            "discountCode": d.get("code"), "discountId": d.get("id"), "discountAmount": d.get("amount")})
        return a(row, "$id")

    def set_checkout_ref(self, checkout_id, ref):
        self.db.update_row(DB, "checkouts", checkout_id, {"providerRef": ref})

    def expire_checkout(self, checkout_id, email=None):
        co = self.checkout(checkout_id)
        if a(co, "status") == "open":
            patch = {"status": "expired"}
            if email and not a(co, "email"):
                patch["email"] = email.strip().lower()
            self.db.update_row(DB, "checkouts", checkout_id, patch)

    def join_waitlist(self, site_id, email, name):
        """Add an email to a waitlist: a subscribed customer tagged waitlist:<name>. -> (customer ID, newly joined?)"""
        tag = f"waitlist:{name}"
        found = self.db.list_rows(DB, "customers", queries=[Query.equal("siteId", site_id), Query.equal("email", email), Query.limit(1)])
        if not found.rows:
            c = self.db.create_row(DB, "customers", ID.unique(), {"siteId": site_id, "name": email.split("@")[0][:128], "email": email,
                                                                 "acceptsMarketing": True, "tags": json.dumps([tag]), "source": "waitlist"})
            return a(c, "$id"), True
        c = found.rows[0]
        raw = a(c, "tags")
        try:
            tags = raw if isinstance(raw, list) else json.loads(raw or "[]")
        except ValueError:
            tags = []
        tags = tags if isinstance(tags, list) else []
        joined = tag not in tags
        if joined or not a(c, "acceptsMarketing"):   # the form says it subscribes, so joining again after unsubscribing counts
            self.db.update_row(DB, "customers", a(c, "$id"), {"acceptsMarketing": True, "unsubscribedAt": None,
                                                              "tags": json.dumps(tags + [tag] if joined else tags)})
        return a(c, "$id"), joined

    def unsubscribe(self, site_id, customer_id):
        try:
            c = self.db.get_row(DB, "customers", customer_id)
        except AppwriteException:
            return False
        if a(c, "siteId") != site_id:
            return False
        self.db.update_row(DB, "customers", customer_id, {"acceptsMarketing": False, "unsubscribedAt": dt.datetime.now(dt.timezone.utc).isoformat()})
        return True

    def finalize(self, checkout_id, provider, payment_ref, email, name, amount_paid):
        """Turn a paid checkout into an order. Idempotent: the order's row ID *is* the checkout ID."""
        co = self.checkout(checkout_id)
        if a(co, "status") == "completed":
            self.ensure_downloads(checkout_id)  # a retried webhook heals records a crashed first attempt missed
            return {"orderId": checkout_id, "duplicate": True}
        if abs(float(a(co, "total")) - float(amount_paid)) > 0.01:
            raise HttpError(f"Paid amount {amount_paid} does not match checkout total {a(co, 'total')}", 409)
        site_id = a(co, "siteId")
        lines = json.loads(a(co, "items"))
        email = (email or a(co, "email") or "").strip().lower()
        name = name or email.split("@")[0] or "Customer"

        customer_id = self._upsert_customer(site_id, email, name, float(a(co, "total")), bool(a(co, "acceptsMarketing"))) if email else None
        last = self.db.list_rows(DB, "orders", queries=[Query.equal("siteId", site_id), Query.order_desc("number"), Query.limit(1)])
        number = (a(last.rows[0], "number") if last.rows else 1000) + 1
        items = [{k: l.get(k) for k in ("productId", "variantId", "title", "quantity", "price")} for l in lines]
        order = {"siteId": site_id, "number": number, "customerId": customer_id, "customerName": name, "customerEmail": email,
                 "items": json.dumps(items), "total": float(a(co, "total")), "financialStatus": "paid",
                 "fulfillmentStatus": "unfulfilled", "paymentProvider": provider, "paymentRef": payment_ref,
                 "discountCode": a(co, "discountCode"), "discountAmount": a(co, "discountAmount")}
        try:
            self.db.create_row(DB, "orders", checkout_id, order)
        except AppwriteException as e:
            if e.code == 409:  # a concurrent webhook/capture already created it
                self.ensure_downloads(checkout_id)
                return {"orderId": checkout_id, "duplicate": True}
            raise
        for l in lines:
            if l.get("tracked") is False:
                continue  # digital / untracked products: no stock to reduce
            try:
                self.db.decrement_row_column(DB, "products", l["productId"], "inventory", l["quantity"], min=0)
                if l.get("variantId"):  # keep the variant's own count in step
                    p = self.db.get_row(DB, "products", l["productId"])
                    vs = _variants(p)
                    for v in vs:
                        if v.get("id") == l["variantId"]:
                            v["inventory"] = max(0, int(v.get("inventory") or 0) - l["quantity"])
                    self.db.update_row(DB, "products", l["productId"], {"variants": json.dumps(vs)})
            except AppwriteException:
                pass  # product deleted since checkout; the order still stands
        if a(co, "discountId"):
            try:
                self.db.increment_row_column(DB, "discounts", a(co, "discountId"), "usedCount", 1)
            except AppwriteException:
                pass  # discount deleted since checkout
        self.db.update_row(DB, "checkouts", checkout_id, {"status": "completed", "providerRef": payment_ref})
        result = {"orderId": checkout_id, "number": number, "_order": {**order, "$id": checkout_id, "items": items}}
        try:  # the payment already succeeded: a problem creating download records must never fail it
            result["_order"]["downloads"] = self.create_downloads(checkout_id, site_id, email, items)
        except Exception as e:  # noqa: BLE001
            result["downloadsError"] = getattr(e, "message", None) or e.__class__.__name__
        return result

    def _upsert_customer(self, site_id, email, name, total, opted_in=False):
        found = self.db.list_rows(DB, "customers", queries=[Query.equal("siteId", site_id), Query.equal("email", email), Query.limit(1)])
        if found.rows:
            c = found.rows[0]
            patch = {"ordersCount": (a(c, "ordersCount") or 0) + 1, "totalSpent": round((a(c, "totalSpent") or 0) + total, 2),
                     "lastOrderAt": dt.datetime.now(dt.timezone.utc).isoformat()}
            if opted_in:  # opting in at checkout subscribes; not ticking the box never unsubscribes
                patch["acceptsMarketing"] = True
            self.db.update_row(DB, "customers", a(c, "$id"), patch)
            return a(c, "$id")
        c = self.db.create_row(DB, "customers", ID.unique(), {
            "siteId": site_id, "name": name, "email": email, "ordersCount": 1, "totalSpent": total, "acceptsMarketing": opted_in,
            "lastOrderAt": dt.datetime.now(dt.timezone.utc).isoformat()})
        return a(c, "$id")

    # ------------------------------------------------------------- digital downloads
    @staticmethod
    def download_id(order_id, index):
        """Deterministic row ID per (order, line item), so retries never create a second record."""
        return "dl" + hashlib.sha256(f"{order_id}:{index}".encode()).hexdigest()[:30]

    @staticmethod
    def part_download_id(order_id, index, product_id):
        """Deterministic row ID per (order, bundle line, included product)."""
        return "dl" + hashlib.sha256(f"{order_id}:{index}:{product_id}".encode()).hexdigest()[:30]

    @staticmethod
    def deliverable(product, variant_id=None):
        """(fileId, name) the line item delivers: the variant's own file, else the product's; (None, None) if none yet."""
        v = next((x for x in _variants(product) if x.get("id") == variant_id), None) if variant_id else None
        if v and v.get("deliverableFileId"):
            return v["deliverableFileId"], v.get("deliverableName")
        return a(product, "deliverableFileId"), a(product, "deliverableName")

    @classmethod
    def part_file(cls, product):
        """(fileId, variantId) a bundle delivers for one included product: the product's file, else its first
        variant's own file (stored on the record so the download check finds it); (None, None) if none yet."""
        if a(product, "deliverableFileId"):
            return a(product, "deliverableFileId"), None
        v = next((x for x in _variants(product) if x.get("deliverableFileId")), None)
        return (v["deliverableFileId"], v.get("id")) if v else (None, None)

    def bundle_parts(self, bundle, catalog, _depth=0):
        """The products a bundle delivers, in order, without repeats.
        All access: every buyable product with a download file, other bundles excluded, read when asked, so
        products added later are included for everyone who bought it. A chosen list: those products as chosen
        (a file can come later), and a bundle inside a bundle counts as its products."""
        own = a(bundle, "$id")
        if a(bundle, "bundleAll") is True:
            parts = [p for pid, p in catalog.items() if pid != own and a(p, "status") in BUYABLE and not is_bundle(p) and self.part_file(p)[0]]
            return sorted(parts, key=lambda p: (str(a(p, "title") or "").lower(), a(p, "$id")))
        out, seen = [], {own}
        for pid in bundle_ids(bundle):
            p = catalog.get(pid)
            if p is None or pid in seen:
                continue
            seen.add(pid)
            if is_bundle(p):
                if _depth < 3:
                    for q in self.bundle_parts(p, catalog, _depth + 1):
                        if a(q, "$id") not in seen:
                            seen.add(a(q, "$id"))
                            out.append(q)
            else:
                out.append(p)
        return out

    def _order_download_rows(self, order_id):
        """{row id: row} for every download record of an order (paged: an all-access order has one per product)."""
        out, last = {}, None
        while True:
            q = [Query.equal("orderId", order_id), Query.limit(100)] + ([Query.cursor_after(last)] if last else [])
            rows = self.db.list_rows(DB, "downloads", queries=q).rows
            for r in rows:
                out[a(r, "$id")] = r
            if len(rows) < 100:
                return out
            last = a(rows[-1], "$id")

    def _ensure_download_row(self, rid, row, existing):
        if rid in existing:
            return existing[rid]
        try:
            rec = self.db.create_row(DB, "downloads", rid, row)
        except AppwriteException as e:
            if e.code != 409:
                raise
            rec = self.db.get_row(DB, "downloads", rid)
        existing[rid] = rec
        return rec

    def create_downloads(self, order_id, site_id, email, items, now=None):
        """Download records for a paid order (7 days, 5 downloads each). Idempotent.
        A line item gets one record when its product is digital: it has a download file, or doesn't track stock
        (and isn't a bundle). A bundle line also gets one record per product it includes (bundle_parts).
        Physical products get none. Returns, per line item that delivers something, in order:
          {index, download, title, hasFile, token}                     the item's own file
          {index, bundle: True, all, title, productId, hasFile, parts}  a bundle; parts are like the item above."""
        ids = {it.get("productId") for it in items if it.get("productId")}
        products = self.products(site_id, ids) if ids else {}
        now_dt = now or dt.datetime.now(dt.timezone.utc)
        existing = self._order_download_rows(order_id)
        catalog = None
        out = []

        def record(rid, product_id, variant_id, file_id, title, extra=None):
            row = {"siteId": site_id, "orderId": order_id, "productId": product_id, "variantId": variant_id,
                   "customerEmail": email or None, "downloadCount": 0, "maxDownloads": dl.MAX_DOWNLOADS,
                   "expiresAt": dl.new_expiry(now).isoformat(), "createdAt": now_dt.isoformat(), **(extra or {})}
            rec = self._ensure_download_row(rid, row, existing)
            return {"download": rec, "title": title, "hasFile": bool(file_id),
                    "token": dl.make_token(rid, order_id, product_id, a(rec, "expiresAt")) if dl.configured() else None}

        for i, it in enumerate(items):
            p = products.get(it.get("productId"))
            if not p:
                continue
            bundle = is_bundle(p)
            file_id, _ = self.deliverable(p, it.get("variantId"))
            if file_id or (not bundle and a(p, "tracksInventory") is False):
                out.append({"index": i, **record(self.download_id(order_id, i), it["productId"], it.get("variantId"), file_id,
                                                 it.get("title") or a(p, "title"))})
            if bundle:
                if catalog is None:
                    catalog = self.site_products(site_id)
                parts = []
                for c in self.bundle_parts(p, catalog):
                    cid = a(c, "$id")
                    cfile, cvid = self.part_file(c)
                    parts.append({"productId": cid, "subtitle": a(c, "subtitle") or None,
                                  **record(self.part_download_id(order_id, i, cid), cid, cvid, cfile, a(c, "title"), {"bundleId": it["productId"]})})
                out.append({"index": i, "bundle": True, "all": a(p, "bundleAll") is True, "title": it.get("title") or a(p, "title"),
                            "productId": it["productId"], "hasFile": any(x["hasFile"] for x in parts), "parts": parts})
        return out

    @staticmethod
    def delivers_everything(items, downloads):
        """True when every line of the order was delivered as downloads: each has at least one entry in `downloads`
        (what create_downloads returned), and every file, including each one in a bundle, is there with a link."""
        ready = lambda d: bool(d.get("hasFile") and d.get("token"))
        by_line = {}
        for d in downloads or []:
            by_line.setdefault(d["index"], []).append(bool(d["parts"]) and all(ready(x) for x in d["parts"]) if d.get("bundle") else ready(d))
        return bool(items) and all(all(by_line.get(i) or [False]) for i in range(len(items)))

    def fulfil_if_delivered(self, order, log=print):
        """Mark a new order fulfilled once the receipt with its download links has gone out. An order with anything
        left to ship, or a file still to be uploaded, stays unfulfilled. Never raises: the payment already succeeded."""
        if not self.delivers_everything(order["items"], order.get("downloads")):
            return False
        try:
            self.db.update_row(DB, "orders", order["$id"], {"fulfillmentStatus": "fulfilled"})
            return True
        except Exception as e:  # noqa: BLE001
            log(f"could not mark order {order['$id']} fulfilled: {e!r}")
            return False

    def renew_links(self, order_id, now=None):
        """Give every link of an order that has expired (or expires within the hour) another LINK_DAYS days, in one
        bulk write. Download counts are kept, so each item's limit still applies."""
        now = now or dt.datetime.now(dt.timezone.utc)
        cutoff = (now + dt.timedelta(hours=1)).replace(microsecond=0).isoformat()
        fresh = dl.new_expiry(now).isoformat()
        for _ in range(50):  # each pass renews up to a page; renewed rows no longer match
            rows = self.db.update_rows(DB, "downloads", {"expiresAt": fresh},
                                       [Query.equal("orderId", order_id), Query.less_than("expiresAt", cutoff), Query.limit(100)]).rows
            if len(rows) < 100:
                return

    def ensure_downloads(self, order_id):
        try:
            o = self.db.get_row(DB, "orders", order_id)
            if a(o, "financialStatus") == "paid":
                items = a(o, "items")
                self.create_downloads(order_id, a(o, "siteId"), a(o, "customerEmail"), json.loads(items) if isinstance(items, str) else items or [])
        except Exception:  # noqa: BLE001 - best effort; the order itself is fine
            pass

    def check_download(self, token, now=None):
        """Validate a download token against its record and order. Returns (status, info): status 200 when the file
        may be served, else 403 (invalid) / 404 (no file attached yet) / 410 (expired, used up, reissued, revoked)."""
        try:
            t = dl.read_token(token)
        except dl.BadToken:
            return 403, {"reason": "invalid"}
        try:
            rec = self.db.get_row(DB, "downloads", t["d"])
        except AppwriteException:
            return 403, {"reason": "invalid"}
        if a(rec, "orderId") != t["o"] or a(rec, "productId") != t["p"]:
            return 403, {"reason": "invalid"}
        now_s = dl.epoch(now or dt.datetime.now(dt.timezone.utc))
        if not a(rec, "expiresAt") or dl.epoch(a(rec, "expiresAt")) != t["e"]:
            return 410, {"reason": "replaced"}  # a newer link was issued for this item
        if a(rec, "revokedAt"):
            return 410, {"reason": "revoked"}
        if now_s >= t["e"]:
            return 410, {"reason": "expired"}
        if (a(rec, "downloadCount") or 0) >= (a(rec, "maxDownloads") or dl.MAX_DOWNLOADS):
            return 410, {"reason": "used"}
        try:
            order = self.db.get_row(DB, "orders", t["o"])
        except AppwriteException:
            return 403, {"reason": "invalid"}
        status = a(order, "financialStatus")
        if status in ("refunded", "partially_refunded", "voided"):
            return 410, {"reason": "revoked"}
        if status != "paid":
            return 403, {"reason": "unpaid"}
        try:
            product = self.db.get_row(DB, "products", t["p"])
        except AppwriteException:
            return 404, {"reason": "nofile"}
        file_id, name = self.deliverable(product, a(rec, "variantId"))
        info = {"record": rec, "siteId": a(order, "siteId"), "fileId": file_id, "name": name, "title": a(product, "title"),
                "remaining": (a(rec, "maxDownloads") or dl.MAX_DOWNLOADS) - (a(rec, "downloadCount") or 0), "expiresAt": t["e"]}
        if not file_id:
            return 404, {**info, "reason": "nofile"}
        return 200, info

    def count_download(self, rec):
        """Atomically use one download; False if the limit was reached in the meantime."""
        rid, limit = a(rec, "$id"), a(rec, "maxDownloads") or dl.MAX_DOWNLOADS
        try:
            self.db.increment_row_column(DB, "downloads", rid, "downloadCount", 1, max=limit)
        except AppwriteException:
            return False
        self.db.update_row(DB, "downloads", rid, {"lastDownloadAt": dt.datetime.now(dt.timezone.utc).isoformat()})
        return True

    # ------------------------------------------------------------------ customer accounts
    ORDER_FIELDS = ["$id", "number", "placedAt", "$createdAt", "total", "subtotal", "discountAmount", "currency", "items",
                    "financialStatus", "fulfillmentStatus", "cancelledAt", "customerEmail"]

    def account_orders(self, site_id, email, limit=50):
        """A signed-in customer's orders on this store, newest first. Matched by email, so orders imported from
        Shopify (and ones placed before the account existed) show up too. Paid digital items get a working link."""
        email = (email or "").strip()
        if not email:
            return []
        variants = list(dict.fromkeys([email, email.lower()]))
        rows = self.db.list_rows(DB, "orders", queries=[Query.equal("siteId", site_id), Query.equal("customerEmail", variants),
                                                        Query.order_desc("number"), Query.limit(limit)]).rows
        return [self._order_view(o, site_id) for o in rows]

    def _order_view(self, o, site_id):
        items = a(o, "items")
        items = json.loads(items) if isinstance(items, str) else items or []
        paid = a(o, "financialStatus") == "paid" and not a(o, "cancelledAt")
        links = self.account_links(a(o, "$id"), site_id, a(o, "customerEmail"), items) if paid else {}
        return {
            "id": a(o, "$id"), "number": a(o, "number"), "placedAt": a(o, "placedAt") or a(o, "$createdAt"),
            "total": a(o, "total"), "currency": a(o, "currency"), "financialStatus": a(o, "financialStatus"),
            "fulfillmentStatus": a(o, "fulfillmentStatus"), "cancelled": bool(a(o, "cancelledAt")),
            "items": [{"title": it.get("title"), "variantTitle": it.get("variantTitle"), "quantity": it.get("quantity") or 1,
                       "price": it.get("price"), "productId": it.get("productId"), **links.get(i, {})} for i, it in enumerate(items)],
        }

    CHECKOUT_VIEW_DAYS = 7

    def checkout_order(self, site_id, checkout_id, now=None):
        """The order a buyer just paid for, found by the checkout ID in their payment-return URL (an unguessable
        ID only that browser and the email link carry). Same view as the account page, so the thank-you page can
        show download links without a sign-in. Only for paid orders from the last CHECKOUT_VIEW_DAYS days.
        Returns (order view, customer name) or None (also while the payment webhook hasn't created the order yet)."""
        try:
            o = self.db.get_row(DB, "orders", str(checkout_id))
        except AppwriteException:
            return None
        if a(o, "siteId") != site_id or a(o, "financialStatus") != "paid":
            return None
        made = a(o, "$createdAt")
        if made and dl.epoch(now or dt.datetime.now(dt.timezone.utc)) - dl.epoch(made) > self.CHECKOUT_VIEW_DAYS * 86400:
            return None
        return self._order_view(o, site_id), a(o, "customerName") or ""

    def account_links(self, order_id, site_id, email, items, now=None):
        """{line index: view} for a paid order's digital items, where a view is {download, downloadsLeft} |
        {downloadPending} | {downloadsLeft: 0}, and a bundle line also has {bundle: {all, files: [view + title]}}.
        Creates the records the order lacks (imported orders; products added to an all-access bundle since) and
        renews expired links for another LINK_DAYS days. The download count is kept, so the per-item limit applies."""
        try:
            self.renew_links(order_id, now)
            created = self.create_downloads(order_id, site_id, email, items, now=now)
        except Exception:  # noqa: BLE001 - order history still shows without links
            return {}
        out = {}
        for entry in created:
            i = entry["index"]
            if entry.get("bundle"):
                files = []
                for part in entry["parts"]:
                    v = self._link_view(order_id, part)
                    if v is not None:
                        files.append({"title": part["title"], "subtitle": part.get("subtitle"), **v})
                out.setdefault(i, {})["bundle"] = {"all": entry["all"], "files": files}
            else:
                v = self._link_view(order_id, entry)
                if v is not None:
                    out.setdefault(i, {}).update(v)
        return out

    @staticmethod
    def _link_view(order_id, entry):
        """What a customer sees for one record: a link, pending, or used up; None when revoked."""
        rec = entry["download"]
        if a(rec, "revokedAt"):
            return None
        if not entry["hasFile"]:
            return {"downloadPending": True}
        left = (a(rec, "maxDownloads") or dl.MAX_DOWNLOADS) - (a(rec, "downloadCount") or 0)
        if left <= 0 or not dl.configured():
            return {"downloadsLeft": max(0, left)}
        token = dl.make_token(a(rec, "$id"), order_id, a(rec, "productId"), a(rec, "expiresAt"))
        return {"download": dl.link(token), "downloadsLeft": left}

    def revoke_downloads(self, order_id):
        now = dt.datetime.now(dt.timezone.utc).isoformat()
        rows = list(self._order_download_rows(order_id).values())
        for r in rows:
            if not a(r, "revokedAt"):
                self.db.update_row(DB, "downloads", a(r, "$id"), {"revokedAt": now})
        return len(rows)

    def refund_by_payment_ref(self, payment_ref, refunded_amount, full):
        """Stripe refunds made outside Sellify (charge.refunded): mark the order and revoke its download links."""
        found = self.db.list_rows(DB, "orders", queries=[Query.equal("paymentRef", payment_ref), Query.limit(1)]).rows
        if not found:
            return None
        o = found[0]
        self.db.update_row(DB, "orders", a(o, "$id"), {"financialStatus": "refunded" if full else "partially_refunded",
                                                         "refundedAmount": round(float(refunded_amount), 2)})
        self.revoke_downloads(a(o, "$id"))
        return a(o, "$id")
