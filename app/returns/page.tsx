'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ReturnRequestRecord,
  ReturnRequestStatus,
  ReturnRequestType,
} from '@/lib/types';
import { getReturnRequests } from '@/lib/data-service';
import { formatOrderAmount, formatShortDate } from '@/lib/formatters';
import { usePagination } from '@/lib/use-pagination';
import { DataTable } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { SearchField } from '@/components/ui/SearchField';
import { NotchedBadge, RuledBadge } from '@/components/ui/ArchitecturalBadge';
import { Eye, RefreshCw, RotateCcw } from 'lucide-react';

const STATUS_TABS: Array<{ id: 'all' | ReturnRequestStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'requested', label: 'Requested' },
  { id: 'under_review', label: 'Under Review' },
  { id: 'approved', label: 'Approved' },
  { id: 'pickup_scheduled', label: 'Pickup Scheduled' },
  { id: 'picked_up', label: 'Picked Up' },
  { id: 'completed', label: 'Completed' },
  { id: 'rejected', label: 'Rejected' },
];

function getReturnBadgeTone(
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

function formatReturnStageLabel(status: ReturnRequestStatus): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function ReturnsRequestsPage() {
  const [requests, setRequests] = useState<ReturnRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'all' | ReturnRequestType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ReturnRequestStatus>('all');
  const [search, setSearch] = useState('');

  const loadData = async (forceRefresh = false) => {
    setLoading(true);
    try {
      const data = await getReturnRequests({ forceRefresh });
      setRequests(data);
    } catch (err) {
      console.error('Failed to load return/replacement requests:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredRequests = useMemo(() => {
    const q = search.toLowerCase().trim();
    return requests.filter((r) => {
      if (typeFilter !== 'all' && r.type !== typeFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (r.requestNumber || '').toLowerCase().includes(q) ||
        (r.orderNumber || '').toLowerCase().includes(q) ||
        (r.customerName || '').toLowerCase().includes(q) ||
        (r.customerPhone || '').toLowerCase().includes(q) ||
        (r.reason || '').toLowerCase().includes(q) ||
        (r.items || []).some((i) => (i.name || '').toLowerCase().includes(q))
      );
    });
  }, [requests, typeFilter, statusFilter, search]);

  const {
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    totalItems,
    paginatedItems,
    resetPage,
  } = usePagination(filteredRequests, 10);

  useEffect(() => {
    resetPage();
  }, [typeFilter, statusFilter, search, resetPage]);

  return (
    <div className="space-y-6 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-[#5A6962]">
          Review customer return &amp; replacement requests and update pickup or resolution stages
        </p>
        <div className="flex items-center gap-3 self-start sm:self-auto">
          <span className="text-xs font-mono tabular-nums text-ifaqa-plum">
            {filteredRequests.length} request
            {filteredRequests.length === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={loading}
            className="h-8 px-3 rounded-lg border border-ifaqa-plum/15 bg-white text-xs font-medium text-ifaqa-plum hover:bg-ifaqa-cashmere transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              strokeWidth={1.6}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-3 p-4 rounded-xl bg-white border border-ifaqa-plum/10 shadow-luxury-card">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-7">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search request #, order #, customer, phone, item, or reason"
            />
          </div>
          <div className="md:col-span-5 flex items-center gap-1.5 p-1 rounded-lg bg-ifaqa-cashmere border border-ifaqa-plum/10">
            {(
              [
                { id: 'all', label: 'All Types' },
                { id: 'return', label: 'Returns' },
                { id: 'replacement', label: 'Replacements' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTypeFilter(t.id)}
                className={`flex-1 h-8 px-2.5 rounded-md text-xs font-medium transition-colors ${
                  typeFilter === t.id
                    ? 'bg-ifaqa-plum text-ifaqa-linen'
                    : 'text-[#5A6962] hover:text-ifaqa-plum hover:bg-white/70'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                statusFilter === tab.id
                  ? 'bg-ifaqa-plum text-ifaqa-linen'
                  : 'bg-ifaqa-linen text-[#5A6962] hover:text-ifaqa-plum'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <DataTable
        data={paginatedItems}
        keyExtractor={(r) => r.id}
        emptyMessage={
          loading
            ? 'Loading return & replacement requests...'
            : 'No return or replacement requests found'
        }
        renderMobileCard={(r) => (
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-ifaqa-plum">
                    {r.requestNumber}
                  </span>
                  <NotchedBadge variant={r.type === 'replacement' ? 'plum' : 'sand'}>
                    {r.type === 'replacement' ? 'Replacement' : 'Return'}
                  </NotchedBadge>
                </div>
                <div className="text-sm font-medium text-ifaqa-plum mt-1">
                  {r.customerName} · {r.orderNumber}
                </div>
                <div className="text-xs text-[#5A6962]">{r.reason}</div>
              </div>
              <RuledBadge accentColor={getReturnBadgeTone(r.status)}>
                {formatReturnStageLabel(r.status)}
              </RuledBadge>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-ifaqa-plum/10">
              <span className="text-xs font-mono text-ifaqa-plum">
                {formatOrderAmount(r.refundAmount, r.currency)} · {formatShortDate(r.createdAt)}
              </span>
              <Link
                href={`/returns/${encodeURIComponent(r.id)}`}
                className="h-8 px-3 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5" strokeWidth={1.6} />
                <span>Review</span>
              </Link>
            </div>
          </div>
        )}
        columns={[
          {
            header: 'Request #',
            accessor: (r) => (
              <div>
                <span className="font-mono text-xs font-semibold text-ifaqa-plum">
                  {r.requestNumber}
                </span>
                <div className="text-xs text-[#5A6962] mt-0.5">
                  {formatShortDate(r.createdAt)}
                </div>
              </div>
            ),
          },
          {
            header: 'Type',
            accessor: (r) => (
              <NotchedBadge variant={r.type === 'replacement' ? 'plum' : 'sand'}>
                <RotateCcw className="w-3 h-3 mr-1" />
                {r.type === 'replacement' ? 'Replacement' : 'Return'}
              </NotchedBadge>
            ),
          },
          {
            header: 'Order & Customer',
            accessor: (r) => (
              <div>
                <Link
                  href={`/orders/${encodeURIComponent(r.orderId)}`}
                  className="font-mono text-xs font-medium text-ifaqa-plum underline underline-offset-2"
                >
                  {r.orderNumber}
                </Link>
                <div className="text-xs text-ifaqa-plum font-medium mt-0.5">
                  {r.customerName}
                </div>
                <div className="text-[11px] font-mono text-[#5A6962]">
                  {r.customerPhone}
                </div>
              </div>
            ),
          },
          {
            header: 'Items & Reason',
            accessor: (r) => (
              <div className="max-w-xs space-y-0.5">
                <div className="text-xs font-medium text-ifaqa-plum truncate">
                  {(r.items || []).map((i) => `${i.name} (x${i.quantity})`).join(', ')}
                </div>
                <p className="text-xs text-[#5A6962] line-clamp-2">{r.reason}</p>
              </div>
            ),
          },
          {
            header: 'Value',
            accessor: (r) => (
              <span className="font-mono text-xs font-semibold text-ifaqa-plum tabular-nums">
                {formatOrderAmount(r.refundAmount, r.currency)}
              </span>
            ),
          },
          {
            header: 'Stage',
            accessor: (r) => (
              <RuledBadge accentColor={getReturnBadgeTone(r.status)}>
                {formatReturnStageLabel(r.status)}
              </RuledBadge>
            ),
          },
          {
            header: 'Action',
            className: 'text-right',
            accessor: (r) => (
              <Link
                href={`/returns/${encodeURIComponent(r.id)}`}
                className="h-8 px-3 rounded-lg border border-ifaqa-plum/15 bg-white text-xs font-medium text-ifaqa-plum hover:bg-ifaqa-cashmere transition-colors inline-flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5" strokeWidth={1.6} />
                <span>Review</span>
              </Link>
            ),
          },
        ]}
      />

      <Pagination
        currentPage={page}
        totalPages={totalPages}
        totalItems={totalItems}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        itemLabel="requests"
      />
    </div>
  );
}
