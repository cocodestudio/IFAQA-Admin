'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ReturnRequestRecord, ReturnRequestStatus } from '@/lib/types';
import {
  getOrderById,
  getReturnRequestById,
  updateReturnRequest,
} from '@/lib/data-service';
import { triggerNavigationProgress } from '@/lib/nav-progress';
import { formatOrderAmount, formatShortDate, formatShortTime } from '@/lib/formatters';
import { FormInput, FormSelect, FormTextarea } from '@/components/ui/FormInput';
import { NotchedBadge, RuledBadge } from '@/components/ui/ArchitecturalBadge';
import {
  ArrowLeft,
  Save,
  AlertCircle,
  CheckCircle2,
  User,
  Package,
  Truck,
  RotateCcw,
} from 'lucide-react';

const STAGE_SEQUENCE: Array<{ id: ReturnRequestStatus; label: string }> = [
  { id: 'requested', label: 'Requested' },
  { id: 'under_review', label: 'Under Review' },
  { id: 'approved', label: 'Approved' },
  { id: 'pickup_scheduled', label: 'Pickup Scheduled' },
  { id: 'picked_up', label: 'Picked Up' },
  { id: 'completed', label: 'Completed' },
];

function getTone(
  status: ReturnRequestStatus
): 'plum' | 'sand' | 'emerald' | 'amber' | 'rose' {
  switch (status) {
    case 'completed':
      return 'emerald';
    case 'rejected':
      return 'rose';
    case 'approved':
    case 'pickup_scheduled':
    case 'picked_up':
      return 'plum';
    case 'under_review':
      return 'sand';
    default:
      return 'amber';
  }
}

export default function ReturnRequestDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;

  const [request, setRequest] = useState<ReturnRequestRecord | null>(null);
  const [status, setStatus] = useState<ReturnRequestStatus>('requested');
  const [courierName, setCourierName] = useState('');
  const [pickupTrackingNumber, setPickupTrackingNumber] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [customerEmail, setCustomerEmail] = useState<string>('');
  const [notifyCustomerEmail, setNotifyCustomerEmail] = useState(true);
  const [emailSentBadge, setEmailSentBadge] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    getReturnRequestById(id)
      .then(async (rec) => {
        setRequest(rec);
        setStatus(rec.status);
        setCourierName(rec.courierName || '');
        setPickupTrackingNumber(rec.pickupTrackingNumber || '');
        setAdminNote(rec.adminNote || '');
        if (rec.customerEmail) {
          setCustomerEmail(rec.customerEmail);
        } else if (rec.orderId) {
          const ord = await getOrderById(rec.orderId).catch(() => null);
          if (ord?.customerEmail) setCustomerEmail(ord.customerEmail);
        }
        setError(null);
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load return/replacement request'
        );
      })
      .finally(() => setLoading(false));
  }, [id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!request) return;
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    setEmailSentBadge(false);
    try {
      const updated = await updateReturnRequest(request.id, {
        status,
        courierName: courierName.trim() || undefined,
        pickupTrackingNumber: pickupTrackingNumber.trim() || undefined,
        adminNote: adminNote.trim() || undefined,
      });
      setRequest(updated);

      if (notifyCustomerEmail && customerEmail) {
        try {
          const emailRes = await fetch('/api/notifications/send-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              kind: 'return_stage',
              record: updated,
              customerEmail,
            }),
          });
          if (emailRes.ok) {
            const emailData = (await emailRes.json()) as { sent?: boolean };
            if (emailData.sent) setEmailSentBadge(true);
          }
        } catch {
          // Stage update succeeded; do not fail form on optional email notice
        }
      }

      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 4000);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to save return/replacement stage update'
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 text-center space-y-3">
        <div className="w-8 h-8 rounded-full border-2 border-ifaqa-plum/15 border-t-ifaqa-plum animate-spin mx-auto" />
        <p className="text-sm text-[#5A6962]">Loading return / replacement case</p>
      </div>
    );
  }

  if (error && !request) {
    return (
      <div className="p-6 rounded-xl border border-red-200 bg-red-50 text-red-900 space-y-4 max-w-xl mx-auto my-8">
        <div className="flex items-center gap-2.5">
          <AlertCircle className="w-5 h-5 text-red-700" strokeWidth={1.6} />
          <h2 className="font-serif text-lg">Request not found</h2>
        </div>
        <p className="text-sm">{error}</p>
        <Link
          href="/returns"
          className="h-9 px-4 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-xs font-medium inline-flex items-center gap-2"
        >
          <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.6} />
          <span>Back to returns</span>
        </Link>
      </div>
    );
  }

  if (!request) return null;

  const activeIndex = STAGE_SEQUENCE.findIndex((s) => s.id === status);

  return (
    <div className="space-y-6 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/returns"
            className="w-9 h-9 rounded-lg border border-ifaqa-plum/15 bg-white flex items-center justify-center text-ifaqa-plum hover:bg-ifaqa-cashmere transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-serif font-normal text-2xl text-ifaqa-plum font-mono">
                {request.requestNumber}
              </h2>
              <NotchedBadge
                variant={request.type === 'replacement' ? 'plum' : 'sand'}
              >
                <RotateCcw className="w-3 h-3 mr-1" />
                {request.type === 'replacement' ? 'Replacement' : 'Return'}
              </NotchedBadge>
              <RuledBadge accentColor={getTone(status)}>
                {status.replace(/_/g, ' ')}
              </RuledBadge>
            </div>
            <p className="text-xs text-[#5A6962] mt-0.5">
              Order #{request.orderNumber} • Submitted{' '}
              {formatShortDate(request.createdAt)}{' '}
              {formatShortTime(request.createdAt)}
            </p>
          </div>
        </div>

        <Link
          href={`/orders/${encodeURIComponent(request.orderId)}`}
          className="h-9 px-4 rounded-lg border border-ifaqa-plum/15 bg-white text-xs font-medium text-ifaqa-plum hover:bg-ifaqa-cashmere transition-colors inline-flex items-center gap-2 self-start sm:self-auto"
        >
          <Package className="w-4 h-4 text-[#5A6962]" strokeWidth={1.5} />
          <span>View Original Order</span>
        </Link>
      </div>

      {/* Stage Stepper */}
      <div className="p-5 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-3">
        <div className="text-xs font-medium text-[#5A6962]">
          {request.type === 'replacement'
            ? 'Replacement Resolution Pipeline'
            : 'Return & Refund Pipeline'}
        </div>
        {status === 'rejected' ? (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 font-medium">
            This request has been marked as Rejected. Customer can view your
            resolution note below on their website Orders page.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
            {STAGE_SEQUENCE.map((stage, idx) => {
              const reached = activeIndex >= idx;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setStatus(stage.id)}
                  className="text-left space-y-1.5 group cursor-pointer"
                >
                  <div
                    className={`h-2 rounded-sm transition-colors ${
                      reached
                        ? 'bg-ifaqa-plum'
                        : 'bg-ifaqa-plum/10 group-hover:bg-ifaqa-plum/25'
                    }`}
                  />
                  <span
                    className={`block text-xs ${
                      reached
                        ? 'text-ifaqa-plum font-semibold'
                        : 'text-[#5A6962]'
                    }`}
                  >
                    {stage.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-red-900 text-xs flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {savedNotice && (
        <div className="p-3.5 rounded-xl border border-[#165A45]/25 bg-[#E8F3EE] text-[#165A45] text-xs flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            Stage update saved — customer can see the updated status live on their My Orders page
            {emailSentBadge && customerEmail ? ` · Email sent to ${customerEmail}` : '.'}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Request Details & Items */}
        <div className="lg:col-span-7 space-y-6">
          <section className="p-5 sm:p-6 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-4">
            <div className="border-b border-ifaqa-plum/10 pb-3 flex items-center gap-2">
              <User className="w-4 h-4 text-[#5A6962]" strokeWidth={1.6} />
              <h3 className="font-serif text-lg text-ifaqa-plum">
                Customer &amp; Request Reason
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-[#5A6962] block">Customer</span>
                <span className="text-sm font-medium text-ifaqa-plum">
                  {request.customerName}
                </span>
                <div className="font-mono text-[#5A6962] mt-0.5">
                  {request.customerPhone}
                </div>
              </div>
              <div>
                <span className="text-[#5A6962] block">
                  {request.type === 'replacement'
                    ? 'Replacement Value'
                    : 'Refund Value'}
                </span>
                <span className="font-mono text-base font-semibold text-ifaqa-plum">
                  {formatOrderAmount(request.refundAmount, request.currency)}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-ifaqa-linen border border-ifaqa-plum/10 space-y-1.5 text-xs">
              <div className="font-semibold text-ifaqa-plum">
                Reason: {request.reason}
              </div>
              {request.customerNote && (
                <p className="text-[#3E524A] whitespace-pre-wrap">
                  Customer note: &ldquo;{request.customerNote}&rdquo;
                </p>
              )}
            </div>
          </section>

          <section className="p-5 sm:p-6 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-4">
            <div className="border-b border-ifaqa-plum/10 pb-3 flex items-center justify-between">
              <h3 className="font-serif text-lg text-ifaqa-plum">
                Requested Items
              </h3>
              <span className="font-mono text-xs text-[#5A6962]">
                {(request.items || []).length} item(s)
              </span>
            </div>
            <div className="divide-y divide-ifaqa-plum/10">
              {(request.items || []).map((item, idx) => (
                <div
                  key={`${item.remedyId}-${idx}`}
                  className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-medium text-sm text-ifaqa-plum">
                      {item.name}
                    </div>
                    <div className="font-mono text-[#5A6962]">
                      SKU: {item.sku} · Qty: {item.quantity}
                    </div>
                  </div>
                  <div className="font-mono font-semibold text-sm text-ifaqa-plum">
                    {formatOrderAmount(
                      item.unitPrice * item.quantity,
                      request.currency
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right: Admin Stage Review Form */}
        <div className="lg:col-span-5">
          <form
            onSubmit={handleSave}
            className="p-5 sm:p-6 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-4"
          >
            <div className="border-b border-ifaqa-plum/10 pb-3 flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#5A6962]" strokeWidth={1.6} />
              <h3 className="font-serif text-lg text-ifaqa-plum">
                Stage &amp; Resolution Controls
              </h3>
            </div>

            <FormSelect
              label="Current Request Stage *"
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as ReturnRequestStatus)
              }
            >
              <option value="requested">1. Requested (New)</option>
              <option value="under_review">2. Under Review</option>
              <option value="approved">3. Approved</option>
              <option value="pickup_scheduled">4. Pickup Scheduled</option>
              <option value="picked_up">5. Picked Up / Received</option>
              <option value="completed">
                6. Completed ({request.type === 'replacement' ? 'Dispatched Replacement' : 'Refund Issued'})
              </option>
              <option value="rejected">Rejected</option>
            </FormSelect>

            <FormInput
              label="Reverse Pickup / Replacement Courier"
              placeholder="e.g. Delhivery, BlueDart"
              value={courierName}
              onChange={(e) => setCourierName(e.target.value)}
            />

            <FormInput
              label="Pickup / Replacement AWB Number"
              placeholder="e.g. RET987654321"
              className="font-mono"
              value={pickupTrackingNumber}
              onChange={(e) => setPickupTrackingNumber(e.target.value)}
            />

            <FormTextarea
              label="Customer-visible Admin Note"
              rows={3}
              placeholder="Explain approval, pickup date, refund UTR, or rejection reason..."
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
            />

            {customerEmail ? (
              <label className="flex items-center gap-2 text-xs text-ifaqa-plum cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={notifyCustomerEmail}
                  onChange={(e) => setNotifyCustomerEmail(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-[#0B2D22]"
                />
                <span>
                  Send stage update email to <strong className="font-mono">{customerEmail}</strong>
                </span>
              </label>
            ) : (
              <p className="text-[11px] text-[#5A6962]">
                Customer email not provided on order — email alert skipped.
              </p>
            )}

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  triggerNavigationProgress('/returns');
                  router.push('/returns');
                }}
                className="flex-1 h-10 px-4 rounded-lg border border-ifaqa-plum/15 bg-white text-xs font-medium text-ifaqa-plum hover:bg-ifaqa-cashmere transition-colors"
              >
                Back to list
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 h-10 px-4 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-xs font-medium hover:bg-[#165A45] transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <Save className="w-3.5 h-3.5" strokeWidth={1.6} />
                <span>{saving ? 'Updating...' : 'Save Stage Update'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
