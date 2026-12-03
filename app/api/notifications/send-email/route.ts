import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_SESSION_COOKIE, verifyAdminSessionValue } from '@/lib/admin-session';
import { sendOrderStageEmail, sendReturnStageEmail } from '@/lib/ses-mailer';
import type { CustomerOrder, OrderStatus, ReturnRequestRecord } from '@/lib/types';

export async function POST(request: NextRequest) {
  try {
    const sessionCookie = request.cookies.get(ADMIN_SESSION_COOKIE);
    const validAdmin = await verifyAdminSessionValue(sessionCookie?.value);
    if (!validAdmin) {
      return NextResponse.json(
        { error: 'Unauthorized: Please sign in to the Admin Portal again.' },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => null)) as
      | {
          kind: 'order_stage';
          order: CustomerOrder;
          nextStatus?: OrderStatus;
          courierName?: string;
          trackingNumber?: string;
        }
      | {
          kind: 'return_stage';
          record: ReturnRequestRecord;
          customerEmail?: string;
        }
      | null;

    if (!body || !body.kind) {
      return NextResponse.json({ error: 'Invalid notification payload.' }, { status: 400 });
    }

    if (body.kind === 'order_stage') {
      if (!body.order || !body.order.orderNumber) {
        return NextResponse.json({ error: 'Missing order details.' }, { status: 400 });
      }
      const result = await sendOrderStageEmail(body.order, {
        nextStatus: body.nextStatus,
        courierName: body.courierName,
        trackingNumber: body.trackingNumber,
      });
      return NextResponse.json(result);
    }

    if (body.kind === 'return_stage') {
      if (!body.record || !body.record.requestNumber) {
        return NextResponse.json({ error: 'Missing return request details.' }, { status: 400 });
      }
      const result = await sendReturnStageEmail(body.record, body.customerEmail);
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: 'Unsupported notification kind.' }, { status: 400 });
  } catch (err) {
    console.error('[Admin Email Notification Error]', err);
    return NextResponse.json(
      { sent: false, error: err instanceof Error ? err.message : 'Unable to send email' },
      { status: 200 }
    );
  }
}
