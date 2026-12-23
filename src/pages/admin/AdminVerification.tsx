import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Download,
  Flag,
  Printer,
  QrCode,
  ScanLine,
  Search,
  Trash2,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { VerificationCode } from '../../types/orliva';
import { downloadCsvFile, exportVerificationCodesToCsv } from '../../utils/commerce';
import { downloadQrLabelSheetPdf, printQrLabelSheet } from '../../utils/printDocument';

export const AdminVerification: React.FC = () => {
  const {
    products,
    verificationCodes,
    activeAdminRole,
    generateVerificationCodes,
    verifyProductCode,
    toggleVerificationFlag,
    deleteVerificationCode,
    pushToast,
  } = useStore();

  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id || '');
  const [batchNumber, setBatchNumber] = useState(products[0]?.batchNumber || 'ORL-B2612');
  const [count, setCount] = useState(5);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [showPrintSheet, setShowPrintSheet] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unused' | 'verified' | 'suspicious'>('all');
  const [productFilter, setProductFilter] = useState<string>('all');

  // Test Scan Result Banner & Delete Confirmation Modal
  const [lastTestScan, setLastTestScan] = useState<{ code: string; status: string; message: string } | null>(null);
  const [deletingCode, setDeletingCode] = useState<VerificationCode | null>(null);

  const filteredCodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return verificationCodes.filter((c) => {
      if (productFilter !== 'all' && c.productId !== productFilter) return false;
      if (statusFilter === 'unused' && (c.scanCount > 0 || c.flaggedSuspicious)) return false;
      if (statusFilter === 'verified' && !(c.scanCount === 1 && !c.flaggedSuspicious)) return false;
      if (statusFilter === 'suspicious' && !c.flaggedSuspicious) return false;
      if (q) {
        return (
          c.code.toLowerCase().includes(q) ||
          c.productName.toLowerCase().includes(q) ||
          c.sku.toLowerCase().includes(q) ||
          c.batchNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [verificationCodes, productFilter, statusFilter, searchQuery]);

  // Generate real scannable QR data URLs for displayed verification codes
  useEffect(() => {
    let active = true;
    const buildQrs = async () => {
      const origin = window.location.origin;
      const entries: Record<string, string> = {};
      for (const item of verificationCodes.slice(0, 32)) {
        try {
          entries[item.code] = await QRCode.toDataURL(`${origin}/verify-product?code=${encodeURIComponent(item.code)}`, {
            width: 140,
            margin: 1,
            color: { dark: '#123B25', light: '#FFFFFF' },
          });
        } catch {
          // Ignore single QR error
        }
      }
      if (active) setQrMap(entries);
    };
    buildQrs();
    return () => {
      active = false;
    };
  }, [verificationCodes]);

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    generateVerificationCodes(selectedProductId, batchNumber, count);
  };

  const handleTestScan = async (code: string) => {
    const res = await verifyProductCode(code);
    setLastTestScan({ code, status: res.status, message: res.message });
    pushToast(`Test scan recorded for ${code} (${res.status.replace('_', ' ')}).`, 'info');
  };

  const suspiciousCount = verificationCodes.filter((c) => c.flaggedSuspicious).length;

  return (
    <div className="space-y-6">
      {/* Bulk Serial & QR Generator */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-[#123B25]">
              Generate Unique Product Verification QR Codes
            </h2>
            <p className="text-xs text-neutral-600 mt-0.5">
              Each code links to a product SKU and batch in ORLIVA’s sales registration registry.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPrintSheet((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 border border-[#123B25]/25 text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F0EBDD]"
          >
            <Printer className="w-4 h-4" />
            <span>{showPrintSheet ? 'Hide Printable Labels' : 'Printable QR Label Sheet'}</span>
          </button>
        </div>

        <form onSubmit={handleGenerate} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-5">
            <label htmlFor="qr-prod" className="block text-xs font-medium text-neutral-700 mb-1">
              Product
            </label>
            <select
              id="qr-prod"
              value={selectedProductId}
              onChange={(e) => {
                setSelectedProductId(e.target.value);
                const found = products.find((p) => p.id === e.target.value);
                if (found) setBatchNumber(found.batchNumber);
              }}
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="qr-batch" className="block text-xs font-medium text-neutral-700 mb-1">
              Batch Number
            </label>
            <input
              id="qr-batch"
              type="text"
              required
              value={batchNumber}
              onChange={(e) => setBatchNumber(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="qr-count" className="block text-xs font-medium text-neutral-700 mb-1">
              Quantity (1–50)
            </label>
            <input
              id="qr-count"
              type="number"
              min={1}
              max={50}
              required
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
            >
              <QrCode className="w-4 h-4" />
              <span>Generate</span>
            </button>
          </div>
        </form>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Total Registered Codes</p>
          <p className="text-2xl font-mono font-semibold text-[#123B25] mt-1">{verificationCodes.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Scanned at Least Once</p>
          <p className="text-2xl font-mono font-semibold text-emerald-700 mt-1">
            {verificationCodes.filter((c) => c.scanCount > 0).length}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Duplicate / Suspicious Flags</p>
          <p className="text-2xl font-mono font-semibold text-amber-700 mt-1">{suspiciousCount}</p>
        </div>
      </div>

      {/* Test Scan Result Feedback */}
      {lastTestScan && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
            lastTestScan.status === 'verified_first'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div>
            <strong className="font-mono">{lastTestScan.code}</strong>: {lastTestScan.message}
          </div>
          <button
            type="button"
            onClick={() => setLastTestScan(null)}
            className="text-xs underline font-medium"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Printable QR Label Sheet */}
      {showPrintSheet && (
        <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <h3 className="font-serif text-xl font-semibold text-[#123B25]">Printable ORLIVA Authenticity Labels</h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  downloadQrLabelSheetPdf(filteredCodes.slice(0, 12), qrMap);
                  pushToast('Downloaded QR authenticity label sheet PDF.', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 border border-[#C5A34A] bg-[#FAF7F0] text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F0EBDD]"
              >
                <Download className="w-3.5 h-3.5 text-[#8C6D1F]" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const outcome = await printQrLabelSheet(filteredCodes.slice(0, 12), qrMap);
                  if (outcome === 'downloaded_fallback') {
                    pushToast(
                      'Print dialog is blocked in this preview — downloaded PDF QR label sheet instead.',
                      'info'
                    );
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
              >
                <Printer className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Print Label Sheet</span>
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {filteredCodes.slice(0, 12).map((item) => (
              <div
                key={item.id}
                className="border border-dashed border-[#123B25]/35 rounded-lg p-3 text-center space-y-1.5"
              >
                <p className="font-serif text-xs font-semibold tracking-widest text-[#123B25]">ORLIVA VERIFY</p>
                {qrMap[item.code] && (
                  <img src={qrMap[item.code]} alt={`QR for ${item.code}`} className="w-24 h-24 mx-auto" />
                )}
                <p className="font-mono text-[10px] font-semibold text-[#123B25]">{item.code}</p>
                <p className="text-[10px] text-neutral-600 truncate">{item.productName}</p>
                <p className="text-[9px] text-neutral-400">Batch: {item.batchNumber}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Registry Search, Audit Filters & CSV Export */}
      <div className="bg-white rounded-xl border border-neutral-200 p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div className="md:col-span-4 relative">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search serial code, SKU, or batch..."
            aria-label="Search verification codes"
            className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          aria-label="Filter codes by audit status"
          className="md:col-span-3 px-3 py-2 text-xs border border-neutral-300 rounded-lg"
        >
          <option value="all">All Audit Statuses</option>
          <option value="unused">Unused Seal</option>
          <option value="verified">Verified Once</option>
          <option value="suspicious">Duplicate / Suspicious</option>
        </select>
        <select
          value={productFilter}
          onChange={(e) => setProductFilter(e.target.value)}
          aria-label="Filter codes by product"
          className="md:col-span-3 px-3 py-2 text-xs border border-neutral-300 rounded-lg"
        >
          <option value="all">All Products</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            downloadCsvFile(
              exportVerificationCodesToCsv(filteredCodes),
              `orliva-verification-registry-${new Date().toISOString().slice(0, 10)}.csv`
            );
            pushToast(`Exported ${filteredCodes.length} authenticity serials to CSV.`, 'success');
          }}
          className="md:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-[#DFC784]" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Verification Registry Table */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
        <table className="w-full text-sm text-left border-collapse">
          <thead>
            <tr className="border-b border-neutral-200 text-xs text-neutral-500 bg-neutral-50">
              <th className="py-3 px-4">QR</th>
              <th className="py-3 px-4">Serial Code</th>
              <th className="py-3 px-4">Product &amp; SKU</th>
              <th className="py-3 px-4">Batch</th>
              <th className="py-3 px-4 text-right">Scans</th>
              <th className="py-3 px-4">Last Scanned</th>
              <th className="py-3 px-4">Audit Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 tabular-nums">
            {filteredCodes.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 px-4 text-center text-xs text-neutral-500">
                  No authenticity serial codes match the current filters.
                </td>
              </tr>
            ) : (
              filteredCodes.map((c) => (
                <tr key={c.id}>
                  <td className="py-2.5 px-4">
                    {qrMap[c.code] ? (
                      <img src={qrMap[c.code]} alt="" className="w-10 h-10 border border-neutral-200 rounded" />
                    ) : (
                      <QrCode className="w-6 h-6 text-neutral-400" />
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs font-semibold text-[#123B25]">{c.code}</td>
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-neutral-900">{c.productName}</div>
                    <div className="text-xs font-mono text-neutral-400">{c.sku}</div>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs">{c.batchNumber}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold">{c.scanCount}</td>
                  <td className="py-2.5 px-4 text-xs font-mono text-neutral-500">
                    {c.lastScannedAt ? c.lastScannedAt.slice(0, 16).replace('T', ' ') : 'Never'}
                  </td>
                  <td className="py-2.5 px-4 text-xs">
                    {c.flaggedSuspicious ? (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Duplicate / Suspicious
                      </span>
                    ) : c.scanCount === 1 ? (
                      <span className="text-emerald-700 font-medium">Verified Once</span>
                    ) : (
                      <span className="text-neutral-500">Unused Seal</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleTestScan(c.code)}
                      title="Simulate verification scan"
                      aria-label={`Test verify ${c.code}`}
                      className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                    >
                      <ScanLine className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleVerificationFlag(c.id)}
                      title={c.flaggedSuspicious ? 'Clear suspicious flag' : 'Flag as suspicious'}
                      aria-label={`Toggle suspicious flag for ${c.code}`}
                      className={`p-1.5 ${
                        c.flaggedSuspicious ? 'text-amber-700 hover:text-neutral-600' : 'text-neutral-400 hover:text-amber-700'
                      }`}
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                    {activeAdminRole === 'super_admin' && (
                      <button
                        type="button"
                        onClick={() => setDeletingCode(c)}
                        aria-label={`Delete code ${c.code}`}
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
      </div>

      {/* Delete Verification Code Confirmation Modal */}
      {deletingCode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Verification Code"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Delete Verification Code?</h3>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Permanently revoke serial <strong className="font-mono">{deletingCode.code}</strong> (
              {deletingCode.productName}) from the authenticity registry? Customers scanning this code will see an
              unrecognized warning.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingCode(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteVerificationCode(deletingCode.id);
                  setDeletingCode(null);
                }}
                className="px-4 py-2 bg-red-700 text-white text-xs font-medium rounded-lg hover:bg-red-800"
              >
                Delete Code
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
