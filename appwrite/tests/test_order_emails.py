"""Order emails: the receipt carries working download links, and a store's own design is filled in without losing them.

    python appwrite/sync_shared.py && python appwrite/tests/test_order_emails.py

No network: Resend is replaced by a list. Secrets are throwaway test values.
"""
import os, sys, re, json, html as H
from urllib.parse import urlparse, parse_qs
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "functions", "checkout", "src")
sys.path[:0] = [HERE, SRC]
os.environ.update(APPWRITE_FUNCTION_API_ENDPOINT="http://x", APPWRITE_FUNCTION_PROJECT_ID="p", APPWRITE_API_KEY="k",
                  DOWNLOAD_LINK_SECRET="test-secret-0123456789", CHECKOUT_PUBLIC_URL="https://checkout.example.com",
                  R2_ACCOUNT_ID="a", R2_ACCESS_KEY_ID="b", R2_SECRET_ACCESS_KEY="c", R2_BUCKET="bk", RESEND_API_KEY="re_test")
from fakedb import FakeDB, ctx
import main, store as store_mod, emails, downloads as dl
db = FakeDB()
class TestStore(store_mod.Store):
    def __init__(self, key): self.db = db
main.Store = TestStore
S = TestStore("k")
ok = lambda cond, msg: (print(("PASS " if cond else "FAIL ") + msg), cond or sys.exit(1))

sent = []
emails.send = lambda site, to, subject, body_html, text, idempotency_key=None: sent.append(dict(to=to, subject=subject, html=body_html, text=text, key=idempotency_key))

db.create_row("y", "sites", "site1", {"name": "MoonBear", "domain": "moonbear.shop", "currency": "USD", "ownerEmail": "me@moonbear.shop",
              "senderAddress": "hello@moonbear.shop", "senderName": "MoonBear", "emailStatus": "verified", "emailReceipts": True, "emailOwnerAlerts": True})
db.create_row("y", "products", "lut", {"siteId": "site1", "title": "Cinematic LUTs", "price": 19.0, "status": "active", "inventory": 0,
              "tracksInventory": False, "deliverableFileId": "f" * 32, "deliverableName": "luts.zip", "variants": "[]"})
db.create_row("y", "products", "mug", {"siteId": "site1", "title": "Mug", "price": 12.0, "status": "active", "inventory": 10, "tracksInventory": True, "variants": "[]"})

def buy(items):
    cart = S.price_cart("site1", items)
    cid = S.create_checkout("site1", "stripe", cart, "USD", "buyer@example.com")
    return main._complete(ctx("POST", "/x").req, S, S.finalize(cid, "stripe", "pi_1", "buyer@example.com", "Buyer Person", cart["total"]))

# --- built-in receipt for a digital order
buy([{"productId": "lut"}])
rc = next(m for m in sent if m["to"] == "buyer@example.com")
links = re.findall(r'href="(https://checkout\.example\.com/download\?token=[^"]+)"', rc["html"])
ok(len(links) == 1, "receipt has one download button for the digital item")
tok = parse_qs(urlparse(H.unescape(links[0])).query)["token"][0]
ok(dl.read_token(tok)["p"] == "lut", "the link is a valid signed token for the right product")
status, info = S.check_download(tok)
ok(status == 200, "the link passes the real download check (paid, unexpired)")
ok("download?token=" in rc["text"] and "Your downloads" in rc["text"], "plain-text version has the link too")
ok("are getting your order ready" not in rc["html"], "digital receipt doesn't promise shipping")
ok(any(m["to"] == "me@moonbear.shop" for m in sent), "owner alert still sent")

# --- physical-only order: no download section
sent.clear(); buy([{"productId": "mug"}])
rc = next(m for m in sent if m["to"] == "buyer@example.com")
ok("download?token" not in rc["html"] and "getting your order ready" in rc["html"], "physical order: no download block, normal message")

# --- fulfillment: sending every download fulfils the order; anything left to ship or upload keeps it open
db.create_row("y", "products", "soon", {"siteId": "site1", "title": "Soon Pack", "price": 5.0, "status": "active", "inventory": 0, "tracksInventory": False, "variants": "[]"})
for pid, parts in (("kit", ["lut"]), ("halfkit", ["lut", "soon"])):
    db.create_row("y", "products", pid, {"siteId": "site1", "title": pid, "price": 20.0, "status": "active", "inventory": 0, "tracksInventory": False,
                  "variants": "[]", "bundleProductIds": json.dumps(parts)})
def status_after(pids):
    r = buy([{"productId": x} for x in pids])
    return db.get_row("y", "orders", r["orderId"])["fulfillmentStatus"]
ok(status_after(["lut"]) == "fulfilled", "digital order: fulfilled once the receipt with its links is sent")
ok(status_after(["kit"]) == "fulfilled", "bundle whose files are all there: fulfilled")
ok(status_after(["mug"]) == "unfulfilled", "physical order: stays unfulfilled")
ok(status_after(["lut", "mug"]) == "unfulfilled", "download + physical item: stays unfulfilled")
ok(status_after(["soon"]) == "unfulfilled", "file not uploaded yet: stays unfulfilled")
ok(status_after(["halfkit"]) == "unfulfilled", "bundle missing a file: stays unfulfilled")
db.update_row("y", "sites", "site1", {"emailReceipts": False})
ok(status_after(["lut"]) == "unfulfilled", "receipt emails off: nothing was sent, so not fulfilled")
db.update_row("y", "sites", "site1", {"emailReceipts": True})
good_send = emails.send
def broken_send(*a, **k): raise RuntimeError("Resend is down")
emails.send = broken_send
ok(status_after(["lut"]) == "unfulfilled", "receipt failed to send: not fulfilled")
emails.send = good_send

# --- store's own design WITHOUT {{downloads}}: block is still added
db.create_row("y", "templates", "t1", {"siteId": "site1", "kind": "receipt", "subject": "Thanks {{first_name}}! #{{order_number}}",
              "html": "<html><body><h1>Hey {{customer_name}}</h1><p>Total {{order_total}}</p>{{order_items}}</body></html>"})
sent.clear(); buy([{"productId": "lut"}])
rc = next(m for m in sent if m["to"] == "buyer@example.com")
ok(rc["subject"].startswith("Thanks Buyer! #") and "Hey Buyer Person" in rc["html"] and "$19.00" in rc["html"], "custom design: subject and merge tags filled in")
ok("download?token=" in rc["html"], "custom design without {{downloads}} still gets the download links")

# --- custom design WITH {{downloads}} places it once; HTML in names is escaped
db.update_row("y", "templates", "t1", {"html": "<html><body>A{{downloads}}B</body></html>"})
db.update_row("y", "sites", "site1", {"name": "<b>x</b>"})
sent.clear(); buy([{"productId": "lut"}])
rc = next(m for m in sent if m["to"] == "buyer@example.com")
ok(rc["html"].count("download?token=") == 1, "{{downloads}} used once, not duplicated")
ok(emails.render_custom({"name": "<script>x</script>", "domain": "d.com"}, {"html": "{{store_name}}"}, {"items": [], "total": 0}, "USD")[1].count("&lt;script&gt;x&lt;/script&gt;") == 1 and "<script>" not in emails.render_custom({"name": "<script>x</script>", "domain": "d.com"}, {"html": "{{store_name}}"}, {"items": [], "total": 0}, "USD")[1], "merge values are HTML-escaped")


# --- thank-you page endpoint: the just-paid order with working links, by checkout ID only
db.delete_row("y", "templates", "t1") if hasattr(db, "delete_row") else db.update_row("y", "templates", "t1", {"html": ""})
cart = S.price_cart("site1", [{"productId": "lut"}])
cid = S.create_checkout("site1", "stripe", cart, "USD", "buyer@example.com")
ok(main.main(ctx("POST", "/account/order", body=json.dumps({"siteId": "site1", "checkoutId": cid})))[2]["order"] is None, "unpaid checkout -> no order yet (page keeps polling)")
S.finalize(cid, "stripe", "pi_9", "buyer@example.com", "derek yancey", cart["total"])
r = main.main(ctx("POST", "/account/order", body=json.dumps({"siteId": "site1", "checkoutId": cid})))[2]
ok(r["name"] == "Derek" and r["order"]["items"][0]["download"].startswith("https://checkout.example.com/download?token="), "paid -> first name + a download link")
ok("email" not in json.dumps(r).lower().replace("customeremail", ""), "response doesn't expose the buyer's email")
db.create_row("y", "sites", "site2", {"name": "Other", "domain": "o.com"})
ok(main.main(ctx("POST", "/account/order", body=json.dumps({"siteId": "site2", "checkoutId": cid})))[2]["order"] is None, "another store can't read this order with its ID")
ok(S.checkout_order("site1", "nope") is None, "unknown ID -> nothing")
import datetime as dt2
ok(S.checkout_order("site1", cid, now=dt2.datetime.now(dt2.timezone.utc) + dt2.timedelta(days=8)) is None, "after 7 days the ID no longer works (sign in instead)")
rc_html = emails.order_receipt({"name": "MoonBear", "domain": "moonbear.shop"}, {"$id": cid, "number": 1, "customerName": "derek yancey", "total": 19, "items": [],
        "downloads": [{"title": "A", "hasFile": True, "url": "https://c/d?token=1"}]})[1]
ok("Thank You," in rc_html and "Derek" in rc_html and f"moonbear.shop/account?checkout={cid}" in rc_html, "built-in receipt: Thank You, <first name>, Download All -> /account?checkout=<id>")
print("ALL PASSED")
