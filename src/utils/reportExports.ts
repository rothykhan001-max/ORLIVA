import { jsPDF } from 'jspdf';
import { downloadCsvFile } from './commerce';

export interface ReportExportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

export interface ReportSummaryStat {
  label: string;
  value: string;
}

export function exportReportToExcelCsv(params: {
  filenamePrefix: string;
  columns: ReportExportColumn[];
  rows: Array<Record<string, string | number>>;
}): string {
  const escape = (val: string | number | undefined) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const headerLine = params.columns.map((c) => escape(c.label)).join(',');
  const dataLines = params.rows.map((r) =>
    params.columns.map((c) => escape(r[c.key] ?? '')).join(',')
  );
  const csv = [headerLine, ...dataLines].join('\n');
  const filename = `${params.filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  downloadCsvFile(csv, filename);
  return filename;
}

export function exportReportToPdf(params: {
  title: string;
  subtitle?: string;
  filenamePrefix: string;
  summaryStats?: ReportSummaryStat[];
  columns: ReportExportColumn[];
  rows: Array<Record<string, string | number>>;
}): string {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Header band
  doc.setFillColor(18, 59, 37);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setFillColor(197, 163, 74);
  doc.rect(0, 24, pageWidth, 1.2, 'F');

  doc.setFont('times', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(250, 247, 240);
  doc.text(`ORLIVA — ${params.title}`, margin, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(223, 199, 132);
  doc.text(
    params.subtitle || `Generated on ${new Date().toISOString().slice(0, 10)}`,
    margin,
    18.5
  );
  doc.text(`Total Records: ${params.rows.length}`, pageWidth - margin, 18.5, { align: 'right' });

  let y = 32;

  if (params.summaryStats && params.summaryStats.length > 0) {
    const statCount = Math.min(4, params.summaryStats.length);
    const gap = 4;
    const boxW = (contentWidth - gap * (statCount - 1)) / statCount;
    params.summaryStats.slice(0, 4).forEach((st, idx) => {
      const bx = margin + idx * (boxW + gap);
      doc.setFillColor(246, 244, 238);
      doc.roundedRect(bx, y, boxW, 14, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 100, 100);
      doc.text(st.label, bx + 3, y + 5.2);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(18, 59, 37);
      const valAscii = String(st.value).replace(/৳/g, 'BDT ');
      doc.text(valAscii.slice(0, 32), bx + 3, y + 11);
    });
    y += 20;
  }

  const colCount = Math.max(1, params.columns.length);
  const colW = contentWidth / colCount;

  const drawHeader = (topY: number) => {
    doc.setFillColor(240, 235, 221);
    doc.rect(margin, topY, contentWidth, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(18, 59, 37);
    params.columns.forEach((col, i) => {
      const x = col.align === 'right' ? margin + (i + 1) * colW - 2 : margin + i * colW + 2;
      doc.text(col.label.slice(0, 24), x, topY + 5.3, {
        align: col.align === 'right' ? 'right' : 'left',
      });
    });
  };

  drawHeader(y);
  y += 11;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  params.rows.slice(0, 400).forEach((row, rIdx) => {
    if (y > pageHeight - 16) {
      doc.addPage();
      y = 16;
      drawHeader(y);
      y += 11;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
    }

    if (rIdx % 2 === 1) {
      doc.setFillColor(250, 250, 250);
      doc.rect(margin, y - 4.5, contentWidth, 6.8, 'F');
    }

    doc.setTextColor(37, 37, 37);
    params.columns.forEach((col, i) => {
      const raw = String(row[col.key] ?? '').replace(/৳/g, 'BDT ');
      const clipped = raw.length > 28 ? `${raw.slice(0, 26)}..` : raw;
      const x = col.align === 'right' ? margin + (i + 1) * colW - 2 : margin + i * colW + 2;
      doc.text(clipped, x, y, {
        align: col.align === 'right' ? 'right' : 'left',
      });
    });

    y += 6.8;
  });

  const filename = `${params.filenamePrefix}-${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
  return filename;
}
