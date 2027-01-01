"""Waitlist signup: subscribes and tags a customer, confirms once by email, and says nothing about who is already one.

    python appwrite/sync_shared.py && python appwrite/tests/test_waitlist.py

No network, no real keys.
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "functions", "checkout", "src")
sys.path[:0] = [HERE, SRC]
os.environ.update(APPWRITE_FUNCTION_API_ENDPOINT="http://x", APPWRITE_FUNCTION_PROJECT_ID="p", APPWRITE_API_KEY="k", RESEND_API_KEY="r",
                  UNSUBSCRIBE_SECRET="test-secret-0123456789", CHECKOUT_PUBLIC_URL="https://checkout.example.com")
from fakedb import FakeDB, ctx
import emails, main, store as store_mod
db = FakeDB()
class TestStore(store_mod.Store):
    def __init__(self, key): self.db = db
main.Store = TestStore
sent = []
emails.resend = lambda method, path, json=None, idempotency_key=None: sent.append(json) or {"id": "e1"}
ok = lambda cond, msg: (print(("PASS " if cond else "FAIL ") + msg), cond or sys.exit(1))
db.create_row("y", "sites", "site1", {"name": "MoonBear", "domain": "moonbear.shop", "ownerEmail": "o@x.co", "senderAddress": "hello@moonbear.shop", "emailStatus": "verified"})
db.create_row("y", "customers", "old", {"siteId": "site1", "name": "Ann", "email": "ann@b.co", "acceptsMarketing": False, "unsubscribedAt": "2026-01-01", "tags": '["vip"]', "ordersCount": 3})
join = lambda **b: main.main(ctx("POST", "/waitlist", body=json.dumps({"siteId": "site1", "list": "lunar-studio", **b})))
people = lambda e: [c for c in db.list_rows("y", "customers", []).rows if c["email"] == e]

r = join(email=" New@B.co ")
c = people("new@b.co")
ok(r[1] == 200 and len(c) == 1 and c[0]["acceptsMarketing"] and json.loads(c[0]["tags"]) == ["waitlist:lunar-studio"], "a new email becomes a tagged subscriber")
ok(len(sent) == 1 and sent[0]["to"] == ["new@b.co"] and "{{" not in sent[0]["html"] and "/unsubscribe?s=" in sent[0]["html"] and "List-Unsubscribe" in sent[0]["headers"], "a confirmation goes out with a working unsubscribe link")
again = join(email="new@b.co")
ok(again[2] == r[2] and len(people("new@b.co")) == 1 and len(sent) == 1, "joining twice gives the same answer, no duplicate and no second email")
join(email="ann@b.co"); c = people("ann@b.co")[0]
ok(json.loads(c["tags"]) == ["vip", "waitlist:lunar-studio"] and c["acceptsMarketing"] and c["unsubscribedAt"] is None and c["ordersCount"] == 3, "an existing customer keeps their tags and orders")
ok(join(email="nope")[1] == 422, "a bad email is refused")
ok(join(email="x@y.co", list="anything")[1] == 404 and not people("x@y.co"), "an unknown list is refused")
ok(join(email="bot@y.co", website="http://spam")[1] == 200 and not people("bot@y.co"), "a filled-in hidden field is ignored")
def down(*a, **k): raise RuntimeError("down")
emails.resend = down
ok(join(email="late@b.co")[1] == 200 and people("late@b.co"), "signup still works when the email service is down")
print("all waitlist tests passed")
