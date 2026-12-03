/**
 * Zero-dependency Amazon SES v2 REST client signed with WebCrypto AWS Signature v4.
 * Runs natively on Cloudflare Workers & Node.js for Admin Portal lifecycle notifications.
 */
import type { CustomerOrder, OrderStatus, ReturnRequestRecord, ReturnRequestStatus } from './types';

interface SesEmailInput {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
}

export interface SesSendResult {
  sent: boolean;
  messageId?: string;
  skipped?: boolean;
  error?: string;
}

function getSesConfig() {
  const accessKeyId = (process.env.AWS_SES_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.AWS_SES_SECRET_ACCESS_KEY || '').trim();
  const region = (process.env.AWS_SES_REGION || 'us-east-1').trim();
  const fromAddress = (process.env.EMAIL_FROM_ADDRESS || 'orders@ifaqa.in').trim();
  const fromName = (process.env.EMAIL_FROM_NAME || 'IFAQA Herbal Remedies').trim();
  const replyTo = (process.env.EMAIL_REPLY_TO || 'support@ifaqa.in').trim();

  return {
    accessKeyId,
    secretAccessKey,
    region,
    fromAddress,
    fromName,
    replyTo,
  };
}

export function escapeHtml(input: unknown): string {
  const str = String(input ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidEmail(email?: string): email is string {
  if (!email) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function toHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function sha256Hex(message: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(message));
  return toHex(digest);
}

async function hmacSha256(key: ArrayBuffer | Uint8Array | string, data: string): Promise<ArrayBuffer> {
  const rawKey =
    typeof key === 'string'
      ? new TextEncoder().encode(key)
      : key instanceof Uint8Array
        ? key
        : new Uint8Array(key);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    rawKey as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(data));
}

async function getAwsSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string
): Promise<ArrayBuffer> {
  const kDate = await hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function formatMoney(amount: number, currency?: string): string {
  const safe = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  if (currency === 'USD') {
    return `$${safe.toFixed(2)}`;
  }
  return `₹${Math.round(safe).toLocaleString('en-IN')}`;
}

function getStorefrontBaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_STOREFRONT_URL || 'https://ifaqa.in').trim();
  return /^https?:\/\//i.test(raw) ? raw.replace(/\/+$/, '') : 'https://ifaqa.in';
}

export async function sendSesEmail(input: SesEmailInput): Promise<SesSendResult> {
  const cfg = getSesConfig();
  if (!cfg.accessKeyId || !cfg.secretAccessKey) {
    return { sent: false, skipped: true, error: 'AWS SES credentials not configured on admin server' };
  }

  const rawRecipients = Array.isArray(input.to) ? input.to : [input.to];
  const toAddresses = rawRecipients.map((e) => e.trim()).filter((e) => isValidEmail(e));
  if (toAddresses.length === 0) {
    return { sent: false, skipped: true, error: 'No valid recipient email address' };
  }

  const host = `email.${cfg.region}.amazonaws.com`;
  const canonicalUri = '/v2/email/outbound-emails';
  const endpoint = `https://${host}${canonicalUri}`;

  const payload = JSON.stringify({
    FromEmailAddress: `${cfg.fromName} <${cfg.fromAddress}>`,
    Destination: {
      ToAddresses: toAddresses,
    },
    ReplyToAddresses: [cfg.replyTo],
    Content: {
      Simple: {
        Subject: { Data: input.subject, Charset: 'UTF-8' },
        Body: {
          Html: { Data: input.html, Charset: 'UTF-8' },
          Text: { Data: input.text, Charset: 'UTF-8' },
        },
      },
    },
  });

  try {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = await sha256Hex(payload);

    const canonicalHeaders =
      `content-type:application/json\n` +
      `host:${host}\n` +
      `x-amz-content-sha256:${payloadHash}\n` +
      `x-amz-date:${amzDate}\n`;
    const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

    const canonicalRequest = [
      'POST',
      canonicalUri,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${cfg.region}/ses/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      await sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = await getAwsSigningKey(cfg.secretAccessKey, dateStamp, cfg.region, 'ses');
    const signature = toHex(await hmacSha256(signingKey, stringToSign));

    const authorizationHeader =
      `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Amz-Date': amzDate,
        'X-Amz-Content-Sha256': payloadHash,
        Authorization: authorizationHeader,
      },
      body: payload,
      signal: AbortSignal.timeout(4500),
    });

    const rawText = await res.text().catch(() => '');
    let resJson: { MessageId?: string; message?: string; Message?: string } = {};
    try {
      resJson = rawText ? (JSON.parse(rawText) as typeof resJson) : {};
    } catch {
      resJson = {};
    }
    const errType = res.headers.get('x-amzn-errortype') || '';

    if (!res.ok) {
      const awsMsg = (resJson.message || resJson.Message || rawText || '').trim().slice(0, 400);
      const detail = [errType, awsMsg].filter(Boolean).join(': ');
      return {
        sent: false,
        error: detail ? `SES HTTP ${res.status} (${detail})` : `SES HTTP ${res.status}`,
      };
    }
    return { sent: true, messageId: resJson.MessageId };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : 'SES request failed' };
  }
}

function wrapBrandedLayout(title: string, subtitle: string, bodyHtml: string): string {
  const siteUrl = getStorefrontBaseUrl();
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#FAF8F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#16221D;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF8F5;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border:1px solid #DCE5DF;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="background-color:#0B2D22;padding:24px 28px;border-bottom:3px solid #C7A35D;">
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:20px;font-weight:bold;color:#FFFFFF;letter-spacing:0.6px;">
                IFAQA HERBAL REMEDIES
              </div>
              <div style="font-size:12px;color:#E8D5AE;margin-top:4px;">
                ${escapeHtml(subtitle)}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px;font-size:14px;line-height:1.6;color:#16221D;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="background-color:#FAF8F5;padding:18px 28px;border-top:1px solid #DCE5DF;font-size:12px;color:#5A6962;line-height:1.5;">
              <strong style="color:#0B2D22;">IFAQA Herbal Remedies</strong><br/>
              Near Mandi Wali Masjid, Bartha Kayasth Pather, Saharanpur - 247231 (U.P.), India<br/>
              Support: <a href="mailto:support@ifaqa.in" style="color:#0B2D22;">support@ifaqa.in</a> · Phone: +91 97298 40336 · <a href="${siteUrl}" style="color:#0B2D22;">${siteUrl.replace(/^https?:\/\//, '')}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

const ORDER_STAGE_COPY: Record<
  OrderStatus,
  { heading: string; summary: string; subjectPrefix: string }
> = {
  placed: {
    heading: 'Order Received',
    summary: 'Your order is confirmed in our dispensary queue.',
    subjectPrefix: 'Order Received',
  },
  confirmed: {
    heading: 'Order Confirmed by Dispensary',
    summary: 'Our Saharanpur dispensary has reviewed and approved your order for preparation.',
    subjectPrefix: 'Order Confirmed',
  },
  dispensing: {
    heading: 'Formulations Being Compounded',
    summary: 'Your herbal remedies are being freshly weighed, packed, and sealed by our Hakeem team.',
    subjectPrefix: 'Order Being Prepared',
  },
  dispatched: {
    heading: 'Order Dispatched',
    summary: 'Your parcel has been handed over to our courier partner and is on its way to you.',
    subjectPrefix: 'Order Dispatched',
  },
  delivered: {
    heading: 'Order Delivered',
    summary: 'Your order has been marked as delivered. You can download your PDF invoice anytime in My Orders.',
    subjectPrefix: 'Order Delivered',
  },
  cancelled: {
    heading: 'Order Cancelled',
    summary: 'Your order has been cancelled. Any prepaid amount will be refunded automatically as per our refund policy.',
    subjectPrefix: 'Order Cancelled',
  },
};

export async function sendOrderStageEmail(
  order: CustomerOrder,
  options?: { nextStatus?: OrderStatus; trackingNumber?: string; courierName?: string }
): Promise<SesSendResult> {
  if (!isValidEmail(order.customerEmail)) {
    return { sent: false, skipped: true, error: 'Customer did not provide an email address on this order' };
  }

  const stage = options?.nextStatus || order.orderStatus;
  const copy = ORDER_STAGE_COPY[stage] || ORDER_STAGE_COPY.confirmed;
  const courier = (options?.courierName || order.courierName || '').trim();
  const tracking = (options?.trackingNumber || order.trackingNumber || '').trim();
  const recipientName = order.shippingAddress?.recipientName || order.customerName;
  const siteUrl = getStorefrontBaseUrl();

  const itemsList = (order.items || [])
    .map(
      (i) =>
        `<li><strong>${escapeHtml(i.name)}</strong> × ${i.quantity} (${escapeHtml(formatMoney(i.totalPrice, order.currency))})</li>`
    )
    .join('');

  const trackingBoxHtml =
    courier || tracking
      ? `<div style="background-color:#E8F3EE;border:1px solid #B6D7C7;border-radius:10px;padding:12px 16px;margin:14px 0;font-size:13px;color:#0B2D22;">
           <strong>Courier &amp; Tracking Details</strong><br/>
           ${courier ? `Courier Partner: <strong>${escapeHtml(courier)}</strong><br/>` : ''}
           ${tracking ? `Tracking / AWB Number: <strong style="font-family:monospace;">${escapeHtml(tracking)}</strong>` : ''}
         </div>`
      : '';

  const bodyHtml = `
    <p style="margin:0 0 12px;">Hello <strong>${escapeHtml(recipientName)}</strong>,</p>
    <p style="margin:0 0 14px;">${escapeHtml(copy.summary)}</p>
    <div style="background-color:#FAF8F5;border:1px solid #DCE5DF;border-radius:10px;padding:14px 16px;margin-bottom:14px;font-size:13px;">
      <div><strong>Order Number:</strong> <span style="font-family:monospace;">#${escapeHtml(order.orderNumber)}</span></div>
      <div><strong>Current Stage:</strong> <span style="text-transform:capitalize;font-weight:bold;color:#0B2D22;">${escapeHtml(stage)}</span></div>
      <div><strong>Order Total:</strong> ${escapeHtml(formatMoney(order.totalAmount, order.currency))}</div>
      <ul style="margin:10px 0 0;padding-left:18px;">${itemsList}</ul>
    </div>
    ${trackingBoxHtml}
    <div style="text-align:center;margin-top:20px;">
      <a href="${siteUrl}/account/orders" style="display:inline-block;background-color:#0B2D22;color:#FFFFFF;text-decoration:none;padding:11px 22px;border-radius:8px;font-size:13px;font-weight:bold;">
        View Live Order Status
      </a>
    </div>`;

  const text = [
    `${copy.heading} — Order #${order.orderNumber}`,
    copy.summary,
    courier ? `Courier: ${courier}` : '',
    tracking ? `Tracking ID: ${tracking}` : '',
    `Track at: ${siteUrl}/account/orders`,
  ]
    .filter(Boolean)
    .join('\n');

  return sendSesEmail({
    to: order.customerEmail,
    subject: `${copy.subjectPrefix} #${order.orderNumber} — IFAQA Herbal Remedies`,
    html: wrapBrandedLayout(
      `${copy.heading} #${order.orderNumber}`,
      'Order Lifecycle & Dispatch Update',
      bodyHtml
    ),
    text,
  });
}

const RETURN_STAGE_COPY: Record<
  ReturnRequestStatus,
  { label: string; summary: string }
> = {
  requested: {
    label: 'Requested',
    summary: 'Your return/replacement request is logged in our dispensary queue.',
  },
  under_review: {
    label: 'Under Review',
    summary: 'Our Saharanpur dispensary team is currently reviewing your request details.',
  },
  approved: {
    label: 'Approved',
    summary: 'Good news — your request has been approved! Pickup or replacement dispatch is being arranged.',
  },
  pickup_scheduled: {
    label: 'Pickup Scheduled',
    summary: 'Reverse courier pickup has been scheduled for your package.',
  },
  picked_up: {
    label: 'Picked Up / Received',
    summary: 'The returned parcel has been collected and is undergoing final check.',
  },
  completed: {
    label: 'Completed',
    summary: 'Your return/replacement resolution is now complete.',
  },
  rejected: {
    label: 'Not Approved',
    summary: 'Your request could not be approved under the current product policy. Please read the dispensary note below.',
  },
};

export async function sendReturnStageEmail(
  record: ReturnRequestRecord,
  customerEmail?: string
): Promise<SesSendResult> {
  const recipient = (customerEmail || record.customerEmail || '').trim();
  if (!isValidEmail(recipient)) {
    return { sent: false, skipped: true, error: 'No customer email found for this return request' };
  }

  const copy = RETURN_STAGE_COPY[record.status] || RETURN_STAGE_COPY.under_review;
  const typeLabel = record.type === 'replacement' ? 'Replacement' : 'Return (Refund)';
  const siteUrl = getStorefrontBaseUrl();

  const pickupHtml =
    record.courierName || record.pickupTrackingNumber
      ? `<div style="background-color:#E8F3EE;border:1px solid #B6D7C7;border-radius:10px;padding:12px 16px;margin:14px 0;font-size:13px;color:#0B2D22;">
           <strong>Courier &amp; AWB Details</strong><br/>
           ${record.courierName ? `Courier: <strong>${escapeHtml(record.courierName)}</strong><br/>` : ''}
           ${record.pickupTrackingNumber ? `AWB / Tracking ID: <strong style="font-family:monospace;">${escapeHtml(record.pickupTrackingNumber)}</strong>` : ''}
         </div>`
      : '';

  const noteHtml = record.adminNote
    ? `<div style="background-color:#FAF8F5;border-left:3px solid #C7A35D;padding:10px 14px;margin:14px 0;font-size:13px;">
         <strong>Dispensary Note:</strong><br/>${escapeHtml(record.adminNote)}
       </div>`
    : '';

  const bodyHtml = `
    <p style="margin:0 0 12px;">Hello <strong>${escapeHtml(record.customerName)}</strong>,</p>
    <p style="margin:0 0 14px;">${escapeHtml(copy.summary)}</p>
    <div style="background-color:#FAF8F5;border:1px solid #DCE5DF;border-radius:10px;padding:14px 16px;margin-bottom:14px;font-size:13px;">
      <div><strong>Request Reference:</strong> <span style="font-family:monospace;">${escapeHtml(record.requestNumber)}</span></div>
      <div><strong>Order Number:</strong> <span style="font-family:monospace;">#${escapeHtml(record.orderNumber)}</span></div>
      <div><strong>Resolution Type:</strong> ${escapeHtml(typeLabel)}</div>
      <div><strong>Updated Stage:</strong> <strong style="color:#0B2D22;">${escapeHtml(copy.label)}</strong></div>
    </div>
    ${pickupHtml}
    ${noteHtml}
    <div style="text-align:center;margin-top:20px;">
      <a href="${siteUrl}/account/orders" style="display:inline-block;background-color:#0B2D22;color:#FFFFFF;text-decoration:none;padding:11px 22px;border-radius:8px;font-size:13px;font-weight:bold;">
        View Progress in My Orders
      </a>
    </div>`;

  const text = [
    `${typeLabel} Update (${record.requestNumber}) — ${copy.label}`,
    copy.summary,
    record.courierName ? `Courier: ${record.courierName}` : '',
    record.pickupTrackingNumber ? `AWB: ${record.pickupTrackingNumber}` : '',
    record.adminNote ? `Note: ${record.adminNote}` : '',
    `Track at: ${siteUrl}/account/orders`,
  ]
    .filter(Boolean)
    .join('\n');

  return sendSesEmail({
    to: recipient,
    subject: `${typeLabel} Update: ${copy.label} (${record.requestNumber}) — IFAQA Herbal Remedies`,
    html: wrapBrandedLayout(
      `${typeLabel} ${record.requestNumber} — ${copy.label}`,
      'Return & Replacement Resolution Update',
      bodyHtml
    ),
    text,
  });
}
