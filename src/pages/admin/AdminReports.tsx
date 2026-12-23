import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { DateFilterPreset } from '../../types/orliva';
import { calculateFinancialSummary, filterByDateRange, formatBDT } from '../../utils/commerce';
import {
  exportReportToExcelCsv,
  exportReportToPdf,
  type ReportExportColumn,
  type ReportSummaryStat,
} from '../../utils/reportExports';
import { DataPagination } from '../../components/admin/DataPagination';

type ReportTab =
  | 'daily_sales'
  | 'weekly_sales'
  | 'monthly_sales'
  | 'yearly_sales'
  | 'product_sales'
  | 'best_selling'
  | 'profit_loss'
  | 'expense_report'
  | 'payment_report'
  | 'courier_report'
  | 'cancelled_report'
  | 'return_report';

interface AdminReportsProps {
  activeSubmenu?: string;
}

const REPORT_TABS: Array<{ id: ReportTab; label: string }> = [
  { id: 'daily_sales', label: 'Daily Sales' },
  { id: 'weekly_sales', label: 'Weekly Sales' },
  { id: 'monthly_sales', label: 'Monthly Sales' },
  { id: 'yearly_sales', label: 'Yearly Sales' },
  { id: 'product_sales', label: 'Product Sales' },
  { id: 'best_selling', label: 'Best Selling' },
  { id: 'profit_loss', label: 'Profit & Loss' },
  { id: 'expense_report', label: 'Expense Report' },
  { id: 'payment_report', label: 'Payment Report' },
  { id: 'courier_report', label: 'Courier Report' },
  { id: 'cancelled_report', label: 'Cancelled Orders' },
  { id: 'return_report', label: 'Return Orders' },
];

const CHART_COLORS = ['#123B25', '#C5A34A', '#2B6E47', '#8C6D1F', '#4A8E67', '#D9B85B'];

function getIsoWeekKey(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr.slice(0, 10);
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export const AdminReports: React.FC<AdminReportsProps> = ({ activeSubmenu }) => {
  const { orders, expenses, payments, products, pushToast } = useStore();

  const [reportTab, setReportTab] = useState<ReportTab>('daily_sales');
  const [datePreset, setDatePreset] = useState<DateFilterPreset>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  useEffect(() => {
    if (activeSubmenu && REPORT_TABS.some((t) => t.id === activeSubmenu)) {
      setReportTab(activeSubmenu as ReportTab);
      setPage(1);
    }
  }, [activeSubmenu]);

  const scopedOrders = useMemo(
    () => filterByDateRange(orders, datePreset, customStart, customEnd),
    [orders, datePreset, customStart, customEnd]
  );

  const scopedExpenses = useMemo(
    () => filterByDateRange(expenses, datePreset, customStart, customEnd),
    [expenses, datePreset, customStart, customEnd]
  );

  const scopedPayments = useMemo(
    () => filterByDateRange(payments, datePreset, customStart, customEnd),
    [payments, datePreset, customStart, customEnd]
  );

  const finance = useMemo(
    () => calculateFinancialSummary(scopedOrders, scopedExpenses, products),
    [scopedOrders, scopedExpenses, products]
  );

  const reportPayload = useMemo((): {
    title: string;
    summaryStats: ReportSummaryStat[];
    columns: ReportExportColumn[];
    rows: Array<Record<string, string | number>>;
    chartData: Array<{ name: string; value: number; secondary?: number }>;
  } => {
    const validSalesOrders = scopedOrders.filter(
      (o) =>
        o.status !== 'cancelled' &&
        o.status !== 'returned' &&
        o.status !== 'payment_failed' &&
        o.status !== 'awaiting_payment' &&
        o.status !== 'awaiting_payment_verification' &&
        o.paymentStatus !== 'rejected' &&
        o.paymentStatus !== 'pending_verification'
    );

    if (
      reportTab === 'daily_sales' ||
      reportTab === 'weekly_sales' ||
      reportTab === 'monthly_sales' ||
      reportTab === 'yearly_sales'
    ) {
      const grouped = new Map<
        string,
        { period: string; orders: number; gross: number; discount: number; delivery: number; net: number }
      >();

      for (const o of validSalesOrders) {
        const key =
          reportTab === 'daily_sales'
            ? o.createdAt.slice(0, 10)
            : reportTab === 'weekly_sales'
              ? getIsoWeekKey(o.createdAt)
              : reportTab === 'monthly_sales'
                ? o.createdAt.slice(0, 7)
                : o.createdAt.slice(0, 4);
        const cur = grouped.get(key) || {
          period: key,
          orders: 0,
          gross: 0,
          discount: 0,
          delivery: 0,
          net: 0,
        };
        cur.orders += 1;
        cur.gross += o.subtotal;
        cur.discount += o.discount;
        cur.delivery += o.deliveryCharge;
        cur.net += o.totalAmount;
        grouped.set(key, cur);
      }

      const sorted = Array.from(grouped.values()).sort((a, b) => b.period.localeCompare(a.period));
      const totalRev = sorted.reduce((s, r) => s + r.net, 0);
      const totalOrd = sorted.reduce((s, r) => s + r.orders, 0);
      const avgOrder = totalOrd > 0 ? Math.round(totalRev / totalOrd) : 0;

      return {
        title: REPORT_TABS.find((t) => t.id === reportTab)?.label || 'Sales Report',
        summaryStats: [
          { label: 'Total Orders', value: String(totalOrd) },
          { label: 'Net Order Total', value: formatBDT(totalRev) },
          { label: 'Average Order Value', value: formatBDT(avgOrder) },
          { label: 'Periods Covered', value: String(sorted.length) },
        ],
        columns: [
          { key: 'period', label: 'Period' },
          { key: 'orders', label: 'Orders', align: 'right' },
          { key: 'gross', label: 'Subtotal (BDT)', align: 'right' },
          { key: 'discount', label: 'Discounts (BDT)', align: 'right' },
          { key: 'delivery', label: 'Delivery (BDT)', align: 'right' },
          { key: 'net', label: 'Total Revenue (BDT)', align: 'right' },
        ],
        rows: sorted,
        chartData: [...sorted]
          .reverse()
          .slice(-14)
          .map((r) => ({ name: r.period, value: r.net, secondary: r.orders })),
      };
    }

    if (reportTab === 'product_sales' || reportTab === 'best_selling') {
      const prodRows = finance.productProfitList.map((p, idx) => {
        const catalogProd = products.find((item) => item.id === p.productId);
        return {
          rank: idx + 1,
          sku: catalogProd?.sku || p.productId,
          name: p.name,
          category: catalogProd?.category || 'Skincare',
          unitsSold: p.unitsSold,
          revenue: p.revenue,
          cogs: p.cogs,
          grossProfit: p.grossProfit,
        };
      });

      const sorted =
        reportTab === 'best_selling'
          ? [...prodRows].sort((a, b) => b.unitsSold - a.unitsSold)
          : [...prodRows].sort((a, b) => b.revenue - a.revenue);

      const totalUnits = sorted.reduce((s, r) => s + r.unitsSold, 0);
      const totalRev = sorted.reduce((s, r) => s + r.revenue, 0);
      const totalProfit = sorted.reduce((s, r) => s + r.grossProfit, 0);

      return {
        title: reportTab === 'best_selling' ? 'Best Selling Products Report' : 'Product Sales Report',
        summaryStats: [
          { label: 'Active SKUs Sold', value: String(sorted.length) },
          { label: 'Total Units Sold', value: String(totalUnits) },
          { label: 'Product Revenue', value: formatBDT(totalRev) },
          { label: 'Product Gross Profit', value: formatBDT(totalProfit) },
        ],
        columns: [
          { key: 'sku', label: 'SKU' },
          { key: 'name', label: 'Product Name' },
          { key: 'category', label: 'Category' },
          { key: 'unitsSold', label: 'Units Sold', align: 'right' },
          { key: 'revenue', label: 'Revenue (BDT)', align: 'right' },
          { key: 'grossProfit', label: 'Gross Profit (BDT)', align: 'right' },
        ],
        rows: sorted,
        chartData: sorted.slice(0, 10).map((r) => ({
          name: r.name.length > 18 ? `${r.name.slice(0, 16)}..` : r.name,
          value: reportTab === 'best_selling' ? r.unitsSold : r.revenue,
        })),
      };
    }

    if (reportTab === 'profit_loss') {
      const rows = [
        { lineItem: 'Gross Sales Revenue', category: 'Income', amount: finance.grossSales },
        { lineItem: 'Returns & Refunds', category: 'Deduction', amount: -finance.refundsTotal },
        { lineItem: 'Net Sales Revenue', category: 'Income', amount: finance.netSales },
        { lineItem: 'Cost of Goods Sold (COGS)', category: 'Direct Cost', amount: -finance.cogsTotal },
        { lineItem: 'Gross Profit', category: 'Profit', amount: finance.grossProfit },
        { lineItem: 'Operating Expenses (Total)', category: 'OpEx', amount: -finance.operatingExpenses },
        { lineItem: 'Operating Expenses (Finalized)', category: 'OpEx', amount: -finance.finalizedOperatingExpenses },
        { lineItem: 'Estimated Net Profit (All Active)', category: 'Net Profit', amount: finance.estimatedNetProfit },
        { lineItem: 'Finalized Net Profit (Delivered)', category: 'Net Profit', amount: finance.finalizedNetProfit },
      ];
      return {
        title: 'Profit & Loss Statement',
        summaryStats: [
          { label: 'Net Sales', value: formatBDT(finance.netSales) },
          { label: 'Gross Profit', value: formatBDT(finance.grossProfit) },
          { label: 'Operating Expenses', value: formatBDT(finance.operatingExpenses) },
          { label: 'Finalized Net Profit', value: formatBDT(finance.finalizedNetProfit) },
        ],
        columns: [
          { key: 'lineItem', label: 'Line Item' },
          { key: 'category', label: 'Classification' },
          { key: 'amount', label: 'Amount (BDT)', align: 'right' },
        ],
        rows,
        chartData: finance.categoryProfitList.slice(0, 8).map((c) => ({
          name: c.category,
          value: c.grossProfit,
        })),
      };
    }

    if (reportTab === 'expense_report') {
      const rows = scopedExpenses.map((e) => ({
        date: e.date,
        category: e.category.replace('_', ' '),
        title: e.title,
        status: e.finalized ? 'Finalized' : 'Estimated',
        amount: e.amount,
      }));
      const total = scopedExpenses.reduce((s, e) => s + e.amount, 0);
      const finalizedTotal = scopedExpenses.filter((e) => e.finalized).reduce((s, e) => s + e.amount, 0);
      return {
        title: 'Expense Report',
        summaryStats: [
          { label: 'Expense Entries', value: String(rows.length) },
          { label: 'Total Expenses', value: formatBDT(total) },
          { label: 'Finalized Expenses', value: formatBDT(finalizedTotal) },
          { label: 'Unfinalized Drafts', value: formatBDT(total - finalizedTotal) },
        ],
        columns: [
          { key: 'date', label: 'Date' },
          { key: 'category', label: 'Category' },
          { key: 'title', label: 'Description' },
          { key: 'status', label: 'Status' },
          { key: 'amount', label: 'Amount (BDT)', align: 'right' },
        ],
        rows,
        chartData: Object.entries(finance.expensesByCategory).map(([cat, amt]) => ({
          name: cat.replace('_', ' '),
          value: amt,
        })),
      };
    }

    if (reportTab === 'payment_report') {
      const byMethod = new Map<string, number>();
      scopedPayments.forEach((p) => {
        byMethod.set(p.method.toUpperCase(), (byMethod.get(p.method.toUpperCase()) || 0) + p.amount);
      });
      const paidTotal = scopedPayments
        .filter((p) => p.status === 'paid' || p.status === 'reconciled')
        .reduce((s, p) => s + p.amount, 0);
      const pendingTotal = scopedPayments
        .filter((p) => p.status === 'unpaid' || p.status === 'pending' || p.status === 'pending_verification')
        .reduce((s, p) => s + p.amount, 0);

      return {
        title: 'Payment Collection Report',
        summaryStats: [
          { label: 'Total Transactions', value: String(scopedPayments.length) },
          { label: 'Collected / Reconciled', value: formatBDT(paidTotal) },
          { label: 'Pending / COD Due', value: formatBDT(pendingTotal) },
          { label: 'Active Gateways', value: String(byMethod.size) },
        ],
        columns: [
          { key: 'date', label: 'Date' },
          { key: 'orderNumber', label: 'Order #' },
          { key: 'customerName', label: 'Customer' },
          { key: 'method', label: 'Method' },
          { key: 'status', label: 'Status' },
          { key: 'amount', label: 'Amount (BDT)', align: 'right' },
        ],
        rows: scopedPayments.map((p) => ({
          date: p.createdAt.slice(0, 10),
          orderNumber: p.orderNumber,
          customerName: p.customerName,
          method: p.method.toUpperCase(),
          status: p.status,
          amount: p.amount,
        })),
        chartData: Array.from(byMethod.entries()).map(([name, value]) => ({ name, value })),
      };
    }

    if (reportTab === 'courier_report') {
      const courierOrders = scopedOrders.filter((o) => Boolean(o.courierTrackingId));
      const deliveredCount = courierOrders.filter((o) => o.status === 'delivered').length;
      const returnCount = courierOrders.filter((o) => o.status === 'returned').length;
      const rate = courierOrders.length > 0 ? Math.round((deliveredCount / courierOrders.length) * 100) : 0;
      const carrierTotals = new Map<string, number>();
      courierOrders.forEach((o) => {
        const name = (o.courierName || 'steadfast').toUpperCase();
        carrierTotals.set(name, (carrierTotals.get(name) || 0) + 1);
      });

      return {
        title: 'Courier & Consignment Report',
        summaryStats: [
          { label: 'Dispatched Parcels', value: String(courierOrders.length) },
          { label: 'Delivered', value: String(deliveredCount) },
          { label: 'Returned', value: String(returnCount) },
          { label: 'Delivery Success Rate', value: `${rate}%` },
        ],
        columns: [
          { key: 'orderNumber', label: 'Order #' },
          { key: 'customerName', label: 'Customer' },
          { key: 'carrier', label: 'Courier' },
          { key: 'trackingId', label: 'Tracking ID' },
          { key: 'status', label: 'Parcel Status' },
          { key: 'amount', label: 'Order Total (BDT)', align: 'right' },
        ],
        rows: courierOrders.map((o) => ({
          orderNumber: o.orderNumber,
          customerName: o.customerName,
          carrier: (o.courierName || 'steadfast').toUpperCase(),
          trackingId: o.courierTrackingId || '—',
          status: o.courierStatus || o.status,
          amount: o.totalAmount,
        })),
        chartData: Array.from(carrierTotals.entries()).map(([name, value]) => ({ name, value })),
      };
    }

    // cancelled_report or return_report
    const targetStatus = reportTab === 'cancelled_report' ? 'cancelled' : 'returned';
    const matching = scopedOrders.filter((o) => o.status === targetStatus);
    const valueLost = matching.reduce((s, o) => s + o.totalAmount, 0);
    const byDistrict = new Map<string, number>();
    matching.forEach((o) => {
      byDistrict.set(o.district || 'Dhaka', (byDistrict.get(o.district || 'Dhaka') || 0) + 1);
    });

    return {
      title: reportTab === 'cancelled_report' ? 'Cancelled Orders Report' : 'Returned Orders Report',
      summaryStats: [
        { label: `${targetStatus === 'cancelled' ? 'Cancelled' : 'Returned'} Orders`, value: String(matching.length) },
        { label: 'Total Order Value', value: formatBDT(valueLost) },
        { label: 'Stock Restored Orders', value: String(matching.filter((o) => !o.stockDeducted).length) },
        { label: 'Districts Affected', value: String(byDistrict.size) },
      ],
      columns: [
        { key: 'date', label: 'Date' },
        { key: 'orderNumber', label: 'Order #' },
        { key: 'customerName', label: 'Customer' },
        { key: 'phone', label: 'Phone' },
        { key: 'district', label: 'District' },
        { key: 'amount', label: 'Order Total (BDT)', align: 'right' },
      ],
      rows: matching.map((o) => ({
        date: o.createdAt.slice(0, 10),
        orderNumber: o.orderNumber,
        customerName: o.customerName,
        phone: o.phone,
        district: o.district,
        amount: o.totalAmount,
      })),
      chartData: Array.from(byDistrict.entries()).map(([name, value]) => ({ name, value })),
    };
  }, [reportTab, scopedOrders, scopedExpenses, scopedPayments, products, finance]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return reportPayload.rows.slice(start, start + pageSize);
  }, [reportPayload.rows, page, pageSize]);

  const handleExportCsv = () => {
    const filename = exportReportToExcelCsv({
      filenamePrefix: `orliva-${reportTab}`,
      columns: reportPayload.columns,
      rows: reportPayload.rows,
    });
    pushToast(`Downloaded ${filename}`, 'success');
  };

  const handleExportPdf = () => {
    const filename = exportReportToPdf({
      title: reportPayload.title,
      subtitle: `Period: ${datePreset === 'custom' ? `${customStart || 'Start'} to ${customEnd || 'Now'}` : datePreset.toUpperCase()}`,
      filenamePrefix: `orliva-${reportTab}`,
      summaryStats: reportPayload.summaryStats,
      columns: reportPayload.columns,
      rows: reportPayload.rows,
    });
    pushToast(`Generated PDF report ${filename}`, 'success');
  };

  return (
    <div className="space-y-6">
      {/* Report Type Selector & Exports */}
      <div className="bg-white rounded-xl border border-neutral-200 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {REPORT_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setReportTab(t.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                  reportTab === t.id
                    ? 'bg-[#123B25] text-[#FAF7F0]'
                    : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#123B25]/25 text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#FAF7F0]"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Excel / CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618]"
            >
              <FileText className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Export PDF</span>
            </button>
          </div>
        </div>

        {/* Date Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-neutral-100">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All Time'],
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['last7', 'Last 7 Days'],
                ['last30', 'Last 30 Days'],
                ['last90', 'Last 90 Days'],
                ['custom', 'Custom Date Range'],
              ] as Array<[DateFilterPreset, string]>
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setDatePreset(preset);
                  setPage(1);
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md ${
                  datePreset === preset
                    ? 'bg-[#C5A34A] text-[#123B25] font-semibold'
                    : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {datePreset === 'custom' && (
            <div className="flex items-center gap-2 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1 border border-neutral-300 rounded-lg"
              />
              <span>to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1 border border-neutral-300 rounded-lg"
              />
            </div>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {reportPayload.summaryStats.map((stat) => (
          <div key={stat.label} className="bg-white rounded-xl border border-neutral-200 p-4">
            <p className="text-xs text-neutral-500">{stat.label}</p>
            <p className="text-xl font-mono font-semibold text-[#123B25] mt-1">{stat.value}</p>
          </div>
        ))}
      </div>

      {/* Interactive Recharts Analytics */}
      {reportPayload.chartData.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white rounded-xl border border-neutral-200 p-5">
            <h3 className="font-serif text-lg font-semibold text-[#123B25] mb-4">
              {reportPayload.title} — Trend Breakdown
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reportPayload.chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="value" fill="#123B25" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white rounded-xl border border-neutral-200 p-5">
            <h3 className="font-serif text-lg font-semibold text-[#123B25] mb-4">Distribution Share</h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={reportPayload.chartData.slice(0, 6)}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={78}
                    label
                  >
                    {reportPayload.chartData.slice(0, 6).map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Paginated Report Data Table */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
          <h2 className="font-serif text-xl font-semibold text-[#123B25]">{reportPayload.title}</h2>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#123B25] hover:underline"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download CSV</span>
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                {reportPayload.columns.map((col) => (
                  <th
                    key={col.key}
                    className={`py-3 px-4 ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 tabular-nums">
              {pagedRows.length === 0 ? (
                <tr>
                  <td colSpan={reportPayload.columns.length} className="py-8 text-center text-neutral-500">
                    No records match the selected date range.
                  </td>
                </tr>
              ) : (
                pagedRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-neutral-50/70">
                    {reportPayload.columns.map((col) => {
                      const raw = row[col.key];
                      const isMoney =
                        col.label.includes('BDT') && typeof raw === 'number';
                      return (
                        <td
                          key={col.key}
                          className={`py-3 px-4 ${
                            col.align === 'right' ? 'text-right font-mono font-medium' : ''
                          }`}
                        >
                          {isMoney ? formatBDT(raw) : String(raw ?? '—')}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <DataPagination
          totalItems={reportPayload.rows.length}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="report rows"
        />
      </div>
    </div>
  );
};
