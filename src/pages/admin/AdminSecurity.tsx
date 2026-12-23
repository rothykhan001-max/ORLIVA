import React, { useState } from 'react';
import { CloudUpload, Download, RotateCcw, Shield } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { AdminRole } from '../../types/orliva';

export const AdminSecurity: React.FC = () => {
  const {
    adminUsers,
    auditLogs,
    addAdminStaff,
    updateAdminStaffRole,
    firebaseUser,
    seedFirestoreCatalog,
    seedingCloud,
    resetDemoData,
    products,
    orders,
    customers,
    stockMovements,
    pushToast,
  } = useStore();

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<AdminRole>('order_manager');

  const handleAddStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.includes('@') || !displayName.trim()) return;
    addAdminStaff({ email, displayName, role });
    setEmail('');
    setDisplayName('');
  };

  const handleBackupDownload = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      brand: 'ORLIVA',
      products,
      orders,
      customers,
      stockMovements,
      adminUsers,
      auditLogs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orliva-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Downloaded encrypted-ready JSON database backup.');
  };

  return (
    <div className="space-y-6">
      {/* Cloud Sync & Backup Controls */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl font-semibold text-[#123B25]">
            Cloud Database Sync &amp; Regular Backups
          </h2>
          <p className="text-xs text-neutral-600 mt-1">
            Export full platform snapshots as JSON or sync the initial ORLIVA catalog to live Firebase Firestore when signed in as Super Admin.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleBackupDownload}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download JSON Backup</span>
          </button>
          <button
            type="button"
            disabled={seedingCloud || !firebaseUser}
            onClick={seedFirestoreCatalog}
            className="inline-flex items-center gap-1.5 px-4 py-2 border border-[#123B25]/25 text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F0EBDD] disabled:opacity-45"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            <span>{seedingCloud ? 'Syncing...' : 'Sync Catalog to Firestore'}</span>
          </button>
          <button
            type="button"
            onClick={resetDemoData}
            className="inline-flex items-center gap-1.5 px-4 py-2 border border-neutral-300 text-neutral-700 text-xs font-medium rounded-lg hover:bg-neutral-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Demo Data</span>
          </button>
        </div>
      </div>

      {/* RBAC Staff Management */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleAddStaff}
          className="lg:col-span-4 bg-white rounded-xl border border-neutral-200 p-6 space-y-4 h-fit"
        >
          <div className="flex items-center gap-2 text-[#123B25]">
            <Shield className="w-4 h-4" />
            <h3 className="font-serif text-xl font-semibold">Assign Admin Staff Role</h3>
          </div>
          <input
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Staff Full Name *"
            className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
          />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Google Email Address *"
            className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as AdminRole)}
            className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
          >
            <option value="order_manager">Order Manager</option>
            <option value="inventory_manager">Inventory Manager</option>
            <option value="accountant">Accountant</option>
            <option value="customer_support">Customer Support</option>
            <option value="super_admin">Super Admin</option>
          </select>
          <button
            type="submit"
            className="w-full py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
          >
            Add Staff Account
          </button>
        </form>

        <div className="lg:col-span-8 bg-white rounded-xl border border-neutral-200 overflow-x-auto">
          <div className="px-5 py-4 border-b border-neutral-200">
            <h3 className="font-serif text-xl font-semibold text-[#123B25]">Authorized Admin Team (RBAC)</h3>
          </div>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                <th className="py-3 px-4">Name &amp; Email</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {adminUsers.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-4">
                    <div className="font-medium text-neutral-900">{u.displayName}</div>
                    <div className="font-mono text-neutral-500">{u.email}</div>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={u.role}
                      onChange={(e) => updateAdminStaffRole(u.id, e.target.value as AdminRole, u.active)}
                      className="px-2 py-1 border border-neutral-300 rounded bg-white"
                    >
                      <option value="super_admin">Super Admin</option>
                      <option value="order_manager">Order Manager</option>
                      <option value="inventory_manager">Inventory Manager</option>
                      <option value="accountant">Accountant</option>
                      <option value="customer_support">Customer Support</option>
                    </select>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => updateAdminStaffRole(u.id, u.role, !u.active)}
                      className={`underline font-medium ${u.active ? 'text-emerald-700' : 'text-red-700'}`}
                    >
                      {u.active ? 'Active' : 'Suspended'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Immutable Security Audit Logs */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
        <div className="px-5 py-4 border-b border-neutral-200">
          <h3 className="font-serif text-xl font-semibold text-[#123B25]">Security &amp; Operations Audit Log</h3>
        </div>
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
              <th className="py-2.5 px-4">Timestamp</th>
              <th className="py-2.5 px-4">Actor &amp; Role</th>
              <th className="py-2.5 px-4">Action</th>
              <th className="py-2.5 px-4">Target</th>
              <th className="py-2.5 px-4">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {auditLogs.map((log) => (
              <tr key={log.id}>
                <td className="py-2.5 px-4 font-mono text-neutral-500">
                  {log.createdAt.slice(0, 19).replace('T', ' ')}
                </td>
                <td className="py-2.5 px-4">
                  <div className="font-medium">{log.actorEmail}</div>
                  <div className="text-neutral-400 uppercase text-[10px]">{log.actorRole.replace('_', ' ')}</div>
                </td>
                <td className="py-2.5 px-4 font-medium text-[#123B25]">{log.action}</td>
                <td className="py-2.5 px-4 font-mono text-neutral-500">
                  {log.targetCollection}/{log.targetId}
                </td>
                <td className="py-2.5 px-4 text-neutral-600">{log.details || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
