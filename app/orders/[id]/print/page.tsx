'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { CustomerOrder } from '@/lib/types';
import { getOrderById } from '@/lib/data-service';
import { PackingSlipStudio } from '@/components/orders/PackingSlipStudio';

export default function OrderPrintPage() {
  const params = useParams();
  const id = params?.id as string;

  const [order, setOrder] = useState<CustomerOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    getOrderById(id)
      .then((found) => {
        setOrder(found);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load order.');
      })
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex flex-col items-center justify-center p-6 text-ifaqa-plum gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-ifaqa-plum/15 border-t-ifaqa-plum animate-spin" />
        <p className="text-sm text-[#5A6962]">Loading packing slip studio...</p>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex items-center justify-center p-6">
        <div className="p-6 rounded-xl border border-red-200 bg-red-50 text-red-900 space-y-4 max-w-md w-full">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-red-700" strokeWidth={1.6} />
            <h2 className="font-serif text-lg">Order not found</h2>
          </div>
          <p className="text-sm">{error || 'Unable to load packing slip.'}</p>
          <Link
            href="/orders"
            className="h-9 px-4 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-xs font-medium inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.6} />
            <span>Back to orders</span>
          </Link>
        </div>
      </div>
    );
  }

  return <PackingSlipStudio order={order} backHref={`/orders/${order.id}`} />;
}
