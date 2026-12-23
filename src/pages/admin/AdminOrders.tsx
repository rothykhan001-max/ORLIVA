import React, { useEffect, useMemo, useState } from 'react';
import { Download, Edit2, ExternalLink, History, Plus, Printer, RefreshCw, Search, Trash2, Truck, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { BANGLADESH_LOCATIONS, DISTRICT_LIST } from '../../data/bangladeshLocations';
import type { CartItem, CourierCarrier, DeliveryMethod, Order, OrderStatus, PaymentMethod } from '../../types/orliva';
import {
  calculateOrderTotals,
  downloadCsvFile,
  exportOrdersToCsv,
  formatBDT,
  isValidBdPhone,
} from '../../utils/commerce';
import { formatOrderStatusLabel, formatPaymentStatusLabel, PAYMENT_METHOD_LABELS } from '../../utils/paymentEngine';
import { getOrderRemainingCodAmount } from '../../utils/manualPaymentEngine';
import { downloadOrderInvoicePdf, printOrderInvoice } from '../../utils/printDocument';
import { OrlivaLogo } from '../../components/OrlivaLogo';
import { DataPagination } from '../../components/admin/DataPagination';
import { buildCourierTrackingUrl } from '../../components/admin/ProviderLogos';

const ALL_STATUSES: OrderStatus[] = [
  'awaiting_payment',
  'awaiting_payment_verification',
  'payment_failed',
  'new',
  'confirmed',
  'processing',
  'ready_to_ship',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
];

interface AdminOrdersProps {
  activeSubmenu?: string;
}

const SUBMENU_TO_STATUS: Record<string, string> = {
  all: 'all',
  new: 'new',
  pending: 'pending_group',
  payment_verification: 'awaiting_payment_verification',
  confirmed: 'confirmed',
  processing: 'processing',
  ready_to_ship: 'ready_to_ship',
  shipped: 'shipped',
  delivered: 'delivered',
  cancelled: 'cancelled',
  returned: 'returned',
};

export const AdminOrders: React.FC<AdminOrdersProps> = ({ activeSubmenu = 'all' }) => {
  const {
    orders,
    products,
    getProductStock,
    coupons,
    storeSettings,
    activeAdminRole,
    placeOrder,
    updateOrderStatus,
    editOrderDetails,
    updateOrderNotes,
    bookCourierForOrder,
    syncCourierStatus,
    deleteOrder,
    pushToast,
  } = useStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>(SUBMENU_TO_STATUS[activeSubmenu] || 'all');
  const [paymentFilter, setPaymentFilter] = useState<string>('all');
  const [courierFilter, setCourierFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [inspectOrder, setInspectOrder] = useState<Order | null>(null);
  const [inspectNotes, setInspectNotes] = useState('');
  const [selectedDispatchCourier, setSelectedDispatchCourier] = useState<CourierCarrier>('steadfast');
  const [bookingCourier, setBookingCourier] = useState(false);
  const [syncingCourier, setSyncingCourier] = useState(false);
  const [courierActionError, setCourierActionError] = useState('');
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<Order | null>(null);
  const [pendingStatusMap, setPendingStatusMap] = useState<Record<string, OrderStatus>>({});

  useEffect(() => {
    setStatusFilter(SUBMENU_TO_STATUS[activeSubmenu] || 'all');
    setPage(1);
  }, [activeSubmenu]);

  // Edit Order Form State
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editDistrict, setEditDistrict] = useState('');
  const [editUpazila, setEditUpazila] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editDeliveryCharge, setEditDeliveryCharge] = useState(0);
  const [editDiscount, setEditDiscount] = useState(0);
  const [editStatus, setEditStatus] = useState<OrderStatus>('new');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState('');

  // Manual Order Creation Modal State
  const [manualOpen, setManualOpen] = useState(false);
  const [manName, setManName] = useState('');
  const [manPhone, setManPhone] = useState('');
  const [manDistrict, setManDistrict] = useState('Dhaka');
  const [manUpazila, setManUpazila] = useState(BANGLADESH_LOCATIONS['Dhaka'][0]);
  const [manAddress, setManAddress] = useState('');
  const [manDelivery, setManDelivery] = useState<DeliveryMethod>('inside_dhaka');
  const [manPayment, setManPayment] = useState<PaymentMethod>('cod');
  const [manCoupon, setManCoupon] = useState('');
  const [manItems, setManItems] = useState<CartItem[]>([]);
  const [pickerProductId, setPickerProductId] = useState(products[0]?.id || '');
  const [pickerQty, setPickerQty] = useState(1);
  const [manError, setManError] = useState('');
  const [submittingManual, setSubmittingManual] = useState(false);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (statusFilter === 'pending_group') {
        if (o.status !== 'awaiting_payment' && o.status !== 'awaiting_payment_verification') return false;
      } else if (statusFilter !== 'all' && o.status !== statusFilter) {
        return false;
      }
      if (paymentFilter !== 'all' && o.paymentStatus !== paymentFilter) return false;
      if (courierFilter !== 'all') {
        if (courierFilter === 'unassigned' && o.courierName) return false;
        if (courierFilter !== 'unassigned' && o.courierName !== courierFilter) return false;
      }
      if (dateFilter && !o.createdAt.startsWith(dateFilter)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          o.orderNumber.toLowerCase().includes(q) ||
          o.phone.includes(q) ||
          o.customerName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [orders, statusFilter, paymentFilter, courierFilter, dateFilter, searchQuery]);

  const paginatedOrders = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredOrders.slice(start, start + pageSize);
  }, [filteredOrders, page, pageSize]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, paymentFilter, courierFilter, dateFilter, searchQuery]);

  const periodSummary = useMemo(() => {
    return {
      received: filteredOrders.length,
      shipped: filteredOrders.filter((o) => o.status === 'shipped').length,
      delivered: filteredOrders.filter((o) => o.status === 'delivered').length,
      cancelled: filteredOrders.filter((o) => o.status === 'cancelled').length,
      returned: filteredOrders.filter((o) => o.status === 'returned').length,
    };
  }, [filteredOrders]);

  const manualTotals = useMemo(() => {
    const appliedCoupon = coupons.find((c) => c.code.toUpperCase() === manCoupon.trim().toUpperCase()) || null;
    const previewItems = manItems.flatMap((ci) => {
      const p = products.find((prod) => prod.id === ci.productId);
      if (!p) return [];
      return [
        {
          productId: p.id,
          sku: p.sku,
          name: p.name,
          brand: p.brand,
          imageUrl: p.imageUrl,
          quantity: ci.quantity,
          unitPrice: p.sellingPrice,
          unitPurchasePrice: p.purchasePrice,
          lineTotal: p.sellingPrice * ci.quantity,
        },
      ];
    });
    return calculateOrderTotals(previewItems, manDelivery, appliedCoupon, new Date(), {
      inside: storeSettings.insideDhakaDeliveryCharge,
      outside: storeSettings.outsideDhakaDeliveryCharge,
      express: storeSettings.expressDhakaDeliveryCharge,
      freeThreshold: storeSettings.freeDeliveryThreshold,
    });
  }, [
    manItems,
    products,
    manDelivery,
    coupons,
    manCoupon,
    storeSettings.insideDhakaDeliveryCharge,
    storeSettings.outsideDhakaDeliveryCharge,
    storeSettings.expressDhakaDeliveryCharge,
    storeSettings.freeDeliveryThreshold,
  ]);

  const handleExportCsv = () => {
    downloadCsvFile(
      exportOrdersToCsv(filteredOrders),
      `orliva-orders-${new Date().toISOString().slice(0, 10)}.csv`
    );
    pushToast(`Exported ${filteredOrders.length} orders to CSV.`, 'success');
  };

  const openEditModal = (order: Order) => {
    setEditingOrder(order);
    setEditName(order.customerName);
    setEditPhone(order.phone);
    setEditDistrict(order.district);
    setEditUpazila(order.upazila);
    setEditAddress(order.address);
    setEditDeliveryCharge(order.deliveryCharge);
    setEditDiscount(order.discount);
    setEditStatus(order.status);
    setEditNotes(order.orderNotes || '');
    setEditError('');
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    setEditError('');
    if (editName.trim().length < 2) {
      setEditError('Customer name must be at least 2 characters.');
      return;
    }
    if (!isValidBdPhone(editPhone)) {
      setEditError('Enter a valid Bangladesh mobile number (e.g., 01711223344).');
      return;
    }
    if (editAddress.trim().length < 5) {
      setEditError('Please enter a complete delivery address.');
      return;
    }
    editOrderDetails(editingOrder.id, {
      customerName: editName.trim(),
      phone: editPhone.trim(),
      district: editDistrict.trim(),
      upazila: editUpazila.trim(),
      address: editAddress.trim(),
      deliveryCharge: Math.max(0, Number(editDeliveryCharge) || 0),
      discount: Math.max(0, Number(editDiscount) || 0),
      status: editStatus,
      orderNotes: editNotes.trim(),
    });
    setEditingOrder(null);
  };

  const handleAddManualItem = () => {
    const prod = products.find((p) => p.id === pickerProductId);
    if (!prod || pickerQty < 1) return;
    setManItems((prev) => {
      const existing = prev.find((i) => i.productId === prod.id);
      if (existing) {
        return prev.map((i) => (i.productId === prod.id ? { ...i, quantity: i.quantity + pickerQty } : i));
      }
      return [...prev, { productId: prod.id, quantity: pickerQty }];
    });
    setPickerQty(1);
    setManError('');
  };

  const handleCreateManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setManError('');
    if (manName.trim().length < 2) {
      setManError('Customer full name is required.');
      return;
    }
    if (!isValidBdPhone(manPhone)) {
      setManError('Enter a valid 11-digit Bangladesh mobile number (013–019).');
      return;
    }
    if (manAddress.trim().length < 5) {
      setManError('Full street address is required.');
      return;
    }
    if (manItems.length === 0) {
      setManError('Add at least one product to the manual order.');
      return;
    }

    setSubmittingManual(true);
    try {
      const res = await placeOrder({
        customerName: manName.trim(),
        phone: manPhone.trim(),
        district: manDistrict,
        upazila: manUpazila,
        address: manAddress.trim(),
        deliveryMethod: manDelivery,
        paymentMethod: manPayment,
        couponCode: manCoupon.trim() || undefined,
        itemsOverride: manItems,
        source: 'admin_manual',
      });
      if (!res.ok) {
        setManError(res.error || 'Could not create order.');
        return;
      }
      setManualOpen(false);
      setManName('');
      setManPhone('');
      setManAddress('');
      setManCoupon('');
      setManItems([]);
    } finally {
      setSubmittingManual(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Period Order Report Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        {[
          { label: 'Orders Received', val: periodSummary.received, cls: 'text-[#123B25]' },
          { label: 'Shipped', val: periodSummary.shipped, cls: 'text-neutral-900' },
          { label: 'Delivered', val: periodSummary.delivered, cls: 'text-emerald-700' },
          { label: 'Cancelled', val: periodSummary.cancelled, cls: 'text-red-700' },
          { label: 'Returned', val: periodSummary.returned, cls: 'text-amber-700' },
        ].map((item) => (
          <div key={item.label} className="bg-white rounded-xl border border-neutral-200 p-4">
            <p className="text-xs text-neutral-500">{item.label}</p>
            <p className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${item.cls}`}>{item.val}</p>
          </div>
        ))}
      </div>

      {/* Filters, New Manual Order & CSV Export */}
      <div className="bg-white rounded-xl border border-neutral-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Order ID, customer name, or phone..."
              aria-label="Search orders by ID or phone"
              className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setManualOpen(true);
                setManError('');
                if (!pickerProductId && products[0]) setPickerProductId(products[0].id);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#C5A34A] bg-[#FAF7F0] text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F0EBDD] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-[#8C6D1F]" />
              <span>New Manual Order</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by order status"
            className="px-3 py-2 text-xs border border-neutral-300 rounded-lg"
          >
            <option value="all">All Statuses</option>
            <option value="pending_group">Pending / Awaiting Payment</option>
            {ALL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            aria-label="Filter by payment status"
            className="px-3 py-2 text-xs border border-neutral-300 rounded-lg"
          >
            <option value="all">All Payments</option>
            <option value="pending_verification">Pending Verification</option>
            <option value="partially_paid">Partially Paid (Advance Paid)</option>
            <option value="paid">Paid (Verified)</option>
            <option value="rejected">Rejected</option>
            <option value="unpaid">Unpaid / COD Pending</option>
            <option value="pending">Pending</option>
            <option value="initiated">Initiated</option>
            <option value="processing">Processing</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
            <option value="expired">Expired</option>
            <option value="refunded">Refunded</option>
          </select>
          <select
            value={courierFilter}
            onChange={(e) => setCourierFilter(e.target.value)}
            aria-label="Filter by courier"
            className="px-3 py-2 text-xs border border-neutral-300 rounded-lg"
          >
            <option value="all">All Couriers</option>
            <option value="unassigned">Unassigned</option>
            <option value="pathao">Pathao</option>
            <option value="steadfast">Steadfast</option>
            <option value="redx">REDX</option>
            <option value="paperfly">Paperfly</option>
          </select>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter by order date"
            className="px-3 py-2 text-xs border border-neutral-300 rounded-lg"
          />
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
        <table className="w-full text-sm text-left border-collapse">
          <thead>
            <tr className="border-b border-neutral-200 text-xs text-neutral-500 bg-neutral-50">
              <th className="py-3 px-4">Order ID &amp; Date</th>
              <th className="py-3 px-4">Customer &amp; Phone</th>
              <th className="py-3 px-4">Payment</th>
              <th className="py-3 px-4">Courier</th>
              <th className="py-3 px-4 text-right">Total</th>
              <th className="py-3 px-4">Order Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 tabular-nums">
            {paginatedOrders.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 px-4 text-center text-xs text-neutral-500">
                  No orders match the current filters.
                </td>
              </tr>
            ) : (
              paginatedOrders.map((order) => (
                <tr key={order.id} className="hover:bg-neutral-50">
                  <td className="py-3 px-4">
                    <div className="font-mono text-xs font-semibold text-[#123B25]">{order.orderNumber}</div>
                    <div className="text-xs text-neutral-400">
                      {order.createdAt.slice(0, 10)} · {order.items.length} item{order.items.length === 1 ? '' : 's'}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-neutral-900">{order.customerName}</div>
                    <div className="text-xs font-mono text-neutral-500">
                      {order.phone} · {order.district}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs whitespace-nowrap">
                    <div className="font-medium text-neutral-800">
                      {PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod.replace(/_/g, ' ')}
                    </div>
                    <div
                      className={
                        order.paymentStatus === 'paid'
                          ? 'text-emerald-700 font-semibold'
                          : order.paymentStatus === 'partially_paid'
                            ? 'text-sky-800 font-semibold'
                            : order.paymentStatus === 'failed' ||
                                order.paymentStatus === 'expired' ||
                                order.paymentStatus === 'rejected'
                              ? 'text-red-700 font-semibold'
                              : order.paymentStatus === 'pending_verification'
                                ? 'text-amber-800 font-semibold'
                                : 'text-amber-800 font-medium'
                      }
                    >
                      {formatPaymentStatusLabel(order.paymentStatus, order.paymentMethod)}
                    </div>
                    {(order.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
                      order.advancePaymentRequired ||
                      order.paymentStatus === 'partially_paid') && (
                      <div className="font-mono text-[10px] text-neutral-600 mt-0.5 space-y-0.5">
                        <div>
                          Adv:{' '}
                          {formatBDT(
                            order.advancePaymentStatus === 'paid'
                              ? order.advancePaidAmount ?? order.requiredAdvanceAmount ?? order.deliveryCharge
                              : order.requiredAdvanceAmount ?? order.deliveryCharge
                          )}{' '}
                          ({order.advancePaymentStatus === 'paid'
                            ? 'PAID'
                            : order.advancePaymentStatus === 'rejected'
                              ? 'REJECTED'
                              : 'PENDING'})
                        </div>
                        <div className="text-sky-900 font-semibold">
                          COD Due: {formatBDT(getOrderRemainingCodAmount(order))}
                        </div>
                      </div>
                    )}
                    {order.verifiedTransactionId && (
                      <div className="font-mono text-[10px] text-neutral-500">{order.verifiedTransactionId}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs">
                    {order.courierName && order.courierTrackingId ? (
                      <div className="space-y-0.5">
                        <div className="uppercase font-semibold text-[#123B25]">{order.courierName}</div>
                        <div className="font-mono text-neutral-600">{order.courierTrackingId}</div>
                        {order.courierStatus && (
                          <div className="text-[10px] text-neutral-500">{order.courierStatus}</div>
                        )}
                        {(() => {
                          const trackingUrl = buildCourierTrackingUrl(order.courierName, order.courierTrackingId);
                          return trackingUrl ? (
                            <a
                              href={trackingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 hover:underline"
                            >
                              <span>Track Parcel</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ) : null;
                        })()}
                      </div>
                    ) : (
                      <span className="text-neutral-400">Not booked</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-[#123B25]">
                    {formatBDT(order.totalAmount)}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <select
                        value={pendingStatusMap[order.id] || order.status}
                        aria-label={`Change status for ${order.orderNumber}`}
                        onChange={(e) =>
                          setPendingStatusMap((prev) => ({
                            ...prev,
                            [order.id]: e.target.value as OrderStatus,
                          }))
                        }
                        className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white capitalize"
                      >
                        {ALL_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {formatOrderStatusLabel(s)}
                          </option>
                        ))}
                      </select>
                      {pendingStatusMap[order.id] && pendingStatusMap[order.id] !== order.status && (
                        <button
                          type="button"
                          onClick={() => {
                            const newStatus = pendingStatusMap[order.id];
                            updateOrderStatus(order.id, newStatus);
                            pushToast(`Order ${order.orderNumber} Status Updated Successfully (${formatOrderStatusLabel(newStatus)})`, 'success');
                            setPendingStatusMap((prev) => {
                              const copy = { ...prev };
                              delete copy[order.id];
                              return copy;
                            });
                          }}
                          className="px-3 py-1.5 bg-[#123B25] text-white text-xs font-medium rounded-lg hover:bg-[#0B2618] whitespace-nowrap shadow-xs"
                        >
                          Save Status
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditModal(order)}
                      aria-label={`Edit customer details for ${order.orderNumber}`}
                      className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectOrder(order);
                        setInspectNotes(order.orderNotes || '');
                      }}
                      aria-label={`View activity log for ${order.orderNumber}`}
                      className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                    >
                      <History className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setInvoiceOrder(order)}
                      aria-label={`Print invoice for ${order.orderNumber}`}
                      className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                    >
                      <Printer className="w-4 h-4" />
                    </button>
                    {activeAdminRole === 'super_admin' && (
                      <button
                        type="button"
                        onClick={() => setDeletingOrder(order)}
                        aria-label={`Delete order ${order.orderNumber}`}
                        className="p-1.5 text-neutral-400 hover:text-red-700"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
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

      {/* Create Manual / Phone Order Modal */}
      {manualOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create Manual Order"
        >
          <form
            onSubmit={handleCreateManualOrder}
            className="bg-white rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Create Manual / Phone Order</h3>
                <p className="text-xs text-neutral-500">
                  Runs atomic inventory deduction, CRM customer sync, and payment record creation.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                aria-label="Close manual order modal"
                className="p-1.5 text-neutral-400 hover:text-neutral-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {manError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {manError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <label htmlFor="mo-name" className="block text-xs font-medium text-neutral-700 mb-1">
                  Customer Full Name *
                </label>
                <input
                  id="mo-name"
                  type="text"
                  required
                  value={manName}
                  onChange={(e) => setManName(e.target.value)}
                  placeholder="e.g., Nusrat Jahan"
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="mo-phone" className="block text-xs font-medium text-neutral-700 mb-1">
                  Bangladesh Mobile *
                </label>
                <input
                  id="mo-phone"
                  type="tel"
                  required
                  value={manPhone}
                  onChange={(e) => setManPhone(e.target.value)}
                  placeholder="01711223344"
                  className="w-full px-3 py-2 font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="mo-district" className="block text-xs font-medium text-neutral-700 mb-1">
                  District *
                </label>
                <select
                  id="mo-district"
                  value={manDistrict}
                  onChange={(e) => {
                    const nextDist = e.target.value;
                    setManDistrict(nextDist);
                    const upazilas = BANGLADESH_LOCATIONS[nextDist] || ['Sadar'];
                    setManUpazila(upazilas[0]);
                    setManDelivery(nextDist === 'Dhaka' ? 'inside_dhaka' : 'outside_dhaka');
                  }}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                >
                  {DISTRICT_LIST.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mo-upazila" className="block text-xs font-medium text-neutral-700 mb-1">
                  Upazila / Thana *
                </label>
                <select
                  id="mo-upazila"
                  value={manUpazila}
                  onChange={(e) => setManUpazila(e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                >
                  {(BANGLADESH_LOCATIONS[manDistrict] || ['Sadar']).map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="mo-address" className="block text-xs font-medium text-neutral-700 mb-1">
                  Full Street Address *
                </label>
                <input
                  id="mo-address"
                  type="text"
                  required
                  value={manAddress}
                  onChange={(e) => setManAddress(e.target.value)}
                  placeholder="House, Road, Block, Landmark"
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
            </div>

            {/* Product Picker */}
            <div className="bg-[#FAF7F0] border border-[#C5A34A]/35 rounded-xl p-4 space-y-3">
              <p className="text-xs font-semibold text-[#123B25]">Order Line Items</p>
              <div className="flex flex-wrap gap-2">
                <select
                  value={pickerProductId}
                  onChange={(e) => setPickerProductId(e.target.value)}
                  aria-label="Select product to add"
                  className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
                >
                  {products.map((p) => {
                    const st = getProductStock(p.id);
                    return (
                      <option key={p.id} value={p.id} disabled={st.availableStock <= 0}>
                        {p.name} — {formatBDT(p.sellingPrice)} (Avail: {st.availableStock} · Phys: {st.physicalStock})
                      </option>
                    );
                  })}
                </select>
                <input
                  type="number"
                  min={1}
                  value={pickerQty}
                  onChange={(e) => setPickerQty(Math.max(1, Number(e.target.value)))}
                  aria-label="Product quantity"
                  className="w-20 px-2.5 py-2 text-xs font-mono border border-neutral-300 rounded-lg bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddManualItem}
                  className="px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
                >
                  Add Item
                </button>
              </div>

              {manItems.length > 0 && (
                <ul className="divide-y divide-neutral-200 bg-white rounded-lg border border-neutral-200 text-xs">
                  {manItems.map((item) => {
                    const p = products.find((prod) => prod.id === item.productId);
                    if (!p) return null;
                    return (
                      <li key={item.productId} className="px-3 py-2 flex items-center justify-between gap-2">
                        <span className="font-medium text-neutral-900">
                          {p.name} × {item.quantity}
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-semibold text-[#123B25]">
                            {formatBDT(p.sellingPrice * item.quantity)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setManItems((prev) => prev.filter((i) => i.productId !== item.productId))}
                            aria-label={`Remove ${p.name}`}
                            className="text-red-600 hover:text-red-800"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-medium text-neutral-700 mb-1">Delivery Zone</label>
                <select
                  value={manDelivery}
                  onChange={(e) => setManDelivery(e.target.value as DeliveryMethod)}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                >
                  <option value="inside_dhaka">
                    Inside Dhaka (৳{storeSettings.insideDhakaDeliveryCharge ?? 70})
                  </option>
                  <option value="outside_dhaka">
                    Outside Dhaka (৳{storeSettings.outsideDhakaDeliveryCharge ?? 130})
                  </option>
                  <option value="express_dhaka">
                    Express Dhaka (৳{storeSettings.expressDhakaDeliveryCharge ?? 140})
                  </option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1">Payment Method</label>
                <select
                  value={manPayment}
                  onChange={(e) => setManPayment(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                >
                  <option value="cod">Cash on Delivery</option>
                  <option value="bkash">bKash</option>
                  <option value="nagad">Nagad</option>
                  <option value="card">Card / SSLCommerz</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1">Coupon Code</label>
                <input
                  type="text"
                  value={manCoupon}
                  onChange={(e) => setManCoupon(e.target.value)}
                  placeholder="Optional (e.g., GLOW10)"
                  className="w-full px-3 py-2 font-mono uppercase border border-neutral-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-neutral-200">
              <div className="text-xs font-mono tabular-nums space-y-0.5">
                <p className="text-neutral-500">
                  Subtotal: {formatBDT(manualTotals.subtotal)} · Delivery: {formatBDT(manualTotals.deliveryCharge)}
                  {manualTotals.discount > 0 ? ` · Discount: -${formatBDT(manualTotals.discount)}` : ''}
                </p>
                <p className="text-base font-semibold text-[#123B25]">
                  Total Payable: {formatBDT(manualTotals.totalAmount)}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingManual}
                  className="px-5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
                >
                  {submittingManual ? 'Creating...' : 'Create Order & Deduct Stock'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Activity History, Order Notes, Courier Booking & Items Modal */}
      {inspectOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-xl max-w-xl w-full p-6 space-y-4 max-h-[88vh] overflow-y-auto shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-serif text-2xl font-semibold text-[#123B25]">
                  Order Details &amp; Audit — {inspectOrder.orderNumber}
                </h3>
                <p className="text-xs text-neutral-500">
                  {inspectOrder.customerName} · {inspectOrder.phone} · {inspectOrder.address}, {inspectOrder.upazila}, {inspectOrder.district}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectOrder(null)}
                className="p-1 text-neutral-400 hover:text-neutral-700"
                aria-label="Close order inspect modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-[#FAF7F0] rounded-lg p-3 border border-[#C5A34A]/30 text-xs space-y-1.5">
              <p className="font-semibold text-[#123B25]">Ordered Items ({inspectOrder.items.length})</p>
              {inspectOrder.items.map((item) => (
                <div key={item.productId} className="flex justify-between font-mono">
                  <span className="font-sans text-neutral-800">
                    {item.name} × {item.quantity}
                  </span>
                  <span>{formatBDT(item.lineTotal)}</span>
                </div>
              ))}
              {inspectOrder.discount > 0 && (
                <div className="flex justify-between font-mono text-emerald-700">
                  <span>Discount</span>
                  <span>-{formatBDT(inspectOrder.discount)}</span>
                </div>
              )}
              <div className="pt-1.5 border-t border-[#123B25]/15 flex justify-between font-semibold text-[#123B25]">
                <span>Total (incl. delivery {formatBDT(inspectOrder.deliveryCharge)})</span>
                <span className="font-mono">{formatBDT(inspectOrder.totalAmount)}</span>
              </div>
            </div>

            {/* Inline Order Notes */}
            <div className="space-y-2 border border-neutral-200 rounded-lg p-3">
              <label htmlFor="inspect-order-notes" className="block text-xs font-semibold text-[#123B25]">
                Internal Order Notes
              </label>
              <textarea
                id="inspect-order-notes"
                rows={2}
                value={inspectNotes}
                onChange={(e) => setInspectNotes(e.target.value)}
                placeholder="Packaging instructions, delivery timing, customer verification remarks..."
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    updateOrderNotes(inspectOrder.id, inspectNotes);
                    setInspectOrder((prev) => (prev ? { ...prev, orderNotes: inspectNotes } : null));
                  }}
                  className="px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
                >
                  Save Order Note
                </button>
              </div>
            </div>

            {/* Courier Dispatch, Tracking & Status Sync (Preserves manual controls; prevents duplicate bookings) */}
            <div className="border border-[#123B25]/20 bg-[#FAF7F0]/60 rounded-lg p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[#123B25]">Courier Dispatch &amp; Live Tracking</p>
                  <p className="text-[11px] text-neutral-600">
                    COD Amount to Collect (after verified advance):{' '}
                    <strong className="font-mono text-[#123B25]">
                      {formatBDT(getOrderRemainingCodAmount(inspectOrder))}
                    </strong>
                  </p>
                </div>
                {inspectOrder.courierMode && (
                  <span
                    className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${
                      inspectOrder.courierMode === 'live'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {inspectOrder.courierMode === 'live' ? 'LIVE COURIER' : 'SIMULATION'}
                  </span>
                )}
              </div>

              {!inspectOrder.courierTrackingId ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedDispatchCourier}
                    onChange={(e) => {
                      setSelectedDispatchCourier(e.target.value as CourierCarrier);
                      setCourierActionError('');
                    }}
                    aria-label="Select courier for order"
                    className="px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                  >
                    <option value="steadfast">Steadfast Courier</option>
                    <option value="pathao">Pathao Courier</option>
                    <option value="redx">REDX Logistics</option>
                    <option value="paperfly">Paperfly Express</option>
                  </select>
                  <button
                    type="button"
                    disabled={bookingCourier}
                    onClick={async () => {
                      setBookingCourier(true);
                      setCourierActionError('');
                      try {
                        const res = await bookCourierForOrder(
                          inspectOrder.id,
                          selectedDispatchCourier,
                          `${inspectOrder.upazila}, ${inspectOrder.district}`,
                          0.5,
                          inspectNotes
                        );
                        if (res.ok && res.trackingId) {
                          setInspectOrder((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  courierName: selectedDispatchCourier,
                                  courierTrackingId: res.trackingId,
                                  courierMode: res.mode,
                                  courierStatus:
                                    res.mode === 'live' ? 'Parcel Booked' : 'Parcel Booked (Simulation Mode)',
                                }
                              : null
                          );
                        } else if (!res.ok) {
                          setCourierActionError(res.message || 'Courier booking failed. Please retry.');
                        }
                      } finally {
                        setBookingCourier(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
                  >
                    <Truck className="w-3.5 h-3.5 text-[#DFC784]" />
                    <span>{bookingCourier ? 'Sending to Courier...' : 'Send to Courier'}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-neutral-200 rounded-lg p-2.5 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-[#123B25] uppercase">
                        {inspectOrder.courierName} ·{' '}
                        <span className="font-mono">{inspectOrder.courierTrackingId}</span>
                      </div>
                      <div className="text-[11px] text-neutral-600">
                        Status: <strong>{inspectOrder.courierStatus || 'Booked'}</strong>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {(() => {
                        const trackingUrl = buildCourierTrackingUrl(
                          inspectOrder.courierName,
                          inspectOrder.courierTrackingId
                        );
                        return trackingUrl ? (
                          <a
                            href={trackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-[11px] font-semibold hover:bg-emerald-100"
                          >
                            <span>Tracking Link</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : null;
                      })()}
                      <button
                        type="button"
                        disabled={syncingCourier}
                        onClick={async () => {
                          setSyncingCourier(true);
                          setCourierActionError('');
                          try {
                            const res = await syncCourierStatus(inspectOrder.id);
                            if (res.ok && res.status) {
                              setInspectOrder((prev) =>
                                prev ? { ...prev, courierStatus: res.status } : null
                              );
                            } else if (!res.ok) {
                              setCourierActionError(res.message || 'Could not sync courier delivery status.');
                            }
                          } finally {
                            setSyncingCourier(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#123B25] bg-white text-[#123B25] text-[11px] font-semibold hover:bg-[#FAF7F0] disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${syncingCourier ? 'animate-spin' : ''}`} />
                        <span>{syncingCourier ? 'Syncing...' : 'Sync Status'}</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] text-neutral-500">
                    Duplicate booking protection active: this order already has a consignment ID. Cancel the existing
                    shipment in Courier Dispatch before re-booking.
                  </p>
                </div>
              )}

              {courierActionError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 flex items-center justify-between gap-2">
                  <span>{courierActionError}</span>
                  <button
                    type="button"
                    onClick={() => setCourierActionError('')}
                    className="text-[11px] font-semibold underline shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>

            <ul className="space-y-3 text-xs">
              {inspectOrder.activityLog.map((log, i) => (
                <li key={i} className="pb-2 border-b border-neutral-100">
                  <div className="font-medium text-neutral-900">{log.action}</div>
                  {log.note && <div className="text-neutral-600">{log.note}</div>}
                  <div className="text-neutral-400 font-mono mt-0.5">
                    {log.timestamp.slice(0, 19).replace('T', ' ')} · {log.actor}
                  </div>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setInspectOrder(null)}
              className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Expanded Edit Order Modal */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveEdit} className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">
              Edit Order — {editingOrder.orderNumber}
            </h3>
            {editError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {editError}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Customer Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Mobile Number</label>
                <input
                  type="tel"
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">District</label>
                <input
                  type="text"
                  required
                  value={editDistrict}
                  onChange={(e) => setEditDistrict(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Upazila</label>
                <input
                  type="text"
                  required
                  value={editUpazila}
                  onChange={(e) => setEditUpazila(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-neutral-600 mb-1">Street Address</label>
              <textarea
                required
                rows={2}
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Delivery Charge (BDT)</label>
                <input
                  type="number"
                  min={0}
                  value={editDeliveryCharge}
                  onChange={(e) => setEditDeliveryCharge(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Discount (BDT)</label>
                <input
                  type="number"
                  min={0}
                  value={editDiscount}
                  onChange={(e) => setEditDiscount(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Order Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as OrderStatus)}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white capitalize"
                >
                  {ALL_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {formatOrderStatusLabel(s)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-neutral-600 mb-1">Order Notes</label>
              <textarea
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Internal staff instructions..."
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="bg-[#FAF7F0] border border-[#C5A34A]/35 rounded-lg px-3 py-2 text-xs flex justify-between font-mono">
              <span>Subtotal: {formatBDT(editingOrder.subtotal)}</span>
              <span className="font-semibold text-[#123B25]">
                Updated Total: {formatBDT(Math.max(0, editingOrder.subtotal + editDeliveryCharge - editDiscount))}
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg"
              >
                Save Order Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Order Confirmation Modal */}
      {deletingOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Order"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Delete Order Record?</h3>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Permanently remove order <strong className="font-mono">{deletingOrder.orderNumber}</strong> (
              {deletingOrder.customerName})? For standard cancellations with automatic stock restoration, change the
              order status to <strong>Cancelled</strong> instead.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingOrder(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteOrder(deletingOrder.id);
                  setDeletingOrder(null);
                }}
                className="px-4 py-2 bg-red-700 text-white text-xs font-medium rounded-lg hover:bg-red-800"
              >
                Delete Order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Order Tax Invoice Preview Modal */}
      {invoiceOrder && (
        <div
          onClick={() => setInvoiceOrder(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Invoice ${invoiceOrder.orderNumber}`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-2xl w-full p-7 shadow-2xl border border-[#C5A34A]/35 space-y-5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between pb-4 border-b border-[#123B25]/15">
              <div>
                <OrlivaLogo variant="dark" size="sm" />
                <p className="text-xs text-neutral-500 mt-1">
                  {storeSettings.invoiceSettings?.address || 'Gulshan Avenue, Dhaka 1212, Bangladesh'}
                </p>
              </div>
              <div className="text-right">
                <h3 className="font-serif text-2xl font-semibold text-[#123B25]">TAX INVOICE</h3>
                <p className="font-mono text-xs font-semibold">
                  {storeSettings.invoiceSettings?.invoicePrefix ? `${storeSettings.invoiceSettings.invoicePrefix}-` : ''}
                  {invoiceOrder.orderNumber}
                </p>
                <p className="text-xs text-neutral-500">{invoiceOrder.createdAt.slice(0, 10)}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <p className="font-semibold text-[#8C6D1F] mb-1">BILL &amp; SHIP TO</p>
                <p className="font-semibold text-sm text-[#123B25]">{invoiceOrder.customerName}</p>
                <p className="font-mono text-neutral-600">{invoiceOrder.phone}</p>
                <p className="text-neutral-700 mt-0.5">
                  {invoiceOrder.address}, {invoiceOrder.upazila}, {invoiceOrder.district}
                </p>
              </div>
              <div>
                <p className="font-semibold text-[#8C6D1F] mb-1">PAYMENT &amp; FULFILLMENT</p>
                <p className="capitalize">Method: {invoiceOrder.paymentMethod.replace('_', ' ')}</p>
                <p className="capitalize">Payment: {invoiceOrder.paymentStatus}</p>
                <p className="capitalize">Status: {invoiceOrder.status.replace(/_/g, ' ')}</p>
                {invoiceOrder.courierTrackingId && (
                  <p className="font-mono mt-0.5">
                    {invoiceOrder.courierName?.toUpperCase()}: {invoiceOrder.courierTrackingId}
                  </p>
                )}
              </div>
            </div>

            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#123B25]/15 text-left text-neutral-500 bg-[#FAF7F0]">
                  <th className="py-2 px-2">Item</th>
                  <th className="py-2 px-2 text-right">Qty</th>
                  <th className="py-2 px-2 text-right">Rate</th>
                  <th className="py-2 px-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {invoiceOrder.items.map((item) => (
                  <tr key={item.productId} className="border-b border-neutral-100">
                    <td className="py-2 px-2 font-medium text-neutral-900">{item.name}</td>
                    <td className="py-2 px-2 text-right">{item.quantity}</td>
                    <td className="py-2 px-2 text-right font-mono">{formatBDT(item.unitPrice)}</td>
                    <td className="py-2 px-2 text-right font-mono font-semibold text-[#123B25]">
                      {formatBDT(item.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="text-xs space-y-1 text-right tabular-nums">
              <p>Subtotal: {formatBDT(invoiceOrder.subtotal)}</p>
              {invoiceOrder.discount > 0 && (
                <p className="text-emerald-700">Discount: -{formatBDT(invoiceOrder.discount)}</p>
              )}
              <p>Delivery: {formatBDT(invoiceOrder.deliveryCharge)}</p>
              <p className="text-base font-semibold text-[#123B25] pt-1">
                Total Payable: {formatBDT(invoiceOrder.totalAmount)}
              </p>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-neutral-100 no-print">
              <button
                type="button"
                onClick={() => setInvoiceOrder(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg hover:bg-neutral-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadOrderInvoicePdf(invoiceOrder, storeSettings.invoiceSettings);
                  pushToast(`Downloaded invoice PDF for ${invoiceOrder.orderNumber}.`, 'success');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 border border-[#C5A34A] bg-[#FAF7F0] text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F0EBDD]"
              >
                <Download className="w-3.5 h-3.5 text-[#8C6D1F]" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const outcome = await printOrderInvoice(invoiceOrder, storeSettings.invoiceSettings);
                  if (outcome === 'downloaded_fallback') {
                    pushToast(
                      'Print dialog is blocked in this preview — downloaded PDF invoice instead.',
                      'info'
                    );
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
              >
                <Printer className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Print Invoice</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
