"""
Google results, search volumes and competitor keywords from DataForSEO (pay per look-up, no monthly fee).

Google offers no API for other sites' rankings, so this is the one SEO feature that needs a paid source. Nothing here
runs on a schedule: every call is a button press in the dashboard, and every answer carries what it cost ("cost", USD).
"""
import os
from concurrent.futures import ThreadPoolExecutor

import requests

from errors import HttpError

API = "https://api.dataforseo.com/v3"
LABS = "/dataforseo_labs/google"
DEPTH = 30          # how far down Google's results a store's own page is looked for
MAX_KEYWORDS = 10   # per rank check, to stay inside the function's time limit


def configured():
    return bool(os.environ.get("DATAFORSEO_LOGIN") and os.environ.get("DATAFORSEO_PASSWORD"))


def clean_domain(d):
    return (d or "").strip().lower().split("://")[-1].split("/")[0].split("?")[0].removeprefix("www.")


def _call(path, task):
    """One Live task. Returns (items, cost)."""
    if not configured():
        raise HttpError("Competitor data isn't connected. Add DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD to the site-ops function.", 400)
    r = requests.post(API + path, json=[task], auth=(os.environ["DATAFORSEO_LOGIN"], os.environ["DATAFORSEO_PASSWORD"]), timeout=25)
    try:
        data = r.json()
    except ValueError:
        raise HttpError(f"DataForSEO answered {r.status_code}", 502)
    tasks = data.get("tasks") or []
    # Problems are reported both for the whole request and for the task; 20000 means OK.
    for part in (data, *tasks):
        code = part.get("status_code")
        if code == 40200:
            raise HttpError("Your DataForSEO balance is used up. Top it up at app.dataforseo.com.", 402)
        if code == 40102:   # "No Search Results": a valid, empty answer
            return [], data.get("cost") or 0
        if code != 20000:
            raise HttpError(f"DataForSEO: {part.get('status_message') or r.status_code}", 502)
    result = (tasks[0].get("result") if tasks else None) or [{}]
    return (result[0] or {}).get("items") or [], data.get("cost") or 0


def _market(b):
    return {"location_code": int(b.get("location") or 2840), "language_code": str(b.get("language") or "en")}


def _keyword(k):
    """A Labs keyword_data object -> what the dashboard shows."""
    k = k or {}
    info, props, intent = k.get("keyword_info") or {}, k.get("keyword_properties") or {}, k.get("search_intent_info") or {}
    return {"keyword": k.get("keyword"), "volume": info.get("search_volume"), "cpc": info.get("cpc"),
            "difficulty": props.get("keyword_difficulty"), "intent": intent.get("main_intent")}


def _keywords_arg(b, most):
    kws = list(dict.fromkeys(str(k).strip().lower() for k in b.get("keywords") or [] if str(k).strip()))
    if not kws:
        raise HttpError("Add at least one keyword")
    if len(kws) > most:
        raise HttpError(f"At most {most} keywords at a time")
    return kws


def rankings(b):
    """Who is on Google for each keyword, and where the store itself is."""
    kws, own, market = _keywords_arg(b, MAX_KEYWORDS), clean_domain(b.get("domain")), _market(b)

    def check(kw):
        try:
            items, cost = _call("/serp/google/organic/live/regular", {"keyword": kw, "depth": DEPTH, **market})
        except (HttpError, requests.RequestException) as e:   # one keyword failing mustn't lose the others, which are paid for
            return {"keyword": kw, "error": str(e)}, 0
        rows = [{"position": i.get("rank_group"), "domain": clean_domain(i.get("domain")), "title": i.get("title"), "url": i.get("url")}
                for i in items if i.get("type") == "organic"]
        mine = next((r for r in rows if own and (r["domain"] == own or r["domain"].endswith("." + own))), None)
        return {"keyword": kw, "position": mine and mine["position"], "rankUrl": mine and mine["url"], "results": rows[:10]}, cost

    with ThreadPoolExecutor(5) as pool:
        done = list(pool.map(check, kws))
    if all(r.get("error") for r, _ in done):
        raise HttpError(done[0][0]["error"], 502)
    cost, metrics = sum(c for _, c in done), {}
    try:
        items, extra = _call(f"{LABS}/keyword_overview/live", {"keywords": kws, **market})
        cost += extra
        metrics = {m["keyword"]: m for m in map(_keyword, items)}
    except (HttpError, requests.RequestException):
        pass   # volumes are a bonus; the rankings are what was asked for
    return {"keywords": [{**metrics.get(r["keyword"], {}), **r} for r, _ in done], "cost": cost}


def ideas(b):
    """Related keywords with search volume, difficulty and intent."""
    items, cost = _call(f"{LABS}/keyword_ideas/live", {"keywords": _keywords_arg(b, 20), "limit": 100, **_market(b),
                                                       "order_by": ["keyword_info.search_volume,desc"]})
    return {"keywords": [_keyword(i) for i in items], "cost": cost}


def competitor_keywords(b):
    """What a site ranks for, the ones bringing it the most visitors first."""
    domain = clean_domain(b.get("domain"))
    if "." not in domain:
        raise HttpError("Enter a website, like example.com")
    items, cost = _call(f"{LABS}/ranked_keywords/live", {"target": domain, "limit": 100, "item_types": ["organic"], **_market(b),
                                                         "order_by": ["ranked_serp_element.serp_item.etv,desc"]})
    out = []
    for i in items:
        s = (i.get("ranked_serp_element") or {}).get("serp_item") or {}
        out.append({**_keyword(i.get("keyword_data")), "position": s.get("rank_group"), "url": s.get("url"), "title": s.get("title"), "traffic": s.get("etv")})
    return {"domain": domain, "keywords": out, "cost": cost}


def competitors(b):
    """Sites that rank for the same keywords as this one."""
    own = clean_domain(b.get("domain"))
    if "." not in own:
        raise HttpError("This store has no URL yet")
    items, cost = _call(f"{LABS}/competitors_domain/live", {"target": own, "limit": 20, "exclude_top_domains": True, **_market(b)})
    return {"competitors": [{"domain": i.get("domain"), "shared": i.get("intersections"), "position": i.get("avg_position")}
                            for i in items if clean_domain(i.get("domain")) != own], "cost": cost}
