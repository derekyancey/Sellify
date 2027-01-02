"""
site-ops: one Python Appwrite Function that powers every integration in the dashboard.

Routes (all POST with a JSON body, called via functions.createExecution from the dashboard):
  /health
  /cloudflare/zone | /cloudflare/zones/find | /cloudflare/zones/create
  /cloudflare/dns/list | /cloudflare/dns/create | /cloudflare/dns/update | /cloudflare/dns/delete
  /cloudflare/purge | /cloudflare/connect-hosting
  /hosting/sites | /hosting/site | /hosting/deployments | /hosting/redeploy      (Appwrite Sites)
  /google/ga4 | /google/gsc | /google/gsc/keywords | /google/gsc/sitemaps | /google/gsc/submit-sitemap   (pass siteId to use that store's Google account)
  /google/oauth/start | /google/oauth/finish | /google/connection | /google/disconnect | /google/properties
  /seo/crawl
  /seo/rankings | /seo/ideas | /seo/competitors | /seo/competitor-keywords   (Google results from DataForSEO, paid per call)
  /payments/refund
  /email/setup | /email/status | /email/test | /email/order | /email/receipt | /email/recovery | /email/campaign
  /import/products | /import/customers | /import/orders   (Shopify CSV rows; idempotent upserts)
  /import/images | /import/summary
  /urls/scan | /import/content | /import/redirects | /import/shopify-redirects
      (keep Shopify's URLs: sitemap check, blog posts + pages, redirects; the last one needs SHOPIFY_ADMIN_TOKEN)
  /deliverables/upload-url   (presigned PUT so the admin's browser uploads a download file straight to private R2)
  /finance/processors   (Stripe + PayPal balances, fees, payouts; read-only)
  /automations/preview | /automations/run   (also runs on this function's hourly schedule)

Secrets are function environment variables, never sent to the browser:
  CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID (only for "add zone"),
  APPWRITE_SITES_CNAME_TARGET (the CNAME target Appwrite shows when you add a domain), ADMIN_TEAM_ID,
  GOOGLE_OAUTH_CLIENT_ID + GOOGLE_OAUTH_CLIENT_SECRET (per-store "Connect Google"), GOOGLE_SERVICE_ACCOUNT_JSON (optional fallback),
  STRIPE_SECRET_KEY, PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_ENV (for refunds),
  RESEND_API_KEY (email), UNSUBSCRIBE_SECRET + CHECKOUT_PUBLIC_URL (campaign unsubscribe links),
  AUTOMATION_MAX_PER_RUN (default 50),
  DATAFORSEO_LOGIN, DATAFORSEO_PASSWORD (optional: competitor rankings, search volumes, keyword ideas),
  SHOPIFY_ADMIN_TOKEN (optional, read_content + read_online_store_navigation: full blog import and Shopify's redirects)
  R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET (private storage for digital download files)
"""
import json
import os
from urllib.parse import quote

import sys

import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # works however the runtime loads this file
import automations  # noqa: E402
import crawler  # noqa: E402
import finance  # noqa: E402
import emails  # noqa: E402
import google_apis  # noqa: E402
import google_oauth  # noqa: E402
import imagecopy  # noqa: E402
import importer  # noqa: E402
import shopify_urls  # noqa: E402
import seo_data  # noqa: E402
import r2  # noqa: E402
from errors import HttpError  # noqa: E402

CF = "https://api.cloudflare.com/client/v4"
TIMEOUT = 20


# --------------------------------------------------------------------------- auth
def require_admin(context):
    """Only signed-in members of the ADMIN_TEAM_ID team may call this function."""
    headers = {k.lower(): v for k, v in (context.req.headers or {}).items()}
    user_id = headers.get("x-appwrite-user-id")
    if not user_id:
        raise HttpError("Sign in required", 401)
    team_id = os.environ.get("ADMIN_TEAM_ID")
    if not team_id:
        raise HttpError("ADMIN_TEAM_ID is not set on the site-ops function", 500)

    from appwrite.query import Query
    from appwrite.services.teams import Teams

    _REQUEST["key"] = headers.get("x-appwrite-key") or os.environ.get("APPWRITE_API_KEY", "")
    client = appwrite_client()
    res = Teams(client).list_memberships(team_id, queries=[Query.equal("userId", user_id)])
    members = res.memberships if hasattr(res, "memberships") else res["memberships"]
    if not any(_get(m, "confirm") for m in members):
        raise HttpError("Your account isn't on the admin team", 403)
    _REQUEST["user"] = user_id


_REQUEST = {"key": None, "user": None}


def appwrite_client():
    """Server client for this project, using the function's per-execution API key (scopes in appwrite.json)."""
    from appwrite.client import Client
    return (Client().set_endpoint(os.environ["APPWRITE_FUNCTION_API_ENDPOINT"])
            .set_project(os.environ["APPWRITE_FUNCTION_PROJECT_ID"]).set_key(_REQUEST["key"] or ""))


def _get(obj, key):
    return obj.get(key) if isinstance(obj, dict) else getattr(obj, key, None)


# --------------------------------------------------------------------------- helpers
def env(name):
    value = os.environ.get(name)
    if not value:
        raise HttpError(f"{name} is not set on the site-ops function", 500)
    return value


def cf(method, path, **kw):
    r = requests.request(method, CF + path, headers={"Authorization": f"Bearer {env('CLOUDFLARE_API_TOKEN')}"}, timeout=TIMEOUT, **kw)
    data = r.json() if r.content else {}
    if not data.get("success", r.ok):
        msg = "; ".join(e.get("message", "") for e in data.get("errors", [])) or r.text[:200]
        raise HttpError(f"Cloudflare: {msg}", 502)
    return data.get("result")


def need(body, *keys):
    missing = [k for k in keys if not body.get(k)]
    if missing:
        raise HttpError(f"Missing: {', '.join(missing)}")
    return [body[k] for k in keys]


def caa_data(content):
    """'0 issue "letsencrypt.org"' -> Cloudflare's CAA fields (it refuses CAA sent as plain content)."""
    parts = str(content or "").strip().split(None, 2)
    if len(parts) != 3 or not parts[0].isdigit():
        raise HttpError(f'CAA record must look like 0 issue "ca.example": {content!r}')
    return {"flags": int(parts[0]), "tag": parts[1], "value": parts[2].strip().strip('"')}


def _same_content(a, b):
    """Compare record contents the way Cloudflare and Resend may each write them (quotes, spacing, case)."""
    norm = lambda v: " ".join(str(v or "").replace('"', " ").split()).lower().rstrip(".")
    return norm(a) == norm(b)


def dns_payload(rec, domain=None):
    name = rec.get("name") or "@"
    if name == "@" and domain:
        name = domain
    out = {"type": rec["type"], "name": name, "content": rec["content"], "ttl": int(rec.get("ttl") or 1)}
    if rec["type"] == "CAA":
        out["data"] = caa_data(out.pop("content"))
    if rec["type"] in ("A", "AAAA", "CNAME"):
        out["proxied"] = bool(rec.get("proxied"))
    if rec["type"] == "MX":
        out["priority"] = int(rec.get("priority") or 10)
    return out


DNS_FIELDS = ("id", "type", "name", "content", "proxied", "ttl", "priority")


# --------------------------------------------------------------------------- routes
def health(_):
    sa = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON")
    email = None
    if sa:
        try:
            email = json.loads(sa).get("client_email")
        except ValueError:
            pass
    return {
        "ok": True,
        "integrations": {
            "cloudflare": bool(os.environ.get("CLOUDFLARE_API_TOKEN")),
            "hosting": bool(os.environ.get("APPWRITE_SITES_CNAME_TARGET")),
            "google": bool(email) or google_oauth.configured(),
            "googleOAuth": google_oauth.configured(),
            "stripe": bool(os.environ.get("STRIPE_SECRET_KEY")),
            "paypal": bool(os.environ.get("PAYPAL_CLIENT_ID") and os.environ.get("PAYPAL_CLIENT_SECRET")),
            "email": bool(os.environ.get("RESEND_API_KEY")),
            "seoData": seo_data.configured(),
        },
        "serviceAccountEmail": email,
    }


def cf_zone(b):
    (zone_id,) = need(b, "zoneId")
    z = cf("GET", f"/zones/{zone_id}")
    return {k: z.get(k) for k in ("id", "name", "status", "name_servers", "original_name_servers", "plan")}


def cf_zones_find(b):
    (domain,) = need(b, "domain")
    # The store domain may be a subdomain (www.shop.example.com); the zone is the closest parent on Cloudflare.
    labels = domain.strip().lower().rstrip(".").removeprefix("https://").removeprefix("http://").split("/")[0].split(".")
    zones = []
    for i in range(len(labels) - 1):
        zones = cf("GET", "/zones", params={"name": ".".join(labels[i:])})
        if zones:
            break
    return {"zones": [{k: z.get(k) for k in ("id", "name", "status", "name_servers")} for z in zones]}


def cf_zones_create(b):
    (domain,) = need(b, "domain")
    z = cf("POST", "/zones", json={"name": domain, "account": {"id": env("CLOUDFLARE_ACCOUNT_ID")}, "type": "full"})
    return {"zone": {k: z.get(k) for k in ("id", "name", "status", "name_servers")}}


def cf_dns_list(b):
    (zone_id,) = need(b, "zoneId")
    records = cf("GET", f"/zones/{zone_id}/dns_records", params={"per_page": 500})
    return {"records": [{k: r.get(k) for k in DNS_FIELDS} for r in records]}


def cf_dns_create(b):
    zone_id, rec = need(b, "zoneId", "record")
    r = cf("POST", f"/zones/{zone_id}/dns_records", json=dns_payload(rec, b.get("domain")))
    return {"record": {k: r.get(k) for k in DNS_FIELDS}}


def cf_dns_update(b):
    zone_id, record_id, rec = need(b, "zoneId", "recordId", "record")
    r = cf("PUT", f"/zones/{zone_id}/dns_records/{record_id}", json=dns_payload(rec, b.get("domain")))
    return {"record": {k: r.get(k) for k in DNS_FIELDS}}


def cf_dns_delete(b):
    zone_id, record_id = need(b, "zoneId", "recordId")
    cf("DELETE", f"/zones/{zone_id}/dns_records/{record_id}")
    return {"ok": True}


def cf_purge(b):
    (zone_id,) = need(b, "zoneId")
    cf("POST", f"/zones/{zone_id}/purge_cache", json={"purge_everything": True})
    return {"ok": True}


def _aw_err(e):
    return HttpError(f"Appwrite: {getattr(e, 'message', None) or e}", 502)


def _rules_for(site_id):
    from appwrite.query import Query
    from appwrite.services.proxy import Proxy
    rules = Proxy(appwrite_client()).list_rules(queries=[Query.equal("deploymentResourceId", site_id), Query.limit(50)]).rules
    return [{"id": _get(r, "id"), "domain": _get(r, "domain"), "status": _get(r, "status"), "certificate": _get(r, "certificatestatus"),
             "logs": _get(r, "logs")} for r in rules]


def cf_connect_hosting(b):
    """Serve the store's domain (and www) from an Appwrite Site: add the domains to the site, then point Cloudflare DNS at Appwrite."""
    from appwrite.exception import AppwriteException
    from appwrite.services.proxy import Proxy
    zone_id, domain, site_id = need(b, "zoneId", "domain", "siteId")
    target = env("APPWRITE_SITES_CNAME_TARGET").strip().rstrip(".")
    proxy = Proxy(appwrite_client())
    hosts = [domain, f"www.{domain}"]
    added = []
    for host in hosts:
        try:
            proxy.create_site_rule(host, site_id)
            added.append(host)
        except AppwriteException as e:
            if e.code != 409:  # 409 = this domain is already on the project
                raise _aw_err(e)
    # DNS-only CNAMEs (apex works on Cloudflare through CNAME flattening) so Appwrite can issue the certificate.
    for r in cf("GET", f"/zones/{zone_id}/dns_records", params={"per_page": 500}):
        if r["name"] in hosts and r["type"] in ("A", "AAAA", "CNAME"):
            cf("DELETE", f"/zones/{zone_id}/dns_records/{r['id']}")
    created = []
    for host in hosts:
        cf("POST", f"/zones/{zone_id}/dns_records", json={"type": "CNAME", "name": host, "content": target, "proxied": False, "ttl": 1})
        created.append(f"CNAME {host} -> {target}")
    for rule in _rules_for(site_id):  # ask Appwrite to verify now; it also retries on its own
        if rule["domain"] in hosts and rule["status"] != "verified":
            try:
                proxy.update_rule_status(rule["id"])
            except AppwriteException:
                pass
    return {"created": created, "domainsAdded": added}


def hosting_sites(_):
    from appwrite.services.sites import Sites
    try:
        sites = Sites(appwrite_client()).list().sites
    except Exception as e:  # noqa: BLE001
        raise _aw_err(e)
    return {"sites": [{"id": _get(x, "id"), "name": _get(x, "name"), "framework": _get(x, "framework"),
                       "status": _get(x, "latestdeploymentstatus")} for x in sites]}


def hosting_site(b):
    from appwrite.services.sites import Sites
    (site_id,) = need(b, "siteId")
    try:
        x = Sites(appwrite_client()).get(site_id)
        domains = _rules_for(site_id)
    except Exception as e:  # noqa: BLE001
        raise _aw_err(e)
    return {"id": _get(x, "id"), "name": _get(x, "name"), "framework": _get(x, "framework"), "live": _get(x, "live"),
            "deploymentId": _get(x, "deploymentid"), "deployedAt": _get(x, "deploymentcreatedat"),
            "repository": bool(_get(x, "providerrepositoryid")), "branch": _get(x, "providerbranch"), "domains": domains}


def hosting_deployments(b):
    from appwrite.query import Query
    from appwrite.services.sites import Sites
    (site_id,) = need(b, "siteId")
    try:
        sites = Sites(appwrite_client())
        active = _get(sites.get(site_id), "deploymentid")
        deps = sites.list_deployments(site_id, queries=[Query.order_desc("$createdAt"), Query.limit(15)]).deployments
    except Exception as e:  # noqa: BLE001
        raise _aw_err(e)
    return {"deployments": [{"id": _get(d, "id"), "status": _get(d, "status"), "active": _get(d, "id") == active,
                             "message": _get(d, "providercommitmessage"), "branch": _get(d, "providerbranch"),
                             "commit": _get(d, "providercommithash"), "createdAt": _get(d, "createdat"),
                             "buildSeconds": _get(d, "buildduration"), "type": _get(d, "type")} for d in deps]}


def hosting_redeploy(b):
    """Rebuild from the connected Git branch, or re-run the latest deployment if the site isn't connected to Git."""
    from appwrite.enums.vcs_reference_type import VCSReferenceType
    from appwrite.query import Query
    from appwrite.services.sites import Sites
    (site_id,) = need(b, "siteId")
    sites = Sites(appwrite_client())
    try:
        site = sites.get(site_id)
        if _get(site, "providerrepositoryid"):
            d = sites.create_vcs_deployment(site_id, VCSReferenceType.BRANCH, _get(site, "providerbranch") or "main", activate=True)
        else:
            latest = sites.list_deployments(site_id, queries=[Query.order_desc("$createdAt"), Query.limit(1)]).deployments
            if not latest:
                raise HttpError("This site has no deployments yet. Connect it to Git or upload one in Appwrite.", 409)
            d = sites.create_duplicate_deployment(site_id, _get(latest[0], "id"))
    except HttpError:
        raise
    except Exception as e:  # noqa: BLE001
        raise _aw_err(e)
    return {"ok": True, "deploymentId": _get(d, "id")}


def _db():
    from appwrite.services.tables_db import TablesDB
    return TablesDB(appwrite_client())


def _use_store_google(b):
    """Run this request's Google calls as the store's connected account, if it has one."""
    row = google_oauth.load(_db(), b["siteId"]) if b.get("siteId") else None
    google_apis.use_refresh_token(google_oauth._a(row, "refreshToken") if row else None)


def ga4(b):
    (prop,) = need(b, "propertyId")
    _use_store_google(b)
    return google_apis.ga4_report(str(prop), int(b.get("days") or 28))


def gsc(b):
    (prop,) = need(b, "property")
    _use_store_google(b)
    return google_apis.gsc_report(prop, int(b.get("days") or 28))


def gsc_keywords(b):
    (prop,) = need(b, "property")
    _use_store_google(b)
    return google_apis.gsc_keywords(prop, int(b.get("days") or 90))


def gsc_sitemaps(b):
    (prop,) = need(b, "property")
    _use_store_google(b)
    return google_apis.gsc_sitemaps(prop)


def gsc_submit(b):
    prop, sitemap = need(b, "property", "sitemap")
    _use_store_google(b)
    google_apis.gsc_submit_sitemap(prop, sitemap)
    return {"ok": True}


def google_oauth_start(b):
    site_id, redirect = need(b, "siteId", "redirectUri")
    return {"url": google_oauth.start_url(site_id, _REQUEST["user"], redirect, b.get("loginHint"))}


def google_oauth_finish(b):
    code, state, redirect = need(b, "code", "state", "redirectUri")
    site_id = google_oauth.read_state(state, _REQUEST["user"])
    refresh_token, email = google_oauth.exchange(code, redirect)
    google_oauth.save(_db(), site_id, refresh_token, email)
    return {"siteId": site_id, "email": email}


def google_connection(b):
    (site_id,) = need(b, "siteId")
    row = google_oauth.load(_db(), site_id)
    return {"connected": bool(row), "email": google_oauth._a(row, "accountEmail") if row else None,
            "connectedAt": google_oauth._a(row, "$updatedAt") if row else None, "available": google_oauth.configured()}


def google_disconnect(b):
    (site_id,) = need(b, "siteId")
    return {"ok": google_oauth.delete(_db(), site_id)}


def google_properties(b):
    need(b, "siteId")
    _use_store_google(b)
    return google_apis.list_properties()


def seo_crawl(b):
    (url,) = need(b, "url")
    return crawler.crawl(url, max_pages=min(int(b.get("maxPages") or 50), 200))


def payments_refund(b):
    """Refund a Stripe PaymentIntent or PayPal capture. Omit amount for a full refund."""
    provider, ref = need(b, "provider", "paymentRef")
    amount = b.get("amount")
    if provider == "stripe":
        data = {"payment_intent": ref, "reason": "requested_by_customer"}
        if amount:
            data["amount"] = int(round(float(amount) * 100))
        r = requests.post("https://api.stripe.com/v1/refunds", auth=(env("STRIPE_SECRET_KEY"), ""), data=data,
                          headers={"Idempotency-Key": f"refund-{ref}-{amount or 'full'}"}, timeout=TIMEOUT)
        body = r.json()
        if not r.ok:
            raise HttpError(f"Stripe: {body.get('error', {}).get('message', r.text[:200])}", 502)
        return {"ok": True, "refundId": body["id"], "status": body["status"]}
    if provider == "paypal":
        base = "https://api-m.paypal.com" if os.environ.get("PAYPAL_ENV", "sandbox") == "live" else "https://api-m.sandbox.paypal.com"
        tok = requests.post(f"{base}/v1/oauth2/token", auth=(env("PAYPAL_CLIENT_ID"), env("PAYPAL_CLIENT_SECRET")),
                            data={"grant_type": "client_credentials"}, timeout=TIMEOUT)
        if not tok.ok:
            raise HttpError("PayPal: could not authenticate", 502)
        payload = {"amount": {"value": f"{float(amount):.2f}", "currency_code": b.get("currency", "USD")}} if amount else {}
        r = requests.post(f"{base}/v2/payments/captures/{ref}/refund", json=payload, timeout=TIMEOUT,
                          headers={"Authorization": f"Bearer {tok.json()['access_token']}", "PayPal-Request-Id": f"refund-{ref}-{amount or 'full'}"})
        body = r.json() if r.content else {}
        if not r.ok:
            raise HttpError(f"PayPal: {(body.get('details') or [{}])[0].get('description') or body.get('message') or r.text[:200]}", 502)
        return {"ok": True, "refundId": body.get("id"), "status": body.get("status")}
    raise HttpError(f"Can't refund provider '{provider}' automatically")


# --------------------------------------------------------------------------- email (Resend)
def _email_records(domain, d):
    out = []
    for r in d.get("records", []):
        name = r.get("name") or ""
        full = domain if name in ("", "@") else (name if name.endswith(domain) else f"{name}.{domain}")
        out.append({"type": r.get("type"), "name": full, "value": r.get("value"), "priority": r.get("priority"),
                    "status": r.get("status"), "purpose": r.get("record")})
    return out


def _status(d):
    s = d.get("status") or "pending"
    return "verified" if s == "verified" else "failed" if s == "failed" else "pending"


def email_setup(b):
    """Register the site's domain with Resend and publish its DNS records to Cloudflare."""
    (domain,) = need(b, "domain")
    existing = next((d for d in emails.resend("GET", "/domains").get("data", []) if d.get("name") == domain), None)
    d = emails.resend("GET", f"/domains/{existing['id']}") if existing else emails.resend("POST", "/domains", {"name": domain})
    records = _email_records(domain, d)
    added, skipped, failed = [], [], []
    if b.get("zoneId"):
        current = cf("GET", f"/zones/{b['zoneId']}/dns_records", params={"per_page": 500})
        for r in records:
            if any(c["type"] == r["type"] and c["name"].lower() == r["name"].lower() and _same_content(c.get("content"), r["value"])
                   for c in current):
                skipped.append(r["name"]); continue
            try:  # one record Cloudflare refuses must not stop the domain from being saved; the UI lists it to add by hand
                cf("POST", f"/zones/{b['zoneId']}/dns_records",
                   json=dns_payload({"type": r["type"], "name": r["name"], "content": r["value"], "priority": r.get("priority")}))
                added.append(f"{r['type']} {r['name']}")
            except HttpError as e:
                failed.append({"record": f"{r['type']} {r['name']}", "error": str(e)})
    try:
        emails.resend("POST", f"/domains/{d['id']}/verify")
    except HttpError:
        pass  # verification is retried by Resend; status shows the result
    return {"domainId": d["id"], "status": _status(d), "records": records, "addedToCloudflare": added, "alreadyPresent": skipped, "failed": failed}


def email_status(b):
    domain_id, domain = need(b, "domainId", "domain")
    d = emails.resend("GET", f"/domains/{domain_id}")
    if _status(d) != "verified":
        try:
            emails.resend("POST", f"/domains/{domain_id}/verify")
        except HttpError:
            pass
    return {"status": _status(d), "records": _email_records(domain, d)}


def email_test(b):
    (site,) = need(b, "site")
    if not site.get("ownerEmail") or not site.get("senderAddress"):
        raise HttpError("Enter your email and sender address first")
    subject, body_html, text = emails.test_email(site)
    res = emails.send(site, site["ownerEmail"], subject, body_html, text)
    return {"ok": True, "id": res.get("id"), "to": site["ownerEmail"]}


def _email_template(site_id, kind):
    """The store's saved design for an order email, or None for the built-in one."""
    from appwrite.query import Query
    try:
        rows = _db().list_rows("yancey", "templates", queries=[Query.equal("siteId", site_id), Query.equal("kind", kind), Query.limit(1)]).rows
    except Exception:  # noqa: BLE001 - no `kind` column yet
        return None
    return {"subject": _get(rows[0], "subject"), "html": _get(rows[0], "html")} if rows and _get(rows[0], "html") else None


def email_order_test(b):
    """'Send test' from the Order emails editor: renders the unsaved design with a sample order and mails it to the owner."""
    site, kind, html_body = need(b, "site", "kind", "html")
    if kind not in emails.SYSTEM_KINDS:
        raise HttpError("Unknown email type")
    if not emails.can_send(site):
        raise HttpError("Finish email setup for this site first (Settings → Email)", 409)
    sample = emails.sample_order(site)
    try:
        from appwrite.query import Query
        rows = _db().list_rows("yancey", "branding", queries=[Query.equal("siteId", site.get("$id")), Query.limit(1)]).rows
        sample["logoUrl"] = (_get(rows[0], "logo") or None) if rows else None
    except Exception:  # noqa: BLE001
        pass
    subject, body_html, text = emails.render_custom(site, {"subject": "[Test] " + (b.get("subject") or "Order email"), "html": html_body},
                                                    sample, site.get("currency"), "1Z999AA10123456784" if kind == "shipped" else None)
    res = emails.send(site, site["ownerEmail"], subject, body_html, text)
    return {"ok": True, "id": res.get("id"), "to": site["ownerEmail"]}


def email_order(b):
    """Customer notifications sent from the dashboard (currently: shipped)."""
    site, order = need(b, "site", "order")
    if not emails.can_send(site):
        raise HttpError("Finish email setup for this site first (Settings → Email)", 409)
    if not order.get("customerEmail"):
        raise HttpError("This order has no customer email")
    subject, body_html, text = emails.order_shipped(site, order, b.get("tracking"), _email_template(site.get("$id") or order.get("siteId"), "shipped"))
    res = emails.send(site, order["customerEmail"], subject, body_html, text, idempotency_key=f"shipped-{order.get('$id')}")
    return {"ok": True, "id": res.get("id")}


def _field(obj, key):
    """Read a row field from an SDK model or a dict (row data lives under .data on models)."""
    if isinstance(obj, dict):
        return obj.get(key)
    data = getattr(obj, "data", None)
    if isinstance(data, dict) and key in data:
        return data[key]
    return getattr(obj, key.lstrip("$"), None)


def _receipt_downloads(db, order_id, items):
    """The order's download links for a resent receipt: one per download record, with a fresh 7-day expiry when the
    old one has run out (the download count is kept, so the per-item limit still applies). Revoked records (refunds)
    and used-up ones get no link. A bundle's records (bundleId set) become one entry that points to the order's
    downloads page, so a big bundle is one line. Returns (downloads for emails.order_receipt, titles that are used up)."""
    import datetime as dt
    import downloads as dl
    from appwrite.query import Query
    rows, last = [], None
    while True:   # paged: an all-access order has a record per product
        page = db.list_rows("yancey", "downloads", queries=[Query.equal("orderId", order_id), Query.limit(100)]
                            + ([Query.cursor_after(last)] if last else [])).rows
        rows += page
        if len(page) < 100:
            break
        last = _field(page[-1], "$id")
    now = dt.datetime.now(dt.timezone.utc)
    products, out, used_up, bundles = {}, [], [], {}
    for rec in rows:
        if _field(rec, "revokedAt"):
            continue
        if _field(rec, "bundleId"):
            bundles.setdefault(_field(rec, "bundleId"), []).append(rec)
            continue
        rid, pid, vid = _field(rec, "$id"), _field(rec, "productId"), _field(rec, "variantId")
        item = next((i for i in items if i.get("productId") == pid and (not vid or i.get("variantId") == vid)), {})
        if pid not in products:
            try:
                products[pid] = db.get_row("yancey", "products", pid)
            except Exception:  # noqa: BLE001 - product deleted since the sale
                products[pid] = None
        p = products[pid]
        variants = _field(p, "variants") if p is not None else None
        variants = json.loads(variants) if isinstance(variants, str) else (variants or [])
        v = next((x for x in variants if x.get("id") == vid), None) if vid else None
        has_file = bool((v or {}).get("deliverableFileId") or (p is not None and _field(p, "deliverableFileId")))
        title = item.get("title") or (_field(p, "title") if p is not None else None) or "Your download"
        if (_field(rec, "downloadCount") or 0) >= (_field(rec, "maxDownloads") or dl.MAX_DOWNLOADS):
            used_up.append(title)
            continue
        expires = _field(rec, "expiresAt")
        if has_file and (not expires or dl.epoch(expires) <= dl.epoch(now) + 3600):
            expires = dl.new_expiry(now).isoformat()
            db.update_row("yancey", "downloads", rid, {"expiresAt": expires})
        out.append({"download": {"expiresAt": expires}, "title": title, "hasFile": has_file,
                    "token": dl.make_token(rid, order_id, pid, expires) if has_file else None})
    for bid, recs in bundles.items():
        ids = list({_field(r, "productId") for r in recs} | {bid})
        found = {}
        for i in range(0, len(ids), 100):
            for p in db.list_rows("yancey", "products", queries=[Query.equal("$id", ids[i:i + 100]), Query.limit(100)]).rows:
                found[_field(p, "$id")] = p
        def has_file(p):
            vs = _field(p, "variants") if p is not None else None
            vs = json.loads(vs) if isinstance(vs, str) else (vs or [])
            return bool(p is not None and (_field(p, "deliverableFileId") or any(v.get("deliverableFileId") for v in vs)))
        bundle = found.get(bid)
        item = next((i for i in items if i.get("productId") == bid), {})
        out.append({"bundle": True, "all": bool(bundle is not None and _field(bundle, "bundleAll")),
                    "title": item.get("title") or (_field(bundle, "title") if bundle is not None else None) or "Your bundle",
                    "parts": [{"hasFile": has_file(found.get(_field(r, "productId")))} for r in recs]})
    return out, used_up


def email_receipt(b):
    """'Resend receipt' on an order: the paid order's receipt again, to the buyer, with working download links."""
    import time
    import downloads as dl
    from appwrite.query import Query
    site, order_in = need(b, "site", "order")
    if not emails.can_send(site):
        raise HttpError("Finish email setup for this site first (Settings → Email)", 409)
    db = _db()
    try:
        row = db.get_row("yancey", "orders", str(order_in.get("$id") or ""))  # the stored order, not the browser's copy
    except Exception:  # noqa: BLE001
        raise HttpError("Order not found", 404)
    if _field(row, "siteId") != site.get("$id"):
        raise HttpError("This order belongs to another store", 403)
    email = _field(row, "customerEmail")
    if not email:
        raise HttpError("This order has no customer email")
    if _field(row, "financialStatus") not in ("paid", "partially_refunded"):
        raise HttpError("Only paid orders have a receipt to send")
    items = _field(row, "items")
    items = json.loads(items) if isinstance(items, str) else (items or [])
    order_id = _field(row, "$id")
    order = {k: _field(row, k) for k in ("number", "total", "subtotal", "customerName", "customerEmail", "discountCode",
                                         "discountAmount", "shippingTotal", "taxTotal", "currency", "siteId")}
    order.update({"$id": order_id, "items": items})
    if not dl.configured():
        raise HttpError("DOWNLOAD_LINK_SECRET is not set on the site-ops function, so download links can't be signed", 500)
    order["downloads"], used_up = _receipt_downloads(db, order_id, items)
    try:
        rows = db.list_rows("yancey", "branding", queries=[Query.equal("siteId", site.get("$id")), Query.limit(1)]).rows
        order["logoUrl"] = (_field(rows[0], "logo") or None) if rows else None
    except Exception:  # noqa: BLE001
        pass
    if site.get("themeId") == "moonbear" and site.get("domain"):
        order["bannerUrl"] = f"https://{site['domain']}/banner.jpg"  # the storefront Worker serves the theme's banner
    subject, body_html, text = emails.order_receipt(site, order, _email_template(site.get("$id"), "receipt"))
    # A double click inside the same minute sends one email; clicking again later sends another.
    res = emails.send(site, email, subject, body_html, text, idempotency_key=f"receipt-resend-{order_id}-{int(time.time() // 60)}")
    return {"ok": True, "id": res.get("id"), "to": email, "links": sum(sum(1 for x in d["parts"] if x["hasFile"]) if d.get("bundle") else (1 if d.get("token") else 0) for d in order["downloads"]), "usedUp": used_up}


def email_recovery(b):
    site, checkout = need(b, "site", "checkout")
    if not emails.can_send(site):
        raise HttpError("Finish email setup for this site first (Settings → Email)", 409)
    if not checkout.get("email"):
        raise HttpError("This checkout has no email address")
    subject, body_html, text = emails.abandoned_cart(site, checkout)
    res = emails.send(site, checkout["email"], subject, body_html, text, idempotency_key=f"recovery-{checkout.get('$id')}")
    return {"ok": True, "id": res.get("id")}


def email_campaign(b):
    """Send a campaign through Resend's batch API (100 per request). Each email gets its own unsubscribe link."""
    site, subject, body, recipients = need(b, "site", "subject", "html", "recipients")
    test = bool(b.get("test"))
    if not emails.can_send(site):
        raise HttpError("Finish email setup for this site first (Settings → Email)", 409)
    if not test and "{{unsubscribe_url}}" not in body:
        raise HttpError("Campaign emails must include an {{unsubscribe_url}} link")
    if len(recipients) > 5000:
        raise HttpError("Send at most 5,000 recipients per campaign")
    base = (os.environ.get("CHECKOUT_PUBLIC_URL") or "").rstrip("/")
    if not test and not base:
        raise HttpError("CHECKOUT_PUBLIC_URL is not set on site-ops (the checkout function's public domain)", 500)
    one = lambda r: emails.marketing_message(site, subject, body, r, base, test)

    sent, failed, last_error = 0, 0, None
    batch_key = b.get("campaignId") or "test"
    for i in range(0, len(recipients), 100):
        chunk = [r for r in recipients[i:i + 100] if r.get("email")]
        try:
            emails.resend("POST", "/emails/batch", [one(r) for r in chunk], idempotency_key=f"campaign-{batch_key}-{i}")
            sent += len(chunk)
        except HttpError as e:  # keep going; report partial failures
            failed += len(chunk)
            last_error = str(e)
    return {"ok": failed == 0, "sent": sent, "failed": failed, "error": last_error}


def _import(kind):
    def handler(b):
        site_id, rows = need(b, "siteId", "rows")
        if not isinstance(rows, list) or len(rows) > 2000:
            raise HttpError("Send between 1 and 2000 rows per request")
        db = _db()
        try:
            db.get_row(os.environ.get("APPWRITE_DATABASE_ID", "yancey"), "sites", site_id)
        except Exception:  # noqa: BLE001
            raise HttpError("Unknown store", 404)
        return importer.run(db, kind, site_id, rows, b.get("options") or {}, os.environ.get("APPWRITE_DATABASE_ID", "yancey"))
    return handler


def import_images(b):
    from appwrite.services.storage import Storage
    (site_id,) = need(b, "siteId")
    return imagecopy.run(_db(), Storage(appwrite_client()), site_id, database_id=os.environ.get("APPWRITE_DATABASE_ID", "yancey"),
                         bucket=os.environ.get("APPWRITE_BUCKET_ID", "files"),
                         public_endpoint=os.environ.get("APPWRITE_PUBLIC_ENDPOINT") or os.environ["APPWRITE_FUNCTION_API_ENDPOINT"],
                         project_id=os.environ["APPWRITE_FUNCTION_PROJECT_ID"], budget_seconds=min(int(b.get("seconds") or 20), 22))


def import_summary(b):
    """Counts for the Import page: what's in this store now and how many Shopify-hosted images remain."""
    from appwrite.query import Query
    (site_id,) = need(b, "siteId")
    db, DBID = _db(), os.environ.get("APPWRITE_DATABASE_ID", "yancey")
    def count(table, *q):
        # Appwrite caps `total` at 5,000, so page through ids ourselves.
        n, cursor = 0, None
        while True:
            page = db.list_rows(DBID, table, queries=[Query.equal("siteId", site_id), *q, Query.select(["$id"]), Query.limit(1000)]
                                + ([Query.cursor_after(cursor)] if cursor else []), total=False).rows
            n += len(page)
            if len(page) < 1000:
                return n
            cursor = importer._a(page[-1], "$id")
    w = importer.Writer(db, DBID)
    products = w.all_for_site("products", site_id)
    return {"products": len(products), "customers": count("customers"), "subscribers": count("customers", Query.equal("acceptsMarketing", True)),
            "orders": count("orders"), "imagesOnShopify": sum(len(imagecopy.pending_urls(p)) for p in products)}


def _site(site_id):
    try:
        return _db().get_row(os.environ.get("APPWRITE_DATABASE_ID", "yancey"), "sites", site_id)
    except Exception:  # noqa: BLE001
        raise HttpError("Unknown store", 404)


def _shopify_domain(b):
    site_id, domain = b.get("siteId"), shopify_urls.clean_domain(b.get("shopifyDomain"))
    if not site_id or not domain:
        raise HttpError("Missing: siteId, shopifyDomain")
    _site(site_id)
    return site_id, domain


def urls_scan(b):
    site_id, domain = _shopify_domain(b)
    return shopify_urls.scan(_db(), os.environ.get("APPWRITE_DATABASE_ID", "yancey"), site_id, domain)


def import_content(b):
    site_id, domain = _shopify_domain(b)
    kind = b.get("kind")
    if kind not in ("articles", "pages"):
        raise HttpError("kind must be articles or pages")
    return shopify_urls.import_content(_db(), os.environ.get("APPWRITE_DATABASE_ID", "yancey"), site_id, domain, kind)


def import_redirects(b):
    site_id, rows = need(b, "siteId", "rows")
    if not isinstance(rows, list) or len(rows) > 5000:
        raise HttpError("Send between 1 and 5000 redirects per request")
    site = _site(site_id)
    hosts = [importer._a(site, "domain"), importer._a(site, "shopifyDomain"), *(b.get("ownHosts") or [])]
    return shopify_urls.import_redirects(_db(), os.environ.get("APPWRITE_DATABASE_ID", "yancey"), site_id, rows, hosts)


def import_shopify_redirects(b):
    site_id, domain = _shopify_domain(b)
    if not shopify_urls.admin_token():
        raise HttpError("Set SHOPIFY_ADMIN_TOKEN on the site-ops function, or upload Shopify's URL redirects export instead", 409)
    site = _site(site_id)
    rows = shopify_urls.shopify_redirects(domain)
    return shopify_urls.import_redirects(_db(), os.environ.get("APPWRITE_DATABASE_ID", "yancey"), site_id, rows,
                                         [importer._a(site, "domain"), domain])


def deliverable_upload_url(b):
    """Admin-only: a 15-minute presigned PUT into the private R2 bucket. Only the file ID goes on the product."""
    site_id, name = need(b, "siteId", "name")
    name, size = r2.safe_name(name), int(b.get("size") or 0)
    if not r2.allowed(name):
        raise HttpError(f"Download files must be one of: {', '.join(sorted(r2.EXTENSIONS))}")
    if size > r2.MAX_BYTES:
        raise HttpError(f"File is larger than {r2.MAX_BYTES // 1024 ** 2} MB")
    try:
        _db().get_row(os.environ.get("APPWRITE_DATABASE_ID", "yancey"), "sites", site_id)
    except Exception:  # noqa: BLE001
        raise HttpError("Unknown store", 404)
    file_id = r2.new_file_id()
    try:
        url = r2.upload_url(site_id, file_id)
    except r2.NotConfigured as e:
        raise HttpError(str(e), 500)
    return {"fileId": file_id, "name": name, "uploadUrl": url, "expiresIn": 900}


def finance_processors(b):
    return finance.summary(max(1, min(int(b.get("days") or 30), 366)))


def automations_preview(b):
    return automations.run(appwrite_client(), dry_run=True, site_id=b.get("siteId"))


def automations_run(b):
    return automations.run(appwrite_client(), site_id=b.get("siteId"))


ROUTES = {
    "/health": health,
    "/cloudflare/zone": cf_zone,
    "/cloudflare/zones/find": cf_zones_find,
    "/cloudflare/zones/create": cf_zones_create,
    "/cloudflare/dns/list": cf_dns_list,
    "/cloudflare/dns/create": cf_dns_create,
    "/cloudflare/dns/update": cf_dns_update,
    "/cloudflare/dns/delete": cf_dns_delete,
    "/cloudflare/purge": cf_purge,
    "/cloudflare/connect-hosting": cf_connect_hosting,
    "/hosting/sites": hosting_sites,
    "/hosting/site": hosting_site,
    "/hosting/deployments": hosting_deployments,
    "/hosting/redeploy": hosting_redeploy,
    "/google/ga4": ga4,
    "/google/gsc": gsc,
    "/google/gsc/keywords": gsc_keywords,
    "/google/gsc/sitemaps": gsc_sitemaps,
    "/google/gsc/submit-sitemap": gsc_submit,
    "/google/oauth/start": google_oauth_start,
    "/google/oauth/finish": google_oauth_finish,
    "/google/connection": google_connection,
    "/google/disconnect": google_disconnect,
    "/google/properties": google_properties,
    "/seo/crawl": seo_crawl,
    "/seo/rankings": seo_data.rankings,
    "/seo/ideas": seo_data.ideas,
    "/seo/competitors": seo_data.competitors,
    "/seo/competitor-keywords": seo_data.competitor_keywords,
    "/payments/refund": payments_refund,
    "/email/setup": email_setup,
    "/email/status": email_status,
    "/email/test": email_test,
    "/email/order": email_order,
    "/email/receipt": email_receipt,
    "/email/order-test": email_order_test,
    "/email/recovery": email_recovery,
    "/email/campaign": email_campaign,
    "/import/products": _import("products"),
    "/import/customers": _import("customers"),
    "/import/orders": _import("orders"),
    "/import/images": import_images,
    "/import/summary": import_summary,
    "/urls/scan": urls_scan,
    "/import/content": import_content,
    "/import/redirects": import_redirects,
    "/import/shopify-redirects": import_shopify_redirects,
    "/deliverables/upload-url": deliverable_upload_url,
    "/finance/processors": finance_processors,
    "/automations/preview": automations_preview,
    "/automations/run": automations_run,
}


def _body(req):
    try:
        data = req.body_json
    except Exception:  # empty or non-JSON body
        raw = getattr(req, "body_text", None) or getattr(req, "body", None) or "{}"
        data = json.loads(raw) if isinstance(raw, str) and raw.strip() else {}
    return data if isinstance(data, dict) else {}


def main(context):
    path = (context.req.path or "/").rstrip("/") or "/"
    headers = {k.lower(): v for k, v in (context.req.headers or {}).items()}
    if headers.get("x-appwrite-trigger") == "schedule":  # Appwrite's timer, not a person: send due automation emails
        _REQUEST["key"] = headers.get("x-appwrite-key") or os.environ.get("APPWRITE_API_KEY", "")
        try:
            return context.res.json(automations.run(appwrite_client(), log=context.error))
        except Exception as e:  # noqa: BLE001
            context.error(f"automations: {e!r}")
            return context.res.json({"error": str(e)}, 500)
    handler = ROUTES.get(path)
    if not handler:
        return context.res.json({"error": f"Unknown route {path}"}, 404)
    try:
        require_admin(context)
        return context.res.json(handler(_body(context.req)))
    except HttpError as e:
        return context.res.json({"error": str(e)}, e.status)
    except requests.RequestException as e:
        context.error(f"{path}: {e!r}")
        return context.res.json({"error": f"Upstream request failed: {e}"}, 502)
    except Exception as e:  # noqa: BLE001 - always answer JSON so the UI can show it
        context.error(f"{path}: {e!r}")
        return context.res.json({"error": str(e) or e.__class__.__name__}, 500)
