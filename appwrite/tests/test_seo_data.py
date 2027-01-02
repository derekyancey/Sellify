"""Google rankings, keyword ideas and competitor keywords, with DataForSEO answered locally.

    python appwrite/tests/test_seo_data.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "functions", "site-ops", "src"))
import seo_data  # noqa: E402
from errors import HttpError  # noqa: E402


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        sys.exit(1)


def raises(fn):
    try:
        fn()
    except HttpError as e:
        return str(e)


sent, answers = [], {}


class Answer:
    status_code = 200

    def __init__(self, data):
        self.data = data

    def json(self):
        return self.data


def post(url, json, auth, timeout):
    path = url.replace(seo_data.API, "")
    sent.append((path, json, auth))
    a = answers[path]
    return Answer(a(json[0]) if callable(a) else a)


def good(items, cost=0.01):
    return {"status_code": 20000, "cost": cost, "tasks": [{"status_code": 20000, "result": [{"items": items}]}]}


seo_data.requests.post = post
SERP, LABS = "/serp/google/organic/live/regular", "/dataforseo_labs/google"
DATA = {"keyword": "film luts", "keyword_info": {"search_volume": 900, "cpc": 1.5}, "keyword_properties": {"keyword_difficulty": 22}, "search_intent_info": {"main_intent": "transactional"}}

ok("DATAFORSEO_LOGIN" in raises(lambda: seo_data.rankings({"keywords": ["a"]})), "without an account it says what to set")
ok(not sent, "and nothing is sent")
os.environ.update(DATAFORSEO_LOGIN="me", DATAFORSEO_PASSWORD="pw")

page = [{"type": "paid", "rank_group": 1, "domain": "ad.com", "url": "https://ad.com/"}, {"type": "organic", "rank_group": 1, "domain": "www.rival.com", "title": "R", "url": "https://www.rival.com/x"},
        *[{"type": "organic", "rank_group": n, "domain": f"s{n}.com", "title": "S", "url": f"https://s{n}.com/"} for n in range(2, 12)],
        {"type": "organic", "rank_group": 12, "domain": "www.moonbear.shop", "title": "M", "url": "https://www.moonbear.shop/products/luts"}]
answers[SERP] = lambda t: good(page) if t["keyword"] == "film luts" else {"status_code": 20000, "cost": 0, "tasks": [{"status_code": 40501, "status_message": "Invalid Field"}]}
answers[f"{LABS}/keyword_overview/live"] = good([DATA], 0.02)
r = seo_data.rankings({"keywords": ["Film LUTs", "film luts", "bad"], "domain": "moonbear.shop"})
k = r["keywords"][0]
ok(len(r["keywords"]) == 2, "repeated keywords are paid for once")
ok(k["position"] == 12 and k["rankUrl"].endswith("/products/luts"), "finds the store below the top 10")
ok(len(k["results"]) == 10 and k["results"][0]["domain"] == "rival.com", "keeps the top 10 without ads")
ok(k["volume"] == 900 and k["difficulty"] == 22 and k["intent"] == "transactional", "adds volume, difficulty and intent")
ok("Invalid Field" in r["keywords"][1]["error"] and abs(r["cost"] - 0.03) < 1e-9, "one bad keyword doesn't lose the rest; costs add up")
ok(sent[0][2] == ("me", "pw") and isinstance(sent[0][1], list), "signs in and sends a list of one task")
ok(raises(lambda: seo_data.rankings({"keywords": [str(i) for i in range(11)]})), "refuses more than it can do in time")

answers[f"{LABS}/ranked_keywords/live"] = good([{"keyword_data": DATA, "ranked_serp_element": {"serp_item": {"rank_group": 3, "url": "https://rival.com/x", "title": "R", "etv": 88.1}}}])
c = seo_data.competitor_keywords({"domain": "https://www.Rival.com/path"})
ok(c["domain"] == "rival.com" and sent[-1][1][0]["target"] == "rival.com", "accepts a pasted link as the competitor")
ok(c["keywords"][0]["position"] == 3 and c["keywords"][0]["traffic"] == 88.1 and c["keywords"][0]["volume"] == 900, "reads a competitor's keywords")
answers[f"{LABS}/competitors_domain/live"] = good([{"domain": "moonbear.shop", "intersections": 90}, {"domain": "rival.com", "intersections": 7, "avg_position": 9.5}])
ok([x["domain"] for x in seo_data.competitors({"domain": "moonbear.shop"})["competitors"]] == ["rival.com"], "the store isn't its own competitor")
answers[f"{LABS}/keyword_ideas/live"] = {"status_code": 20000, "cost": 0, "tasks": [{"status_code": 40200, "status_message": "Payment Required."}]}
ok("balance" in raises(lambda: seo_data.ideas({"keywords": ["luts"]})), "says when the balance is used up")
answers[f"{LABS}/keyword_ideas/live"] = {"status_code": 20000, "cost": 0.01, "tasks": [{"status_code": 20000, "result": None}]}
ok(seo_data.ideas({"keywords": ["luts"]})["keywords"] == [], "no ideas is an empty list")
