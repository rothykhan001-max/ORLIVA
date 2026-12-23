import { jsPDF } from 'jspdf';
import type { InvoiceSettings, Order, VerificationCode } from '../types/orliva';
import { isSimulatedTrackingId } from './courierAutomation';

export type PrintOutcome = 'printed' | 'downloaded_fallback';

const GREEN_RGB: [number, number, number] = [18, 59, 37];
const GOLD_RGB: [number, number, number] = [197, 163, 74];
const BEIGE_RGB: [number, number, number] = [240, 235, 221];
const CHARCOAL_RGB: [number, number, number] = [37, 37, 37];
const MUTED_RGB: [number, number, number] = [105, 105, 105];

/**
 * ASCII-safe BDT currency formatter for jsPDF (built-in Helvetica does not embed U+09F3 ৳).
 */
export function formatPdfBDT(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `BDT ${safe.toLocaleString('en-US')}`;
}

/**
 * Escapes arbitrary strings before injecting into isolated printable HTML.
 */
export function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeFilePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '-');
}

function formatPaymentLabel(method: Order['paymentMethod']): string {
  switch (method) {
    case 'cod':
      return 'Cash on Delivery (COD)';
    case 'bkash':
      return 'bKash';
    case 'nagad':
      return 'Nagad';
    case 'online_gateway':
      return 'SSLCommerz / Card';
    default:
      return method;
  }
}

function formatStatusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Generates and downloads a branded ORLIVA A4 Tax Invoice PDF.
 */
export function downloadOrderInvoicePdf(order: Order, invoiceSettings?: InvoiceSettings): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  const brandName = (invoiceSettings?.companyName || 'ORLIVA').trim();
  const addressLine = (invoiceSettings?.address || 'Gulshan Avenue, Dhaka 1212').trim();
  const contactEmail = (invoiceSettings?.email || 'concierge@orliva.com.bd').trim();
  const contactPhone = (invoiceSettings?.phone || '').trim();

  // Forest green luxury top banner
  doc.setFillColor(...GREEN_RGB);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(...GOLD_RGB);
  doc.rect(0, 34, pageWidth, 1.8, 'F');

  // Brand wordmark
  doc.setTextColor(250, 247, 240);
  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.text(brandName, margin, 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(223, 199, 132);
  doc.text('Luxury Cosmetics & Skincare — Bangladesh', margin, 23);
  doc.setTextColor(235, 235, 235);
  doc.text(
    `${addressLine}  |  ${contactEmail}${contactPhone ? `  |  ${contactPhone}` : ''}`,
    margin,
    28.5
  );

  // Invoice header metadata (right)
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('TAX INVOICE', pageWidth - margin, 15, { align: 'right' });

  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(223, 199, 132);
  doc.text(order.orderNumber, pageWidth - margin, 22, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(235, 235, 235);
  doc.text(`Issued: ${order.createdAt.slice(0, 10)}`, pageWidth - margin, 28, { align: 'right' });

  // Recipient & Fulfillment details
  let y = 46;
  const colRightX = pageWidth / 2 + 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...GOLD_RGB);
  doc.text('BILL & SHIP TO', margin, y);
  doc.text('ORDER & FULFILLMENT', colRightX, y);

  y += 5.5;
  doc.setTextColor(...GREEN_RGB);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(order.customerName, margin, y);

  doc.setTextColor(...CHARCOAL_RGB);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const phoneLine = order.altPhone ? `${order.phone} / ${order.altPhone}` : order.phone;
  doc.text(phoneLine, margin, y + 5.5);

  const fullAddress = `${order.address}, ${order.upazila}, ${order.district}`;
  const addressLines = doc.splitTextToSize(fullAddress, contentWidth / 2 - 8) as string[];
  doc.text(addressLines, margin, y + 11);

  // Right column details
  doc.setFontSize(9);
  doc.setTextColor(...CHARCOAL_RGB);
  doc.text(`Payment Method: ${formatPaymentLabel(order.paymentMethod)}`, colRightX, y);
  doc.text(`Payment Status: ${formatStatusLabel(order.paymentStatus)}`, colRightX, y + 5.5);
  doc.text(`Order Status: ${formatStatusLabel(order.status)}`, colRightX, y + 11);
  if (order.courierName && order.courierTrackingId) {
    doc.text(
      `Courier: ${order.courierName.toUpperCase()} (${order.courierTrackingId})`,
      colRightX,
      y + 16.5
    );
  }

  y = Math.max(y + 14 + addressLines.length * 4.5, y + 23);

  // Divider
  doc.setDrawColor(215, 210, 198);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // Table header
  const drawTableHeader = (topY: number) => {
    doc.setFillColor(...BEIGE_RGB);
    doc.rect(margin, topY, contentWidth, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...GREEN_RGB);
    doc.text('FORMULATION / ITEM', margin + 3, topY + 5.7);
    doc.text('SKU', margin + 96, topY + 5.7);
    doc.text('QTY', margin + 125, topY + 5.7, { align: 'right' });
    doc.text('RATE', margin + 150, topY + 5.7, { align: 'right' });
    doc.text('TOTAL', pageWidth - margin - 3, topY + 5.7, { align: 'right' });
  };

  drawTableHeader(y);
  y += 12;

  // Line items
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  for (const item of order.items) {
    const wrappedName = doc.splitTextToSize(item.name, 88) as string[];
    const rowHeight = Math.max(8, wrappedName.length * 4.6 + 3);

    if (y + rowHeight > 258) {
      doc.addPage();
      y = 20;
      drawTableHeader(y);
      y += 12;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
    }

    doc.setTextColor(...CHARCOAL_RGB);
    doc.text(wrappedName, margin + 3, y);
    doc.setFont('courier', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED_RGB);
    doc.text(item.sku || '-', margin + 96, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...CHARCOAL_RGB);
    doc.text(String(item.quantity), margin + 125, y, { align: 'right' });
    doc.text(formatPdfBDT(item.unitPrice), margin + 150, y, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(formatPdfBDT(item.lineTotal), pageWidth - margin - 3, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');

    y += rowHeight;
    doc.setDrawColor(235, 232, 224);
    doc.line(margin, y - 2.5, pageWidth - margin, y - 2.5);
  }

  // Totals block
  if (y > 235) {
    doc.addPage();
    y = 24;
  }

  y += 4;
  const summaryLabelX = pageWidth - margin - 68;
  const summaryValX = pageWidth - margin - 3;

  doc.setFontSize(9.5);
  doc.setTextColor(...MUTED_RGB);
  doc.text('Subtotal', summaryLabelX, y);
  doc.setTextColor(...CHARCOAL_RGB);
  doc.text(formatPdfBDT(order.subtotal), summaryValX, y, { align: 'right' });

  if (order.discount > 0) {
    y += 6;
    doc.setTextColor(18, 115, 70);
    doc.text(`Discount${order.couponCode ? ` (${order.couponCode})` : ''}`, summaryLabelX, y);
    doc.text(`-${formatPdfBDT(order.discount)}`, summaryValX, y, { align: 'right' });
  }

  y += 6;
  doc.setTextColor(...MUTED_RGB);
  doc.text('Delivery Charge', summaryLabelX, y);
  doc.setTextColor(...CHARCOAL_RGB);
  doc.text(
    order.deliveryCharge === 0 ? 'Complimentary' : formatPdfBDT(order.deliveryCharge),
    summaryValX,
    y,
    { align: 'right' }
  );

  y += 5;
  doc.setFillColor(...GREEN_RGB);
  doc.roundedRect(summaryLabelX - 4, y, 75, 11, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(250, 247, 240);
  doc.text('TOTAL PAYABLE', summaryLabelX, y + 7.2);
  doc.setTextColor(223, 199, 132);
  doc.text(formatPdfBDT(order.totalAmount), summaryValX, y + 7.2, { align: 'right' });

  // Authenticity Footer
  const footerY = 282;
  doc.setDrawColor(...GOLD_RGB);
  doc.setLineWidth(0.4);
  doc.line(margin, footerY - 6, pageWidth - margin, footerY - 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED_RGB);
  doc.text(
    invoiceSettings?.footerNote ||
      'Every ORLIVA product carries a unique tamper-evident QR seal. Verify authenticity anytime at /verify-product.',
    pageWidth / 2,
    footerY,
    { align: 'center' }
  );

  const filename = `ORLIVA-Invoice-${safeFilePart(order.orderNumber)}.pdf`;
  doc.save(filename);
  return filename;
}

/**
 * Generates and downloads an A6 (105x148mm) ORLIVA courier shipping label PDF.
 */
export function downloadShippingLabelPdf(order: Order): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a6' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const m = 7;

  // Outer border
  doc.setDrawColor(...GREEN_RGB);
  doc.setLineWidth(0.9);
  doc.rect(m, m, pageWidth - m * 2, pageHeight - m * 2);

  // Header bar
  doc.setFillColor(...GREEN_RGB);
  doc.rect(m, m, pageWidth - m * 2, 18, 'F');

  doc.setFont('times', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(250, 247, 240);
  doc.text('ORLIVA', m + 4, m + 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(223, 199, 132);
  doc.text('Gulshan Avenue, Dhaka 1212', m + 4, m + 15);

  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text((order.courierName || 'COURIER').toUpperCase(), pageWidth - m - 4, m + 8.5, {
    align: 'right',
  });
  doc.setFontSize(8);
  doc.setTextColor(223, 199, 132);
  doc.text(order.courierTrackingId || order.orderNumber, pageWidth - m - 4, m + 14.5, {
    align: 'right',
  });

  const isSim = isSimulatedTrackingId(order.courierTrackingId, order.courierMode);
  let y = m + 23;

  if (isSim) {
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.3);
    doc.rect(m + 4, m + 20, pageWidth - m * 2 - 8, 7.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(146, 64, 14);
    doc.text('SIMULATION MODE — NOT A LIVE CARRIER DISPATCH', pageWidth / 2, m + 24.8, {
      align: 'center',
    });
    y = m + 33;
  } else {
    y = m + 26;
  }

  // Ship To block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED_RGB);
  doc.text('SHIP TO (RECIPIENT):', m + 4, y);

  y += 5.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...GREEN_RGB);
  doc.text(order.customerName, m + 4, y);

  y += 5.5;
  doc.setFont('courier', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...CHARCOAL_RGB);
  doc.text(order.phone, m + 4, y);

  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const addrLines = doc.splitTextToSize(
    `${order.address}, ${order.upazila}, ${order.district}`,
    pageWidth - m * 2 - 8
  ) as string[];
  doc.text(addrLines, m + 4, y);
  y += addrLines.length * 4.5 + 4;

  // Order & COD box
  doc.setFillColor(...BEIGE_RGB);
  doc.roundedRect(m + 4, y, pageWidth - m * 2 - 8, 18, 2, 2, 'F');
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...GREEN_RGB);
  doc.text(`ORDER: ${order.orderNumber}`, m + 7, y + 6.5);
  doc.setFontSize(10.5);
  const codText =
    order.paymentStatus === 'paid'
      ? 'COD: PAID (BDT 0)'
      : `COD COLLECT: ${formatPdfBDT(order.totalAmount)}`;
  doc.text(codText, m + 7, y + 14);
  y += 24;

  // Parcel contents summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED_RGB);
  const itemCount = order.items.reduce((sum, i) => sum + i.quantity, 0);
  doc.text(`PARCEL CONTENTS (${itemCount} ITEM${itemCount === 1 ? '' : 'S'}):`, m + 4, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...CHARCOAL_RGB);
  for (const item of order.items.slice(0, 6)) {
    const line = doc.splitTextToSize(`• ${item.name} (x${item.quantity})`, pageWidth - m * 2 - 8) as string[];
    doc.text(line, m + 4, y);
    y += line.length * 4;
  }

  // Footer instructions
  doc.setDrawColor(210, 205, 195);
  doc.line(m + 4, pageHeight - m - 12, pageWidth - m - 4, pageHeight - m - 12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...GREEN_RGB);
  doc.text('FRAGILE SKINCARE — KEEP COOL & DRY', pageWidth / 2, pageHeight - m - 6, {
    align: 'center',
  });

  const filename = `ORLIVA-Label-${safeFilePart(order.orderNumber)}.pdf`;
  doc.save(filename);
  return filename;
}

/**
 * Generates and downloads an A4 printable sheet of ORLIVA Authenticity QR Labels.
 */
export function downloadQrLabelSheetPdf(
  codes: VerificationCode[],
  qrMap: Record<string, string>
): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const cols = 3;
  const rowsPerPage = 4;
  const gapX = 6;
  const gapY = 6;
  const cardW = (pageWidth - marginX * 2 - gapX * (cols - 1)) / cols;
  const cardH = 58;
  const startY = 26;

  const drawPageHeader = () => {
    doc.setFillColor(...GREEN_RGB);
    doc.rect(0, 0, pageWidth, 18, 'F');
    doc.setFont('times', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(250, 247, 240);
    doc.text('ORLIVA — Authenticity QR Label Sheet', marginX, 11.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(223, 199, 132);
    doc.text(`Generated ${new Date().toISOString().slice(0, 10)}`, pageWidth - marginX, 11.5, {
      align: 'right',
    });
  };

  drawPageHeader();
  const list = codes.slice(0, 24);

  list.forEach((item, index) => {
    const pageIndex = Math.floor(index / (cols * rowsPerPage));
    const slot = index % (cols * rowsPerPage);
    if (index > 0 && slot === 0) {
      doc.addPage();
      drawPageHeader();
    }

    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const x = marginX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);

    // Dashed sticker border
    doc.setDrawColor(...GREEN_RGB);
    doc.setLineWidth(0.35);
    doc.rect(x, y, cardW, cardH);

    // Header text
    doc.setFont('times', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...GREEN_RGB);
    doc.text('ORLIVA VERIFY', x + cardW / 2, y + 6.5, { align: 'center' });

    // QR Code image if available
    const qrDataUrl = qrMap[item.code];
    if (qrDataUrl && qrDataUrl.startsWith('data:image/')) {
      doc.addImage(qrDataUrl, 'PNG', x + (cardW - 28) / 2, y + 9, 28, 28);
    }

    // Serial code
    doc.setFont('courier', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...GREEN_RGB);
    doc.text(item.code, x + cardW / 2, y + 42.5, { align: 'center' });

    // Product name
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...CHARCOAL_RGB);
    const shortName = item.productName.length > 28 ? `${item.productName.slice(0, 27)}…` : item.productName;
    doc.text(shortName, x + cardW / 2, y + 47.5, { align: 'center' });

    // Batch number
    doc.setFontSize(6.5);
    doc.setTextColor(...MUTED_RGB);
    doc.text(`Batch: ${item.batchNumber}  |  Page ${pageIndex + 1}`, x + cardW / 2, y + 52.5, {
      align: 'center',
    });
  });

  const filename = `ORLIVA-QR-Labels-${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
  return filename;
}

/**
 * Builds isolated, clean printable HTML for a Tax Invoice.
 */
export function buildInvoicePrintHtml(order: Order, invoiceSettings?: InvoiceSettings): string {
  const brandName = invoiceSettings?.companyName || 'ORLIVA';
  const addressLine = invoiceSettings?.address || 'Gulshan Avenue, Dhaka 1212, Bangladesh';
  const contactLine = [invoiceSettings?.phone, invoiceSettings?.email].filter(Boolean).join(' · ');
  const footerNote =
    invoiceSettings?.footerNote ||
    'Every ORLIVA product carries a tamper-evident QR seal. Verify authenticity at /verify-product.';
  const rows = order.items
    .map(
      (item) => `
      <tr>
        <td style="padding:10px 8px;border-bottom:1px solid #e6e2d8;font-size:13px;color:#252525;">
          <strong>${escapeHtml(item.name)}</strong>
          <div style="font-size:11px;color:#666;font-family:monospace;">SKU: ${escapeHtml(item.sku || '-')}</div>
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #e6e2d8;text-align:right;font-size:13px;">${item.quantity}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e6e2d8;text-align:right;font-size:13px;font-family:monospace;">৳${Math.round(item.unitPrice).toLocaleString('en-US')}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e6e2d8;text-align:right;font-size:13px;font-weight:600;font-family:monospace;color:#123B25;">৳${Math.round(item.lineTotal).toLocaleString('en-US')}</td>
      </tr>`
    )
    .join('');

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:760px;margin:0 auto;padding:24px;color:#252525;background:#FFFFFF;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:16px;border-bottom:2px solid #123B25;">
        <div>
          <div style="font-family:Georgia,serif;font-size:28px;font-weight:700;letter-spacing:0.12em;color:#123B25;">${escapeHtml(brandName)}</div>
          <div style="font-size:12px;color:#8C6D1F;margin-top:2px;">Luxury Cosmetics &amp; Skincare — Bangladesh</div>
          <div style="font-size:11px;color:#555;margin-top:4px;">${escapeHtml(addressLine)}</div>
          ${contactLine ? `<div style="font-size:11px;color:#555;margin-top:2px;">${escapeHtml(contactLine)}</div>` : ''}
        </div>
        <div style="text-align:right;">
          <div style="font-family:Georgia,serif;font-size:22px;font-weight:700;color:#123B25;">TAX INVOICE</div>
          <div style="font-family:monospace;font-size:13px;font-weight:600;margin-top:4px;">${escapeHtml(order.orderNumber)}</div>
          <div style="font-size:12px;color:#555;margin-top:2px;">Date: ${escapeHtml(order.createdAt.slice(0, 10))}</div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;gap:24px;padding:18px 0;border-bottom:1px solid #e6e2d8;font-size:13px;">
        <div style="flex:1;">
          <div style="font-size:11px;font-weight:700;color:#8C6D1F;letter-spacing:0.06em;margin-bottom:6px;">DELIVERY DETAILS</div>
          <div style="font-weight:700;color:#123B25;font-size:15px;">${escapeHtml(order.customerName)}</div>
          <div style="font-family:monospace;margin-top:3px;">${escapeHtml(order.phone)}${order.altPhone ? ` / ${escapeHtml(order.altPhone)}` : ''}</div>
          <div style="margin-top:4px;line-height:1.45;">${escapeHtml(order.address)}, ${escapeHtml(order.upazila)}, ${escapeHtml(order.district)}</div>
        </div>
        <div style="flex:1;">
          <div style="font-size:11px;font-weight:700;color:#8C6D1F;letter-spacing:0.06em;margin-bottom:6px;">PAYMENT &amp; FULFILLMENT</div>
          <div>Method: <strong>${escapeHtml(formatPaymentLabel(order.paymentMethod))}</strong></div>
          <div style="margin-top:3px;">Payment Status: ${escapeHtml(formatStatusLabel(order.paymentStatus))}</div>
          <div style="margin-top:3px;">Order Status: ${escapeHtml(formatStatusLabel(order.status))}</div>
          ${
            order.courierName && order.courierTrackingId
              ? `<div style="margin-top:3px;font-family:monospace;">Courier: ${escapeHtml(order.courierName.toUpperCase())} · ${escapeHtml(order.courierTrackingId)}</div>`
              : ''
          }
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;margin-top:16px;">
        <thead>
          <tr style="background:#F0EBDD;color:#123B25;font-size:11px;text-transform:uppercase;letter-spacing:0.05em;">
            <th style="padding:10px 8px;text-align:left;">Formulation</th>
            <th style="padding:10px 8px;text-align:right;">Qty</th>
            <th style="padding:10px 8px;text-align:right;">Rate</th>
            <th style="padding:10px 8px;text-align:right;">Total</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>

      <div style="margin-top:18px;margin-left:auto;max-width:280px;font-size:13px;">
        <div style="display:flex;justify-content:space-between;padding:4px 0;">
          <span style="color:#555;">Subtotal</span>
          <span style="font-family:monospace;">৳${Math.round(order.subtotal).toLocaleString('en-US')}</span>
        </div>
        ${
          order.discount > 0
            ? `<div style="display:flex;justify-content:space-between;padding:4px 0;color:#047857;">
                <span>Discount${order.couponCode ? ` (${escapeHtml(order.couponCode)})` : ''}</span>
                <span style="font-family:monospace;">-৳${Math.round(order.discount).toLocaleString('en-US')}</span>
              </div>`
            : ''
        }
        <div style="display:flex;justify-content:space-between;padding:4px 0;">
          <span style="color:#555;">Delivery Charge</span>
          <span style="font-family:monospace;">${order.deliveryCharge === 0 ? 'Complimentary' : `৳${Math.round(order.deliveryCharge).toLocaleString('en-US')}`}</span>
        </div>
        <div style="display:flex;justify-content:space-between;padding:10px 0 0;margin-top:8px;border-top:2px solid #123B25;font-size:17px;font-weight:700;color:#123B25;">
          <span>Total Payable</span>
          <span style="font-family:monospace;">৳${Math.round(order.totalAmount).toLocaleString('en-US')}</span>
        </div>
      </div>

      <div style="margin-top:32px;padding-top:12px;border-top:1px solid #C5A34A;font-size:11px;color:#555;text-align:center;">
        ${escapeHtml(footerNote)}
      </div>
    </div>
  `;
}

/**
 * Builds isolated printable HTML for an A6 Courier Shipping Label.
 */
export function buildShippingLabelPrintHtml(order: Order): string {
  const isSim = isSimulatedTrackingId(order.courierTrackingId, order.courierMode);
  const itemCount = order.items.reduce((sum, i) => sum + i.quantity, 0);
  const codLabel =
    order.paymentStatus === 'paid'
      ? 'PAID (৳0)'
      : `৳${Math.round(order.totalAmount).toLocaleString('en-US')}`;

  const itemsHtml = order.items
    .slice(0, 6)
    .map(
      (item) =>
        `<div style="font-size:11px;color:#333;line-height:1.4;">• ${escapeHtml(item.name)} (x${item.quantity})</div>`
    )
    .join('');

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:420px;margin:0 auto;padding:20px;border:2px solid #123B25;border-radius:10px;background:#FFFFFF;color:#252525;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #d4d4d4;padding-bottom:12px;">
        <div>
          <div style="font-family:Georgia,serif;font-size:22px;font-weight:700;letter-spacing:0.12em;color:#123B25;">ORLIVA</div>
          <div style="font-size:11px;color:#555;">Gulshan Avenue, Dhaka 1212</div>
        </div>
        <div style="text-align:right;font-family:monospace;font-size:12px;">
          <div style="font-weight:700;text-transform:uppercase;">${escapeHtml(order.courierName || 'COURIER')}</div>
          <div>${escapeHtml(order.courierTrackingId || order.orderNumber)}</div>
        </div>
      </div>
      ${
        isSim
          ? `<div style="margin-top:10px;padding:6px 10px;border:1px solid #D97706;background:#FEF3C7;color:#92400E;border-radius:6px;font-size:10px;font-weight:700;text-align:center;letter-spacing:0.04em;">
               SIMULATION MODE — NOT A LIVE CARRIER DISPATCH
             </div>`
          : ''
      }
      <div style="padding:14px 0;">
        <div style="font-size:11px;font-weight:700;color:#666;letter-spacing:0.06em;">SHIP TO:</div>
        <div style="font-size:16px;font-weight:700;color:#123B25;margin-top:4px;">${escapeHtml(order.customerName)}</div>
        <div style="font-family:monospace;font-size:13px;font-weight:600;margin-top:3px;">${escapeHtml(order.phone)}</div>
        <div style="font-size:13px;margin-top:4px;line-height:1.45;">${escapeHtml(order.address)}, ${escapeHtml(order.upazila)}, ${escapeHtml(order.district)}</div>
      </div>
      <div style="background:#F0EBDD;padding:12px;border-radius:8px;display:flex;justify-content:space-between;font-family:monospace;font-size:13px;font-weight:700;color:#123B25;">
        <span>ORDER: ${escapeHtml(order.orderNumber)}</span>
        <span>COD: ${escapeHtml(codLabel)}</span>
      </div>
      <div style="margin-top:12px;padding-top:10px;border-top:1px solid #e6e2d8;">
        <div style="font-size:10px;font-weight:700;color:#666;letter-spacing:0.05em;margin-bottom:4px;">PARCEL CONTENTS (${itemCount} ITEM${itemCount === 1 ? '' : 'S'})</div>
        ${itemsHtml}
      </div>
      <div style="margin-top:12px;font-size:11px;color:#555;text-align:center;border-top:1px solid #e6e2d8;padding-top:8px;">
        FRAGILE SKINCARE — KEEP COOL &amp; DRY
      </div>
    </div>
  `;
}

/**
 * Builds isolated printable HTML for the ORLIVA Authenticity QR Label Sheet.
 */
export function buildQrLabelSheetPrintHtml(
  codes: VerificationCode[],
  qrMap: Record<string, string>
): string {
  const cards = codes
    .slice(0, 24)
    .map(
      (item) => `
      <div style="border:1px dashed #123B25;border-radius:8px;padding:10px;text-align:center;break-inside:avoid;">
        <div style="font-family:Georgia,serif;font-size:11px;font-weight:700;letter-spacing:0.1em;color:#123B25;">ORLIVA VERIFY</div>
        ${
          qrMap[item.code]
            ? `<img src="${escapeHtml(qrMap[item.code])}" alt="QR ${escapeHtml(item.code)}" style="width:96px;height:96px;margin:6px auto;display:block;" />`
            : ''
        }
        <div style="font-family:monospace;font-size:10px;font-weight:700;color:#123B25;">${escapeHtml(item.code)}</div>
        <div style="font-size:10px;color:#333;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(item.productName)}</div>
        <div style="font-size:9px;color:#666;margin-top:1px;">Batch: ${escapeHtml(item.batchNumber)}</div>
      </div>`
    )
    .join('');

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;padding:16px;background:#FFFFFF;color:#252525;">
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:14px;border-bottom:2px solid #123B25;padding-bottom:8px;">
        <div style="font-family:Georgia,serif;font-size:20px;font-weight:700;color:#123B25;">ORLIVA Authenticity QR Labels</div>
        <div style="font-size:11px;color:#555;">${escapeHtml(new Date().toISOString().slice(0, 10))}</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;">
        ${cards}
      </div>
    </div>
  `;
}

/**
 * Prints an isolated document via #orliva-print-root.
 * If the browser or sandboxed preview iframe blocks window.print() (beforeprint never fires),
 * automatically falls back to downloading a ready-to-print branded PDF via jsPDF.
 */
export function printWithPdfFallback(
  html: string,
  downloadPdfFn: () => void
): Promise<PrintOutcome> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      downloadPdfFn();
      resolve('downloaded_fallback');
      return;
    }

    let container = document.getElementById('orliva-print-root');
    if (!container) {
      container = document.createElement('div');
      container.id = 'orliva-print-root';
      document.body.appendChild(container);
    }
    container.innerHTML = html;
    document.body.classList.add('orliva-printing');

    let beforePrintFired = false;
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      document.body.classList.remove('orliva-printing');
      if (container) {
        container.innerHTML = '';
      }
    };

    const onBeforePrint = () => {
      beforePrintFired = true;
    };

    const onAfterPrint = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve('printed');
    };

    window.addEventListener('beforeprint', onBeforePrint, { once: true });
    window.addEventListener('afterprint', onAfterPrint, { once: true });

    try {
      window.print();
    } catch {
      if (!settled) {
        settled = true;
        cleanup();
        downloadPdfFn();
        resolve('downloaded_fallback');
      }
      return;
    }

    // Detect whether the native print dialog actually opened.
    // Inside sandboxed iframes (missing allow-modals), window.print() returns immediately
    // without ever firing `beforeprint`.
    window.setTimeout(() => {
      if (settled) return;
      if (!beforePrintFired) {
        settled = true;
        cleanup();
        downloadPdfFn();
        resolve('downloaded_fallback');
      } else {
        // Native print dialog opened; ensure cleanup runs even if afterprint was suppressed.
        settled = true;
        cleanup();
        resolve('printed');
      }
    }, 350);
  });
}

export function printOrderInvoice(order: Order, invoiceSettings?: InvoiceSettings): Promise<PrintOutcome> {
  return printWithPdfFallback(buildInvoicePrintHtml(order, invoiceSettings), () =>
    downloadOrderInvoicePdf(order, invoiceSettings)
  );
}

export function printShippingLabel(order: Order): Promise<PrintOutcome> {
  return printWithPdfFallback(buildShippingLabelPrintHtml(order), () =>
    downloadShippingLabelPdf(order)
  );
}

export function printQrLabelSheet(
  codes: VerificationCode[],
  qrMap: Record<string, string>
): Promise<PrintOutcome> {
  return printWithPdfFallback(buildQrLabelSheetPrintHtml(codes, qrMap), () =>
    downloadQrLabelSheetPdf(codes, qrMap)
  );
}
