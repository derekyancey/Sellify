"""Free checkout: a cart that totals zero skips Stripe/PayPal and becomes an order at once.

    python appwrite/sync_shared.py && python appwrite/tests/test_free_checkout.py

No network, no real keys.
"""
import os, sys, json
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "functions", "checkout", "src")
sys.path[:0] = [HERE, SRC]
os.environ.update(APPWRITE_FUNCTION_API_ENDPOINT="http://x", APPWRITE_FUNCTION_PROJECT_ID="p", APPWRITE_API_KEY="k",
                  DOWNLOAD_LINK_SECRET="test-secret-0123456789", CHECKOUT_PUBLIC_URL="https://checkout.example.com",
                  R2_ACCOUNT_ID="acct", R2_ACCESS_KEY_ID="AKID", R2_SECRET_ACCESS_KEY="sek", R2_BUCKET="b")
from fakedb import FakeDB, ctx
import main, store as store_mod
db = FakeDB()
class TestStore(store_mod.Store):
    def __init__(self, key): self.db = db
main.Store = TestStore
ok = lambda cond, msg: (print(("PASS " if cond else "FAIL ") + msg), cond or sys.exit(1))

db.create_row("y", "sites", "site1", {"name": "MoonBear", "domain": "moonbear.shop", "currency": "USD"})
db.create_row("y", "products", "free1", {"siteId": "site1", "title": "Free LUT", "price": 0.0, "status": "active", "inventory": 0,
              "tracksInventory": False, "deliverableFileId": "a" * 32, "deliverableName": "lut.zip", "variants": "[]"})
db.create_row("y", "products", "paid1", {"siteId": "site1", "title": "Paid Pack", "price": 9.0, "status": "active", "inventory": 0,
              "tracksInventory": False, "variants": "[]"})
db.create_row("y", "discounts", "d1", {"siteId": "site1", "code": "FREEALL", "type": "percent", "value": 100, "active": True})

def session(items, **extra):
    body = {"siteId": "site1", "items": items, "successUrl": "https://moonbear.shop/?checkout=success", "cancelUrl": "https://moonbear.shop/cart", **extra}
    r = main.main(ctx("POST", "/stripe/session", body=json.dumps(body)))
    return r
def last(r): return r[2]

r = session([{"productId": "free1", "quantity": 1}], email="Buyer@Example.com")
ok(r[1] == 403 and "Sign in" in json.dumps(last(r)), "a free product can't be taken by email alone: sign in (403)")
ok(len(db.list_rows("y", "orders", []).rows) == 0, "...and no order was made")

r = session([{"productId": "paid1", "quantity": 1}], discountCode="FREEALL")
ok(r[1] == 422, "a 100% code on a paid product still needs an email (422)")
r = session([{"productId": "paid1", "quantity": 3}], email="a@b.co", discountCode="FREEALL")
ok(r[1] == 422, "free items are limited to one each")
r = session([{"productId": "paid1", "quantity": 1}], email="a@b.co", discountCode="FREEALL")
d = last(r)
ok(r[1] == 200 and d.get("free") is True and d["url"].startswith("https://moonbear.shop/"), "a 100% code on a paid product makes a free order with an email")
r = session([{"productId": "paid1", "quantity": 1}], email="not-an-email", discountCode="FREEALL")
ok(r[1] == 422, "a bad email is refused")

# --- /account/claim: signed-in customers take free products, no email sent
import appwrite.services.account as acc
class FakeAccount:
    def __init__(self, client): self.jwt = client._jwt if hasattr(client, "_jwt") else None
    def get(self):
        return {"email": "Member@Example.com", "emailVerification": True}
acc.Account = FakeAccount
def claim(pid, jwt="j"):
    r = main.main(ctx("POST", "/account/claim", body=json.dumps({"siteId": "site1", "jwt": jwt, "productId": pid})))
    return r[1], r[2]
sent = []
import emails
emails.send = lambda *a, **k: sent.append(a)
st, out = claim("free1")
ok(st == 200 and out["item"]["download"].startswith("https://checkout.example.com/download?token="), "claiming a free product returns a download link")
n = len(db.list_rows("y", "orders", []).rows)
st, out = claim("free1")
ok(st == 200 and len(db.list_rows("y", "orders", []).rows) == n, "claiming again reuses the order")
ok(db.list_rows("y", "orders", []).rows[-1]["customerEmail"] == "member@example.com" and not sent, "order is on the verified email and no email was sent")
st, out = claim("paid1")
ok(st == 403, "a paid product can't be claimed")
st = main.main(ctx("POST", "/account/claim", body=json.dumps({"siteId": "site1", "productId": "free1"})))[1]
ok(st == 401, "no JWT -> 401")
print("all free-checkout tests passed")
