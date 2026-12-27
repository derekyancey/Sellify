"""'Resend receipt' (site-ops /email/receipt): the buyer gets the receipt again with download links that verify,
an expired link is renewed, a used-up or refunded item gets none, and another store's order is refused.

    python appwrite/sync_shared.py && python appwrite/tests/test_resend_receipt.py

No network: Resend is replaced by a list. Secrets are throwaway test values.
"""
import os, sys, re, json, datetime as dt, html as H
from urllib.parse import urlparse, parse_qs
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "functions", "site-ops", "src")]
os.environ.update(APPWRITE_FUNCTION_API_ENDPOINT="http://x", APPWRITE_FUNCTION_PROJECT_ID="p", APPWRITE_API_KEY="k",
                  DOWNLOAD_LINK_SECRET="test-secret-0123456789", CHECKOUT_PUBLIC_URL="https://checkout.example.com", RESEND_API_KEY="re_test")
from fakedb import FakeDB
import main, emails, downloads as dl
from errors import HttpError
db = FakeDB()
main._db = lambda: db
ok = lambda cond, msg: (print(("PASS " if cond else "FAIL ") + msg), cond or sys.exit(1))
sent = []
emails.send = lambda site, to, subject, body_html, text, idempotency_key=None: (sent.append(dict(to=to, subject=subject, html=body_html, text=text, key=idempotency_key)), {"id": "em1"})[1]

site = {"$id": "site1", "name": "MoonBear", "domain": "moonbear.shop", "currency": "USD", "ownerEmail": "me@moonbear.shop",
        "senderAddress": "hello@moonbear.shop", "senderName": "MoonBear", "emailStatus": "verified"}
db.create_row("y", "products", "lut", {"siteId": "site1", "title": "Replica 0.5", "deliverableFileId": "f" * 32, "variants": "[]"})
db.create_row("y", "products", "pack", {"siteId": "site1", "title": "Old Pack", "deliverableFileId": "g" * 32, "variants": "[]"})
items = [{"productId": "lut", "variantId": None, "title": "Replica 0.5 - Title Presets", "quantity": 1, "price": 19.99},
         {"productId": "pack", "variantId": None, "title": "Old Pack", "quantity": 1, "price": 5.0}]
db.create_row("y", "orders", "ord1", {"siteId": "site1", "number": 1759, "customerName": "Asa Murdock", "customerEmail": "asa@example.com",
              "items": json.dumps(items), "total": 24.99, "financialStatus": "paid"})
past = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=1)).replace(microsecond=0).isoformat()
db.create_row("y", "downloads", "dl1", {"orderId": "ord1", "productId": "lut", "downloadCount": 1, "maxDownloads": 5, "expiresAt": past})
db.create_row("y", "downloads", "dl2", {"orderId": "ord1", "productId": "pack", "downloadCount": 5, "maxDownloads": 5, "expiresAt": past})

res = main.email_receipt({"site": site, "order": {"$id": "ord1"}})
m = sent[-1]
ok(m["to"] == "asa@example.com" and res["to"] == "asa@example.com", "receipt goes to the buyer")
ok(res["links"] == 1 and res["usedUp"] == ["Old Pack"], "one live link; the used-up item is reported")
urls = [H.unescape(u) for u in re.findall(r'href="(https://checkout\.example\.com/download\?token=[^"]+)"', m["html"])]
ok(len(set(urls)) == 1, "the email carries the download link")
t = dl.read_token(parse_qs(urlparse(urls[0]).query)["token"][0])
row = db.get_row("y", "downloads", "dl1")
ok(t["d"] == "dl1" and t["o"] == "ord1" and t["p"] == "lut", "the link's signature verifies for the right record")
ok(t["e"] == dl.epoch(row["expiresAt"]) and dl.epoch(row["expiresAt"]) > dl.epoch(dt.datetime.now(dt.timezone.utc)) + 6 * 86400,
   "the expired link was renewed for 7 days and the token matches the record")
ok(row["downloadCount"] == 1, "the download count is kept")
ok(m["key"].startswith("receipt-resend-ord1-"), "a double click sends one email")

db.update_row("y", "downloads", "dl1", {"revokedAt": "2026-12-19T00:00:00+00:00"})
res = main.email_receipt({"site": site, "order": {"$id": "ord1"}})
ok(res["links"] == 0 and "token=" not in sent[-1]["html"], "a refunded (revoked) item gets no link")

# a bundle: its records (bundleId) become one line that opens the order's downloads page
db.create_row("y", "products", "bund", {"siteId": "site1", "title": "Complete Access Bundle", "bundleAll": True, "variants": "[]"})
db.create_row("y", "products", "nofile", {"siteId": "site1", "title": "Soon Pack", "variants": "[]"})
db.create_row("y", "orders", "ord2", {"siteId": "site1", "number": 1760, "customerName": "Asa Murdock", "customerEmail": "asa@example.com",
              "items": json.dumps([{"productId": "bund", "title": "Complete Access Bundle", "quantity": 1, "price": 99.0}]), "total": 99.0, "financialStatus": "paid"})
for i, pid in enumerate(["lut", "pack", "nofile"]):
    db.create_row("y", "downloads", f"b{i}", {"orderId": "ord2", "productId": pid, "bundleId": "bund", "downloadCount": 0, "maxDownloads": 5, "expiresAt": past})
res = main.email_receipt({"site": site, "order": {"$id": "ord2"}})
html = sent[-1]["html"]
ok(res["links"] == 2 and "Complete Access Bundle" in html and "All access · 2 files" in html, "resent bundle receipt: one line, 2 files ready")
ok("token=" not in html and "https://moonbear.shop/account?checkout=ord2" in html, "it links to the order's downloads page, not 3 separate links")

def refused(body, why):
    try: main.email_receipt(body)
    except HttpError: return ok(True, why)
    ok(False, why)
refused({"site": {**site, "$id": "other"}, "order": {"$id": "ord1"}}, "another store's order is refused")
refused({"site": {**site, "emailStatus": "pending"}, "order": {"$id": "ord1"}}, "nothing is sent before email setup is done")
db.update_row("y", "orders", "ord1", {"financialStatus": "refunded"})
refused({"site": site, "order": {"$id": "ord1"}}, "a refunded order has no receipt to resend")
print("all resend-receipt checks passed")
