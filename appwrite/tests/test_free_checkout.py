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

r = session([{"productId": "free1", "quantity": 1}])
ok(r[1] == 422 and "email address" in json.dumps(last(r)), "free cart without an email asks for one (422)")

r = session([{"productId": "free1", "quantity": 1}], email="Buyer@Example.com")
d = last(r)
ok(r[1] == 200 and d.get("free") is True and "checkout=" in d["url"] and d["url"].startswith("https://moonbear.shop/"), "free cart with an email returns the success URL")
orders = db.list_rows("y", "orders", []).rows
ok(len(orders) == 1 and orders[0]["total"] == 0 and orders[0]["paymentProvider"] == "free" and orders[0]["customerEmail"] == "buyer@example.com", "a $0 order is recorded for that email")
ok(len(db.list_rows("y", "downloads", []).rows) == 1, "the free order gets its download record")

r = session([{"productId": "free1", "quantity": 3}], email="a@b.co")
ok(r[1] == 422, "free items are limited to one each")

r = session([{"productId": "paid1", "quantity": 1}], email="a@b.co", discountCode="FREEALL")
ok(last(r).get("free") is True, "a 100% discount code on a paid product makes it a free order too")

r = session([{"productId": "free1", "quantity": 1}], email="not-an-email")
ok(r[1] == 422, "a bad email is refused")
print("all free-checkout tests passed")
