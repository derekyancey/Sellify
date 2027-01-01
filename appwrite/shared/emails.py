"""
Transactional email via Resend (free tier: 3,000 emails/month).

SOURCE OF TRUTH: appwrite/shared/emails.py. Each Appwrite function deploys its own folder,
so `python appwrite/sync_shared.py` copies this file into every function. Don't edit the copies.

Nothing is sent unless the site's email setup is complete (see can_send).
"""
import base64
import hashlib
import hmac
import html
import json
import os

import requests

from errors import HttpError

API = "https://api.resend.com"


def resend(method, path, json=None, idempotency_key=None):
    key = os.environ.get("RESEND_API_KEY")
    if not key:
        raise HttpError("RESEND_API_KEY is not set on this function", 500)
    headers = {"Authorization": f"Bearer {key}"}
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key[:256]
    r = requests.request(method, API + path, json=json, headers=headers, timeout=20)
    body = r.json() if r.content else {}
    if not r.ok:
        raise HttpError(f"Resend: {body.get('message') or r.text[:200]}", 502)
    return body


# --------------------------------------------------------------------------- gating
def get(site, key):
    if isinstance(site, dict):
        return site.get(key)
    data = getattr(site, "data", None)
    return data.get(key) if isinstance(data, dict) else getattr(site, key, None)


def can_send(site):
    """Emails go out only after the owner gave their email and the sending domain is verified."""
    return bool(get(site, "ownerEmail") and get(site, "senderAddress") and get(site, "emailStatus") == "verified"
                and os.environ.get("RESEND_API_KEY"))


def sender(site):
    name = (get(site, "senderName") or get(site, "name") or "").replace('"', "").strip()
    return f"{name} <{get(site, 'senderAddress')}>" if name else get(site, "senderAddress")


def send(site, to, subject, body_html, text, idempotency_key=None):
    payload = {"from": sender(site), "to": [to], "subject": subject, "html": body_html, "text": text}
    if get(site, "ownerEmail"):
        payload["reply_to"] = get(site, "ownerEmail")
    return resend("POST", "/emails", payload, idempotency_key)


# --------------------------------------------------------------------------- templates
def _money(v, currency):
    sym = {"USD": "$", "CAD": "$", "AUD": "$", "EUR": "€", "GBP": "£"}.get((currency or "USD").upper(), "")
    return f"{sym}{float(v):,.2f}" + ("" if sym else f" {currency}")


def _layout(site, heading, intro, items, total, currency, footer, extra=""):
    e = html.escape
    rows = "".join(
        f'<tr><td style="padding:6px 0">{e(str(i["quantity"]))} × {e(i["title"])}</td>'
        f'<td style="padding:6px 0;text-align:right">{_money(i["price"] * i["quantity"], currency)}</td></tr>' for i in items)
    total_row = (f'<tr><td style="padding:8px 0;border-top:1px solid #e4e4e7"><strong>Total</strong></td>'
                 f'<td style="padding:8px 0;border-top:1px solid #e4e4e7;text-align:right"><strong>{_money(total, currency)}</strong></td></tr>') if total is not None else ""
    store = e(get(site, "senderName") or get(site, "name") or "")
    domain = e(get(site, "domain") or "")
    return f"""<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#18181b">
<div style="max-width:520px;margin:0 auto;padding:24px">
  <div style="font-weight:700;font-size:18px;margin-bottom:16px">{store}</div>
  <div style="background:#fff;border-radius:12px;padding:24px">
    <h1 style="font-size:20px;margin:0 0 8px">{e(heading)}</h1>
    <p style="margin:0 0 16px;color:#52525b">{intro}</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">{rows}{total_row}</table>
    {extra}
  </div>
  <p style="font-size:12px;color:#71717a;margin-top:16px">{footer} <a href="https://{domain}" style="color:#71717a">{domain}</a></p>
</div></body></html>"""


def _text(heading, intro, items, total, currency):
    lines = [heading, "", intro, ""] + [f"{i['quantity']} x {i['title']}  {_money(i['price'] * i['quantity'], currency)}" for i in items]
    if total is not None:
        lines += ["", f"Total: {_money(total, currency)}"]
    return "\n".join(lines)



# --------------------------------------------------------------------------- download links in order emails
def _order_downloads(order):
    """[{title, hasFile, url, expires, files}] for the digital items of an order (links need DOWNLOAD_LINK_SECRET +
    CHECKOUT_PUBLIC_URL). A bundle is one entry whose url is the order's downloads page (order["downloadsUrl"]),
    with files = how many of its products have a file, so a 100-product bundle is one line, not 100 links."""
    import downloads as dl
    import datetime as _dt
    def when(exp):
        try:
            return _dt.datetime.fromtimestamp(dl.epoch(exp), _dt.timezone.utc).strftime("%B %-d, %Y") if exp else None
        except Exception:  # noqa: BLE001
            return None
    out = []
    for d in order.get("downloads") or []:
        if d.get("bundle"):
            parts = d.get("parts") or []
            files = sum(1 for x in parts if x.get("hasFile", True))
            exp = next((get(x.get("download"), "expiresAt") for x in parts if x.get("download") is not None), None)
            out.append({"title": d.get("title") or "Your bundle", "hasFile": files > 0, "url": order.get("downloadsUrl"),
                        "expires": when(exp), "files": files, "all": bool(d.get("all"))})
            continue
        url = d.get("url") or (dl.link(d["token"]) if d.get("token") else None)
        rec = d.get("download")
        exp = get(rec, "expiresAt") if rec is not None else d.get("expiresAt")
        out.append({"title": d.get("title") or "Your download", "hasFile": bool(d.get("hasFile", True)), "url": url, "expires": when(exp), "files": None})
    return out


def _files_label(d):
    n = d["files"]
    return ("All access · " if d.get("all") else "") + f"{n} file{'s' if n != 1 else ''}"


def downloads_html(order):
    e = html.escape
    items = _order_downloads(order)
    if not items:
        return ""
    rows = []
    for d in items:
        if d["url"] and d["hasFile"]:
            label = "View files" if d["files"] is not None else "Download"
            sub = f'<div style="font-size:12px;color:#71717a">{e(_files_label(d))}</div>' if d["files"] is not None else ""
            rows.append(f'<tr><td style="padding:10px 0;border-top:1px solid #e4e4e7">{e(d["title"])}{sub}</td>'
                        f'<td style="padding:10px 0;border-top:1px solid #e4e4e7;text-align:right">'
                        f'<a href="{e(d["url"], quote=True)}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;'
                        f'padding:9px 16px;border-radius:8px;font-weight:600">{label}</a></td></tr>')
        else:
            rows.append(f'<tr><td style="padding:10px 0;border-top:1px solid #e4e4e7">{e(d["title"])}</td>'
                        f'<td style="padding:10px 0;border-top:1px solid #e4e4e7;text-align:right;color:#71717a">Coming soon. We\'ll email it when it\'s ready.</td></tr>')
    until = next((d["expires"] for d in items if d["expires"]), None)
    note = (f'<p style="font-size:12px;color:#71717a;margin:8px 0 0">Links work for 5 downloads each' + (f' until {e(until)}' if until else "") +
            '. Lost one? Just reply to this email.</p>')
    return ('<div style="margin-top:20px"><div style="font-weight:700;margin-bottom:4px">Your downloads</div>'
            f'<table style="width:100%;border-collapse:collapse;font-size:14px">{"".join(rows)}</table>{note}</div>')


ACCENT = "#e9b0ff"   # the purple used for "Thank You," and the buttons


SANS = "Inter,Helvetica,Arial,sans-serif"
MONO = "'Geist Mono','Courier New',monospace"
FONTS_LINK = '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;900&amp;family=Geist+Mono&amp;display=swap" rel="stylesheet">'


def downloads_cards_html(order):
    """MoonBear-style download list: a dark rounded card, each product name centered with a purple Download link."""
    e = html.escape
    rows = []
    for d in _order_downloads(order):
        if d["url"] and d["hasFile"] and d["files"] is not None:
            action = (f'<div style="font-family:{MONO};font-size:14px;color:#a1a1aa;padding-bottom:8px">{e(_files_label(d))}</div>'
                      f'<a href="{e(d["url"], quote=True)}" style="font-family:{MONO};font-size:20px;color:{ACCENT};'
                      f'text-decoration:none">View &amp; download</a>')
        elif d["url"] and d["hasFile"]:
            action = (f'<a href="{e(d["url"], quote=True)}" style="font-family:{MONO};font-size:20px;color:{ACCENT};'
                      f'text-decoration:none">Download</a>')
        else:
            action = f'<span style="font-family:{MONO};font-size:14px;color:#a1a1aa">Coming soon, we\'ll email it when it\'s ready</span>'
        rows.append(f'<tr><td align="center" style="padding:26px 28px 6px;font-size:30px;font-weight:700;color:#ffffff;line-height:1.2">{e(d["title"])}</td></tr>'
                    f'<tr><td align="center" style="padding:0 28px 26px">{action}</td></tr>')
    if not rows:
        return ""
    return ('<table width="100%" cellpadding="0" cellspacing="0" style="background:#111111;border-radius:24px">' + "".join(rows) + "</table>")


def download_all_url(site, order):
    oid = order.get("$id")
    return f"https://{get(site, 'domain')}/account" + (f"?checkout={oid}" if oid else "")


def downloads_text(order):
    lines = []
    for d in _order_downloads(order):
        name = f"{d['title']} ({_files_label(d)})" if d["files"] is not None else d["title"]
        lines.append(f"{name}: {d['url']}" if d["url"] and d["hasFile"] else f"{name}: coming soon, we'll email it when it's ready")
    return ("Your downloads\n" + "\n".join(lines)) if lines else ""


# --------------------------------------------------------------------------- editable order emails (admin: Marketing -> Order emails)
SYSTEM_KINDS = ("receipt", "shipped", "owner_alert")


def _strip_tags(h):
    import re
    h = re.sub(r"(?is)<(style|head|script).*?</\1>", "", h)
    h = re.sub(r"(?i)<br\s*/?>|</(p|div|tr|h\d)>", "\n", h)
    h = re.sub(r"(?i)<a [^>]*href=\"([^\"]+)\"[^>]*>(.*?)</a>", r"\2 (\1)", h)
    return re.sub(r"\n\s*\n+", "\n\n", re.sub(r"<[^>]+>", "", html.unescape(h))).strip()


def render_custom(site, template, order, currency, tracking=None):
    """Fill the store's own design (saved from the admin) with this order. Returns (subject, html, text).
    Order downloads are never lost: a design without {{downloads}} gets the download block added at the bottom."""
    e = html.escape
    cur = currency or "USD"
    rows = "".join(
        f'<tr><td style="padding:6px 0">{e(str(i["quantity"]))} × {e(i["title"])}</td>'
        f'<td style="padding:6px 0;text-align:right">{_money(i["price"] * i["quantity"], cur)}</td></tr>' for i in order.get("items", []))
    store = get(site, "senderName") or get(site, "name") or ""
    name = (order.get("customerName") or "there").strip() or "there"
    if name.islower():          # a name taken from an email address ("derek"): make it read like a name
        name = name.title()
    plain = {"store_name": store, "store_url": f"https://{get(site, 'domain')}", "customer_name": name, "first_name": name.split(" ")[0],
             "customer_email": order.get("customerEmail") or "", "logo_url": order.get("logoUrl") or "", "banner_url": order.get("bannerUrl") or "", "order_number": str(order.get("number", "")),
             "order_total": _money(order.get("total") or 0, cur), "tracking": tracking or "", "payment_provider": order.get("paymentProvider") or "checkout"}
    plain["download_all_url"] = download_all_url(site, order)
    raw = {"order_items": f'<table style="width:100%;border-collapse:collapse;font-size:14px">{rows}</table>', "downloads": downloads_html(order),
           "downloads_cards": downloads_cards_html(order)}

    def fill(text, html_mode):
        for k, v in plain.items():
            text = text.replace("{{" + k + "}}", e(v) if html_mode else v)
        for k, v in raw.items():
            text = text.replace("{{" + k + "}}", v if html_mode else _strip_tags(v))
        return text

    body = template["html"]
    if raw["downloads"] and "{{downloads}}" not in body and "{{downloads_cards}}" not in body:
        body = body.replace("</body>", "{{downloads}}</body>", 1) if "</body>" in body else body + "{{downloads}}"
    if "<body" not in body.lower():   # a design saved as a fragment: no white margin, and the page takes the design's own background
        import re
        bg = re.search(r"background:\s*(#[0-9a-fA-F]{3,8})", body)
        body = f'<!doctype html><html><body style="margin:0{";background:" + bg.group(1) if bg else ""}">{body}</body></html>'
    out_html = fill(body, True)
    subject = fill(template.get("subject") or f"Order #{plain['order_number']}", False)
    return subject, out_html, _strip_tags(out_html)


def sample_order(site):
    """A made-up order for 'Send test' in the admin, with a placeholder download button."""
    return {"$id": "sample", "number": 1042, "customerName": "Alex Sample", "customerEmail": get(site, "ownerEmail"), "paymentProvider": "stripe", "total": 29.0,
            "items": [{"title": "Sample LUT pack", "quantity": 1, "price": 19.0}, {"title": "Sample overlay pack", "quantity": 1, "price": 10.0}],
            "downloads": [{"title": "Sample LUT pack", "hasFile": True, "url": f"https://{get(site, 'domain') or 'example.com'}/"},
                          {"title": "Sample overlay pack", "hasFile": True, "url": f"https://{get(site, 'domain') or 'example.com'}/"}]}


def _dark_receipt(site, order, cur):
    e = html.escape
    name = (order.get("customerName") or "there").strip() or "there"
    first = (name.title() if name.islower() else name).split(" ")[0]
    store = e(get(site, "senderName") or get(site, "name") or "")
    url = download_all_url(site, order)
    keep = _keep_note(site, order)
    banner, logo = order.get("bannerUrl"), order.get("logoUrl")
    if banner:
        head = f'<tr><td style="padding:0"><img src="{e(banner, quote=True)}" width="640" alt="{store}" style="display:block;width:100%;height:auto;border:0"></td></tr>'
    elif logo:
        head = f'<tr><td align="center" style="padding:36px 28px 0"><img src="{e(logo, quote=True)}" width="320" alt="{store}" style="display:block;width:320px;max-width:80%;height:auto;margin:0 auto;border:0"></td></tr>'
    else:
        head = f'<tr><td align="center" style="padding:36px 28px 0;font-size:30px;font-weight:900;color:#ffffff">{store}</td></tr>'
    body = f"""<!doctype html><html><head><meta charset="utf-8">{FONTS_LINK}</head><body style="margin:0;background:#000000;font-family:{SANS};color:#ffffff">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#000000"><tr><td align="center" style="padding:0">
 <table width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%">
  {head}
  <tr><td style="padding:32px 28px 48px">
  <table width="100%" cellpadding="0" cellspacing="0">
  <tr><td style="font-family:{SANS};font-size:32px;font-weight:700;line-height:1.15;padding-bottom:8px"><span style="color:{ACCENT}">Thank You,</span> {e(first)}!</td></tr>
  <tr><td style="font-family:{SANS};font-size:18px;color:#ffffff;padding-bottom:28px">Download your files below</td></tr>
  <tr><td>{downloads_cards_html(order)}</td></tr>
  <tr><td style="padding-top:28px"><a href="{e(url, quote=True)}" style="display:block;text-align:center;background:{ACCENT};color:#000000;text-decoration:none;font-family:{SANS};font-size:24px;font-weight:700;padding:20px 0;border-radius:14px">Download All</a></td></tr>
  <tr><td style="padding-top:32px;font-family:{MONO};font-size:12px;line-height:1.6;color:#71717a;text-align:center">Order #{e(str(order['number']))} · {_money(order['total'], cur)}<br>Links work for 5 downloads each.{"<br>" + e(keep) if keep else ""}<br>Questions? Just reply to this email.</td></tr>
  </table>
  </td></tr>
 </table></td></tr></table></body></html>"""
    text = f"Thank You, {first}!\nDownload your files below\n\n{downloads_text(order)}\n\nAll your orders: {url}" + (f"\n{keep}" if keep else "")
    return body, text


def _keep_note(site, order):
    """For bundle orders: where the files stay available (the account page renews links and adds new products)."""
    if not any(d.get("bundle") for d in order.get("downloads") or []):
        return ""
    return f"Your bundle stays in your account: sign in at {get(site, 'domain')}/account with this email, anytime."


def order_receipt(site, order, template=None):
    order.setdefault("downloadsUrl", download_all_url(site, order))   # where a bundle's files are listed
    cur = get(site, "currency") or "USD"
    digital = bool(order.get("downloads"))
    # A download-style design only makes sense for orders that have downloads; physical orders use the built-in receipt.
    if template and template.get("html") and (digital or "{{downloads_cards}}" not in template["html"]):
        return render_custom(site, template, order, cur)
    if digital:
        return (f"Your downloads from {get(site, 'senderName') or get(site, 'name') or 'the store'} (order #{order['number']})",) + \
            _dark_receipt(site, order, cur)
    heading = f"Thanks for your order #{order['number']}"
    intro = (f"Hi {html.escape(order.get('customerName') or 'there')}, we've received your payment"
             + (". Your downloads are below." if digital else " and are getting your order ready."))
    text = _text(heading, intro, order["items"], order["total"], cur)
    if digital:
        text += "\n\n" + downloads_text(order)
    return (f"Order #{order['number']} confirmed",
            _layout(site, heading, intro, order["items"], order["total"], cur, "Questions? Just reply to this email.", downloads_html(order)),
            text)


def order_shipped(site, order, tracking=None, template=None):
    cur = get(site, "currency") or "USD"
    if template and template.get("html"):
        return render_custom(site, template, order, cur, tracking)
    heading = f"Your order #{order['number']} is on its way"
    intro = "Good news: your order has shipped."
    if tracking:
        intro += f" Tracking: {html.escape(tracking)}"
    return (f"Order #{order['number']} has shipped",
            _layout(site, heading, intro, order["items"], None, cur, "Questions? Just reply to this email."),
            _text(heading, intro, order["items"], None, cur))


def owner_new_order(site, order, template=None):
    cur = get(site, "currency") or "USD"
    if template and template.get("html"):
        return render_custom(site, template, order, cur)
    heading = f"New order #{order['number']}: {_money(order['total'], cur)}"
    intro = f"{html.escape(order.get('customerName') or '')} ({html.escape(order.get('customerEmail') or 'no email')}) paid via {html.escape(order.get('paymentProvider') or 'checkout')}."
    return (heading, _layout(site, heading, intro, order["items"], order["total"], cur, "Sent by Yancey for"),
            _text(heading, intro, order["items"], order["total"], cur))


def test_email(site):
    heading = "Email is set up 🎉"
    intro = "This is a test from Yancey. Order receipts and alerts for this store will look like this."
    sample = [{"title": "Sample product", "quantity": 1, "price": 10}]
    cur = get(site, "currency") or "USD"
    return ("Yancey test email", _layout(site, heading, intro, sample, 10, cur, "Sent by Yancey for"),
            _text(heading, intro, sample, 10, cur))


# --------------------------------------------------------------------------- abandoned cart
def cart_link(site, items):
    """Link back to the store with the cart encoded; yancey.js restores it from ?yancey_cart=."""
    raw = json.dumps([{"productId": i["productId"], "quantity": i["quantity"], **({"variantId": i["variantId"]} if i.get("variantId") else {})}
                      for i in items], separators=(",", ":"))
    return f"https://{get(site, 'domain')}/?yancey_cart=" + base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def abandoned_cart(site, checkout):
    cur = get(site, "currency") or "USD"
    link = cart_link(site, checkout["items"])
    heading = "You left something in your cart"
    intro = (f'Your items are still waiting. <a href="{html.escape(link)}" style="color:#18181b;font-weight:bold">Complete your order →</a>')
    return ("Did you forget something?",
            _layout(site, heading, intro, checkout["items"], checkout["total"], cur, "Questions? Just reply to this email."),
            _text(heading, f"Your items are still waiting: {link}", checkout["items"], checkout["total"], cur))


# --------------------------------------------------------------------------- marketing + unsubscribe
def unsubscribe_token(customer_id):
    secret = os.environ.get("UNSUBSCRIBE_SECRET")
    if not secret:
        raise HttpError("UNSUBSCRIBE_SECRET is not set (needed on both functions for marketing email)", 500)
    return hmac.new(secret.encode(), str(customer_id).encode(), hashlib.sha256).hexdigest()[:32]


def check_unsubscribe_token(customer_id, token):
    return hmac.compare_digest(unsubscribe_token(customer_id), str(token or ""))


def personalize(body, site, recipient, unsubscribe_url):
    first = (recipient.get("name") or "").split(" ")[0] or "there"
    tags = {"{{first_name}}": html.escape(first), "{{store_name}}": html.escape(get(site, "senderName") or get(site, "name") or ""),
            "{{store_url}}": f"https://{get(site, 'domain')}", "{{unsubscribe_url}}": html.escape(unsubscribe_url)}
    for k, v in tags.items():
        body = body.replace(k, v)
    return body


def send_waitlist(site, to, customer_id, product, base_url):
    """Confirms a waitlist signup, with the same one-click unsubscribe as campaigns."""
    intro = (f"We'll email you as soon as the {html.escape(product)} beta is ready to download. You don't need to do anything else.")
    footer = "You're getting this because you joined the waitlist." + (' <a href="{{unsubscribe_url}}" style="color:#71717a">Unsubscribe</a> ·' if base_url else "")
    body = _layout(site, f"You're on the {product} waitlist", intro, [], None, None, footer)
    msg = marketing_message(site, f"You're on the {product} waitlist", body, {"email": to, "customerId": customer_id}, base_url or "")
    msg["text"] = f"You're on the {product} waitlist\n\nWe'll email you as soon as the beta is ready to download." + (
        "\n\nUnsubscribe: " + msg["headers"]["List-Unsubscribe"].strip("<>") if "headers" in msg else "")
    return resend("POST", "/emails", msg, f"waitlist-{product}-{customer_id}")


def marketing_message(site, subject, body, recipient, base_url, test=False):
    """One personalised marketing email with a signed one-click unsubscribe link (+ List-Unsubscribe header)."""
    from urllib.parse import quote
    cid = recipient.get("customerId", "")
    site_id = get(site, "$id") or ""
    url = f"{base_url.rstrip('/')}/unsubscribe?s={quote(site_id)}&c={quote(cid)}&t={unsubscribe_token(cid)}" if base_url and not test else "#"
    msg = {"from": sender(site), "to": [recipient["email"]], "subject": subject,
           "html": personalize(body, site, recipient, url), "reply_to": get(site, "ownerEmail")}
    if url != "#":
        msg["headers"] = {"List-Unsubscribe": f"<{url}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}
    return msg
