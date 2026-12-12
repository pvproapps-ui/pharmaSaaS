import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Building2, Pill, Users, Truck, ShoppingCart,
  PackageOpen, UserCog, BarChart3, Settings, ChevronDown,
  AlertTriangle, ClipboardList, ClipboardCheck, LogOut, Activity, DollarSign, X, Package,
  SlidersHorizontal, Package2, ShieldCheck, CalendarClock, BookOpenCheck, ArrowRightLeft, Brain, Sparkles, CreditCard, HeartHandshake, Library,
  UsersRound,
} from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { useState } from 'react';
import { getInitials } from '@/lib/utils';
import { useSubscription } from '@/hooks/useSubscription';

// ── Sidebar color tokens ─────────────────────────────────────────────
const S = {
  bgTop: '#4A3FB5',        // deep indigo-purple top
  bgBottom: '#2D2680',     // darker navy-purple bottom
  hover: 'rgba(255,255,255,0.09)',
  active: 'rgba(255,255,255,0.16)',
  activeBorder: '#a78bfa', // soft violet
  text: 'rgba(255,255,255,0.75)',
  textActive: '#ffffff',
  textMuted: 'rgba(255,255,255,0.45)',
  divider: 'rgba(255,255,255,0.10)',
  subLine: 'rgba(255,255,255,0.18)',
};

interface NavItem {
  label: string;
  href?: string;
  icon: React.ElementType;
  children?: NavItem[];
  roles?: string[];
  badge?: number;
  /** Plan feature key; hidden when the subscription does not include it */
  feature?: string;
}

// Menu labels double as stable ids; their translations live under nav.*
const NAV_KEYS: Record<string, string> = {
  'Master Dashboard': 'nav.masterDashboard', Branches: 'nav.branches', 'All Branches': 'nav.allBranches', 'Subscription Plans': 'nav.plans',
  Dashboard: 'nav.dashboard', Inventory: 'nav.inventory', 'All Medicines': 'nav.allMedicines', 'Stock Alerts': 'nav.stockAlerts',
  'Batch Management': 'nav.batches', 'Stock Adjustments': 'nav.stockAdjustments', Sales: 'nav.sales', 'All Sales': 'nav.allSales',
  'New Sale / POS': 'nav.newSale', 'Pending Sales': 'nav.pendingSales', Purchases: 'nav.purchases', 'All Purchases': 'nav.allPurchases',
  'New Purchase': 'nav.newPurchase', 'Purchase Orders': 'nav.purchaseOrders', Customers: 'nav.customers', Suppliers: 'nav.suppliers',
  'Expiry Centre': 'nav.expiry', 'Stock Ledger': 'nav.ledger', 'Stock Counts': 'nav.counts', 'Branch Transfers': 'nav.transfers', 'Purchase Plan': 'nav.purchasePlan',
  'Ask PharmaSmart': 'nav.assistant', Subscription: 'nav.subscription', 'Customer Care': 'nav.crm', 'Product Master': 'nav.productMaster',
  Employees: 'nav.employees', 'HR & Payroll': 'nav.hr', Finance: 'nav.finance', Reports: 'nav.reports', 'Audit Log': 'nav.auditLog', Settings: 'nav.settings',
};

const masterNavItems: NavItem[] = [
  { label: 'Master Dashboard', href: '/master-dashboard', icon: Activity },
  {
    label: 'Branches', icon: Building2,
    children: [
      { label: 'All Branches', href: '/branches', icon: Building2 },
      { label: 'Subscription Plans', href: '/billing/plans', icon: Package },
    ],
  },
  { label: 'Product Master', href: '/inventory/master', icon: Library },
];

const branchNavItems: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Ask PharmaSmart', href: '/insights', icon: Sparkles, roles: ['BRANCH_ADMIN', 'MASTER_ADMIN', 'MANAGER'], feature: 'insights' },
  {
    label: 'Inventory', icon: Pill,
    children: [
      { label: 'All Medicines', href: '/inventory', icon: Pill },
      { label: 'Product Master', href: '/inventory/master', icon: Library },
      { label: 'Stock Alerts', href: '/inventory?status=low', icon: AlertTriangle },
      { label: 'Expiry Centre', href: '/inventory/expiry', icon: CalendarClock, roles: ['BRANCH_ADMIN', 'MASTER_ADMIN', 'MANAGER'] },
      { label: 'Batch Management', href: '/inventory/batches', icon: Package2 },
      { label: 'Stock Adjustments', href: '/inventory/stock-adjustments', icon: SlidersHorizontal },
      { label: 'Stock Counts', href: '/inventory/counts', icon: ClipboardCheck },
      { label: 'Branch Transfers', href: '/inventory/transfers', icon: ArrowRightLeft, feature: 'multi_branch' },
      { label: 'Stock Ledger', href: '/inventory/ledger', icon: BookOpenCheck },
    ],
  },
  {
    label: 'Sales', icon: ShoppingCart,
    children: [
      { label: 'All Sales', href: '/sales', icon: ClipboardList },
      { label: 'New Sale / POS', href: '/sales/new', icon: ShoppingCart },
      { label: 'Pending Sales', href: '/sales/pending', icon: ClipboardCheck, roles: ['BRANCH_ADMIN'] },
    ],
  },
  {
    label: 'Purchases', icon: PackageOpen, roles: ['BRANCH_ADMIN', 'MASTER_ADMIN', 'MANAGER'],
    children: [
      { label: 'All Purchases', href: '/purchases', icon: ClipboardList },
      { label: 'New Purchase', href: '/purchases/new', icon: PackageOpen },
      { label: 'Purchase Plan', href: '/purchases/plan', icon: Brain, feature: 'purchase_planning' },
      { label: 'Purchase Orders', href: '/purchases/orders', icon: ClipboardList },
    ],
  },
  { label: 'Customers', href: '/customers', icon: Users },
  { label: 'Customer Care', href: '/crm', icon: HeartHandshake, roles: ['BRANCH_ADMIN', 'MASTER_ADMIN', 'MANAGER'], feature: 'crm' },
  { label: 'Suppliers', href: '/suppliers', icon: Truck },
  { label: 'Employees', href: '/employees', icon: UserCog, roles: ['BRANCH_ADMIN', 'MASTER_ADMIN', 'MANAGER'] },
  { label: 'HR & Payroll', href: '/hr', icon: UsersRound },
  { label: 'Finance', href: '/finance', icon: DollarSign, roles: ['BRANCH_ADMIN', 'MASTER_ADMIN', 'MANAGER'] },
  { label: 'Reports', href: '/reports', icon: BarChart3, roles: ['BRANCH_ADMIN', 'MASTER_ADMIN', 'MANAGER'] },
  { label: 'Audit Log', href: '/audit-logs', icon: ShieldCheck, roles: ['BRANCH_ADMIN', 'MASTER_ADMIN'] },
  { label: 'Subscription', href: '/billing', icon: CreditCard, roles: ['BRANCH_ADMIN'] },
  { label: 'Settings', href: '/settings', icon: Settings, roles: ['BRANCH_ADMIN', 'MASTER_ADMIN'] },
];

function NavItemComponent({
  item, depth = 0, openGroup, onGroupToggle,
}: {
  item: NavItem;
  depth?: number;
  openGroup?: string | null;
  onGroupToggle?: (label: string) => void;
}) {
  const location = useLocation();
  const { user } = useAuthStore();
  const { t } = useTranslation();
  const { has } = useSubscription();
  const isChildActive = item.children?.some((c) => c.href && location.pathname === c.href) ?? false;
  const open = openGroup === item.label;

  if (item.roles && !item.roles.includes(user?.role || '')) return null;
  if (!has(item.feature)) return null;

  // ── Group (has children) ──
  if (item.children) {
    return (
      <div>
        <button
          onClick={() => onGroupToggle?.(item.label)}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150"
          style={{
            color: isChildActive || open ? S.textActive : S.text,
            background: isChildActive || open ? S.active : 'transparent',
          }}
          onMouseEnter={(e) => { if (!isChildActive && !open) (e.currentTarget as HTMLElement).style.background = S.hover; }}
          onMouseLeave={(e) => { if (!isChildActive && !open) (e.currentTarget as HTMLElement).style.background = 'transparent'; }}
        >
          <item.icon className="h-4 w-4 flex-shrink-0" />
          <span className="flex-1 text-left">{t(NAV_KEYS[item.label] ?? item.label)}</span>
          <ChevronDown
            className="h-3.5 w-3.5 transition-transform duration-200 flex-shrink-0"
            style={{ opacity: 0.6, transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
          />
        </button>

        {open && (
          <div
            className="ml-4 mt-0.5 pl-4 space-y-0.5 py-1"
            style={{ borderLeft: `1px solid ${S.subLine}` }}
          >
            {item.children.filter((child) => !child.roles || child.roles.includes(user?.role || '')).map((child) => (
              <NavItemComponent key={child.href || child.label} item={child} depth={depth + 1} />
            ))}
          </div>
        )}
      </div>
    );
  }

  // ── Sub-menu item ──
  if (depth > 0) {
    // Custom active: match pathname + query string exactly
    const [itemPath, itemQuery] = item.href!.split('?');
    const locPath = location.pathname;
    const locQuery = location.search.replace('?', '');
    const isActive = locPath === itemPath && (itemQuery ? locQuery === itemQuery : !locQuery);

    return (
      <NavLink
        to={item.href!}
        className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all duration-150"
        style={{
          color: isActive ? S.textActive : S.textMuted,
          background: isActive ? S.active : 'transparent',
          fontWeight: isActive ? 600 : 400,
        }}
      >
        <span
          className="w-1.5 h-1.5 rounded-full flex-shrink-0 transition-all"
          style={{
            background: isActive ? '#a78bfa' : 'rgba(255,255,255,0.25)',
            boxShadow: isActive ? '0 0 0 3px rgba(167,139,250,0.25)' : 'none',
          }}
        />
        <span className="flex-1 truncate">{t(NAV_KEYS[item.label] ?? item.label)}</span>
      </NavLink>
    );
  }

  // ── Top-level item ──
  return (
    <NavLink
      to={item.href!}
      end
      className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150"
      style={({ isActive }) => ({
        color: isActive ? S.textActive : S.text,
        background: isActive ? S.active : 'transparent',
        fontWeight: isActive ? 600 : 500,
        boxShadow: isActive ? `inset 3px 0 0 ${S.activeBorder}` : 'none',
      })}
    >
      {({ isActive }) => (
        <>
          <item.icon className="h-4 w-4 flex-shrink-0" style={{ opacity: isActive ? 1 : 0.8 }} />
          <span className="flex-1 truncate">{t(NAV_KEYS[item.label] ?? item.label)}</span>
          {item.badge !== undefined && item.badge > 0 && (
            <span
              className="text-[10px] font-bold rounded-full px-1.5 min-w-[1.1rem] text-center"
              style={{ background: 'rgba(255,255,255,0.25)', color: '#fff' }}
            >
              {item.badge}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}

export function Sidebar({ onClose }: { onClose?: () => void }) {
  const { user, logout } = useAuthStore();
  const isMaster = user?.role === 'MASTER_ADMIN';
  const navItems = isMaster ? masterNavItems : branchNavItems;
  const logo = user?.branch?.logo;
  const location = useLocation();

  // Track which single group is open — default to whichever has an active child
  const defaultOpen = navItems.find((i) => i.children?.some((c) => c.href && location.pathname === c.href))?.label ?? null;
  const [openGroup, setOpenGroup] = useState<string | null>(defaultOpen);

  const handleGroupToggle = (label: string) => {
    setOpenGroup((prev) => (prev === label ? null : label));
  };

  return (
    <div
      className="flex flex-col h-full"
      style={{
        background: `linear-gradient(160deg, ${S.bgTop} 0%, ${S.bgBottom} 100%)`,
        borderRight: `1px solid ${S.divider}`,
      }}
    >
      {/* ── Logo ── */}
      <div className="flex items-center gap-3 px-4 py-5 flex-shrink-0">
        {logo ? (
          <div className="w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center" style={{ background: '#ffffff', padding: 3 }}>
            <img
              src={`/uploads/${logo}`}
              alt="logo"
              className="w-full h-full rounded-lg object-contain"
            />
          </div>
        ) : (
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{ background: '#ffffff' }}
          >
            <Pill className="h-5 w-5" style={{ color: '#5E53C4' }} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-bold text-base leading-tight text-white">
            {isMaster ? 'PharmaSmart' : (user?.branch?.name || 'PharmaSmart')}
          </p>
          <p className="text-xs font-medium" style={{ color: 'rgba(255,255,255,0.60)' }}>
            PharmaSaaS
          </p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="ml-auto p-1.5 rounded-lg transition-colors lg:hidden"
            style={{ color: 'rgba(255,255,255,0.5)' }}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* ── Branch status pill ── */}
      {!isMaster && user?.branch && (
        <div
          className="mx-3 mb-3 px-3 py-2 rounded-xl flex-shrink-0 flex items-center gap-2"
          style={{ background: 'rgba(0,0,0,0.15)' }}
        >
          <span
            className="w-2 h-2 rounded-full flex-shrink-0"
            style={{ background: '#7EFF9A', boxShadow: '0 0 6px #7EFF9A' }}
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">{user.branch.name}</p>
            <p className="text-[10px] capitalize" style={{ color: 'rgba(255,255,255,0.5)' }}>
              {user.role?.replace(/_/g, ' ').toLowerCase()}
            </p>
          </div>
        </div>
      )}

      {/* ── Navigation ── */}
      <nav className="flex-1 overflow-y-auto scrollbar-thin px-3 pb-3 space-y-0.5">
        {navItems.map((item) => (
          <NavItemComponent
            key={item.href || item.label}
            item={item}
            openGroup={openGroup}
            onGroupToggle={handleGroupToggle}
          />
        ))}
      </nav>

      {/* ── Divider ── */}
      <div className="h-px mx-4 flex-shrink-0" style={{ background: S.divider }} />

      {/* ── User Footer ── */}
      <div className="p-3 flex-shrink-0">
        <div className="flex items-center gap-3 px-2 py-2">
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
            style={{ background: 'rgba(255,255,255,0.25)', color: '#fff' }}
          >
            {getInitials(user?.name || 'U')}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white truncate leading-tight">{user?.name}</p>
            <p className="text-[10px] capitalize truncate" style={{ color: 'rgba(255,255,255,0.50)' }}>
              {user?.role?.replace(/_/g, ' ').toLowerCase()}
            </p>
          </div>
          <button
            onClick={logout}
            className="p-1.5 rounded-lg transition-colors"
            style={{ color: 'rgba(255,255,255,0.45)' }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.color = '#ff8a8a';
              (e.currentTarget as HTMLElement).style.background = 'rgba(255,100,100,0.18)';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.color = 'rgba(255,255,255,0.45)';
              (e.currentTarget as HTMLElement).style.background = 'transparent';
            }}
            title="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
