import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  BarChart3,
  CheckCircle2,
  Download,
  Lock,
  PackageCheck,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Truck,
  Wifi,
  XCircle,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { CourierCarrier, CourierOperationalSettings, Order } from '../../types/orliva';
import { formatBDT } from '../../utils/commerce';
import {
  buildCourierDeliveryReport,
  CARRIER_LABELS,
  COURIER_CARRIERS,
  exportCarrierPerformanceToCsv,
  exportCourierDeliveriesToCsv,
  findCustomerForOrder,
  isSimulatedTrackingId,
} from '../../utils/courierAutomation';
import { canReleaseOrderForCourier, getOrderRemainingCodAmount } from '../../utils/manualPaymentEngine';
import { downloadShippingLabelPdf, printShippingLabel } from '../../utils/printDocument';
import { DataPagination } from '../../components/admin/DataPagination';
import { CourierApiCredentialsSection } from '../../components/admin/CourierApiCredentialsSection';

interface AdminCouriersProps {
  activeSubmenu?: string;
}

type CourierSubTab = 'dispatch' | 'delivery_charges' | 'cod_records' | 'settings' | 'reports';

const FALLBACK_COURIERS = [
  {
    id: 'pathao' as CourierCarrier,
    name: 'Pathao Courier',
    configured: false,
    mode: 'simulation' as const,
    requiredKeys: ['PATHAO_CLIENT_ID', 'PATHAO_CLIENT_SECRET', 'PATHAO_USERNAME', 'PATHAO_PASSWORD'],
    missingKeys: ['PATHAO_CLIENT_ID', 'PATHAO_CLIENT_SECRET', 'PATHAO_USERNAME', 'PATHAO_PASSWORD'],
    baseUrl: 'https://api-hermes.pathao.com',
  },
  {
    id: 'steadfast' as CourierCarrier,
    name: 'Steadfast Courier',
    configured: false,
    mode: 'simulation' as const,
    requiredKeys: ['STEADFAST_API_KEY', 'STEADFAST_SECRET_KEY'],
    missingKeys: ['STEADFAST_API_KEY', 'STEADFAST_SECRET_KEY'],
    baseUrl: 'https://portal.packzy.com/api/v1',
  },
  {
    id: 'redx' as CourierCarrier,
    name: 'REDX Logistics',
    configured: false,
    mode: 'simulation' as const,
    requiredKeys: ['REDX_API_TOKEN'],
    missingKeys: ['REDX_API_TOKEN'],
    baseUrl: 'https://openapi.redx.com.bd/v1.0.0-beta',
  },
  {
    id: 'paperfly' as CourierCarrier,
    name: 'Paperfly Express',
    configured: false,
    mode: 'simulation' as const,
    requiredKeys: ['PAPERFLY_USERNAME', 'PAPERFLY_PASSWORD'],
    missingKeys: ['PAPERFLY_USERNAME', 'PAPERFLY_PASSWORD'],
    baseUrl: 'https://api.paperfly.com.bd',
  },
];

const FALLBACK_PAYMENTS = [
  {
    id: 'bkash',
    name: 'bKash Tokenized Checkout',
    configured: false,
    mode: 'sandbox' as const,
    requiredKeys: ['BKASH_APP_KEY', 'BKASH_APP_SECRET', 'BKASH_USERNAME', 'BKASH_PASSWORD'],
  },
  {
    id: 'nagad',
    name: 'Nagad Merchant API',
    configured: false,
    mode: 'sandbox' as const,
    requiredKeys: ['NAGAD_MERCHANT_ID', 'NAGAD_MERCHANT_PRIVATE_KEY'],
  },
  {
    id: 'sslcommerz',
    name: 'SSLCommerz Gateway',
    configured: false,
    mode: 'sandbox' as const,
    requiredKeys: ['SSLCOMMERZ_STORE_ID', 'SSLCOMMERZ_STORE_PASSWD'],
  },
];

function triggerCsvDownload(csvContent: string, filename: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const AdminCouriers: React.FC<AdminCouriersProps> = ({ activeSubmenu = 'steadfast' }) => {
  const {
    orders,
    products,
    getProductStock,
    customers,
    courierSettings,
    storeSettings,
    updateStoreSettings,
    integrationStatus,
    refreshIntegrationStatus,
    updateCourierSettings,
    testCourierConnection,
    bookCourierForOrder,
    syncCourierStatus,
    syncAllActiveCouriers,
    cancelCourierForOrder,
    pushToast,
  } = useStore();

  const [activeTab, setActiveTab] = useState<CourierSubTab>('dispatch');

  // Dispatch filters & row state
  const [searchQuery, setSearchQuery] = useState('');
  const [carrierFilter, setCarrierFilter] = useState<'all' | CourierCarrier>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unbooked' | 'in_transit' | 'delivered' | 'returned_cancelled'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedCarrierByOrder, setSelectedCarrierByOrder] = useState<Record<string, CourierCarrier>>({});
  const [weightByOrder, setWeightByOrder] = useState<Record<string, number>>({});
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);

  // Delivery charges state
  const [insideFee, setInsideFee] = useState(storeSettings.insideDhakaDeliveryCharge ?? 70);
  const [outsideFee, setOutsideFee] = useState(storeSettings.outsideDhakaDeliveryCharge ?? 130);
  const [expressFee, setExpressFee] = useState(storeSettings.expressDhakaDeliveryCharge ?? 140);
  const [freeThreshold, setFreeThreshold] = useState(storeSettings.freeDeliveryThreshold ?? 0);
  const [savingFees, setSavingFees] = useState(false);

  // Modals
  const [labelOrder, setLabelOrder] = useState<Order | null>(null);
  const [cancelModalOrder, setCancelModalOrder] = useState<Order | null>(null);
  const [alsoCancelOrder, setAlsoCancelOrder] = useState(true);
  const [cancelling, setCancelling] = useState(false);

  // Settings form draft & live connection check results
  const [settingsDraft, setSettingsDraft] = useState<CourierOperationalSettings>(courierSettings);
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [testingCarrier, setTestingCarrier] = useState<CourierCarrier | null>(null);
  const [testResults, setTestResults] = useState<
    Partial<Record<CourierCarrier, { ok: boolean; mode: 'live' | 'simulation'; connected: boolean; message: string; checkedAt: string }>>
  >({});

  useEffect(() => {
    switch (activeSubmenu) {
      case 'steadfast':
        setActiveTab('dispatch');
        setCarrierFilter('all');
        setStatusFilter('all');
        break;
      case 'create_consignment':
        setActiveTab('dispatch');
        setStatusFilter('unbooked');
        break;
      case 'tracking':
      case 'delivery_sync':
        setActiveTab('dispatch');
        setStatusFilter('in_transit');
        break;
      case 'returns':
        setActiveTab('dispatch');
        setStatusFilter('returned_cancelled');
        break;
      case 'delivery_charges':
        setActiveTab('delivery_charges');
        break;
      case 'cod_records':
        setActiveTab('cod_records');
        break;
      case 'success_report':
        setActiveTab('reports');
        break;
      case 'api_settings':
        setActiveTab('settings');
        break;
      default:
        setActiveTab('dispatch');
        break;
    }
    setPage(1);
  }, [activeSubmenu]);

  const courierList = useMemo(() => {
    const raw = integrationStatus?.couriers;
    if (!raw || raw.length === 0) return FALLBACK_COURIERS;
    return raw.map((c) => {
      const fallback = FALLBACK_COURIERS.find((f) => f.id === c.id);
      return {
        id: c.id as CourierCarrier,
        name: c.name,
        configured: c.configured,
        mode: c.mode || (c.configured ? 'live' : 'simulation'),
        requiredKeys: c.requiredKeys,
        missingKeys: c.missingKeys || (c.configured ? [] : c.requiredKeys),
        baseUrl: c.baseUrl || fallback?.baseUrl || '',
      };
    });
  }, [integrationStatus]);

  const paymentList = integrationStatus?.payments || FALLBACK_PAYMENTS;

  const liveCarriersCount = courierList.filter((c) => c.configured).length;
  const anySimulationCarrier = liveCarriersCount < courierList.length;

  const carrierConfiguredMap = useMemo(() => {
    const map: Record<CourierCarrier, boolean> = {
      pathao: false,
      steadfast: false,
      redx: false,
      paperfly: false,
    };
    for (const c of courierList) {
      map[c.id] = c.configured;
    }
    return map;
  }, [courierList]);

  const report = useMemo(() => buildCourierDeliveryReport(orders), [orders]);

  const enabledCarriers = useMemo(() => {
    const list = COURIER_CARRIERS.filter((c) => courierSettings.carriers[c]?.enabled !== false);
    return list.length > 0 ? list : COURIER_CARRIERS;
  }, [courierSettings]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (carrierFilter !== 'all' && order.courierName !== carrierFilter) return false;
      if (statusFilter === 'unbooked') {
        if (order.courierTrackingId || order.status === 'cancelled' || order.status === 'returned' || order.status === 'delivered') {
          return false;
        }
      } else if (statusFilter === 'in_transit') {
        if (!order.courierTrackingId || order.status === 'delivered' || order.status === 'returned' || order.status === 'cancelled') {
          return false;
        }
      } else if (statusFilter === 'delivered') {
        if (order.status !== 'delivered') return false;
      } else if (statusFilter === 'returned_cancelled') {
        if (order.status !== 'returned' && order.status !== 'cancelled') return false;
      }

      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.phone.toLowerCase().includes(q) ||
        order.district.toLowerCase().includes(q) ||
        (order.courierTrackingId || '').toLowerCase().includes(q)
      );
    });
  }, [orders, searchQuery, carrierFilter, statusFilter]);

  const paginatedOrders = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredOrders.slice(start, start + pageSize);
  }, [filteredOrders, page, pageSize]);

  const codParcelOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (!o.courierTrackingId && o.paymentMethod !== 'cod') return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        (o.courierTrackingId || '').toLowerCase().includes(q)
      );
    });
  }, [orders, searchQuery]);

  const paginatedCodParcels = useMemo(() => {
    const start = (page - 1) * pageSize;
    return codParcelOrders.slice(start, start + pageSize);
  }, [codParcelOrders, page, pageSize]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, carrierFilter, statusFilter, activeTab]);

  const getInventoryReadiness = (order: Order): { ready: boolean; label: string; tone: 'emerald' | 'amber' | 'red' | 'neutral' } => {
    if (order.stockDeducted) {
      return { ready: true, label: 'Stock Reserved', tone: 'emerald' };
    }
    if (order.status === 'returned' || order.status === 'cancelled') {
      return { ready: false, label: 'Stock Restored', tone: 'neutral' };
    }
    for (const item of order.items) {
      const prod = products.find((p) => p.id === item.productId);
      if (prod) {
        const avail = getProductStock(prod.id).availableStock;
        if (avail < item.quantity) {
          return { ready: false, label: `Low Stock (${avail} avail)`, tone: 'red' };
        }
      }
    }
    return { ready: true, label: 'Auto-Reserve on Dispatch', tone: 'amber' };
  };

  const handleBook = async (order: Order) => {
    const carrier = selectedCarrierByOrder[order.id] || courierSettings.defaultCarrier || 'steadfast';
    const defaultWeight = courierSettings.carriers[carrier]?.defaultWeightKg || 0.5;
    const weightKg = weightByOrder[order.id] ?? defaultWeight;
    setBookingId(order.id);
    await bookCourierForOrder(order.id, carrier, `${order.district} ${order.upazila}`, weightKg);
    setBookingId(null);
  };

  const handleSyncSingle = async (orderId: string, outcome: 'next' | 'delivered' | 'returned' = 'next') => {
    setSyncingId(orderId);
    await syncCourierStatus(orderId, outcome);
    setSyncingId(null);
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    await syncAllActiveCouriers();
    setSyncingAll(false);
  };

  const handleConfirmCancel = async () => {
    if (!cancelModalOrder) return;
    setCancelling(true);
    await cancelCourierForOrder(cancelModalOrder.id, alsoCancelOrder);
    setCancelling(false);
    setCancelModalOrder(null);
  };

  const handleRefreshStatus = async () => {
    setRefreshingStatus(true);
    await refreshIntegrationStatus();
    setRefreshingStatus(false);
    pushToast('Refreshed server courier & gateway status.', 'info');
  };

  const handleTestCarrier = async (carrier: CourierCarrier) => {
    setTestingCarrier(carrier);
    const res = await testCourierConnection(carrier);
    setTestResults((prev) => ({
      ...prev,
      [carrier]: {
        ...res,
        checkedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      },
    }));
    setTestingCarrier(null);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    updateCourierSettings(settingsDraft);
  };

  const handleExportDeliveriesCsv = () => {
    const csv = exportCourierDeliveriesToCsv(orders);
    const filename = `ORLIVA-Courier-Deliveries-${new Date().toISOString().slice(0, 10)}.csv`;
    triggerCsvDownload(csv, filename);
    pushToast(`Exported ${filename}.`);
  };

  const handleExportPerformanceCsv = () => {
    const csv = exportCarrierPerformanceToCsv(report);
    const filename = `ORLIVA-Carrier-Performance-${new Date().toISOString().slice(0, 10)}.csv`;
    triggerCsvDownload(csv, filename);
    pushToast(`Exported ${filename}.`);
  };

  const labelIsSimulated = labelOrder ? isSimulatedTrackingId(labelOrder.courierTrackingId, labelOrder.courierMode) : false;

  return (
    <div className="space-y-6">
      {/* Top Header & Sub-Navigation Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-serif text-3xl font-semibold text-[#123B25]">
            Courier Integration &amp; Order Automation
          </h2>
          <p className="text-xs text-neutral-600 mt-1">
            Unified Pathao, Steadfast, REDX &amp; Paperfly dispatch connected to ORLIVA Orders, Customer CRM, Inventory, and COD Ledger.
          </p>
        </div>

        <div className="inline-flex flex-wrap bg-[#F0EBDD] p-1 rounded-xl border border-[#DFC784]/50 self-start shrink-0 gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('dispatch')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
              activeTab === 'dispatch'
                ? 'bg-[#123B25] text-[#FAF7F0] shadow-xs'
                : 'text-[#123B25] hover:bg-white/60'
            }`}
          >
            <Truck className="w-3.5 h-3.5 shrink-0" />
            <span>Dispatch &amp; Tracking</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cod_records')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
              activeTab === 'cod_records'
                ? 'bg-[#123B25] text-[#FAF7F0] shadow-xs'
                : 'text-[#123B25] hover:bg-white/60'
            }`}
          >
            <Banknote className="w-3.5 h-3.5 shrink-0" />
            <span>COD Records</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('delivery_charges')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
              activeTab === 'delivery_charges'
                ? 'bg-[#123B25] text-[#FAF7F0] shadow-xs'
                : 'text-[#123B25] hover:bg-white/60'
            }`}
          >
            <PackageCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Delivery Charges</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
              activeTab === 'reports'
                ? 'bg-[#123B25] text-[#FAF7F0] shadow-xs'
                : 'text-[#123B25] hover:bg-white/60'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            <span>Success Report</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
              activeTab === 'settings'
                ? 'bg-[#123B25] text-[#FAF7F0] shadow-xs'
                : 'text-[#123B25] hover:bg-white/60'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5 shrink-0" />
            <span>API Settings</span>
          </button>
        </div>
      </div>

      {/* Explicit Integration Mode Banner */}
      {anySimulationCarrier ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 space-y-0.5">
              <p className="font-semibold">
                Simulation Mode Active ({liveCarriersCount}/4 Carriers Live Configured)
              </p>
              <p className="text-amber-900/90 leading-relaxed">
                Unconfigured carriers run in clearly labelled <strong>Simulation Mode</strong> (<code className="font-mono">-SIM-</code> tracking IDs) so you can test dispatch, labels, COD reconciliation, and return stock-restoration end-to-end. ORLIVA never claims a real shipment was booked without live carrier API confirmation.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {activeTab !== 'settings' && (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="px-3 py-1.5 bg-white border border-amber-300 text-amber-900 text-xs font-medium rounded-lg hover:bg-amber-100/60"
              >
                API Setup Guide
              </button>
            )}
            <button
              type="button"
              disabled={refreshingStatus}
              onClick={handleRefreshStatus}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingStatus ? 'animate-spin' : ''}`} />
              <span>Verify Keys</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-emerald-950">
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
            <span>
              <strong>All 4 Live Courier APIs Connected</strong> — Server-side credentials verified for Pathao, Steadfast, REDX, and Paperfly.
            </span>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: DISPATCH & AUTOMATION ==================== */}
      {activeTab === 'dispatch' && (
        <div className="space-y-6">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4 tabular-nums">
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">Ready to Dispatch</p>
              <p className="text-2xl font-mono font-semibold text-[#123B25] mt-1">{report.unbookedOrders}</p>
              <p className="text-[11px] text-neutral-500 mt-0.5">Unbooked active orders</p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">In Transit</p>
              <p className="text-2xl font-mono font-semibold text-blue-700 mt-1">{report.inTransit}</p>
              <p className="text-[11px] text-neutral-500 mt-0.5">Active parcels</p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">Delivered</p>
              <p className="text-2xl font-mono font-semibold text-emerald-700 mt-1">{report.delivered}</p>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                {report.liveParcels} live · {report.simulatedParcels} simulated
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">Returned / Cancelled</p>
              <p className="text-2xl font-mono font-semibold text-red-700 mt-1">
                {report.returned + report.cancelled}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                {report.returned} returned · {report.cancelled} cancelled
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4 col-span-2 md:col-span-1">
              <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">Success Rate</p>
              <p className="text-2xl font-mono font-semibold text-[#8C6D1F] mt-1">{report.overallSuccessRate}%</p>
              <p className="text-[11px] text-neutral-500 mt-0.5">Completed deliveries</p>
            </div>
          </div>

          {/* Filter & Bulk Sync Toolbar */}
          <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search order #, customer, phone, tracking..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                />
              </div>

              <select
                value={carrierFilter}
                onChange={(e) => setCarrierFilter(e.target.value as 'all' | CourierCarrier)}
                aria-label="Filter by carrier"
                className="px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
              >
                <option value="all">All Carriers</option>
                {COURIER_CARRIERS.map((c) => (
                  <option key={c} value={c}>
                    {CARRIER_LABELS[c]}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                aria-label="Filter by dispatch status"
                className="px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
              >
                <option value="all">All Dispatch States</option>
                <option value="unbooked">Unbooked Ready</option>
                <option value="in_transit">In Transit</option>
                <option value="delivered">Delivered</option>
                <option value="returned_cancelled">Returned / Cancelled</option>
              </select>
            </div>

            <button
              type="button"
              disabled={syncingAll}
              onClick={handleSyncAll}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#DFC784] ${syncingAll ? 'animate-spin' : ''}`} />
              <span>{syncingAll ? 'Synchronizing...' : 'Sync All Active Parcels'}</span>
            </button>
          </div>

          {/* Connected Order Dispatch Table */}
          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] uppercase tracking-wider text-neutral-500 bg-[#FAF7F0]">
                  <th className="py-3 px-4">Order &amp; Inventory</th>
                  <th className="py-3 px-4">Customer &amp; CRM</th>
                  <th className="py-3 px-4 text-right">COD Due</th>
                  <th className="py-3 px-4">Carrier &amp; Weight</th>
                  <th className="py-3 px-4">Tracking &amp; Status</th>
                  <th className="py-3 px-4 text-right">Automation Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {paginatedOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-neutral-500">
                      No orders match the selected courier filters.
                    </td>
                  </tr>
                ) : (
                  paginatedOrders.map((order) => {
                    const inv = getInventoryReadiness(order);
                    const courierRelease = canReleaseOrderForCourier(order);
                    const crm = findCustomerForOrder(order, customers);
                    const chosenCarrier =
                      order.courierName || selectedCarrierByOrder[order.id] || courierSettings.defaultCarrier || 'steadfast';
                    const isChosenCarrierLive = carrierConfiguredMap[chosenCarrier];
                    const defaultWeight = courierSettings.carriers[chosenCarrier]?.defaultWeightKg || 0.5;
                    const chosenWeight = weightByOrder[order.id] ?? defaultWeight;
                    const isSimParcel = isSimulatedTrackingId(order.courierTrackingId, order.courierMode);
                    const isTerminal =
                      order.status === 'delivered' ||
                      order.status === 'returned' ||
                      order.status === 'cancelled' ||
                      (order.courierStatus || '').toLowerCase().includes('cancelled');
                    const itemCount = order.items.reduce((sum, i) => sum + i.quantity, 0);

                    return (
                      <tr key={order.id} className="hover:bg-[#FAF7F0]/50 align-top">
                        {/* Order & Inventory */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-[#123B25]">{order.orderNumber}</div>
                          <div className="text-[11px] text-neutral-500 mt-0.5">
                            {order.createdAt.slice(0, 10)} · {itemCount} item{itemCount === 1 ? '' : 's'}
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 mt-1.5 text-[10px] font-medium px-2 py-0.5 rounded border whitespace-nowrap ${
                              inv.tone === 'emerald'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : inv.tone === 'red'
                                  ? 'bg-red-50 text-red-800 border-red-200'
                                  : inv.tone === 'amber'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-neutral-100 text-neutral-600 border-neutral-200'
                            }`}
                          >
                            <PackageCheck className="w-3 h-3 shrink-0" />
                            <span>{inv.label}</span>
                          </span>
                        </td>

                        {/* Customer & CRM */}
                        <td className="py-3.5 px-4 text-xs">
                          <div className="font-medium text-neutral-900">{order.customerName}</div>
                          <div className="text-neutral-500 mt-0.5">
                            {order.upazila}, {order.district} · <span className="font-mono">{order.phone}</span>
                          </div>
                          {crm && (
                            <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                              <span
                                className={`font-semibold uppercase px-1.5 py-0.5 rounded ${
                                  crm.customerType === 'vip'
                                    ? 'bg-[#F0EBDD] text-[#8C6D1F]'
                                    : crm.customerType === 'high_risk'
                                      ? 'bg-red-100 text-red-800'
                                      : 'bg-neutral-100 text-neutral-700'
                                }`}
                              >
                                {crm.customerType.replace('_', ' ')}
                              </span>
                              <span className="text-neutral-500">
                                {crm.deliveredOrders}/{crm.totalOrders} delivered
                                {crm.returnedOrders > 0 ? ` · ${crm.returnedOrders} returned` : ''}
                              </span>
                            </div>
                          )}
                        </td>

                        {/* COD Due */}
                        <td className="py-3.5 px-4 text-right text-xs whitespace-nowrap">
                          {(() => {
                            const remainingCod = getOrderRemainingCodAmount(order);
                            return (
                              <>
                                <div className="font-mono font-semibold text-[#123B25]">
                                  {remainingCod <= 0 ? '৳0 (Paid)' : formatBDT(remainingCod)}
                                </div>
                                {order.paymentStatus === 'partially_paid' && (
                                  <div className="text-[10px] font-medium text-emerald-700 mt-0.5">
                                    Adv Paid · Total {formatBDT(order.totalAmount)}
                                  </div>
                                )}
                                <div className="text-[10px] uppercase text-neutral-500 mt-0.5">
                                  {order.paymentMethod.replace('_', ' ')} · {order.paymentStatus.replace('_', ' ')}
                                </div>
                              </>
                            );
                          })()}
                        </td>

                        {/* Carrier & Weight */}
                        <td className="py-3.5 px-4">
                          {order.courierTrackingId ? (
                            <div className="text-xs">
                              <div className="font-semibold text-[#123B25]">
                                {CARRIER_LABELS[order.courierName || 'steadfast']}
                              </div>
                              <div className="text-[11px] text-neutral-500 mt-0.5">
                                Order: <span className="capitalize font-medium">{order.status.replace('_', ' ')}</span>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <select
                                value={chosenCarrier}
                                onChange={(e) =>
                                  setSelectedCarrierByOrder((prev) => ({
                                    ...prev,
                                    [order.id]: e.target.value as CourierCarrier,
                                  }))
                                }
                                aria-label={`Select courier for ${order.orderNumber}`}
                                className="px-2 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                              >
                                {enabledCarriers.map((c) => (
                                  <option key={c} value={c}>
                                    {CARRIER_LABELS[c]} {carrierConfiguredMap[c] ? '(Live)' : '(Sim)'}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                min={0.1}
                                max={20}
                                step={0.1}
                                value={chosenWeight}
                                onChange={(e) =>
                                  setWeightByOrder((prev) => ({
                                    ...prev,
                                    [order.id]: Number(e.target.value) || 0.5,
                                  }))
                                }
                                aria-label={`Parcel weight kg for ${order.orderNumber}`}
                                title="Parcel Weight (kg)"
                                className="w-16 px-2 py-1.5 text-xs font-mono border border-neutral-300 rounded-lg"
                              />
                            </div>
                          )}
                        </td>

                        {/* Tracking & Status */}
                        <td className="py-3.5 px-4 text-xs">
                          {order.courierTrackingId ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono font-semibold text-[#123B25]">
                                  {order.courierTrackingId}
                                </span>
                                <span
                                  className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
                                    isSimParcel
                                      ? 'bg-amber-50 text-amber-800 border-amber-300'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  }`}
                                >
                                  {isSimParcel ? 'SIMULATION' : 'LIVE API'}
                                </span>
                              </div>
                              <div className="text-[11px] text-neutral-600">
                                {order.courierStatus || 'Booked'}
                              </div>
                            </div>
                          ) : !courierRelease.allowed &&
                            order.status !== 'cancelled' &&
                            order.status !== 'returned' &&
                            order.status !== 'delivered' ? (
                            <span
                              title={courierRelease.reason}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-300 bg-amber-50 text-amber-900 text-[11px] font-medium"
                            >
                              <Lock className="w-3 h-3 shrink-0" />
                              <span>Payment Verification Required — Dispatch Locked</span>
                            </span>
                          ) : (
                            <span className="text-neutral-400 text-xs">
                              {order.status === 'cancelled' || order.status === 'returned'
                                ? `Order ${order.status}`
                                : 'Ready to dispatch'}
                            </span>
                          )}
                        </td>

                        {/* Automation Actions */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {!order.courierTrackingId ? (
                            order.status === 'cancelled' || order.status === 'returned' || order.status === 'delivered' ? (
                              <span className="text-[11px] text-neutral-400 capitalize">{order.status}</span>
                            ) : !courierRelease.allowed ? (
                              <button
                                type="button"
                                disabled
                                title={courierRelease.reason}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-300 bg-amber-50 text-amber-900 opacity-85 cursor-not-allowed"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>Dispatch Locked</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={bookingId === order.id || !inv.ready}
                                onClick={() => handleBook(order)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors disabled:opacity-50 ${
                                  isChosenCarrierLive
                                    ? 'bg-[#123B25] text-[#FAF7F0] hover:bg-[#0B2618]'
                                    : 'bg-amber-700 text-white hover:bg-amber-800'
                                }`}
                              >
                                <Truck className="w-3.5 h-3.5" />
                                <span>
                                  {bookingId === order.id
                                    ? 'Creating...'
                                    : isChosenCarrierLive
                                      ? 'Book Live Parcel'
                                      : 'Simulate Parcel'}
                                </span>
                              </button>
                            )
                          ) : (
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {!isTerminal && (
                                <button
                                  type="button"
                                  disabled={syncingId === order.id}
                                  onClick={() => handleSyncSingle(order.id, 'next')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] disabled:opacity-50"
                                  title={isSimParcel ? 'Advance simulation tracking stage' : 'Fetch live tracking update'}
                                >
                                  <RefreshCw className={`w-3.5 h-3.5 ${syncingId === order.id ? 'animate-spin' : ''}`} />
                                  <span>Sync</span>
                                </button>
                              )}

                              {!isTerminal && isSimParcel && (
                                <>
                                  <button
                                    type="button"
                                    disabled={syncingId === order.id}
                                    onClick={() => handleSyncSingle(order.id, 'delivered')}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-medium rounded-lg hover:bg-emerald-100 disabled:opacity-50"
                                    title="Simulate Delivery & Auto-Mark COD Paid"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Deliver</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={syncingId === order.id}
                                    onClick={() => handleSyncSingle(order.id, 'returned')}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 border border-amber-300 bg-amber-50 text-amber-900 text-xs font-medium rounded-lg hover:bg-amber-100 disabled:opacity-50"
                                    title="Simulate Return & Auto-Restore Stock"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Return</span>
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => setLabelOrder(order)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-neutral-300 text-xs rounded-lg hover:bg-neutral-50"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Label</span>
                              </button>

                              {!isTerminal && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAlsoCancelOrder(true);
                                    setCancelModalOrder(order);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1.5 border border-red-200 text-red-700 text-xs rounded-lg hover:bg-red-50"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Cancel</span>
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            <DataPagination
              totalItems={filteredOrders.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemLabel="orders"
            />
          </div>
        </div>
      )}

      {/* ==================== TAB: DELIVERY CHARGE MANAGEMENT ==================== */}
      {activeTab === 'delivery_charges' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSavingFees(true);
            await updateStoreSettings(
              {
                insideDhakaDeliveryCharge: Math.max(0, Number(insideFee) || 0),
                outsideDhakaDeliveryCharge: Math.max(0, Number(outsideFee) || 0),
                expressDhakaDeliveryCharge: Math.max(0, Number(expressFee) || 0),
                freeDeliveryThreshold: Math.max(0, Number(freeThreshold) || 0),
              },
              'Courier zone delivery charges saved and synced with storefront checkout.'
            );
            setSavingFees(false);
          }}
          className="bg-white rounded-xl border border-neutral-200 p-6 max-w-3xl space-y-5"
        >
          <div>
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">
              Delivery Charge Management
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              Update zone-based courier delivery charges applied automatically during storefront and manual order checkout.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Inside Dhaka (BDT)</label>
              <input
                type="number"
                min={0}
                value={insideFee}
                onChange={(e) => setInsideFee(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Outside Dhaka (BDT)</label>
              <input
                type="number"
                min={0}
                value={outsideFee}
                onChange={(e) => setOutsideFee(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Express Dhaka (BDT)</label>
              <input
                type="number"
                min={0}
                value={expressFee}
                onChange={(e) => setExpressFee(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Free Delivery Threshold (BDT, 0 = disabled)
              </label>
              <input
                type="number"
                min={0}
                value={freeThreshold}
                onChange={(e) => setFreeThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingFees}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5 text-[#DFC784]" />
            <span>{savingFees ? 'Saving...' : 'Save Delivery Charges'}</span>
          </button>
        </form>
      )}

      {/* ==================== TAB: COURIER PAYMENT / COD RECORDS ==================== */}
      {activeTab === 'cod_records' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#123B25]">
                Courier Payment &amp; COD Collection Records
              </h3>
              <p className="text-xs text-neutral-500">
                Track Cash-on-Delivery parcels, advance charges paid, and courier settlement balances.
              </p>
            </div>
            <div className="relative min-w-[220px]">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tracking ID, order #, customer..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
          </div>
          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead>
                <tr className="bg-[#FAF7F0] border-b border-neutral-200 text-neutral-600">
                  <th className="py-3 px-4">Order #</th>
                  <th className="py-3 px-4">Carrier &amp; Tracking</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4 text-right">Order Total</th>
                  <th className="py-3 px-4 text-right">Advance Paid</th>
                  <th className="py-3 px-4 text-right">Courier COD Due</th>
                  <th className="py-3 px-4">Delivery Status</th>
                  <th className="py-3 px-4">Payment Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {paginatedCodParcels.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-neutral-500">
                      No courier COD records found.
                    </td>
                  </tr>
                ) : (
                  paginatedCodParcels.map((o) => (
                    <tr key={o.id} className="hover:bg-neutral-50">
                      <td className="py-3 px-4 font-mono font-semibold text-[#123B25]">{o.orderNumber}</td>
                      <td className="py-3 px-4 font-mono">
                        {o.courierName ? `${o.courierName.toUpperCase()} · ${o.courierTrackingId || 'Unbooked'}` : 'Unassigned'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-neutral-900">{o.customerName}</div>
                        <div className="text-neutral-500">{o.district}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono">{formatBDT(o.totalAmount)}</td>
                      <td className="py-3 px-4 text-right font-mono text-emerald-700">
                        {formatBDT(o.advancePaidAmount || 0)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-amber-800">
                        {formatBDT(getOrderRemainingCodAmount(o))}
                      </td>
                      <td className="py-3 px-4 capitalize">{o.status.replace(/_/g, ' ')}</td>
                      <td className="py-3 px-4 uppercase font-semibold">{o.paymentStatus}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <DataPagination
              totalItems={codParcelOrders.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemLabel="COD parcels"
            />
          </div>
        </div>
      )}

      {/* ==================== TAB 2: COURIER SETTINGS & API ==================== */}
      {activeTab === 'settings' && (
        <div className="space-y-6">
          {/* Primary Managed Courier APIs: Steadfast & Pathao (Encrypted Server Storage) */}
          <CourierApiCredentialsSection onConfigUpdated={handleRefreshStatus} />

          <form onSubmit={handleSaveSettings} className="space-y-6">
          {/* Additional Carriers (REDX, Paperfly) & Operational Defaults */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {courierList.filter((c) => c.id !== 'steadfast' && c.id !== 'pathao').map((carrier) => {
              const pref = settingsDraft.carriers[carrier.id];
              const testRes = testResults[carrier.id];
              return (
                <div key={carrier.id} className="bg-white rounded-xl border border-neutral-200 p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-neutral-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-serif text-xl font-semibold text-[#123B25]">{carrier.name}</h4>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${
                            carrier.configured
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-300'
                          }`}
                        >
                          {carrier.configured ? 'LIVE API' : 'SIMULATION MODE'}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-neutral-500 mt-1">{carrier.baseUrl}</p>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pref.enabled}
                        onChange={(e) =>
                          setSettingsDraft((prev) => ({
                            ...prev,
                            carriers: {
                              ...prev.carriers,
                              [carrier.id]: { ...prev.carriers[carrier.id], enabled: e.target.checked },
                            },
                          }))
                        }
                        className="rounded border-neutral-300 accent-[#123B25]"
                      />
                      <span>Enabled</span>
                    </label>
                  </div>

                  {/* Read-only Server Environment Variables Checklist */}
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Required Server Secrets (.env)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {carrier.requiredKeys.map((envKey) => {
                        const isMissing = carrier.missingKeys.includes(envKey);
                        return (
                          <span
                            key={envKey}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono border ${
                              isMissing
                                ? 'bg-amber-50/70 text-amber-900 border-amber-200'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            }`}
                          >
                            <span>{envKey}</span>
                            <span className="text-[10px] font-sans font-semibold">
                              {isMissing ? '· Missing' : '· Set'}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {/* Operational Preferences (Non-Secret) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                        Default Weight (kg)
                      </label>
                      <input
                        type="number"
                        min={0.1}
                        max={20}
                        step={0.1}
                        value={pref.defaultWeightKg}
                        onChange={(e) =>
                          setSettingsDraft((prev) => ({
                            ...prev,
                            carriers: {
                              ...prev.carriers,
                              [carrier.id]: {
                                ...prev.carriers[carrier.id],
                                defaultWeightKg: Number(e.target.value) || 0.5,
                              },
                            },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-neutral-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                        Merchant Hub / Store Label
                      </label>
                      <input
                        type="text"
                        value={pref.storeIdLabel}
                        onChange={(e) =>
                          setSettingsDraft((prev) => ({
                            ...prev,
                            carriers: {
                              ...prev.carriers,
                              [carrier.id]: { ...prev.carriers[carrier.id], storeIdLabel: e.target.value },
                            },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                        Default Parcel Handling Note
                      </label>
                      <input
                        type="text"
                        value={pref.defaultNote}
                        onChange={(e) =>
                          setSettingsDraft((prev) => ({
                            ...prev,
                            carriers: {
                              ...prev.carriers,
                              [carrier.id]: { ...prev.carriers[carrier.id], defaultNote: e.target.value },
                            },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg"
                      />
                    </div>
                  </div>

                  {/* Test Server Connection */}
                  <div className="pt-2 border-t border-neutral-100 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-neutral-500">
                        Verify server-side API readiness for {carrier.name}
                      </span>
                      <button
                        type="button"
                        disabled={testingCarrier === carrier.id}
                        onClick={() => handleTestCarrier(carrier.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#123B25] text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#FAF7F0] disabled:opacity-50"
                      >
                        <Wifi className="w-3.5 h-3.5" />
                        <span>{testingCarrier === carrier.id ? 'Testing...' : 'Test Connection'}</span>
                      </button>
                    </div>
                    {testRes && (
                      <div
                        className={`text-[11px] px-3 py-2 rounded-lg border ${
                          testRes.mode === 'live' && testRes.connected
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : testRes.ok
                              ? 'bg-amber-50 border-amber-200 text-amber-950'
                              : 'bg-red-50 border-red-200 text-red-900'
                        }`}
                      >
                        <span className="font-mono text-[10px] mr-1.5">[{testRes.checkedAt}]</span>
                        {testRes.message}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Global Pickup Hub & Order Automation Rules */}
          <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3 border-b border-neutral-100 pb-3">
              <div>
                <h3 className="font-serif text-2xl font-semibold text-[#123B25]">
                  Pickup Hub &amp; Order Automation Rules
                </h3>
                <p className="text-xs text-neutral-500">
                  Control default carrier selection and automatic Inventory &amp; COD Payment cascades on courier status sync.
                </p>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
              >
                <Save className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Save Courier Settings</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Default Dispatch Carrier</label>
                <select
                  value={settingsDraft.defaultCarrier}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      defaultCarrier: e.target.value as CourierCarrier,
                    }))
                  }
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
                >
                  {COURIER_CARRIERS.map((c) => (
                    <option key={c} value={c}>
                      {CARRIER_LABELS[c]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Pickup Store Name</label>
                <input
                  type="text"
                  value={settingsDraft.pickupStoreName}
                  onChange={(e) => setSettingsDraft((prev) => ({ ...prev, pickupStoreName: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Pickup Contact Phone</label>
                <input
                  type="text"
                  value={settingsDraft.pickupPhone}
                  onChange={(e) => setSettingsDraft((prev) => ({ ...prev, pickupPhone: e.target.value }))}
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Pickup Hub Address</label>
                <input
                  type="text"
                  value={settingsDraft.pickupAddress}
                  onChange={(e) => setSettingsDraft((prev) => ({ ...prev, pickupAddress: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-neutral-200 bg-[#FAF7F0]/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.autoMarkCodPaidOnDelivery}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      autoMarkCodPaidOnDelivery: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded accent-[#123B25]"
                />
                <div className="text-xs">
                  <p className="font-semibold text-[#123B25]">Auto-Mark COD Paid on Delivery Sync</p>
                  <p className="text-neutral-600 mt-0.5">
                    Automatically marks COD orders &amp; payment ledger records as Paid when courier sync confirms delivery.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-neutral-200 bg-[#FAF7F0]/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.autoRestoreStockOnReturn}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      autoRestoreStockOnReturn: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded accent-[#123B25]"
                />
                <div className="text-xs">
                  <p className="font-semibold text-[#123B25]">Auto-Restore Inventory Stock on Return Sync</p>
                  <p className="text-neutral-600 mt-0.5">
                    Automatically returns reserved product quantities to inventory and writes a stock ledger entry on parcel return.
                  </p>
                </div>
              </label>
            </div>
          </div>

        </form>
        </div>
      )}

      {/* ==================== TAB 3: DELIVERY REPORTS ==================== */}
      {activeTab === 'reports' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-serif text-2xl font-semibold text-[#123B25]">
                Courier Delivery &amp; COD Performance Report
              </h3>
              <p className="text-xs text-neutral-500">
                Calculated live from order, payment, and courier consignment records. Simulated parcels are explicitly separated from live API shipments.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportDeliveriesCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#C5A34A] bg-[#FAF7F0] text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F0EBDD]"
              >
                <Download className="w-3.5 h-3.5 text-[#8C6D1F]" />
                <span>Export Delivery Log CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportPerformanceCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
              >
                <Download className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Export Carrier Summary CSV</span>
              </button>
            </div>
          </div>

          {/* Summary KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] uppercase tracking-wider text-neutral-500">Total Dispatched</p>
              <p className="text-2xl font-mono font-semibold text-[#123B25] mt-1">{report.totalDispatched}</p>
              <p className="text-[11px] text-neutral-500 mt-1">
                Live API: <strong className="text-emerald-700">{report.liveParcels}</strong> · Simulation:{' '}
                <strong className="text-amber-700">{report.simulatedParcels}</strong>
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] uppercase tracking-wider text-neutral-500">Overall Delivery Success</p>
              <p className="text-2xl font-mono font-semibold text-emerald-700 mt-1">{report.overallSuccessRate}%</p>
              <p className="text-[11px] text-neutral-500 mt-1">
                {report.delivered} delivered / {report.delivered + report.returned + report.cancelled} completed
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] uppercase tracking-wider text-neutral-500">COD Collected / Handled</p>
              <p className="text-2xl font-mono font-semibold text-[#123B25] mt-1">
                {formatBDT(report.codCollectedValue)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">
                of {formatBDT(report.totalCodValue)} total COD dispatched
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-[11px] uppercase tracking-wider text-neutral-500">Returns &amp; Cancellations</p>
              <p className="text-2xl font-mono font-semibold text-red-700 mt-1">
                {report.returned + report.cancelled}
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">
                {report.returned} returned · {report.cancelled} cancelled
              </p>
            </div>
          </div>

          {/* Carrier Performance Comparison Table */}
          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <div className="px-5 py-4 border-b border-neutral-200">
              <h4 className="font-serif text-xl font-semibold text-[#123B25]">Carrier Performance Breakdown</h4>
            </div>
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] uppercase tracking-wider text-neutral-500 bg-[#FAF7F0]">
                  <th className="py-3 px-4">Carrier</th>
                  <th className="py-3 px-4 text-right">Parcels</th>
                  <th className="py-3 px-4 text-right">Live / Sim</th>
                  <th className="py-3 px-4 text-right">In Transit</th>
                  <th className="py-3 px-4 text-right">Delivered</th>
                  <th className="py-3 px-4 text-right">Returned</th>
                  <th className="py-3 px-4">Success Rate</th>
                  <th className="py-3 px-4 text-right">COD Collected / Handled</th>
                  <th className="py-3 px-4 text-right">Avg Fee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {report.byCarrier.map((row) => (
                  <tr key={row.carrier} className="hover:bg-[#FAF7F0]/40">
                    <td className="py-3 px-4 font-semibold text-[#123B25]">{row.name}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold">{row.totalParcels}</td>
                    <td className="py-3 px-4 text-right font-mono">
                      <span className="text-emerald-700">{row.liveParcels}</span>
                      {' / '}
                      <span className="text-amber-700">{row.simulatedParcels}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-blue-700">{row.inTransit}</td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-700 font-semibold">{row.delivered}</td>
                    <td className="py-3 px-4 text-right font-mono text-red-700">{row.returned}</td>
                    <td className="py-3 px-4 min-w-[140px]">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-neutral-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#123B25] rounded-full"
                            style={{ width: `${row.deliverySuccessRate}%` }}
                          />
                        </div>
                        <span className="font-mono w-9 text-right">{row.deliverySuccessRate}%</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono">
                      <span className="font-semibold text-[#123B25]">{formatBDT(row.codCollected)}</span>
                      <span className="text-neutral-400"> / {formatBDT(row.codHandled)}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-neutral-600">
                      {formatBDT(row.avgDeliveryCharge)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== PRINTABLE SHIPPING LABEL MODAL ==================== */}
      {labelOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Shipping Label Preview"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 border-2 border-[#123B25] space-y-4 shadow-xl">
            <div className="flex justify-between items-start border-b border-neutral-200 pb-3">
              <div>
                <p className="font-serif text-xl font-bold tracking-widest text-[#123B25]">ORLIVA</p>
                <p className="text-[11px] text-neutral-500">{courierSettings.pickupAddress}</p>
              </div>
              <div className="text-right font-mono text-xs">
                <p className="font-bold uppercase text-[#123B25]">{labelOrder.courierName}</p>
                <p>{labelOrder.courierTrackingId}</p>
              </div>
            </div>

            {labelIsSimulated && (
              <div className="px-3 py-2 rounded-lg border border-amber-400 bg-amber-50 text-amber-900 text-[11px] font-semibold text-center tracking-wide">
                SIMULATION MODE — NOT A LIVE CARRIER DISPATCH
              </div>
            )}

            <div className="text-sm space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Ship To:</p>
              <p className="font-semibold text-[#123B25]">{labelOrder.customerName}</p>
              <p className="font-mono text-xs">{labelOrder.phone}</p>
              <p className="text-xs text-neutral-700">
                {labelOrder.address}, {labelOrder.upazila}, {labelOrder.district}
              </p>
            </div>

            <div className="p-3 bg-[#F0EBDD] rounded-lg flex justify-between text-xs font-mono font-semibold text-[#123B25]">
              <span>ORDER: {labelOrder.orderNumber}</span>
              <span>
                COD: {labelOrder.paymentStatus === 'paid' ? 'PAID (৳0)' : formatBDT(labelOrder.totalAmount)}
              </span>
            </div>

            <div className="border-t border-neutral-200 pt-3 space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                Parcel Contents ({labelOrder.items.reduce((sum, i) => sum + i.quantity, 0)} items)
              </p>
              {labelOrder.items.slice(0, 5).map((item) => (
                <p key={item.productId} className="text-xs text-neutral-700">
                  • {item.name} (x{item.quantity})
                </p>
              ))}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 no-print">
              <button
                type="button"
                onClick={() => setLabelOrder(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg hover:bg-neutral-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadShippingLabelPdf(labelOrder);
                  pushToast(`Downloaded shipping label PDF for ${labelOrder.orderNumber}.`, 'success');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 border border-[#C5A34A] bg-[#FAF7F0] text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F0EBDD]"
              >
                <Download className="w-3.5 h-3.5 text-[#8C6D1F]" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const outcome = await printShippingLabel(labelOrder);
                  if (outcome === 'downloaded_fallback') {
                    pushToast(
                      'Print dialog is blocked in this preview — downloaded PDF shipping label instead.',
                      'info'
                    );
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
              >
                <Printer className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Print Label</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== CANCEL CONSIGNMENT CONFIRMATION MODAL ==================== */}
      {cancelModalOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Cancel Consignment Confirmation"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-neutral-200 space-y-4 shadow-xl">
            <div className="space-y-1">
              <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Cancel Courier Consignment</h3>
              <p className="text-xs text-neutral-600">
                Cancel shipment <span className="font-mono font-semibold">{cancelModalOrder.courierTrackingId}</span> for order{' '}
                <span className="font-mono font-semibold">{cancelModalOrder.orderNumber}</span>?
              </p>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#FAF7F0] border border-neutral-200 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={alsoCancelOrder}
                onChange={(e) => setAlsoCancelOrder(e.target.checked)}
                className="mt-0.5 rounded accent-[#123B25]"
              />
              <span>
                <strong className="text-[#123B25]">Also cancel order &amp; restore inventory stock</strong>
                <span className="block text-neutral-500 mt-0.5">
                  Marks the order as Cancelled and automatically restores reserved product quantities to inventory.
                </span>
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelModalOrder(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg hover:bg-neutral-50"
              >
                Keep Active
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleConfirmCancel}
                className="px-4 py-2 bg-red-700 text-white text-xs font-medium rounded-lg hover:bg-red-800 disabled:opacity-50"
              >
                {cancelling ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
