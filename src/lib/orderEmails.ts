import type { EmailTemplate } from "./types";

/** The emails Sellify sends about an order. A store's own design (saved here) replaces the built-in one. */
export type OrderEmailKind = NonNullable<EmailTemplate["kind"]>;

export const ORDER_EMAIL_KINDS: { kind: OrderEmailKind; label: string; when: string; subject: string }[] = [
  { kind: "receipt", label: "Order receipt", when: "Sent to the customer right after payment. Includes their download links.", subject: "Order #{{order_number}} confirmed" },
  { kind: "shipped", label: "Shipping notice", when: "Sent when you mark an order shipped from the Orders page.", subject: "Order #{{order_number}} has shipped" },
  { kind: "owner_alert", label: "New order alert", when: "Sent to you for every paid order.", subject: "New order #{{order_number}}: {{order_total}}" },
];

/** Merge tags for order emails, filled in per order when the email is sent. */
export const ORDER_MERGE_TAGS = [
  { tag: "{{customer_name}}", label: "Customer name" },
  { tag: "{{first_name}}", label: "Customer first name" },
  { tag: "{{customer_email}}", label: "Customer email" },
  { tag: "{{order_number}}", label: "Order number" },
  { tag: "{{order_total}}", label: "Order total" },
  { tag: "{{order_items}}", label: "Items table" },
  { tag: "{{downloads_cards}}", label: "Download list, dark card style (digital orders)" },
  { tag: "{{downloads}}", label: "Download list, light style (digital orders)" },
  { tag: "{{download_all_url}}", label: "Link to the orders page (for a Download All button)" },
  { tag: "{{tracking}}", label: "Tracking number (shipping notice)" },
  { tag: "{{payment_provider}}", label: "Payment method" },
  { tag: "{{store_name}}", label: "Store name" },
  { tag: "{{store_url}}", label: "Store URL" },
];

const shell = (heading: string, body: string, footer: string) => `
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 0;font-family:Helvetica,Arial,sans-serif">
  <tr><td align="center">
    <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden">
      <tr><td style="padding:24px 32px;font-size:20px;font-weight:bold;color:#18181b">{{store_name}}</td></tr>
      <tr><td style="padding:0 32px 8px;font-size:22px;font-weight:bold;color:#18181b">${heading}</td></tr>
      <tr><td style="padding:0 32px 16px;font-size:15px;line-height:1.6;color:#3f3f46">${body}</td></tr>
      <tr><td style="padding:0 32px 24px;font-size:14px;color:#18181b">{{order_items}}</td></tr>
      <tr><td style="padding:0 32px 24px;font-size:15px;color:#18181b"><strong>Total {{order_total}}</strong></td></tr>
      ${footer}
    </table>
    <p style="font-size:12px;color:#71717a;margin:16px 0 0">Questions? Just reply to this email.<br/><a href="{{store_url}}" style="color:#71717a">{{store_url}}</a></p>
  </td></tr>
</table>`.trim();

/** Dark download email: banner, "Thank You, <first name>!", a card with one Download link per product, and a Download All button. */
export const downloadEmail = (banner: string) => `
<table width="100%" cellpadding="0" cellspacing="0" style="background:#000000;font-family:Inter,Helvetica,Arial,sans-serif">
  <tr><td align="center" style="padding:24px 12px">
    <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%">
      ${banner ? `<tr><td><img src="${banner}" width="560" style="display:block;width:100%;height:auto" alt="{{store_name}}"/></td></tr>` : `<tr><td align="center" style="padding:8px 0 24px;font-size:34px;font-weight:900;color:#ffffff">{{store_name}}</td></tr>`}
      <tr><td style="padding:28px 8px 4px;font-size:40px;font-weight:700;line-height:1.15;color:#ffffff"><span style="color:#e9b0ff">Thank You,</span> {{first_name}}!</td></tr>
      <tr><td style="padding:0 8px 24px;font-size:18px;color:#ffffff">Download your files below</td></tr>
      <tr><td>{{downloads_cards}}</td></tr>
      <tr><td style="padding:24px 0 0"><a href="{{download_all_url}}" style="display:block;text-align:center;background:#e9b0ff;color:#000000;text-decoration:none;font-size:24px;font-weight:700;padding:18px 0;border-radius:14px">Download All</a></td></tr>
      <tr><td align="center" style="padding:24px 8px 0;font-size:12px;color:#71717a">Order #{{order_number}} · Links work for 5 downloads each. Questions? Just reply to this email.</td></tr>
    </table>
  </td></tr>
</table>`.trim();

export const defaultOrderEmail = (kind: OrderEmailKind): string => ({
  receipt: downloadEmail(""),
  shipped: shell("Your order #{{order_number}} is on its way", "Good news, {{first_name}}: your order has shipped. Tracking: {{tracking}}", ""),
  owner_alert: shell("New order #{{order_number}}", "{{customer_name}} ({{customer_email}}) paid via {{payment_provider}}.", ""),
})[kind];
