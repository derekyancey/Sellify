"""Bundles: a bundle line delivers one download per product it includes; "All access" includes every product with a
file, read when the customer looks, so products added later are theirs too. Runs against the real checkout code.

    python appwrite/sync_shared.py && python appwrite/tests/test_bundles.py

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
import main, store as store_mod, emails
from appwrite.exception import AppwriteException
db = FakeDB()
class TestStore(store_mod.Store):
    def __init__(self, key): self.db = db
main.Store = TestStore
S = TestStore("k")
ok = lambda cond, msg: (print(("PASS " if cond else "FAIL ") + msg), cond or sys.exit(1))

# signed-in customer stand-in (same as test_account.py)
import appwrite.services.account as acc
class FakeAccount:
    def __init__(self, client): self.jwt = client._jwt
    def get(self):
        if self.jwt != "jwt-buyer": raise AppwriteException("invalid jwt", 401)
        return SimpleNamespace(email="buyer@example.com", emailverification=True, name="Buyer")
acc.Account = FakeAccount
import appwrite.client as cl
_orig = cl.Client.set_jwt
def _set_jwt(self, value): self._jwt = value; return _orig(self, value)
cl.Client.set_jwt = _set_jwt

db.create_row("y", "sites", "site1", {"name": "MoonBear", "domain": "moonbear.shop", "currency": "USD"})
def product(pid, title, file=True, status="active", **kw):
    db.create_row("y", "products", pid, {"siteId": "site1", "title": title, "price": 10.0, "status": status, "inventory": 0,
                  "tracksInventory": False, "variants": kw.pop("variants", "[]"), **({"deliverableFileId": pid + "f" * 20, "deliverableName": pid + ".zip"} if file else {}), **kw})
product("lut", "CineFilm LUTs")
product("font", "Castaway Font")
product("tex", "Grain Textures", file=False)                        # no file yet
product("draft", "Draft Pack", status="draft")
product("mac", "Dream-er", file=False, variants=json.dumps([{"id": "v1", "title": "Mac", "price": 10, "inventory": 0, "deliverableFileId": "macfile" + "x" * 20}]))
product("mini", "Mini Bundle", file=False, bundleProductIds=json.dumps(["lut", "font"]))
product("big", "Creator Bundle", file=False, bundleProductIds=json.dumps(["mini", "tex", "lut", "gone"]))   # nested + repeat + deleted
product("arsenal", "Arsenal", bundleProductIds=json.dumps(["font"]))  # a bundle with its own file too
product("all", "Complete Access Bundle", file=False, bundleAll=True, price=99.0)
product("other", "Other store LUTs", siteId="site2")

def paid(oid, items, email="buyer@example.com"):
    db.create_row("y", "orders", oid, {"siteId": "site1", "number": 1000 + len(db._tab("orders")), "customerEmail": email, "financialStatus": "paid",
                  "total": 10.0, "currency": "USD", "items": json.dumps(items)})
    return S.create_downloads(oid, "site1", email, items)
line = lambda pid, title=None: {"productId": pid, "title": title or db.get_row("y", "products", pid)["title"], "quantity": 1, "price": 10.0}

# ---- a chosen list, with a bundle inside it
out = paid("o-big", [line("big")])
b = next(e for e in out if e.get("bundle"))
titles = [p["title"] for p in b["parts"]]
ok(titles == ["CineFilm LUTs", "Castaway Font", "Grain Textures"], f"nested bundle expands once, in order, no repeats, deleted skipped: {titles}")
ok(not any(not e.get("bundle") for e in out), "a bundle with no file of its own gets no record of its own")
tex = next(p for p in b["parts"] if p["title"] == "Grain Textures")
ok(not tex["hasFile"] and tex["download"]["bundleId"] == "big", "an included product with no file yet is pending, recorded under the bundle")
lut = next(p for p in b["parts"] if p["title"] == "CineFilm LUTs")
st, info = S.check_download(lut["token"])
ok(st == 200 and info["name"] == "lut.zip", "an included product's link passes the normal download checks and serves its file")
n = len(db._tab("downloads")); S.create_downloads("o-big", "site1", "buyer@example.com", [line("big")])
ok(len(db._tab("downloads")) == n, "running it again (webhook retry) creates no second set")

# ---- a bundle with its own file delivers both
out = paid("o-ars", [line("arsenal")])
ok(any(not e.get("bundle") and e["hasFile"] for e in out) and next(e for e in out if e.get("bundle"))["parts"][0]["title"] == "Castaway Font",
   "a bundle with its own file delivers that file and its products")

# ---- all access: every buyable product with a file, read live
out = paid("o-all", [line("all")])
b = next(e for e in out if e.get("bundle"))
titles = sorted(p["title"] for p in b["parts"])
ok(titles == ["Castaway Font", "CineFilm LUTs", "Dream-er"] and b["all"],
   f"all access: products with a file (variant files too); no drafts, bundles, fileless or other stores: {titles}")
mac = next(p for p in b["parts"] if p["title"] == "Dream-er")
st, info = S.check_download(mac["token"])
ok(st == 200 and info["fileId"].startswith("macfile"), "a product whose file is on a variant delivers that file")

def account():
    r = main.main(ctx("POST", "/account/orders", body=json.dumps({"siteId": "site1", "jwt": "jwt-buyer"})))
    return {o["id"]: o for o in r[2]["orders"]}
view = account()["o-all"]["items"][0]
ok(view["bundle"]["all"] and len(view["bundle"]["files"]) == 3 and all(f["download"] for f in view["bundle"]["files"]),
   "account page: the bundle lists each file with its own link")
product("new", "Brand New Pack")                                    # added after the purchase
view = account()["o-all"]["items"][0]
new = next((f for f in view["bundle"]["files"] if f["title"] == "Brand New Pack"), None)
ok(new and S.check_download(new["download"].split("token=")[1])[0] == 200, "a product added later shows up for an all-access buyer, with a working link")
db.update_row("y", "products", "tex", {"deliverableFileId": "tex" + "f" * 20})
view = account()["o-big"]["items"][0]
ok(next(f for f in view["bundle"]["files"] if f["title"] == "Grain Textures").get("download"), "a file attached later turns 'pending' into a link")

# ---- links renew in one bulk write, counts kept
rid = S.part_download_id("o-all", 0, "lut")
db.update_row("y", "downloads", rid, {"expiresAt": "2020-01-01T00:00:00+00:00", "downloadCount": 2})
f = next(f for f in account()["o-all"]["items"][0]["bundle"]["files"] if f["title"] == "CineFilm LUTs")
ok(f["downloadsLeft"] == 3 and S.check_download(f["download"].split("token=")[1])[0] == 200, "an expired file link is renewed, 3 of 5 downloads left")

# ---- a big catalog: more than one page of products and of download records
for i in range(130):
    product(f"p{i:03}", f"Pack {i:03}")
view = account()["o-all"]["items"][0]
ok(len(view["bundle"]["files"]) == 135, f"all access covers a catalog bigger than one page: {len(view['bundle']['files'])} files")
ok(len([r for r in db._tab("downloads").values() if r["orderId"] == "o-all"]) == 135, "one record per product, no duplicates")

# ---- refund turns every included link off
S.revoke_downloads("o-all")
db.update_row("y", "orders", "o-all", {"financialStatus": "refunded"})
ok(all(r.get("revokedAt") for r in db._tab("downloads").values() if r["orderId"] == "o-all"), "a refund revokes all 135 records (paged)")
ok(S.check_download(new["download"].split("token=")[1])[0] == 410, "a refunded all-access link stops working")
ok("bundle" not in account()["o-all"]["items"][0], "a refunded bundle shows no files")

# ---- receipt email: the bundle is one line that opens the downloads page
order = {"$id": "o-big", "number": 1001, "total": 10.0, "customerName": "Buyer", "customerEmail": "buyer@example.com",
         "items": [line("big")], "downloads": S.create_downloads("o-big", "site1", "buyer@example.com", [line("big")])}
subject, body, text = emails.order_receipt({"name": "MoonBear", "domain": "moonbear.shop", "currency": "USD"}, order)
ok("Creator Bundle" in body and "3 files" in body and "download?token=" not in body,
   "receipt: the bundle is one card with its file count, not a link per file")
ok("https://moonbear.shop/account?checkout=o-big" in body and "stays in your account" in body,
   "receipt: the bundle opens the order's downloads page and says where it stays")
ok("Creator Bundle (3 files): https://moonbear.shop/account?checkout=o-big" in text, "plain-text receipt: one line for the bundle")
print("ALL PASS")
