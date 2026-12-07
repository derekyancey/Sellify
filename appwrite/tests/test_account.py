"""Customer accounts: order history and download links for a signed-in customer, against the real checkout code.

    python appwrite/sync_shared.py && python appwrite/tests/test_account.py

No network, no real keys: every secret below is a throwaway test value.
"""
import os, sys, json, datetime as dt
from types import SimpleNamespace
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "functions", "checkout", "src")
sys.path[:0] = [HERE, SRC]
os.environ.update(APPWRITE_FUNCTION_API_ENDPOINT="http://x", APPWRITE_FUNCTION_PROJECT_ID="p", APPWRITE_API_KEY="k",
                  DOWNLOAD_LINK_SECRET="test-secret-0123456789", CHECKOUT_PUBLIC_URL="https://checkout.example.com")
from fakedb import FakeDB, ctx
import main, store as store_mod, downloads as dl
from appwrite.exception import AppwriteException
db = FakeDB()
class TestStore(store_mod.Store):
    def __init__(self, key): self.db = db
main.Store = TestStore
ok = lambda cond, msg: (print(("PASS " if cond else "FAIL ") + msg), cond or sys.exit(1))

# Stand-in for Appwrite's Account service: a JWT maps to a user, anything else is rejected.
USERS = {"jwt-buyer": SimpleNamespace(email="Buyer@Example.com", emailverification=True, name="Buyer"),
         "jwt-unverified": SimpleNamespace(email="new@example.com", emailverification=False, name="")}
import appwrite.services.account as acc
class FakeAccount:
    def __init__(self, client): self.jwt = client._jwt
    def get(self):
        if self.jwt not in USERS: raise AppwriteException("invalid jwt", 401)
        return USERS[self.jwt]
acc.Account = FakeAccount
import appwrite.client as cl
_orig = cl.Client.set_jwt
def _set_jwt(self, value): self._jwt = value; return _orig(self, value)
cl.Client.set_jwt = _set_jwt

db.create_row("y", "sites", "site1", {"name": "MoonBear", "domain": "moonbear.shop", "currency": "USD"})
db.create_row("y", "products", "lut", {"siteId": "site1", "title": "CineFilm LUTs", "price": 20.0, "status": "active", "inventory": 0,
              "tracksInventory": False, "deliverableFileId": "f" * 32, "deliverableName": "cinefilm.zip", "variants": "[]"})
db.create_row("y", "products", "soon", {"siteId": "site1", "title": "Coming Pack", "price": 7.0, "status": "active", "inventory": 0,
              "tracksInventory": False, "variants": "[]"})
def order(oid, number, email, status="paid", items=None, site="site1"):
    db.create_row("y", "orders", oid, {"siteId": site, "number": number, "customerEmail": email, "financialStatus": status, "total": 20.0,
                  "currency": "USD", "placedAt": "2025-03-01T10:00:00+00:00", "source": "shopify",
                  "items": json.dumps(items or [{"productId": "lut", "title": "CineFilm LUTs", "quantity": 1, "price": 20.0}])})
order("o1", 1001, "buyer@example.com")                                   # imported from Shopify, never had download records
order("o2", 1002, "Buyer@Example.com", items=[{"productId": "soon", "title": "Coming Pack", "quantity": 1, "price": 7.0}])
order("o3", 1003, "buyer@example.com", status="refunded")
order("o4", 1004, "someone@else.com")
order("o5", 1005, "buyer@example.com", site="site2")

def call(body):
    r = main.main(ctx("POST", "/account/orders", body=json.dumps(body)))
    return r[1], r[2]

st, out = call({"siteId": "site1"})
ok(st == 401, "no JWT -> 401")
st, out = call({"siteId": "site1", "jwt": "forged"})
ok(st == 401, "a JWT Appwrite doesn't accept -> 401")
st, out = call({"siteId": "site1", "jwt": "jwt-unverified"})
ok(st == 403, "an unverified email sees no orders")
st, out = call({"siteId": "site1", "jwt": "jwt-buyer", "email": "someone@else.com"})
nums = [o["number"] for o in out["orders"]]
ok(st == 200 and nums == [1003, 1002, 1001], "orders matched by the verified email (any case), newest first, this store only; body email ignored")
o1 = next(o for o in out["orders"] if o["number"] == 1001)
link = o1["items"][0].get("download", "")
ok(link.startswith("https://checkout.example.com/download?token=") and o1["items"][0]["downloadsLeft"] == 5,
   "imported paid order gets a download record and a working link")
tok = link.split("token=")[1]
status, info = TestStore("k").check_download(tok)
ok(status == 200 and info["name"] == "cinefilm.zip", "the link passes the normal download checks")
o2 = next(o for o in out["orders"] if o["number"] == 1002)
ok(o2["items"][0].get("downloadPending") and "download" not in o2["items"][0], "a product with no file yet shows as pending, no link")
o3 = next(o for o in out["orders"] if o["number"] == 1003)
ok(not any("download" in it for it in o3["items"]), "refunded order: no download link")

# an expired link is renewed, the count is kept
rid = TestStore.download_id("o1", 0)
db.update_row("y", "downloads", rid, {"expiresAt": "2020-01-01T00:00:00+00:00", "downloadCount": 3})
st, out = call({"siteId": "site1", "jwt": "jwt-buyer"})
it = next(o for o in out["orders"] if o["number"] == 1001)["items"][0]
exp = dl.epoch(db.get_row("y", "downloads", rid)["expiresAt"]) - dl.epoch(dt.datetime.now(dt.timezone.utc))
ok(it["downloadsLeft"] == 2 and abs(exp - 7 * 86400) < 5, "expired link renewed for 7 days; 2 of 5 downloads left")
ok(TestStore("k").check_download(it["download"].split("token=")[1])[0] == 200, "renewed link works")
db.update_row("y", "downloads", rid, {"downloadCount": 5})
st, out = call({"siteId": "site1", "jwt": "jwt-buyer"})
it = next(o for o in out["orders"] if o["number"] == 1001)["items"][0]
ok(it["downloadsLeft"] == 0 and "download" not in it, "used-up item: no new link")
print("ALL PASS")
