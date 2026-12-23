import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCourierDeliveryReport,
  exportCarrierPerformanceToCsv,
  exportCourierDeliveriesToCsv,
  getNextSimulationStatus,
  isSimulatedTrackingId,
  mapCourierStatusToOrderStatus,
} from './courierAutomation.ts';
import type { Order } from '../types/orliva.ts';

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: 'ord-1',
    orderNumber: 'ORL-20261213-1001',
    userId: 'u1',
    customerId: 'c1',
    customerName: 'Farhana Yasmin',
    phone: '01711223344',
    district: 'Dhaka',
    upazila: 'Gulshan',
    address: 'House 14, Road 71',
    deliveryMethod: 'inside_dhaka',
    paymentMethod: 'cod',
    paymentStatus: 'unpaid',
    status: 'shipped',
    subtotal: 2000,
    discount: 0,
    deliveryCharge: 70,
    totalAmount: 2070,
    cogsTotal: 1000,
    items: [],
    activityLog: [],
    createdAt: '2026-12-13T08:00:00.000Z',
    updatedAt: '2026-12-13T08:00:00.000Z',
    ...overrides,
  };
}

test('mapCourierStatusToOrderStatus maps carrier statuses across Pathao, Steadfast, REDX, Paperfly', () => {
  assert.equal(mapCourierStatusToOrderStatus('Delivered to Customer (Simulation Mode)'), 'delivered');
  assert.equal(mapCourierStatusToOrderStatus('delivered_approval_pending'), 'delivered');
  assert.equal(mapCourierStatusToOrderStatus('Returned to Merchant Hub (Simulation Mode)'), 'returned');
  assert.equal(mapCourierStatusToOrderStatus('delivery_failed'), 'returned');
  assert.equal(mapCourierStatusToOrderStatus('Shipment Cancelled'), 'cancelled');
  assert.equal(mapCourierStatusToOrderStatus('In Transit at Sorting Hub'), 'shipped');
  assert.equal(mapCourierStatusToOrderStatus('in_review'), 'shipped');
});

test('isSimulatedTrackingId accurately identifies simulation and demo tracking codes', () => {
  assert.equal(isSimulatedTrackingId('SF-SIM-123456', 'simulation'), true);
  assert.equal(isSimulatedTrackingId('PTH-DEMO-481209'), true);
  assert.equal(isSimulatedTrackingId('SF99887766', 'live'), false);
});

test('getNextSimulationStatus progresses stages cleanly and supports explicit delivered/returned outcomes', () => {
  const s1 = getNextSimulationStatus('Parcel Booked (Simulation Mode)', 'next');
  assert.match(s1.courierStatus, /Picked Up/);
  assert.equal(s1.mappedOrderStatus, 'shipped');

  const s2 = getNextSimulationStatus(s1.courierStatus, 'next');
  assert.match(s2.courierStatus, /In Transit/);

  const del = getNextSimulationStatus(s2.courierStatus, 'delivered');
  assert.equal(del.mappedOrderStatus, 'delivered');
  assert.match(del.courierStatus, /Simulation Mode/);

  const ret = getNextSimulationStatus(s2.courierStatus, 'returned');
  assert.equal(ret.mappedOrderStatus, 'returned');
  assert.match(ret.courierStatus, /Simulation Mode/);
});

test('buildCourierDeliveryReport computes live vs simulated counts, success rate, and COD totals per carrier', () => {
  const orders: Order[] = [
    makeOrder({
      id: 'o1',
      courierName: 'steadfast',
      courierTrackingId: 'SF-LIVE-100',
      courierMode: 'live',
      status: 'delivered',
      paymentMethod: 'cod',
      paymentStatus: 'paid',
      totalAmount: 3000,
      deliveryCharge: 60,
    }),
    makeOrder({
      id: 'o2',
      courierName: 'steadfast',
      courierTrackingId: 'SF-SIM-200',
      courierMode: 'simulation',
      status: 'returned',
      paymentMethod: 'cod',
      paymentStatus: 'unpaid',
      totalAmount: 1500,
      deliveryCharge: 110,
    }),
    makeOrder({
      id: 'o3',
      courierName: 'pathao',
      courierTrackingId: 'PTH-SIM-300',
      courierMode: 'simulation',
      status: 'shipped',
      paymentMethod: 'bkash',
      paymentStatus: 'paid',
      totalAmount: 2500,
      deliveryCharge: 70,
    }),
    makeOrder({
      id: 'o4',
      status: 'confirmed',
    }),
  ];

  const report = buildCourierDeliveryReport(orders);
  assert.equal(report.totalDispatched, 3);
  assert.equal(report.unbookedOrders, 1);
  assert.equal(report.liveParcels, 1);
  assert.equal(report.simulatedParcels, 2);
  assert.equal(report.delivered, 1);
  assert.equal(report.returned, 1);
  assert.equal(report.inTransit, 1);
  assert.equal(report.overallSuccessRate, 50);
  assert.equal(report.totalCodValue, 4500);
  assert.equal(report.codCollectedValue, 3000);

  const sf = report.byCarrier.find((r) => r.carrier === 'steadfast')!;
  assert.equal(sf.totalParcels, 2);
  assert.equal(sf.liveParcels, 1);
  assert.equal(sf.simulatedParcels, 1);
  assert.equal(sf.deliverySuccessRate, 50);
  assert.equal(sf.avgDeliveryCharge, 85);

  const deliveriesCsv = exportCourierDeliveriesToCsv(orders);
  assert.match(deliveriesCsv, /SF-LIVE-100,Live API/);
  assert.match(deliveriesCsv, /SF-SIM-200,Simulation Mode/);

  const perfCsv = exportCarrierPerformanceToCsv(report);
  assert.match(perfCsv, /Steadfast Courier,2,1,1,0,1,1,0,50,4500,3000,85/);
});
