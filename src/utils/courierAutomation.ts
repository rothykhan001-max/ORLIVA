import type {
  CourierCarrier,
  CourierOperationalSettings,
  Customer,
  Order,
  OrderStatus,
} from '../types/orliva.ts';
import { normalizeBdPhone } from './commerce.ts';
import { getOrderRemainingCodAmount } from './manualPaymentEngine.ts';

export const COURIER_CARRIERS: CourierCarrier[] = ['pathao', 'steadfast', 'redx', 'paperfly'];

export const CARRIER_LABELS: Record<CourierCarrier, string> = {
  pathao: 'Pathao Courier',
  steadfast: 'Steadfast Courier',
  redx: 'REDX Logistics',
  paperfly: 'Paperfly Express',
};

export const DEFAULT_COURIER_SETTINGS: CourierOperationalSettings = {
  defaultCarrier: 'steadfast',
  pickupStoreName: 'ORLIVA Flagship Fulfillment Hub',
  pickupPhone: '01711000000',
  pickupAddress: 'House 24, Gulshan Avenue, Dhaka 1212',
  autoMarkCodPaidOnDelivery: true,
  autoRestoreStockOnReturn: true,
  carriers: {
    pathao: { enabled: true, defaultWeightKg: 0.5, storeIdLabel: 'Dhaka Gulshan Hub', defaultNote: 'ORLIVA Fragile Skincare' },
    steadfast: { enabled: true, defaultWeightKg: 0.5, storeIdLabel: 'ORLIVA Main Merchant', defaultNote: 'ORLIVA Cosmetics Parcel' },
    redx: { enabled: true, defaultWeightKg: 0.5, storeIdLabel: 'Gulshan-2 Pickup Point', defaultNote: 'Handle with care — glass bottles' },
    paperfly: { enabled: true, defaultWeightKg: 0.5, storeIdLabel: 'Dhaka North Dispatch', defaultNote: 'ORLIVA Beauty Parcel' },
  },
};

export const SIMULATION_STAGES = [
  'Parcel Booked (Simulation Mode)',
  'Picked Up by Rider (Simulation Mode)',
  'In Transit at Sorting Hub (Simulation Mode)',
  'Out for Delivery (Simulation Mode)',
  'Delivered to Customer (Simulation Mode)',
] as const;

export function isSimulatedTrackingId(trackingId?: string, courierMode?: 'live' | 'demo' | 'simulation'): boolean {
  if (courierMode === 'demo' || courierMode === 'simulation') return true;
  if (!trackingId) return false;
  const upper = trackingId.toUpperCase();
  return upper.includes('-SIM-') || upper.includes('-DEMO-');
}

/**
 * Maps raw status strings returned by Pathao, Steadfast, REDX, Paperfly, or Simulation Mode
 * into canonical ORLIVA OrderStatus values.
 */
export function mapCourierStatusToOrderStatus(rawStatus: string): OrderStatus | null {
  const s = rawStatus.trim().toLowerCase();
  if (!s) return null;

  if (s.includes('return') || s.includes('rto') || s.includes('delivery_failed') || s.includes('failed_delivery')) {
    return 'returned';
  }
  if (s.includes('cancel')) {
    return 'cancelled';
  }
  if (
    s.includes('delivered') ||
    s === 'partial_delivered' ||
    s === 'delivered_approval_pending' ||
    s === 'delivered_to_customer'
  ) {
    return 'delivered';
  }
  if (
    s.includes('pickup') ||
    s.includes('picked') ||
    s.includes('transit') ||
    s.includes('out for delivery') ||
    s.includes('shipped') ||
    s.includes('booked') ||
    s.includes('in_review') ||
    s.includes('pending') ||
    s.includes('assigned')
  ) {
    return 'shipped';
  }
  return null;
}

/**
 * Computes the next lifecycle stage for clearly labelled Simulation Mode parcels.
 */
export function getNextSimulationStatus(
  currentCourierStatus?: string,
  outcome: 'next' | 'delivered' | 'returned' = 'next'
): { courierStatus: string; mappedOrderStatus: OrderStatus } {
  if (outcome === 'delivered') {
    return {
      courierStatus: 'Delivered to Customer (Simulation Mode)',
      mappedOrderStatus: 'delivered',
    };
  }
  if (outcome === 'returned') {
    return {
      courierStatus: 'Returned to Merchant Hub (Simulation Mode)',
      mappedOrderStatus: 'returned',
    };
  }

  const normalized = (currentCourierStatus || '').toLowerCase();
  let nextIdx = 0;
  if (normalized.includes('booked') || normalized.includes('created')) nextIdx = 1;
  else if (normalized.includes('picked up')) nextIdx = 2;
  else if (normalized.includes('in transit')) nextIdx = 3;
  else if (normalized.includes('out for delivery') || normalized.includes('delivered')) nextIdx = 4;

  const nextLabel = SIMULATION_STAGES[nextIdx];
  const mapped = mapCourierStatusToOrderStatus(nextLabel) || 'shipped';
  return { courierStatus: nextLabel, mappedOrderStatus: mapped };
}

export interface CarrierPerformanceRow {
  carrier: CourierCarrier;
  name: string;
  totalParcels: number;
  liveParcels: number;
  simulatedParcels: number;
  inTransit: number;
  delivered: number;
  returned: number;
  cancelled: number;
  deliverySuccessRate: number;
  codHandled: number;
  codCollected: number;
  avgDeliveryCharge: number;
}

export interface CourierDeliveryReport {
  totalDispatched: number;
  unbookedOrders: number;
  liveParcels: number;
  simulatedParcels: number;
  inTransit: number;
  delivered: number;
  returned: number;
  cancelled: number;
  overallSuccessRate: number;
  totalCodValue: number;
  codCollectedValue: number;
  byCarrier: CarrierPerformanceRow[];
}

export function buildCourierDeliveryReport(orders: Order[]): CourierDeliveryReport {
  const dispatched = orders.filter((o) => Boolean(o.courierTrackingId && o.courierName));
  const unbookedOrders = orders.filter(
    (o) => !o.courierTrackingId && o.status !== 'cancelled' && o.status !== 'returned' && o.status !== 'delivered'
  ).length;

  let liveParcels = 0;
  let simulatedParcels = 0;
  let inTransit = 0;
  let delivered = 0;
  let returned = 0;
  let cancelled = 0;
  let totalCodValue = 0;
  let codCollectedValue = 0;

  const carrierBuckets = new Map<
    CourierCarrier,
    {
      totalParcels: number;
      liveParcels: number;
      simulatedParcels: number;
      inTransit: number;
      delivered: number;
      returned: number;
      cancelled: number;
      codHandled: number;
      codCollected: number;
      totalCharge: number;
    }
  >();

  for (const c of COURIER_CARRIERS) {
    carrierBuckets.set(c, {
      totalParcels: 0,
      liveParcels: 0,
      simulatedParcels: 0,
      inTransit: 0,
      delivered: 0,
      returned: 0,
      cancelled: 0,
      codHandled: 0,
      codCollected: 0,
      totalCharge: 0,
    });
  }

  for (const order of dispatched) {
    const carrier = order.courierName as CourierCarrier;
    const bucket = carrierBuckets.get(carrier);
    if (!bucket) continue;

    const simulated = isSimulatedTrackingId(order.courierTrackingId, order.courierMode);
    bucket.totalParcels += 1;
    bucket.totalCharge += order.deliveryCharge;
    if (simulated) {
      simulatedParcels += 1;
      bucket.simulatedParcels += 1;
    } else {
      liveParcels += 1;
      bucket.liveParcels += 1;
    }

    if (order.status === 'delivered') {
      delivered += 1;
      bucket.delivered += 1;
    } else if (order.status === 'returned') {
      returned += 1;
      bucket.returned += 1;
    } else if (order.status === 'cancelled') {
      cancelled += 1;
      bucket.cancelled += 1;
    } else {
      inTransit += 1;
      bucket.inTransit += 1;
    }

    if (order.paymentMethod === 'cod') {
      const codDue = getOrderRemainingCodAmount(order);
      const codBaseline =
        order.paymentStatus === 'paid' && typeof order.advancePaidAmount === 'number' && order.advancePaidAmount > 0
          ? Math.max(0, order.totalAmount - order.advancePaidAmount)
          : order.paymentStatus === 'paid'
            ? order.totalAmount
            : codDue;
      totalCodValue += codBaseline;
      bucket.codHandled += codBaseline;
      if (order.paymentStatus === 'paid' || order.status === 'delivered') {
        codCollectedValue += codBaseline;
        bucket.codCollected += codBaseline;
      }
    }
  }

  const byCarrier: CarrierPerformanceRow[] = COURIER_CARRIERS.map((carrier) => {
    const b = carrierBuckets.get(carrier)!;
    const terminal = b.delivered + b.returned + b.cancelled;
    return {
      carrier,
      name: CARRIER_LABELS[carrier],
      totalParcels: b.totalParcels,
      liveParcels: b.liveParcels,
      simulatedParcels: b.simulatedParcels,
      inTransit: b.inTransit,
      delivered: b.delivered,
      returned: b.returned,
      cancelled: b.cancelled,
      deliverySuccessRate: terminal > 0 ? Math.round((b.delivered / terminal) * 100) : 0,
      codHandled: b.codHandled,
      codCollected: b.codCollected,
      avgDeliveryCharge: b.totalParcels > 0 ? Math.round(b.totalCharge / b.totalParcels) : 0,
    };
  });

  const overallTerminal = delivered + returned + cancelled;
  return {
    totalDispatched: dispatched.length,
    unbookedOrders,
    liveParcels,
    simulatedParcels,
    inTransit,
    delivered,
    returned,
    cancelled,
    overallSuccessRate: overallTerminal > 0 ? Math.round((delivered / overallTerminal) * 100) : 0,
    totalCodValue,
    codCollectedValue,
    byCarrier,
  };
}

export function findCustomerForOrder(order: Order, customers: Customer[]): Customer | undefined {
  const norm = normalizeBdPhone(order.phone);
  return customers.find((c) => c.id === order.customerId || normalizeBdPhone(c.phone) === norm);
}

function csvCell(val: string | number | boolean | undefined | null): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCourierDeliveriesToCsv(orders: Order[]): string {
  const headers = [
    'Order Number',
    'Order Date',
    'Customer Name',
    'Phone',
    'District',
    'Upazila',
    'Carrier',
    'Tracking ID',
    'Dispatch Mode',
    'Courier Status',
    'Order Status',
    'Payment Method',
    'Payment Status',
    'COD Amount (BDT)',
    'Delivery Charge (BDT)',
  ];
  const dispatched = orders.filter((o) => Boolean(o.courierTrackingId));
  const rows = dispatched.map((o) => [
    o.orderNumber,
    o.createdAt.slice(0, 10),
    o.customerName,
    o.phone,
    o.district,
    o.upazila,
    o.courierName ? CARRIER_LABELS[o.courierName] : '',
    o.courierTrackingId || '',
    isSimulatedTrackingId(o.courierTrackingId, o.courierMode) ? 'Simulation Mode' : 'Live API',
    o.courierStatus || '',
    o.status,
    o.paymentMethod,
    o.paymentStatus,
    getOrderRemainingCodAmount(o),
    o.deliveryCharge,
  ]);
  return [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n');
}

export function exportCarrierPerformanceToCsv(report: CourierDeliveryReport): string {
  const headers = [
    'Carrier',
    'Total Parcels',
    'Live API Parcels',
    'Simulated Parcels',
    'In Transit',
    'Delivered',
    'Returned',
    'Cancelled',
    'Delivery Success Rate (%)',
    'COD Handled (BDT)',
    'COD Collected (BDT)',
    'Avg Delivery Charge (BDT)',
  ];
  const rows = report.byCarrier.map((row) => [
    row.name,
    row.totalParcels,
    row.liveParcels,
    row.simulatedParcels,
    row.inTransit,
    row.delivered,
    row.returned,
    row.cancelled,
    row.deliverySuccessRate,
    row.codHandled,
    row.codCollected,
    row.avgDeliveryCharge,
  ]);
  return [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n');
}
