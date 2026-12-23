import type { AdminPermission } from '../../types/orliva';

export type AdminModuleId =
  | 'dashboard'
  | 'products'
  | 'categories'
  | 'orders'
  | 'inventory'
  | 'payments'
  | 'couriers'
  | 'customers'
  | 'marketing'
  | 'notifications'
  | 'reports'
  | 'expenses'
  | 'website'
  | 'landing_page'
  | 'settings'
  | 'verification';

export interface AdminSubmenuConfig {
  id: string;
  label: string;
}

export interface AdminModuleConfig {
  id: AdminModuleId;
  label: string;
  permission: AdminPermission;
  badgeType?: 'orders' | 'payments' | 'low_stock' | 'notifications';
  submenus: AdminSubmenuConfig[];
}

export const ADMIN_15_MODULES: AdminModuleConfig[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    permission: 'view_dashboard',
    submenus: [
      { id: 'overview', label: 'Overview' },
      { id: 'analytics', label: 'Analytics' },
      { id: 'recent_orders', label: 'Recent Orders' },
      { id: 'low_stock', label: 'Low Stock Alerts' },
    ],
  },
  {
    id: 'products',
    label: 'Product Management',
    permission: 'manage_inventory',
    submenus: [
      { id: 'all', label: 'All Products' },
      { id: 'add', label: 'Add Product' },
      { id: 'featured', label: 'Featured Products' },
      { id: 'best_selling', label: 'Best Selling Products' },
      { id: 'new_arrivals', label: 'New Arrivals' },
      { id: 'out_of_stock', label: 'Out of Stock Products' },
      { id: 'ai_assistant', label: 'AI Product Assistant' },
    ],
  },
  {
    id: 'categories',
    label: 'Category Management',
    permission: 'manage_inventory',
    submenus: [
      { id: 'all', label: 'All Categories' },
      { id: 'add', label: 'Add Category / Edit Category' },
      { id: 'subcategories', label: 'Subcategory Management' },
      { id: 'homepage', label: 'Category Display & Order' },
    ],
  },
  {
    id: 'orders',
    label: 'Order Management',
    permission: 'manage_orders',
    badgeType: 'orders',
    submenus: [
      { id: 'all', label: 'All Orders' },
      { id: 'new', label: 'New Orders' },
      { id: 'pending', label: 'Pending Orders' },
      { id: 'payment_verification', label: 'Payment Verification' },
      { id: 'confirmed', label: 'Confirmed Orders' },
      { id: 'processing', label: 'Processing Orders' },
      { id: 'ready_to_ship', label: 'Ready to Ship' },
      { id: 'shipped', label: 'Shipped Orders' },
      { id: 'delivered', label: 'Delivered Orders' },
      { id: 'cancelled', label: 'Cancelled Orders' },
      { id: 'returned', label: 'Returned Orders' },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory Management',
    permission: 'manage_inventory',
    badgeType: 'low_stock',
    submenus: [
      { id: 'current_stock', label: 'Current Stock' },
      { id: 'stock_in', label: 'Stock In' },
      { id: 'stock_out', label: 'Stock Out' },
      { id: 'adjustment', label: 'Stock Adjustment' },
      { id: 'low_stock', label: 'Low Stock Alert' },
      { id: 'out_of_stock', label: 'Out of Stock Alert' },
      { id: 'reconciliation', label: 'Physical Warehouse Reconciliation' },
      { id: 'purchase_history', label: 'Purchase History' },
      { id: 'suppliers', label: 'Supplier Management' },
      { id: 'movement_history', label: 'Stock Movement History' },
      { id: 'stock_report', label: 'Product-wise Stock Report' },
    ],
  },
  {
    id: 'payments',
    label: 'Payment Management',
    permission: 'manage_accounting',
    badgeType: 'payments',
    submenus: [
      { id: 'bkash', label: 'bKash Payment' },
      { id: 'nagad', label: 'Nagad Payment' },
      { id: 'cod', label: 'Cash on Delivery' },
      { id: 'verification', label: 'Payment Verification' },
      { id: 'trx_verification', label: 'Transaction ID Verification' },
      { id: 'history', label: 'Payment History' },
      { id: 'advance', label: 'Advance Payment Records' },
      { id: 'due', label: 'Due Payment' },
      { id: 'refund', label: 'Refund Management' },
      { id: 'settings', label: 'Payment Settings' },
    ],
  },
  {
    id: 'couriers',
    label: 'Courier Management',
    permission: 'manage_couriers',
    submenus: [
      { id: 'steadfast', label: 'Steadfast Courier Integration' },
      { id: 'create_consignment', label: 'Create Consignment' },
      { id: 'tracking', label: 'Consignment ID Tracking' },
      { id: 'delivery_sync', label: 'Delivery Status Sync' },
      { id: 'delivery_charges', label: 'Delivery Charge Management' },
      { id: 'cod_records', label: 'Courier Payment / COD Records' },
      { id: 'success_report', label: 'Successful Delivery Report' },
      { id: 'returns', label: 'Return Parcel Management' },
      { id: 'api_settings', label: 'Courier API Settings' },
    ],
  },
  {
    id: 'customers',
    label: 'Customer Management',
    permission: 'manage_customers',
    submenus: [
      { id: 'all', label: 'All Customers' },
      { id: 'blocked', label: 'Blocked Customers' },
      { id: 'profile', label: 'Customer Profile' },
      { id: 'order_history', label: 'Order History' },
      { id: 'notes', label: 'Customer Notes' },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing Management',
    permission: 'manage_marketing',
    submenus: [
      { id: 'coupons', label: 'Coupon Management' },
      { id: 'discounts', label: 'Discount Offers' },
      { id: 'flash_sale', label: 'Flash Sale' },
      { id: 'promo_banner', label: 'Promotional Banner' },
      { id: 'homepage_campaign', label: 'Homepage Campaign' },
      { id: 'featured', label: 'Featured Products' },
      { id: 'best_sellers', label: 'Best Seller Section' },
      { id: 'new_arrivals', label: 'New Arrival Section' },
      { id: 'free_delivery', label: 'Free Delivery Campaign' },
      { id: 'newsletter', label: 'Newsletter Management' },
    ],
  },
  {
    id: 'notifications',
    label: 'Notification Management',
    permission: 'manage_notifications',
    badgeType: 'notifications',
    submenus: [
      { id: 'center', label: 'Notification Center & Alerts' },
      { id: 'new_order', label: 'New Order Notification' },
      { id: 'new_customer', label: 'New Customer Notification' },
      { id: 'payment_received', label: 'Payment Received Notification' },
      { id: 'payment_verification', label: 'Payment Verification Notification' },
      { id: 'low_stock', label: 'Low Stock Alert Notification' },
      { id: 'cancelled_order', label: 'Cancelled Order Notification' },
      { id: 'delivered_order', label: 'Delivered Order Notification' },
      { id: 'logs', label: 'Notification Logs & History' },
    ],
  },
  {
    id: 'reports',
    label: 'Reports & Analytics',
    permission: 'manage_reports',
    submenus: [
      { id: 'daily_sales', label: 'Daily Sales Report' },
      { id: 'weekly_sales', label: 'Weekly Sales Report' },
      { id: 'monthly_sales', label: 'Monthly Sales Report' },
      { id: 'yearly_sales', label: 'Yearly Sales Report' },
      { id: 'product_sales', label: 'Product Sales Report' },
      { id: 'best_selling', label: 'Best Selling Products' },
      { id: 'profit_loss', label: 'Profit & Loss Report' },
      { id: 'expense_report', label: 'Expense Report' },
      { id: 'payment_report', label: 'Payment Report' },
      { id: 'courier_report', label: 'Courier Report' },
      { id: 'cancelled_report', label: 'Cancelled Orders Report' },
      { id: 'return_report', label: 'Return Orders Report' },
    ],
  },
  {
    id: 'expenses',
    label: 'Expense Management',
    permission: 'manage_accounting',
    submenus: [
      { id: 'all', label: 'All Expenses' },
      { id: 'product_purchase', label: 'Product Purchase Expense' },
      { id: 'courier', label: 'Courier Expense' },
      { id: 'packaging', label: 'Packaging Expense' },
      { id: 'advertising', label: 'Marketing / Ads Expense' },
      { id: 'other', label: 'Other Expenses' },
      { id: 'supplier_payments', label: 'Supplier Payments' },
      { id: 'categories', label: 'Expense Categories' },
      { id: 'monthly_report', label: 'Monthly Expense Report' },
      { id: 'net_profit', label: 'Net Profit Calculation' },
    ],
  },
  {
    id: 'website',
    label: 'Website Management',
    permission: 'manage_website',
    submenus: [
      { id: 'homepage', label: 'Homepage Management' },
      { id: 'branding', label: 'Logo & Favicon Upload' },
      { id: 'slider', label: 'Slider / Banner' },
      { id: 'about', label: 'About Us' },
      { id: 'contact', label: 'Contact Us' },
      { id: 'privacy', label: 'Privacy Policy' },
      { id: 'terms', label: 'Terms & Conditions' },
      { id: 'refund_policy', label: 'Return & Refund Policy' },
      { id: 'faq', label: 'FAQ Management' },
      { id: 'footer', label: 'Footer Management' },
      { id: 'social', label: 'Social Media Links' },
      { id: 'floating_contact', label: 'Floating Contact Button' },
      { id: 'seo', label: 'Website SEO Settings' },
    ],
  },
  {
    id: 'landing_page',
    label: 'Landing Page Management',
    permission: 'manage_landing_page',
    submenus: [
      { id: 'overview', label: 'Landing Page Overview' },
      { id: 'editor', label: 'Landing Page Editor' },
      { id: 'hero', label: 'Hero Section Management' },
      { id: 'banners', label: 'Banner Management' },
      { id: 'sections', label: 'Content Section Management' },
      { id: 'featured', label: 'Featured Product Sections' },
      { id: 'categories', label: 'Category Display Sections' },
      { id: 'promo', label: 'Promotional Sections' },
      { id: 'cta', label: 'Call-to-Action Management' },
      { id: 'faq', label: 'FAQ Section' },
      { id: 'seo', label: 'SEO Settings' },
      { id: 'preview', label: 'Landing Page Preview' },
      { id: 'publish', label: 'Publish / Unpublish' },
      { id: 'settings', label: 'Landing Page Settings' },
    ],
  },
  {
    id: 'settings',
    label: 'Admin Settings',
    permission: 'manage_settings_credentials',
    submenus: [
      { id: 'account_security', label: 'Account & Security' },
      { id: 'profile', label: 'Admin Profile' },
      { id: 'change_password', label: 'Change Password' },
      { id: 'admins', label: 'Admin Management' },
      { id: 'rbac', label: 'Role & Permission' },
      { id: 'website', label: 'Website Settings' },
      { id: 'currency', label: 'Currency Settings' },
      { id: 'delivery_charges', label: 'Delivery Charge Settings' },
      { id: 'payment_gateway', label: 'Payment Gateway Settings' },
      { id: 'courier_api', label: 'Courier API Settings' },
      { id: 'telegram_api', label: 'Telegram API Settings' },
      { id: 'gemini_ai', label: 'Gemini AI Configuration' },
      { id: 'invoice', label: 'Invoice Settings' },
      { id: 'backup_restore', label: 'Backup & Restore' },
      { id: 'activity_logs', label: 'Activity Logs' },
      { id: 'login_history', label: 'Login History' },
    ],
  },
];
