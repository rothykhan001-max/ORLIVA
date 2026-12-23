import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Download, ShoppingBag } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useStore } from '../../context/StoreContext';
import { type DateFilterPreset } from '../../types/orliva';
import {
  calculateFinancialSummary,
  downloadCsvFile,
  exportAnalyticsSummaryToCsv,
  filterByDateRange,
  formatBDT,
  getInventoryHealth,
} from '../../utils/commerce';
import { DataPagination } from '../../components/admin/DataPagination';
import type { AdminModuleId } from './adminMenuConfig';

const CHART_COLORS = ['#123B25', '#C5A34A', '#2E6B48', '#8C6D1F', '#4B5563', '#B45309', '#991B1B', '#0F766E'];

const DATE_PRESET_LABELS: Record<DateFilterPreset, string> = {
  all: 'All Time',
  today: 'Today',
  yesterday: 'Yesterday',
  last7: 'Last 7 Days',
  last30: 'Last 30 Days',
  last90: 'Last 90 Days',
  custom: 'Custom Range',
};

interface AdminOverviewProps {
  activeSubmenu?: string;
  onNavigateModule?: (mod: AdminModuleId, sub?: string) => void;
}

export const AdminOverview: React.FC<AdminOverviewProps> = ({
  activeSubmenu = 'overview',
  onNavigateModule,
}) => {
  const { products, orders, customers, stockMovements, expenses, categories, pushToast } = useStore();
  const [datePreset, setDatePreset] = useState<DateFilterPreset>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [salesGranularity, setSalesGranularity] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('daily');
  const [recentPage, setRecentPage] = useState(1);
  const [recentPageSize, setRecentPageSize] = useState(20);
  const [lowStockPage, setLowStockPage] = useState(1);
  const [lowStockPageSize, setLowStockPageSize] = useState(20);

  const categoryNames = useMemo(
    () => Array.from(new Set([...categories.map((c) => c.name), ...products.map((p) => p.category)])),
    [categories, products]
  );

  const productCategoryMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) map.set(p.id, p.category);
    return map;
  }, [products]);

  const dateFilteredOrders = useMemo(
    () => filterByDateRange(orders, datePreset, customStart, customEnd),
    [orders, datePreset, customStart, customEnd]
  );

  const filteredOrders = useMemo(() => {
    if (categoryFilter === 'all') return dateFilteredOrders;
    return dateFilteredOrders.filter((o) =>
      o.items.some((item) => productCategoryMap.get(item.productId) === categoryFilter)
    );
  }, [dateFilteredOrders, categoryFilter, productCategoryMap]);

  const filteredExpenses = useMemo(
    () => filterByDateRange(expenses, datePreset, customStart, customEnd),
    [expenses, datePreset, customStart, customEnd]
  );

  const filteredProducts = useMemo(
    () => (categoryFilter === 'all' ? products : products.filter((p) => p.category === categoryFilter)),
    [products, categoryFilter]
  );

  const isCountableSalesOrder = (o: (typeof orders)[number]) =>
    o.status !== 'cancelled' &&
    o.status !== 'returned' &&
    o.status !== 'awaiting_payment' &&
    o.status !== 'awaiting_payment_verification' &&
    o.status !== 'payment_failed' &&
    o.paymentStatus !== 'rejected' &&
    o.paymentStatus !== 'pending_verification';

  const stats = useMemo(() => {
    const activeOrders = filteredOrders.filter(isCountableSalesOrder);
    const totalRevenue = activeOrders.reduce((s, o) => s + o.totalAmount, 0);
    const totalSales = totalRevenue;
    const totalExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);
    const avgOrderValue = activeOrders.length > 0 ? Math.round(totalRevenue / activeOrders.length) : 0;

    const todayStr = new Date().toISOString().slice(0, 10);
    const todaySales = orders
      .filter((o) => o.createdAt.slice(0, 10) === todayStr && isCountableSalesOrder(o))
      .reduce((s, o) => s + o.totalAmount, 0);

    const statusCounts: Record<string, number> = {
      new: 0,
      pending: 0,
      confirmed: 0,
      processing: 0,
      ready_to_ship: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
      returned: 0,
    };
    for (const o of filteredOrders) {
      statusCounts[o.status] = (statusCounts[o.status] || 0) + 1;
      if (o.status === 'awaiting_payment' || o.status === 'awaiting_payment_verification') {
        statusCounts.pending += 1;
      }
    }

    const completedCount = statusCounts.delivered + statusCounts.cancelled + statusCounts.returned;
    const deliverySuccessRate =
      completedCount > 0 ? Math.round((statusCounts.delivered / completedCount) * 100) : 0;

    const inv = getInventoryHealth(filteredProducts, stockMovements, new Date(), orders);
    const finance = calculateFinancialSummary(filteredOrders, filteredExpenses, products);
    const repeatCustomers = customers.filter((c) => c.totalOrders >= 2).length;

    const paymentMethodsMap = new Map<string, { method: string; count: number; amount: number }>();
    for (const o of activeOrders) {
      const existing = paymentMethodsMap.get(o.paymentMethod) || {
        method: o.paymentMethod,
        count: 0,
        amount: 0,
      };
      existing.count += 1;
      existing.amount += o.totalAmount;
      paymentMethodsMap.set(o.paymentMethod, existing);
    }
    const paymentMix = Array.from(paymentMethodsMap.values())
      .map((entry) => ({
        ...entry,
        sharePct: totalRevenue > 0 ? Math.round((entry.amount / totalRevenue) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    return {
      totalSales,
      totalRevenue,
      totalExpenses,
      todaySales,
      avgOrderValue,
      deliverySuccessRate,
      totalOrders: filteredOrders.length,
      pendingOrders: statusCounts.new + statusCounts.pending,
      confirmedOrders: statusCounts.confirmed,
      processingOrders: statusCounts.processing + statusCounts.ready_to_ship,
      shippedOrders: statusCounts.shipped,
      deliveredOrders: statusCounts.delivered,
      cancelledOrders: statusCounts.cancelled,
      totalProducts: filteredProducts.length,
      lowStockCount: inv.lowStockProducts.length,
      outOfStockCount: inv.outOfStockProducts.length,
      lowStockProducts: inv.lowStockProducts,
      outOfStockProducts: inv.outOfStockProducts,
      totalCustomers: customers.length,
      repeatCustomers,
      estimatedProfit: finance.estimatedNetProfit,
      finalizedProfit: finance.finalizedNetProfit,
      statusCounts,
      finance,
      paymentMix,
    };
  }, [filteredOrders, filteredExpenses, filteredProducts, orders, products, stockMovements, customers]);

  const salesChartData = useMemo(() => {
    const bucketMap = new Map<string, { label: string; sortKey: string; revenue: number; expenses: number }>();
    const makeKey = (isoStr: string) => {
      const d = new Date(isoStr);
      if (salesGranularity === 'weekly') {
        const weekNum = Math.ceil(d.getDate() / 7);
        const label = `${d.toLocaleString('en-US', { month: 'short' })} W${weekNum}`;
        return { label, sortKey: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-W${weekNum}` };
      }
      if (salesGranularity === 'monthly') {
        const label = d.toLocaleString('en-US', { month: 'short', year: '2-digit' });
        return { label, sortKey: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` };
      }
      if (salesGranularity === 'yearly') {
        const label = String(d.getFullYear());
        return { label, sortKey: label };
      }
      return { label: isoStr.slice(5, 10), sortKey: isoStr.slice(0, 10) };
    };

    for (const o of filteredOrders) {
      if (!isCountableSalesOrder(o)) continue;
      const { label, sortKey } = makeKey(o.createdAt);
      const existing = bucketMap.get(sortKey) || { label, sortKey, revenue: 0, expenses: 0 };
      existing.revenue += o.totalAmount;
      bucketMap.set(sortKey, existing);
    }

    for (const e of filteredExpenses) {
      const { label, sortKey } = makeKey(e.date || e.createdAt);
      const existing = bucketMap.get(sortKey) || { label, sortKey, revenue: 0, expenses: 0 };
      existing.expenses += e.amount;
      bucketMap.set(sortKey, existing);
    }

    return Array.from(bucketMap.values()).sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  }, [filteredOrders, filteredExpenses, salesGranularity]);

  const statusPieData = useMemo(
    () =>
      Object.entries(stats.statusCounts)
        .filter(([key, count]) => key !== 'pending' && count > 0)
        .map(([status, count]) => ({
          name: status.replace(/_/g, ' '),
          value: count,
        })),
    [stats.statusCounts]
  );

  const bestSellersData = useMemo(
    () =>
      stats.finance.productProfitList.slice(0, 5).map((p) => ({
        name: p.name.length > 22 ? `${p.name.slice(0, 22)}…` : p.name,
        revenue: p.revenue,
        units: p.unitsSold,
      })),
    [stats.finance.productProfitList]
  );

  const categorySalesData = useMemo(
    () =>
      stats.finance.categoryProfitList.map((c) => ({
        name: c.category,
        revenue: c.revenue,
        profit: c.grossProfit,
      })),
    [stats.finance.categoryProfitList]
  );

  const handleExportAnalytics = () => {
    const periodLabel =
      datePreset === 'custom'
        ? `${customStart || 'Start'} to ${customEnd || 'Now'}${categoryFilter !== 'all' ? ` (${categoryFilter})` : ''}`
        : `${DATE_PRESET_LABELS[datePreset]}${categoryFilter !== 'all' ? ` (${categoryFilter})` : ''}`;

    const csv = exportAnalyticsSummaryToCsv(periodLabel, [
      { metric: 'Total Sales (BDT)', value: stats.totalSales },
      { metric: "Today's Sales (BDT)", value: stats.todaySales },
      { metric: 'Total Revenue (BDT)', value: stats.totalRevenue },
      { metric: 'Total Expenses (BDT)', value: stats.totalExpenses },
      { metric: 'Net Profit (BDT)', value: stats.estimatedProfit },
      { metric: 'Total Orders', value: stats.totalOrders },
      { metric: 'Pending Orders', value: stats.pendingOrders },
      { metric: 'Confirmed Orders', value: stats.confirmedOrders },
      { metric: 'Processing Orders', value: stats.processingOrders },
      { metric: 'Shipped Orders', value: stats.shippedOrders },
      { metric: 'Delivered Orders', value: stats.deliveredOrders },
      { metric: 'Cancelled Orders', value: stats.cancelledOrders },
      { metric: 'Total Customers', value: stats.totalCustomers },
      { metric: 'Total Products', value: stats.totalProducts },
      { metric: 'Low Stock Products', value: stats.lowStockCount },
    ]);
    downloadCsvFile(csv, `orliva-sales-analytics-${new Date().toISOString().slice(0, 10)}.csv`);
    pushToast('Exported sales analytics report to CSV.', 'success');
  };

  const paginatedRecentOrders = useMemo(() => {
    const start = (recentPage - 1) * recentPageSize;
    return filteredOrders.slice(start, start + recentPageSize);
  }, [filteredOrders, recentPage, recentPageSize]);

  const lowAndOutProducts = useMemo(() => {
    const ids = new Set<string>();
    const combined = [...stats.outOfStockProducts, ...stats.lowStockProducts].filter((p) => {
      if (ids.has(p.id)) return false;
      ids.add(p.id);
      return true;
    });
    return combined;
  }, [stats.lowStockProducts, stats.outOfStockProducts]);

  const paginatedLowStock = useMemo(() => {
    const start = (lowStockPage - 1) * lowStockPageSize;
    return lowAndOutProducts.slice(start, start + lowStockPageSize);
  }, [lowAndOutProducts, lowStockPage, lowStockPageSize]);

  return (
    <div className="space-y-6">
      {/* Sub-navigation quick bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'analytics', label: 'Analytics' },
            { id: 'recent_orders', label: 'Recent Orders' },
            { id: 'low_stock', label: `Low Stock Alerts (${lowAndOutProducts.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onNavigateModule?.('dashboard', tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeSubmenu === tab.id
                  ? 'bg-[#123B25] text-[#FAF7F0]'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-[#FAF7F0]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* RECENT ORDERS VIEW */}
      {activeSubmenu === 'recent_orders' && (
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[#123B25]">
              <ShoppingBag className="w-5 h-5" />
              <h2 className="font-serif text-xl font-semibold">Recent Storefront Orders</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateModule?.('orders', 'all')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#123B25] hover:underline"
            >
              <span>Manage All Orders</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <th className="py-3 px-4">Order #</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {paginatedRecentOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-neutral-50">
                    <td className="py-3 px-4 font-mono font-semibold text-[#123B25]">{o.orderNumber}</td>
                    <td className="py-3 px-4 text-neutral-500">{o.createdAt.slice(0, 10)}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-neutral-900">{o.customerName}</div>
                      <div className="text-[11px] font-mono text-neutral-500">{o.phone}</div>
                    </td>
                    <td className="py-3 px-4 uppercase">{o.paymentMethod} · {o.paymentStatus}</td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full bg-[#FAF7F0] border border-[#C5A34A]/40 text-[#123B25] font-medium capitalize">
                        {o.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-[#123B25]">
                      {formatBDT(o.totalAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DataPagination
            totalItems={filteredOrders.length}
            page={recentPage}
            pageSize={recentPageSize}
            onPageChange={setRecentPage}
            onPageSizeChange={setRecentPageSize}
            itemLabel="orders"
          />
        </div>
      )}

      {/* LOW STOCK ALERTS VIEW */}
      {activeSubmenu === 'low_stock' && (
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-amber-800">
              <AlertTriangle className="w-5 h-5" />
              <h2 className="font-serif text-xl font-semibold text-[#123B25]">
                Low Stock &amp; Out-of-Stock Alerts
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateModule?.('inventory', 'stock_in')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg"
            >
              <span>Record Stock In</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">SKU</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">Current Stock</th>
                  <th className="py-3 px-4 text-right">Alert Threshold</th>
                  <th className="py-3 px-4">Severity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {paginatedLowStock.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-neutral-500">
                      All products have healthy inventory levels.
                    </td>
                  </tr>
                ) : (
                  paginatedLowStock.map((p) => (
                    <tr key={p.id} className="hover:bg-neutral-50">
                      <td className="py-3 px-4 font-medium text-[#123B25]">{p.name}</td>
                      <td className="py-3 px-4 font-mono text-neutral-500">{p.sku}</td>
                      <td className="py-3 px-4">{p.category}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-red-700">{p.currentStock}</td>
                      <td className="py-3 px-4 text-right font-mono">{p.minStockAlert}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            p.currentStock <= 0
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {p.currentStock <= 0 ? 'Out of Stock' : 'Low Stock'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <DataPagination
            totalItems={lowAndOutProducts.length}
            page={lowStockPage}
            pageSize={lowStockPageSize}
            onPageChange={setLowStockPage}
            onPageSizeChange={setLowStockPageSize}
            itemLabel="products"
          />
        </div>
      )}

      {/* OVERVIEW + ANALYTICS VIEW */}
      {(activeSubmenu === 'overview' || activeSubmenu === 'analytics') && (
        <>
          {/* Date Range, Category Filter & Export Bar */}
          <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(Object.entries(DATE_PRESET_LABELS) as Array<[DateFilterPreset, string]>).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDatePreset(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    datePreset === key
                      ? 'bg-[#123B25] text-[#FAF7F0]'
                      : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {datePreset === 'custom' && (
                <div className="flex items-center gap-1.5 text-xs">
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    aria-label="Start date"
                    className="px-2.5 py-1.5 border border-neutral-300 rounded-lg"
                  />
                  <span className="text-neutral-500">to</span>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    aria-label="End date"
                    className="px-2.5 py-1.5 border border-neutral-300 rounded-lg"
                  />
                </div>
              )}

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter analytics by category"
                className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
              >
                <option value="all">All Categories</option>
                {categoryNames.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleExportAnalytics}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Export Analytics CSV</span>
              </button>
            </div>
          </div>

          {/* Complete Live-Calculated KPI Grid */}
          {activeSubmenu === 'overview' && (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
              {[
                { label: 'Total Sales', value: formatBDT(stats.totalSales), accent: 'text-[#123B25]' },
                { label: "Today's Sales", value: formatBDT(stats.todaySales), accent: 'text-[#123B25]' },
                { label: 'Total Revenue', value: formatBDT(stats.totalRevenue), accent: 'text-[#123B25]' },
                { label: 'Total Expenses', value: formatBDT(stats.totalExpenses), accent: 'text-amber-800' },
                { label: 'Net Profit', value: formatBDT(stats.estimatedProfit), accent: 'text-emerald-700' },
                { label: 'Total Orders', value: String(stats.totalOrders), accent: 'text-neutral-900' },
                { label: 'Pending Orders', value: String(stats.pendingOrders), accent: 'text-amber-700' },
                { label: 'Confirmed Orders', value: String(stats.confirmedOrders), accent: 'text-[#123B25]' },
                { label: 'Processing Orders', value: String(stats.processingOrders), accent: 'text-sky-800' },
                { label: 'Shipped Orders', value: String(stats.shippedOrders), accent: 'text-indigo-800' },
                { label: 'Delivered Orders', value: String(stats.deliveredOrders), accent: 'text-emerald-700' },
                { label: 'Cancelled Orders', value: String(stats.cancelledOrders), accent: 'text-red-700' },
                { label: 'Total Customers', value: String(stats.totalCustomers), accent: 'text-neutral-900' },
                { label: 'Total Products', value: String(stats.totalProducts), accent: 'text-neutral-900' },
                { label: 'Low Stock Products', value: String(stats.lowStockCount), accent: 'text-amber-700' },
              ].map((kpi) => (
                <div key={kpi.label} className="bg-white rounded-xl border border-neutral-200 p-4 shadow-2xs">
                  <p className="text-xs text-neutral-500 mb-1 truncate">{kpi.label}</p>
                  <p className={`text-xl font-semibold font-mono tabular-nums ${kpi.accent}`}>{kpi.value}</p>
                </div>
              ))}
            </div>
          )}

          {/* Charts Row 1: Revenue vs Expenses & Orders by Status */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white rounded-xl border border-neutral-200 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                  <h2 className="font-serif text-2xl font-semibold text-[#123B25]">Sales &amp; Expenses Trend</h2>
                  <p className="text-xs text-neutral-500">
                    Daily, weekly, monthly, and yearly analytics from live orders and expenses
                  </p>
                </div>
                <div className="inline-flex bg-neutral-100 p-1 rounded-lg text-xs">
                  {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setSalesGranularity(g)}
                      className={`px-2.5 py-1 rounded-md capitalize ${
                        salesGranularity === g ? 'bg-white text-[#123B25] font-medium shadow-sm' : 'text-neutral-600'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-72">
                {salesChartData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-neutral-500 bg-[#FAF7F0] rounded-lg border border-dashed border-neutral-300">
                    No sales or expense transactions recorded for this date and category filter.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={280}>
                    <AreaChart data={salesChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip formatter={(val) => formatBDT(Number(val ?? 0))} />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Revenue"
                        stroke="#123B25"
                        fill="#123B25"
                        fillOpacity={0.14}
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey="expenses"
                        name="Expenses"
                        stroke="#C5A34A"
                        fill="#C5A34A"
                        fillOpacity={0.18}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="lg:col-span-4 bg-white rounded-xl border border-neutral-200 p-6 flex flex-col">
              <h2 className="font-serif text-2xl font-semibold text-[#123B25] mb-1">Orders by Status</h2>
              <p className="text-xs text-neutral-500 mb-4">Distribution for selected period</p>
              {statusPieData.length === 0 ? (
                <div className="flex-1 min-h-48 flex items-center justify-center text-xs text-neutral-500 bg-[#FAF7F0] rounded-lg border border-dashed border-neutral-300">
                  No orders match the current filter.
                </div>
              ) : (
                <>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                      <PieChart>
                        <Pie
                          data={statusPieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={48}
                          outerRadius={78}
                          paddingAngle={2}
                        >
                          {statusPieData.map((_, idx) => (
                            <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs mt-2">
                    {statusPieData.map((entry, idx) => (
                      <div key={entry.name} className="flex items-center justify-between text-neutral-700">
                        <span className="capitalize truncate">{entry.name}</span>
                        <span className="font-mono font-semibold" style={{ color: CHART_COLORS[idx % CHART_COLORS.length] }}>
                          {entry.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Charts Row 2 */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white rounded-xl border border-neutral-200 p-6">
              <h2 className="font-serif text-2xl font-semibold text-[#123B25] mb-4">Best-Selling Products</h2>
              <div className="h-64">
                {bestSellersData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-neutral-500 bg-[#FAF7F0] rounded-lg border border-dashed border-neutral-300">
                    No product sales recorded in this period.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={240}>
                    <BarChart data={bestSellersData} layout="vertical" margin={{ left: 12 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                      <XAxis type="number" tick={{ fontSize: 11 }} />
                      <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(val) => formatBDT(Number(val ?? 0))} />
                      <Bar dataKey="revenue" name="Revenue (BDT)" fill="#123B25" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="lg:col-span-4 bg-white rounded-xl border border-neutral-200 p-6">
              <h2 className="font-serif text-2xl font-semibold text-[#123B25] mb-4">Category Sales &amp; Gross Profit</h2>
              <div className="h-64">
                {categorySalesData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-neutral-500 bg-[#FAF7F0] rounded-lg border border-dashed border-neutral-300">
                    No category revenue recorded in this period.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={240}>
                    <BarChart data={categorySalesData} margin={{ bottom: 18 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                      <XAxis
                        dataKey="name"
                        interval={0}
                        angle={-22}
                        textAnchor="end"
                        height={48}
                        tick={{ fontSize: 10 }}
                        tickFormatter={(val: string) => (val.length > 13 ? `${val.slice(0, 12)}…` : val)}
                      />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(val) => formatBDT(Number(val ?? 0))} />
                      <Bar dataKey="revenue" name="Revenue" fill="#123B25" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="profit" name="Gross Profit" fill="#C5A34A" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="lg:col-span-3 bg-white rounded-xl border border-neutral-200 p-6">
              <h2 className="font-serif text-2xl font-semibold text-[#123B25] mb-1">Payment Method Mix</h2>
              <p className="text-xs text-neutral-500 mb-4">Active orders revenue share</p>
              {stats.paymentMix.length === 0 ? (
                <div className="h-52 flex items-center justify-center text-xs text-neutral-500 bg-[#FAF7F0] rounded-lg border border-dashed border-neutral-300">
                  No active payments in period.
                </div>
              ) : (
                <div className="space-y-4">
                  {stats.paymentMix.map((entry) => (
                    <div key={entry.method} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium uppercase text-[#123B25]">{entry.method.replace('_', ' ')}</span>
                        <span className="font-mono text-neutral-600 tabular-nums">
                          {entry.count} · {formatBDT(entry.amount)}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-neutral-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#123B25] rounded-full"
                          style={{ width: `${Math.max(4, entry.sharePct)}%` }}
                        />
                      </div>
                      <p className="text-[11px] font-mono text-neutral-400 text-right">{entry.sharePct}% of revenue</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
