'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Printer,
  Scissors,
  SlidersHorizontal,
  FileText,
  Tag,
  Layers,
  Check,
  RotateCcw,
} from 'lucide-react';
import { CustomerOrder } from '@/lib/types';
import {
  PAPER_PRESETS,
  PaperPresetId,
  SlipContentMode,
  PrintSlipPreferences,
  DEFAULT_PRINT_PREFS,
  loadPrintPreferences,
  savePrintPreferences,
  resolveActivePaperDimensions,
  encodeCode128B,
  generateQrCodeSvg,
  clampNumber,
  Code128Data,
} from '@/lib/label-codes';

interface PackingSlipStudioProps {
  order: CustomerOrder;
  backHref: string;
}

const SELLER_INFO = {
  brand: 'IFAQA Herbal Remedies',
  addressLine1: 'Near Mandi Wali Masjid, Bartha Kayasth Pather',
  addressLine2: 'Saharanpur - 247231 (U.P.), India',
  phone: '+91 97298 40336',
  email: 'support@ifaqa.in',
  website: 'https://ifaqa.in',
};

function formatRs(amount: number, currency?: string): string {
  const safe = typeof amount === 'number' && !Number.isNaN(amount) ? amount : 0;
  if (currency === 'USD') {
    return `$${safe.toFixed(2)}`;
  }
  return `Rs. ${safe.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(safe) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatSlipDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart}, ${timePart}`;
}

function getStateRoutingCode(stateProvince?: string, postalCode?: string): string {
  const state = (stateProvince || '').trim().toUpperCase();
  const stateMap: Record<string, string> = {
    'UTTAR PRADESH': 'IN-UP',
    DELHI: 'IN-DL',
    'NEW DELHI': 'IN-DL',
    MAHARASHTRA: 'IN-MH',
    KARNATAKA: 'IN-KA',
    'TAMIL NADU': 'IN-TN',
    'WEST BENGAL': 'IN-WB',
    GUJARAT: 'IN-GJ',
    RAJASTHAN: 'IN-RJ',
    HARYANA: 'IN-HR',
    PUNJAB: 'IN-PB',
    BIHAR: 'IN-BR',
    'MADHYA PRADESH': 'IN-MP',
    TELANGANA: 'IN-TG',
    'ANDHRA PRADESH': 'IN-AP',
    KERALA: 'IN-KL',
    ODISHA: 'IN-OR',
    ASSAM: 'IN-AS',
    JHARKHAND: 'IN-JH',
    CHHATTISGARH: 'IN-CT',
    UTTARAKHAND: 'IN-UK',
    'HIMACHAL PRADESH': 'IN-HP',
    'JAMMU AND KASHMIR': 'IN-JK',
    CHANDIGARH: 'IN-CH',
    GOA: 'IN-GA',
  };
  const code = stateMap[state] || (state ? `IN-${state.slice(0, 2)}` : 'IN');
  const pin = (postalCode || '').trim();
  return pin ? `${code} / ${pin}` : code;
}

function VectorBarcode({
  data,
  heightPx = 38,
  vertical = false,
  className = '',
}: {
  data: Code128Data;
  heightPx?: number;
  vertical?: boolean;
  className?: string;
}) {
  if (vertical) {
    return (
      <svg
        viewBox={`0 0 ${heightPx} ${data.totalModules}`}
        preserveAspectRatio="none"
        className={className}
        aria-label={`Barcode ${data.encodedText}`}
        role="img"
      >
        <rect x="0" y="0" width={heightPx} height={data.totalModules} fill="#FFFFFF" />
        {data.bars.map((bar, idx) => (
          <rect
            key={idx}
            x={0}
            y={bar.x}
            width={heightPx}
            height={bar.width}
            fill="#000000"
          />
        ))}
      </svg>
    );
  }

  return (
    <svg
      viewBox={`0 0 ${data.totalModules} ${heightPx}`}
      preserveAspectRatio="none"
      className={className}
      aria-label={`Barcode ${data.encodedText}`}
      role="img"
    >
      <rect x="0" y="0" width={data.totalModules} height={heightPx} fill="#FFFFFF" />
      {data.bars.map((bar, idx) => (
        <rect
          key={idx}
          x={bar.x}
          y={0}
          width={bar.width}
          height={heightPx}
          fill="#000000"
        />
      ))}
    </svg>
  );
}

/**
 * Pure black-and-white Flipkart/Amazon-inspired printable slip renderer.
 * Adapts automatically across A4 sheets, 4x6 / 4x4 thermal stickers,
 * 80mm / 58mm continuous POS thermal rolls, and custom mm sizes.
 */
function PackingSlipDocument({
  order,
  courierName,
  trackingNumber,
  prefs,
  qrSvg,
  trackingBarcode,
  orderBarcode,
  isPrintTarget = false,
}: {
  order: CustomerOrder;
  courierName: string;
  trackingNumber: string;
  prefs: PrintSlipPreferences;
  qrSvg: string;
  trackingBarcode: Code128Data;
  orderBarcode: Code128Data;
  isPrintTarget?: boolean;
}) {
  const { widthMm, heightMm, density } = resolveActivePaperDimensions(prefs);
  const isMiniRoll = density === 'mini';
  const isCompactSticker = density === 'compact';
  const isFullPage = density === 'full';

  const isCod =
    order.paymentMethod === 'cash_on_delivery' &&
    order.paymentStatus !== 'verified';
  const codCollectAmount = isCod ? order.totalAmount : 0;
  const activeCourier = courierName.trim() || 'Standard Courier';
  const activeTracking = trackingNumber.trim() || order.orderNumber;
  const recipientName =
    order.shippingAddress?.recipientName || order.customerName;
  const fullStreet = [
    order.shippingAddress?.streetAddress,
    order.shippingAddress?.apartmentSuite,
  ]
    .filter(Boolean)
    .join(', ');
  const cityStatePin = [
    order.shippingAddress?.city,
    order.shippingAddress?.stateProvince,
  ]
    .filter(Boolean)
    .join(', ');
  const totalQty = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const routingCode = getStateRoutingCode(
    order.shippingAddress?.stateProvince,
    order.shippingAddress?.postalCode
  );
  const invoiceNo = `INV-${order.orderNumber}`;
  const paymentMethodLabel =
    order.paymentMethod === 'cash_on_delivery'
      ? 'Cash on Delivery (COD)'
      : order.paymentMethod === 'credit_card'
      ? 'Online Payment (PayU / Card)'
      : 'Bank Transfer / Prepaid';

  const showLabel =
    prefs.contentMode === 'combo' || prefs.contentMode === 'label';
  const showInvoice =
    prefs.contentMode === 'combo' || prefs.contentMode === 'invoice';

  const containerStyle: React.CSSProperties = {
    width: isPrintTarget ? '100%' : `${widthMm}mm`,
    maxWidth: `${widthMm}mm`,
    minHeight: !isPrintTarget && heightMm ? `${heightMm}mm` : undefined,
    backgroundColor: '#FFFFFF',
    color: '#000000',
    fontFamily: 'Arial, Helvetica, "Plus Jakarta Sans", sans-serif',
    WebkitPrintColorAdjust: 'exact',
    printColorAdjust: 'exact',
  };

  if (isMiniRoll) {
    const isNarrow58 = widthMm <= 64;
    return (
      <div
        style={containerStyle}
        className={`bg-white text-black mx-auto box-border ${
          isNarrow58 ? 'p-[1.5mm] text-[9.5px]' : 'p-[2.5mm] text-[10.5px]'
        } leading-snug`}
      >
        {showLabel && (
          <section className="space-y-1.5">
            <div className="text-center border-b border-black pb-1">
              <div className="font-bold uppercase tracking-wider text-[11px]">
                {SELLER_INFO.brand}
              </div>
              <div className="text-[8.5px] font-mono">
                DISPATCH &amp; SHIPPING SLIP
              </div>
            </div>

            <div className="border-2 border-black bg-black text-white px-2 py-1 text-center font-bold uppercase tracking-wide">
              {isCod
                ? `COD COLLECT: ${formatRs(codCollectAmount, order.currency)}`
                : 'PREPAID — DO NOT COLLECT'}
            </div>

            <div className="border-b border-dashed border-black pb-1 space-y-0.5 text-[9px]">
              <div className="flex justify-between gap-1">
                <span className="font-bold">Order:</span>
                <span className="font-mono font-bold">{order.orderNumber}</span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="font-bold">AWB:</span>
                <span className="font-mono font-bold break-all text-right">
                  {activeTracking}
                </span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="font-bold">Courier:</span>
                <span className="font-semibold text-right">{activeCourier}</span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="font-bold">Route:</span>
                <span className="font-mono font-bold">{routingCode}</span>
              </div>
            </div>

            <div className="border-b border-dashed border-black pb-1.5">
              <div className="font-bold uppercase text-[8.5px] tracking-wider">
                DELIVERY ADDRESS:
              </div>
              <div className="font-bold text-[11px]">{recipientName}</div>
              <div>{fullStreet}</div>
              <div>
                {cityStatePin}
                {order.shippingAddress?.postalCode
                  ? ` - ${order.shippingAddress.postalCode}`
                  : ''}
              </div>
              <div>{order.shippingAddress?.country || 'India'}</div>
              {prefs.showCustomerPhone && order.customerPhone && (
                <div className="font-bold font-mono mt-0.5">
                  Ph: {order.customerPhone}
                </div>
              )}
              {order.shippingAddress?.deliveryInstructions && (
                <div className="mt-0.5 text-[8.5px] italic">
                  Note: {order.shippingAddress.deliveryInstructions}
                </div>
              )}
            </div>

            <div className="border-b border-dashed border-black pb-1.5">
              <div className="flex justify-between font-bold border-b border-black pb-0.5 mb-1 text-[9px] uppercase">
                <span>Product</span>
                <span>Qty</span>
              </div>
              <div className="space-y-1">
                {order.items.map((item, idx) => (
                  <div
                    key={`${item.remedyId}-${idx}`}
                    className="flex justify-between items-start gap-1.5 text-[9px]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold leading-tight">
                        {item.name}
                        {item.size ? ` (${item.size})` : ''}
                      </div>
                      {prefs.showSkuColumn && (
                        <div className="font-mono text-[8px]">
                          SKU: {item.sku}
                        </div>
                      )}
                    </div>
                    <span className="font-mono font-bold shrink-0">
                      x{item.quantity}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex justify-between font-bold border-t border-black pt-1 mt-1 text-[9.5px]">
                <span>TOTAL QTY</span>
                <span className="font-mono">{totalQty}</span>
              </div>
            </div>

            <div className="flex flex-col items-center gap-1.5 pt-0.5 pb-1 border-b border-black">
              {qrSvg && (
                <div
                  className="w-[22mm] h-[22mm] p-0.5 bg-white border border-black [&_svg]:w-full [&_svg]:h-full"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
              )}
              <div className="w-full px-1">
                <VectorBarcode
                  data={trackingBarcode}
                  heightPx={34}
                  className="w-full h-[9mm]"
                />
                <div className="text-center font-mono text-[8.5px] font-bold mt-0.5 break-all">
                  {activeTracking}
                </div>
              </div>
            </div>

            <div className="text-[8px] leading-tight">
              <span className="font-bold uppercase">Sold By: </span>
              {SELLER_INFO.brand}, {SELLER_INFO.addressLine1},{' '}
              {SELLER_INFO.addressLine2} • {SELLER_INFO.phone}
            </div>
          </section>
        )}

        {prefs.contentMode === 'combo' && (
          <div className="my-2.5 flex items-center gap-1 text-[8px] font-mono font-bold uppercase tracking-widest">
            <span className="flex-1 border-t border-dashed border-black" />
            <span>✂ CUT HERE</span>
            <span className="flex-1 border-t border-dashed border-black" />
          </div>
        )}

        {showInvoice && (
          <section className="space-y-1.5 pt-0.5">
            <div className="text-center border-b border-black pb-1">
              <div className="font-bold uppercase text-[11px]">
                RETAIL / TAX INVOICE
              </div>
              <div className="text-[8.5px]">{SELLER_INFO.brand}</div>
              <div className="text-[8px]">
                {SELLER_INFO.addressLine1}, {SELLER_INFO.addressLine2}
              </div>
            </div>

            <div className="border-b border-dashed border-black pb-1 text-[8.5px] space-y-0.5">
              <div className="flex justify-between">
                <span>Invoice No:</span>
                <span className="font-mono font-bold">{invoiceNo}</span>
              </div>
              <div className="flex justify-between">
                <span>Order Id:</span>
                <span className="font-mono font-bold">{order.orderNumber}</span>
              </div>
              <div className="flex justify-between">
                <span>Date:</span>
                <span>{formatSlipDateTime(order.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span>Payment:</span>
                <span className="font-semibold text-right">
                  {isCod ? 'COD' : 'Prepaid'}
                </span>
              </div>
              <div className="pt-0.5">
                <span className="font-bold">Bill To: </span>
                {recipientName} ({cityStatePin} -{' '}
                {order.shippingAddress?.postalCode})
              </div>
            </div>

            <div className="border-b border-black pb-1">
              <div className="grid grid-cols-12 font-bold border-b border-black pb-0.5 mb-1 text-[8.5px] uppercase">
                <span className="col-span-6">Item</span>
                <span className="col-span-2 text-center">Qty</span>
                <span className="col-span-4 text-right">Amt</span>
              </div>
              <div className="space-y-1">
                {order.items.map((item, idx) => (
                  <div
                    key={`${item.remedyId}-inv-${idx}`}
                    className="grid grid-cols-12 items-start text-[8.5px] gap-0.5"
                  >
                    <span className="col-span-6 leading-tight">
                      {item.name}
                      {item.size ? ` (${item.size})` : ''}
                    </span>
                    <span className="col-span-2 text-center font-mono">
                      {item.quantity}
                    </span>
                    <span className="col-span-4 text-right font-mono font-semibold">
                      {formatRs(item.totalPrice, order.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-0.5 text-[9px] border-b border-dashed border-black pb-1">
              <div className="flex justify-between">
                <span>Subtotal ({totalQty} qty)</span>
                <span className="font-mono">
                  {formatRs(order.subtotal, order.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Shipping</span>
                <span className="font-mono">
                  {order.shippingFee === 0
                    ? 'FREE'
                    : formatRs(order.shippingFee, order.currency)}
                </span>
              </div>
              {order.discount > 0 && (
                <div className="flex justify-between">
                  <span>Discount</span>
                  <span className="font-mono">
                    -{formatRs(order.discount, order.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-bold text-[10.5px] border-t border-black pt-1 mt-0.5">
                <span>TOTAL PRICE</span>
                <span className="font-mono">
                  {formatRs(order.totalAmount, order.currency)}
                </span>
              </div>
            </div>

            <div className="text-center text-[8px] space-y-0.5 pt-0.5">
              <div>
                All values are in {order.currency === 'USD' ? 'USD' : 'INR'}
              </div>
              <div>
                Declaration: Goods sold are intended for end user consumption and
                not for resale.
              </div>
              <div className="font-bold">Thank you for choosing IFAQA Herbal!</div>
            </div>
          </section>
        )}
      </div>
    );
  }

  const labelBoxWidthClass = isFullPage
    ? 'w-[120mm] max-w-full mx-auto'
    : 'w-full';

  return (
    <div
      style={containerStyle}
      className={`bg-white text-black mx-auto box-border ${
        isFullPage ? 'p-[6mm] text-[10px]' : 'p-[2.5mm] text-[9px]'
      } leading-snug`}
    >
      {showLabel && (
        <section className={labelBoxWidthClass}>
          <div className="border-[1.5px] border-black">
            <div className="grid grid-cols-12 border-b border-black">
              <div className="col-span-7 p-2 border-r border-black flex flex-col justify-between">
                <div>
                  <div
                    className={`font-bold border-b border-black pb-1 mb-1.5 ${
                      isFullPage ? 'text-[11px]' : 'text-[10px]'
                    }`}
                  >
                    {isCod ? (
                      <>
                        COD Collect amount:{' '}
                        <span className="font-mono">
                          {formatRs(codCollectAmount, order.currency)}
                        </span>
                      </>
                    ) : (
                      <span className="uppercase tracking-wide">
                        PREPAID — DO NOT COLLECT CASH
                      </span>
                    )}
                  </div>

                  <div className="text-[9px] uppercase font-bold tracking-wider mb-0.5">
                    DELIVERY ADDRESS:
                  </div>
                  <div className="font-bold text-[11px] leading-tight">
                    {recipientName}
                  </div>
                  <div className="mt-0.5 leading-tight">{fullStreet}</div>
                  <div className="leading-tight font-medium">
                    {cityStatePin}
                    {order.shippingAddress?.postalCode
                      ? ` - ${order.shippingAddress.postalCode}`
                      : ''}
                  </div>
                  <div className="leading-tight">
                    {order.shippingAddress?.country || 'India'}
                  </div>
                  {prefs.showCustomerPhone && order.customerPhone && (
                    <div className="mt-1 font-mono font-bold text-[9.5px]">
                      Ph: {order.customerPhone}
                    </div>
                  )}
                  {order.shippingAddress?.deliveryInstructions && (
                    <div className="mt-1 text-[8px] border-t border-dotted border-black pt-0.5">
                      <span className="font-bold">Note:</span>{' '}
                      {order.shippingAddress.deliveryInstructions}
                    </div>
                  )}
                </div>
              </div>

              <div className="col-span-5 p-1.5 flex items-stretch justify-between gap-1.5 bg-white">
                <div className="flex-1 flex flex-col items-center justify-center">
                  {qrSvg && (
                    <div
                      className={`${
                        isCompactSticker && widthMm <= 105 && (heightMm ?? 150) <= 105
                          ? 'w-[22mm] h-[22mm]'
                          : 'w-[27mm] h-[27mm]'
                      } bg-white [&_svg]:w-full [&_svg]:h-full`}
                      dangerouslySetInnerHTML={{ __html: qrSvg }}
                    />
                  )}
                  <span className="font-mono text-[7.5px] font-bold mt-1 tracking-tight text-center">
                    {order.orderNumber}
                  </span>
                </div>

                <div className="w-[7mm] shrink-0 flex flex-col items-center justify-center border-l border-dotted border-black pl-1">
                  <VectorBarcode
                    data={orderBarcode}
                    heightPx={22}
                    vertical
                    className="w-full h-[29mm]"
                  />
                </div>
              </div>
            </div>

            <div className="px-2 py-1.5 border-b border-black space-y-0.5 text-[9px]">
              <div>
                <span className="font-bold">Courier Name:</span> {activeCourier}
              </div>
              <div>
                <span className="font-bold">Courier AWB No:</span>{' '}
                <span className="font-mono font-bold">{activeTracking}</span>
              </div>
              <div className="pt-0.5 leading-tight">
                <span className="font-bold">Sold By:</span> {SELLER_INFO.brand},{' '}
                {SELLER_INFO.addressLine1}, {SELLER_INFO.addressLine2} (
                {SELLER_INFO.phone})
              </div>
            </div>

            <div className="border-b border-black">
              <table className="w-full border-collapse text-[8.5px]">
                <thead>
                  <tr className="border-b border-black font-bold">
                    <th className="text-left px-2 py-1 border-r border-black">
                      Product
                    </th>
                    <th className="text-center px-2 py-1 w-[14mm]">Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item, idx) => (
                    <tr
                      key={`${item.remedyId}-lbl-${idx}`}
                      className="border-b border-black"
                    >
                      <td className="px-2 py-1 border-r border-black leading-tight">
                        <span className="font-semibold">
                          {prefs.showSkuColumn && item.sku
                            ? `${item.sku} | `
                            : ''}
                          {item.name}
                        </span>
                        {item.size ? ` (${item.size})` : ''}
                      </td>
                      <td className="px-2 py-1 text-center font-mono font-bold">
                        {item.quantity}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-b border-black font-bold">
                    <td className="px-2 py-1 border-r border-black">Total</td>
                    <td className="px-2 py-1 text-center font-mono">
                      {totalQty}
                    </td>
                  </tr>
                  <tr>
                    <td
                      colSpan={2}
                      className="px-2 py-1 text-right font-bold font-mono text-[10px] tracking-wide"
                    >
                      [N] {routingCode}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="bg-black text-white px-2.5 py-1 font-bold text-[10px] tracking-wide">
                  Handover to {activeCourier}
                </div>
                <div className="font-bold font-mono text-[11px] uppercase tracking-wider">
                  {isCod ? 'COD' : 'PREPAID'} / STD
                </div>
              </div>

              <div className="text-[8.5px]">
                <span className="font-bold">Tracking ID:</span>{' '}
                <span className="font-mono font-bold">{activeTracking}</span>
              </div>

              <div>
                <VectorBarcode
                  data={trackingBarcode}
                  heightPx={40}
                  className="w-full max-w-[82mm] h-[11mm]"
                />
              </div>

              <div className="flex items-end justify-between gap-2 pt-0.5">
                <div className="text-[9px]">
                  <span className="font-bold">Order ID:</span>{' '}
                  <span className="font-mono font-bold">
                    {order.orderNumber}
                  </span>
                </div>
                <div className="text-right leading-none">
                  <div className="text-[7px] uppercase tracking-wider">
                    Ordered Through
                  </div>
                  <div className="font-bold text-[10px] tracking-tight mt-0.5">
                    IFAQA HERBAL
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {prefs.contentMode === 'combo' && (
        <div
          className={`my-4 flex items-center gap-2 text-[9px] font-mono font-bold uppercase tracking-widest ${
            isCompactSticker && isPrintTarget ? 'break-after-page' : ''
          }`}
        >
          <Scissors className="w-3.5 h-3.5 shrink-0" />
          <div className="flex-1 border-t-[1.5px] border-dashed border-black" />
          <span>CUT HERE</span>
          <div className="flex-1 border-t-[1.5px] border-dashed border-black" />
        </div>
      )}

      {showInvoice && (
        <section
          className={`${
            isCompactSticker && prefs.contentMode === 'combo' && isPrintTarget
              ? 'break-before-page'
              : ''
          }`}
        >
          <div className="grid grid-cols-12 border-t-[1.5px] border-black pt-2 pb-2 gap-2">
            <div className="col-span-5">
              <div className="font-bold text-[13px] leading-tight">
                Retail / Tax
                <br />
                Invoice / Bill
              </div>
            </div>
            <div className="col-span-7 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[9px]">
              <div>
                <span className="font-bold">Order Id:</span>{' '}
                <span className="font-mono font-bold">{order.orderNumber}</span>
              </div>
              <div>
                <span className="font-bold">Invoice No:</span>{' '}
                <span className="font-mono font-bold">{invoiceNo}</span>
              </div>
              <div>
                <span className="font-bold">Order Date:</span>{' '}
                {formatSlipDateTime(order.createdAt)}
              </div>
              <div>
                <span className="font-bold">Payment:</span> {paymentMethodLabel}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-3 pb-3 text-[9px] leading-snug">
            <div className="col-span-4">
              <div className="font-bold text-[9.5px] mb-0.5">Sold By</div>
              <div className="font-semibold">{SELLER_INFO.brand}</div>
              <div>{SELLER_INFO.addressLine1}</div>
              <div>{SELLER_INFO.addressLine2}</div>
              <div className="font-mono">Ph: {SELLER_INFO.phone}</div>
            </div>

            <div className="col-span-4">
              <div className="font-bold text-[9.5px] mb-0.5">
                Shipping ADDRESS
              </div>
              <div className="font-semibold">{recipientName}</div>
              <div>{fullStreet}</div>
              <div>
                {cityStatePin}
                {order.shippingAddress?.postalCode
                  ? ` - ${order.shippingAddress.postalCode}`
                  : ''}
              </div>
              <div>{order.shippingAddress?.country || 'India'}</div>
              {prefs.showCustomerPhone && order.customerPhone && (
                <div className="font-mono">Ph: {order.customerPhone}</div>
              )}
            </div>

            <div className="col-span-4">
              <div className="font-bold text-[9.5px] mb-0.5">
                Billing Address
              </div>
              <div className="font-semibold">{order.customerName}</div>
              <div>{fullStreet}</div>
              <div>
                {cityStatePin}
                {order.shippingAddress?.postalCode
                  ? ` - ${order.shippingAddress.postalCode}`
                  : ''}
              </div>
              <div>{order.shippingAddress?.country || 'India'}</div>
              {prefs.showCustomerPhone && order.customerPhone && (
                <div className="font-mono">Ph: {order.customerPhone}</div>
              )}
            </div>
          </div>

          <div className="border-[1.2px] border-black">
            <table className="w-full border-collapse text-[9px]">
              <thead>
                <tr className="border-b border-black font-bold text-left">
                  <th className="px-2 py-1.5 border-r border-black">
                    Description
                  </th>
                  {prefs.showSkuColumn && (
                    <th className="px-2 py-1.5 border-r border-black">
                      SKU / Item ID
                    </th>
                  )}
                  <th className="px-2 py-1.5 border-r border-black text-center">
                    Qty
                  </th>
                  <th className="px-2 py-1.5 border-r border-black text-right">
                    Rate
                  </th>
                  <th className="px-2 py-1.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item, idx) => (
                  <tr
                    key={`${item.remedyId}-tbl-${idx}`}
                    className="border-b border-black align-top"
                  >
                    <td className="px-2 py-1.5 border-r border-black">
                      <div className="font-semibold">{item.name}</div>
                      {item.size && (
                        <div className="text-[8px]">Pack: {item.size}</div>
                      )}
                    </td>
                    {prefs.showSkuColumn && (
                      <td className="px-2 py-1.5 border-r border-black font-mono text-[8.5px]">
                        {item.sku || '—'}
                      </td>
                    )}
                    <td className="px-2 py-1.5 border-r border-black text-center font-mono">
                      {item.quantity}
                    </td>
                    <td className="px-2 py-1.5 border-r border-black text-right font-mono">
                      {formatRs(item.unitPrice, order.currency)}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono font-semibold">
                      {formatRs(item.totalPrice, order.currency)}
                    </td>
                  </tr>
                ))}

                <tr className="border-b border-black">
                  <td
                    colSpan={prefs.showSkuColumn ? 4 : 3}
                    className="px-2 py-1 text-right border-r border-black"
                  >
                    Subtotal
                  </td>
                  <td className="px-2 py-1 text-right font-mono">
                    {formatRs(order.subtotal, order.currency)}
                  </td>
                </tr>
                <tr className="border-b border-black">
                  <td
                    colSpan={prefs.showSkuColumn ? 4 : 3}
                    className="px-2 py-1 text-right border-r border-black"
                  >
                    Shipping &amp; Handling
                  </td>
                  <td className="px-2 py-1 text-right font-mono">
                    {order.shippingFee === 0
                      ? 'FREE (Rs. 0)'
                      : formatRs(order.shippingFee, order.currency)}
                  </td>
                </tr>
                {order.discount > 0 && (
                  <tr className="border-b border-black">
                    <td
                      colSpan={prefs.showSkuColumn ? 4 : 3}
                      className="px-2 py-1 text-right border-r border-black"
                    >
                      Discount
                    </td>
                    <td className="px-2 py-1 text-right font-mono">
                      -{formatRs(order.discount, order.currency)}
                    </td>
                  </tr>
                )}

                <tr className="font-bold">
                  <td
                    colSpan={prefs.showSkuColumn ? 2 : 1}
                    className="px-2 py-1.5"
                  >
                    TOTAL QTY: <span className="font-mono">{totalQty}</span>
                  </td>
                  <td colSpan={3} className="px-2 py-1.5 text-right">
                    <div className="text-[10.5px]">
                      TOTAL PRICE:{' '}
                      <span className="font-mono">
                        {formatRs(order.totalAmount, order.currency)}
                      </span>
                    </div>
                    <div className="text-[8px] font-normal">
                      All values are in{' '}
                      {order.currency === 'USD' ? 'USD' : 'INR'}
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-2.5 flex items-end justify-between gap-4 text-[8px] leading-relaxed">
            <div className="space-y-1">
              <div>
                Seller Registered Address: {SELLER_INFO.brand},{' '}
                {SELLER_INFO.addressLine1}, {SELLER_INFO.addressLine2}. Email:{' '}
                {SELLER_INFO.email} | {SELLER_INFO.website}
              </div>
              <div>
                <span className="font-bold">Declaration</span>
                <br />
                The goods sold are intended for end user consumption and not for
                resale.
              </div>
              <div>This is a computer generated invoice.</div>
            </div>
            <div className="text-right shrink-0 leading-none">
              <div className="text-[7.5px] uppercase tracking-wider">
                Ordered Through
              </div>
              <div className="font-bold text-[11px] tracking-tight mt-0.5">
                IFAQA HERBAL
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * Dedicated full-page Print Studio interface (separate route for clean UX).
 */
export function PackingSlipStudio({ order, backHref }: PackingSlipStudioProps) {
  const [prefs, setPrefs] = useState<PrintSlipPreferences>(DEFAULT_PRINT_PREFS);
  const [qrSvg, setQrSvg] = useState<string>('');
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [courierInput, setCourierInput] = useState<string>(
    order.courierName || ''
  );
  const [trackingInput, setTrackingInput] = useState<string>(
    order.trackingNumber || ''
  );

  useEffect(() => {
    setPrefs(loadPrintPreferences());
  }, []);

  const updatePrefs = (
    updater: (prev: PrintSlipPreferences) => PrintSlipPreferences
  ) => {
    setPrefs((prev) => {
      const next = updater(prev);
      savePrintPreferences(next);
      return next;
    });
  };

  const handleSelectPreset = (presetId: PaperPresetId) => {
    const found = PAPER_PRESETS.find((p) => p.id === presetId);
    updatePrefs((prev) => ({
      ...prev,
      presetId,
      contentMode: found ? found.defaultContentMode : prev.contentMode,
    }));
  };

  const activeCourier = courierInput.trim() || 'Standard Courier';
  const activeTracking = trackingInput.trim() || order.orderNumber;

  const isCod =
    order.paymentMethod === 'cash_on_delivery' &&
    order.paymentStatus !== 'verified';

  const qrPayload = useMemo(() => {
    return [
      `ORDER:${order.orderNumber}`,
      `AWB:${activeTracking}`,
      `COURIER:${activeCourier}`,
      `MODE:${isCod ? 'COD' : 'PREPAID'}`,
      `AMT:${order.totalAmount}`,
      `PIN:${order.shippingAddress?.postalCode || ''}`,
      `TO:${order.shippingAddress?.recipientName || order.customerName}`,
    ].join('|');
  }, [order, activeTracking, activeCourier, isCod]);

  useEffect(() => {
    let active = true;
    generateQrCodeSvg(qrPayload)
      .then((svg) => {
        if (active) setQrSvg(svg);
      })
      .catch(() => {
        if (active) setQrSvg('');
      });
    return () => {
      active = false;
    };
  }, [qrPayload]);

  const trackingBarcode = useMemo(
    () => encodeCode128B(activeTracking),
    [activeTracking]
  );
  const orderBarcode = useMemo(
    () => encodeCode128B(order.orderNumber),
    [order.orderNumber]
  );

  useEffect(() => {
    const { widthMm } = resolveActivePaperDimensions(prefs);
    if (widthMm >= 180) {
      setPreviewZoom(0.8);
    } else if (widthMm <= 65) {
      setPreviewZoom(1.25);
    } else {
      setPreviewZoom(1);
    }
  }, [prefs.presetId, prefs.customWidthMm]);

  const { widthMm, heightMm } = resolveActivePaperDimensions(prefs);
  const dynamicPageCss = `
    @media print {
      @page {
        size: ${widthMm}mm ${heightMm ? `${heightMm}mm` : 'auto'};
        margin: ${prefs.marginMm}mm;
      }
    }
  `;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: dynamicPageCss }} />

      {/* Clean Full-Viewport Standalone Print Interface */}
      <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-ifaqa-plum print:hidden">
        {/* Minimal Sticky Top Studio Bar */}
        <header className="sticky top-0 z-20 bg-white border-b border-ifaqa-plum/10 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href={backHref}
              className="h-9 px-3 rounded-lg border border-ifaqa-plum/15 bg-white text-xs font-medium text-ifaqa-plum hover:bg-ifaqa-cashmere transition-colors inline-flex items-center gap-1.5 shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Order</span>
            </Link>
            <div className="min-w-0">
              <h1 className="font-serif text-base sm:text-lg text-ifaqa-plum truncate">
                Packing Slip &amp; Label Studio
              </h1>
              <p className="text-[11px] font-mono text-[#5A6962] truncate">
                Order #{order.orderNumber} • {order.customerName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="h-9 px-5 rounded-lg bg-ifaqa-plum text-white text-xs font-medium hover:bg-ifaqa-plum/90 transition-colors inline-flex items-center gap-2 shrink-0 shadow-xs"
          >
            <Printer className="w-4 h-4" />
            <span>Print Now</span>
          </button>
        </header>

        {/* Two-Pane Studio Workspace */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* Left Settings Panel */}
          <aside className="lg:col-span-4 xl:col-span-3 bg-white border-b lg:border-b-0 lg:border-r border-ifaqa-plum/10 p-5 space-y-5 overflow-y-auto">
            {/* Printer Paper Size Presets */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#5A6962] flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Printer Paper Size
                </span>
                <span className="text-[11px] font-mono text-ifaqa-plum font-medium">
                  {widthMm} × {heightMm ? `${heightMm}mm` : 'Auto'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2">
                {PAPER_PRESETS.map((preset) => {
                  const selected = prefs.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset.id)}
                      className={`text-left p-2.5 rounded-xl border transition-all ${
                        selected
                          ? 'border-ifaqa-plum bg-ifaqa-plum/5 ring-1 ring-ifaqa-plum'
                          : 'border-ifaqa-plum/15 bg-white hover:bg-ifaqa-cashmere/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-ifaqa-plum">
                          {preset.shortLabel}
                        </span>
                        {selected && (
                          <Check className="w-3.5 h-3.5 text-ifaqa-plum shrink-0" />
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-[#5A6962] mt-0.5">
                        {preset.dimensionsText}
                      </div>
                    </button>
                  );
                })}
              </div>

              <p className="mt-2 text-[11px] text-[#5A6962] leading-relaxed">
                {PAPER_PRESETS.find((p) => p.id === prefs.presetId)?.description}
              </p>

              {prefs.presetId === 'custom' && (
                <div className="mt-3 p-3 rounded-xl bg-ifaqa-cashmere/40 border border-ifaqa-plum/10 grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-medium text-[#5A6962] mb-1">
                      Width (mm)
                    </label>
                    <input
                      type="number"
                      min={45}
                      max={220}
                      step={1}
                      value={prefs.customWidthMm}
                      onChange={(e) =>
                        updatePrefs((prev) => ({
                          ...prev,
                          customWidthMm: clampNumber(
                            Number(e.target.value),
                            45,
                            220,
                            100
                          ),
                        }))
                      }
                      className="w-full h-8 px-2.5 rounded-lg border border-ifaqa-plum/20 bg-white text-xs font-mono text-ifaqa-plum"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-[#5A6962] mb-1">
                      Height (0 = Auto)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={320}
                      step={1}
                      value={prefs.customHeightMm}
                      onChange={(e) =>
                        updatePrefs((prev) => ({
                          ...prev,
                          customHeightMm: clampNumber(
                            Number(e.target.value),
                            0,
                            320,
                            150
                          ),
                        }))
                      }
                      className="w-full h-8 px-2.5 rounded-lg border border-ifaqa-plum/20 bg-white text-xs font-mono text-ifaqa-plum"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Content Mode */}
            <div>
              <span className="block text-[11px] font-medium uppercase tracking-wider text-[#5A6962] mb-2">
                What to Print
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'combo', label: 'Label + Bill', icon: Layers },
                    { id: 'label', label: 'Label Only', icon: Tag },
                    { id: 'invoice', label: 'Invoice Only', icon: FileText },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = prefs.contentMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        updatePrefs((prev) => ({
                          ...prev,
                          contentMode: opt.id as SlipContentMode,
                        }))
                      }
                      className={`py-2 px-2 rounded-xl border text-[11px] font-medium flex flex-col items-center gap-1 transition-all ${
                        active
                          ? 'border-ifaqa-plum bg-ifaqa-plum text-white'
                          : 'border-ifaqa-plum/15 bg-white text-ifaqa-plum hover:bg-ifaqa-cashmere/50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Courier / AWB Override on Print */}
            <div className="space-y-2.5 pt-2 border-t border-ifaqa-plum/10">
              <span className="block text-[11px] font-medium uppercase tracking-wider text-[#5A6962]">
                Courier &amp; AWB Preview Override
              </span>
              <div className="grid grid-cols-1 gap-2">
                <input
                  type="text"
                  value={courierInput}
                  onChange={(e) => setCourierInput(e.target.value)}
                  placeholder="Courier (e.g. Delhivery)"
                  className="h-8 px-2.5 rounded-lg border border-ifaqa-plum/15 text-xs text-ifaqa-plum bg-white"
                />
                <input
                  type="text"
                  value={trackingInput}
                  onChange={(e) => setTrackingInput(e.target.value)}
                  placeholder="AWB / Tracking ID"
                  className="h-8 px-2.5 rounded-lg border border-ifaqa-plum/15 text-xs font-mono text-ifaqa-plum bg-white"
                />
              </div>
            </div>

            {/* Visibility & Margin */}
            <div className="space-y-2.5 pt-2 border-t border-ifaqa-plum/10">
              <span className="block text-[11px] font-medium uppercase tracking-wider text-[#5A6962]">
                Options &amp; Margin
              </span>

              <label className="flex items-center justify-between gap-2 text-xs text-ifaqa-plum cursor-pointer">
                <span>Show customer phone number</span>
                <input
                  type="checkbox"
                  checked={prefs.showCustomerPhone}
                  onChange={(e) =>
                    updatePrefs((prev) => ({
                      ...prev,
                      showCustomerPhone: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 accent-[#2E1E28]"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs text-ifaqa-plum cursor-pointer">
                <span>Show product SKU codes</span>
                <input
                  type="checkbox"
                  checked={prefs.showSkuColumn}
                  onChange={(e) =>
                    updatePrefs((prev) => ({
                      ...prev,
                      showSkuColumn: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 accent-[#2E1E28]"
                />
              </label>

              <div className="flex items-center justify-between gap-3 pt-1">
                <label className="text-xs text-ifaqa-plum">
                  Print Margin (mm)
                </label>
                <select
                  value={prefs.marginMm}
                  onChange={(e) =>
                    updatePrefs((prev) => ({
                      ...prev,
                      marginMm: Number(e.target.value),
                    }))
                  }
                  className="h-8 px-2 rounded-lg border border-ifaqa-plum/20 bg-white text-xs font-mono text-ifaqa-plum"
                >
                  <option value={0}>0 mm (Borderless)</option>
                  <option value={2}>2 mm (Thermal Std)</option>
                  <option value={4}>4 mm (Compact)</option>
                  <option value={6}>6 mm (A4 Safe)</option>
                </select>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-900/10 text-[11px] text-[#5A6962] space-y-1.5">
              <div className="font-semibold text-ifaqa-plum">Printer Tip:</div>
              <p>
                In the browser print dialog, set{' '}
                <strong className="text-ifaqa-plum">Headers &amp; Footers: Off</strong>{' '}
                and <strong className="text-ifaqa-plum">Background Graphics: On</strong> for crisp black courier bars.
              </p>
              <button
                type="button"
                onClick={() => updatePrefs(() => DEFAULT_PRINT_PREFS)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-ifaqa-plum underline underline-offset-2 pt-0.5"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset defaults</span>
              </button>
            </div>
          </aside>

          {/* Right Live Paper Preview */}
          <div className="lg:col-span-8 xl:col-span-9 bg-[#E8E4DF] p-4 sm:p-8 flex flex-col items-center overflow-auto">
            <div className="mb-4 flex items-center gap-2 text-[11px] text-[#5A6962] bg-white/90 px-3.5 py-1.5 rounded-full border border-ifaqa-plum/10 shadow-xs">
              <span>Live Print Preview</span>
              <span>•</span>
              <span className="font-mono font-medium text-ifaqa-plum">
                {widthMm}mm × {heightMm ? `${heightMm}mm` : 'Auto Roll'}
              </span>
              <span>•</span>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setPreviewZoom((z) =>
                      Math.max(0.5, Number((z - 0.15).toFixed(2)))
                    )
                  }
                  className="px-1.5 rounded hover:bg-ifaqa-plum/10 font-mono"
                >
                  −
                </button>
                <span className="font-mono w-10 text-center">
                  {Math.round(previewZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPreviewZoom((z) =>
                      Math.min(1.6, Number((z + 0.15).toFixed(2)))
                    )
                  }
                  className="px-1.5 rounded hover:bg-ifaqa-plum/10 font-mono"
                >
                  +
                </button>
              </div>
            </div>

            <div
              style={{
                transform: `scale(${previewZoom})`,
                transformOrigin: 'top center',
              }}
              className="shadow-xl ring-1 ring-black/15 transition-transform duration-150 mb-10"
            >
              <PackingSlipDocument
                order={order}
                courierName={activeCourier}
                trackingNumber={activeTracking}
                prefs={prefs}
                qrSvg={qrSvg}
                trackingBarcode={trackingBarcode}
                orderBarcode={orderBarcode}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Dedicated Unscaled Print-Only Target */}
      <div id="ifaqa-packing-slip-print-root" className="ifaqa-print-only">
        <PackingSlipDocument
          order={order}
          courierName={activeCourier}
          trackingNumber={activeTracking}
          prefs={prefs}
          qrSvg={qrSvg}
          trackingBarcode={trackingBarcode}
          orderBarcode={orderBarcode}
          isPrintTarget
        />
      </div>
    </>
  );
}
