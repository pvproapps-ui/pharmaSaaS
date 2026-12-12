import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Building2, CreditCard, Package, Phone, Plus, Trash2, Printer, Eye, Upload, X, ShieldCheck, Bell, Database, Edit } from 'lucide-react';
import { ContactsTab } from './ContactsTab';
import { DataTab } from './DataTab';
import { DiscountSlabsCard } from './DiscountSlabsCard';
import { settingsApi, authApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { BranchSettings, GstType } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

type Tab = 'general' | 'receipt' | 'banks' | 'racks' | 'contacts' | 'compliance' | 'data';

const PAPER_SIZES = [
  { value: '58mm', label: '58mm Thermal', desc: 'Small thermal receipt printer' },
  { value: '80mm', label: '80mm Thermal', desc: 'Standard thermal receipt printer' },
  { value: 'A5', label: 'A5 Paper', desc: '148 × 210 mm' },
  { value: 'A4', label: 'A4 Paper', desc: '210 × 297 mm' },
];

function Toggle({ checked, onChange, label, desc }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc?: string }) {
  return (
    <div className="flex items-center justify-between py-3 border-b border-border last:border-0">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {desc && <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>}
      </div>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none',
          checked ? 'bg-primary' : 'bg-muted-foreground/30',
        )}
      >
        <span className={cn(
          'inline-block h-4 w-4 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-6' : 'translate-x-1',
        )} />
      </button>
    </div>
  );
}

export function SettingsPage() {
  const qc = useQueryClient();
  const { updateUser } = useAuthStore();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>((searchParams.get('tab') as Tab) || 'general');
  const [bankForm, setBankForm] = useState({ name: '', accountName: '', accountNumber: '', bankBranch: '' });
  const [rackForm, setRackForm] = useState({ rowName: '', colName: '' });
  const [editingBankId, setEditingBankId] = useState<string | null>(null);

  // General settings state
  const [general, setGeneral] = useState({ siteName: '', siteTitle: '', contact: '', email: '', address: '', currency: '', symbol: '', gstNumber: '', drugLicenseNo: '', stateCode: '', panNumber: '' });

  // GST & Notification settings state
  const [gstSettings, setGstSettings] = useState<Partial<BranchSettings>>({});
  const [gstDirty, setGstDirty] = useState(false);
  const setG = (key: keyof BranchSettings, value: unknown) => {
    setGstSettings((prev) => ({ ...prev, [key]: value }));
    setGstDirty(true);
  };
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  // Receipt settings state
  const [receipt, setReceipt] = useState<Partial<BranchSettings>>({});
  const [receiptDirty, setReceiptDirty] = useState(false);

  const { data: settings } = useQuery({
    queryKey: ['settings'],
    queryFn: () => settingsApi.get().then((r) => r.data.data as BranchSettings),
  });

  const { data: banks = [] } = useQuery({
    queryKey: ['banks'],
    queryFn: () => settingsApi.getBanks().then((r) => r.data.data),
    enabled: tab === 'banks',
  });

  const { data: racks = [] } = useQuery({
    queryKey: ['racks'],
    queryFn: () => settingsApi.getRacks().then((r) => r.data.data),
    enabled: tab === 'racks',
  });

  // Sync general state from settings
  useEffect(() => {
    if (settings) {
      setGeneral({
        siteName: settings.siteName || '',
        siteTitle: settings.siteTitle || '',
        contact: settings.contact || '',
        email: settings.email || '',
        address: settings.address || '',
        currency: settings.currency || '',
        symbol: settings.symbol || '',
        gstNumber: (settings as BranchSettings & { gstNumber?: string }).gstNumber || '',
        drugLicenseNo: (settings as BranchSettings & { drugLicenseNo?: string }).drugLicenseNo || '',
        stateCode: (settings as BranchSettings & { stateCode?: string }).stateCode || '',
        panNumber: (settings as BranchSettings & { panNumber?: string }).panNumber || '',
      });
      setGstSettings({
        enableGst: settings.enableGst ?? false,
        gstType: settings.gstType ?? 'CGST_SGST',
        notifyLowStock: settings.notifyLowStock ?? true,
        notifyExpiry: settings.notifyExpiry ?? true,
        lowStockThreshold: settings.lowStockThreshold ?? 10,
        expiryAlertDays: settings.expiryAlertDays ?? 30,
        notifyEmail: settings.notifyEmail ?? '',
        maxDiscountPercent: settings.maxDiscountPercent ?? null,
        requirePrescription: settings.requirePrescription ?? true,
        purchaseBudget: settings.purchaseBudget ?? null,
        safetyStockDays: settings.safetyStockDays ?? 7,
        coverDays: settings.coverDays ?? 30,
        loyaltyEnabled: settings.loyaltyEnabled ?? false,
        loyaltyEarnPer100: settings.loyaltyEarnPer100 ?? 1,
        loyaltyPointValue: settings.loyaltyPointValue ?? 1,
        loyaltyMinRedeem: settings.loyaltyMinRedeem ?? 100,
        reminderMaxPerWeek: settings.reminderMaxPerWeek ?? 1,
      });
      setGstDirty(false);
    }
  }, [settings]);

  // Sync receipt state from settings
  useEffect(() => {
    if (settings) {
      setReceipt({
        receiptPaperSize: settings.receiptPaperSize ?? '80mm',
        receiptShowLogo: settings.receiptShowLogo ?? true,
        receiptShowAddress: settings.receiptShowAddress ?? true,
        receiptShowContact: settings.receiptShowContact ?? true,
        receiptShowEmail: settings.receiptShowEmail ?? false,
        receiptShowMRP: settings.receiptShowMRP ?? true,
        receiptShowDiscount: settings.receiptShowDiscount ?? true,
        receiptShowTax: settings.receiptShowTax ?? false,
        receiptTaxLabel: settings.receiptTaxLabel ?? '',
        receiptShowPatient: settings.receiptShowPatient ?? false,
        receiptShowDoctor: settings.receiptShowDoctor ?? false,
        receiptHeaderText: settings.receiptHeaderText ?? '',
        receiptFooterText: settings.receiptFooterText ?? 'Thank you for your purchase!',
        receiptShowSignature: settings.receiptShowSignature ?? false,
        receiptSignatureLabel: settings.receiptSignatureLabel ?? 'Authorised Signatory',
        receiptCopies: settings.receiptCopies ?? 1,
      });
      setReceiptDirty(false);
    }
  }, [settings]);

  const setR = (key: keyof BranchSettings, value: unknown) => {
    setReceipt((prev) => ({ ...prev, [key]: value }));
    setReceiptDirty(true);
  };

  const saveGstMutation = useMutation({
    mutationFn: () => settingsApi.updateReceiptSettings(gstSettings as Record<string, unknown>),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings'] });
      toast({ title: 'GST & notification settings saved', variant: 'success' });
      setGstDirty(false);
    },
    onError: () => toast({ title: 'Failed to save', variant: 'destructive' }),
  });

  const saveGeneralMutation = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      Object.entries(general).forEach(([k, v]) => fd.append(k, v));
      if (logoFile) fd.append('logo', logoFile);
      return settingsApi.update(fd);
    },
    onSuccess: async () => {
      qc.invalidateQueries({ queryKey: ['settings'] });
      toast({ title: 'Settings saved', variant: 'success' });
      setLogoFile(null);
      setLogoPreview(null);
      // Refresh auth user so sidebar logo updates immediately
      try {
        const res = await authApi.getMe();
        updateUser(res.data.data);
      } catch { /* ignore */ }
    },
    onError: () => toast({ title: 'Failed to save', variant: 'destructive' }),
  });

  const saveReceiptMutation = useMutation({
    mutationFn: () => settingsApi.updateReceiptSettings(receipt as Record<string, unknown>),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings'] });
      toast({ title: 'Receipt settings saved', variant: 'success' });
      setReceiptDirty(false);
    },
    onError: () => toast({ title: 'Failed to save', variant: 'destructive' }),
  });

  const createBankMutation = useMutation({
    mutationFn: () => settingsApi.createBank(bankForm),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['banks'] }); toast({ title: 'Bank added', variant: 'success' }); setBankForm({ name: '', accountName: '', accountNumber: '', bankBranch: '' }); },
  });

  const updateBankMutation = useMutation({
    mutationFn: () => settingsApi.updateBank(editingBankId!, bankForm),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['banks'] });
      toast({ title: 'Bank updated', variant: 'success' });
      setEditingBankId(null);
      setBankForm({ name: '', accountName: '', accountNumber: '', bankBranch: '' });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => toast({ title: err.response?.data?.message || 'Update failed', variant: 'destructive' }),
  });

  const deleteBankMutation = useMutation({
    mutationFn: (id: string) => settingsApi.deleteBank(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['banks'] }); toast({ title: 'Bank deleted', variant: 'success' }); },
    onError: (err: { response?: { data?: { message?: string } } }) => toast({ title: err.response?.data?.message || 'Delete failed', variant: 'destructive' }),
  });

  const createRackMutation = useMutation({
    mutationFn: () => settingsApi.createRack(rackForm),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['racks'] }); toast({ title: 'Rack added', variant: 'success' }); setRackForm({ rowName: '', colName: '' }); },
  });

  const deleteRackMutation = useMutation({
    mutationFn: (id: string) => settingsApi.deleteRack(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['racks'] }); toast({ title: 'Rack deleted', variant: 'success' }); },
  });

  const tabs: { key: Tab; label: string; icon: React.ElementType }[] = [
    { key: 'general', label: 'General', icon: Building2 },
    { key: 'receipt', label: 'Receipt & Print', icon: Printer },
    { key: 'compliance', label: 'GST, Billing & Loyalty', icon: ShieldCheck },
    { key: 'banks', label: 'Banks', icon: CreditCard },
    { key: 'racks', label: 'Racks', icon: Package },
    { key: 'contacts', label: 'Contacts', icon: Phone },
    { key: 'data', label: 'Data & Backup', icon: Database },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold">Settings</h1>
        <p className="text-sm text-muted-foreground">Branch configuration and print customization</p>
      </div>

      {/* Tab nav */}
      <div className="flex gap-1.5 flex-wrap border-b border-border pb-3">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'flex items-center gap-1.5 px-3.5 py-2 text-sm rounded-xl border transition-all font-medium',
              tab === t.key
                ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                : 'border-border hover:bg-muted text-muted-foreground hover:text-foreground',
            )}
          >
            <t.icon className="h-3.5 w-3.5" />{t.label}
          </button>
        ))}
      </div>

      {/* ── General ── */}
      {tab === 'general' && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-4">
            <Card>
              <CardHeader><CardTitle className="text-sm flex items-center gap-2"><Building2 className="h-4 w-4 text-primary" />Branch Information</CardTitle></CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input label="Site Name" value={general.siteName} onChange={(e) => setGeneral({ ...general, siteName: e.target.value })} />
                  <Input label="Site Title / Tagline" value={general.siteTitle} onChange={(e) => setGeneral({ ...general, siteTitle: e.target.value })} />
                  <Input label="Contact Number" value={general.contact} onChange={(e) => setGeneral({ ...general, contact: e.target.value })} />
                  <Input label="Email Address" value={general.email} onChange={(e) => setGeneral({ ...general, email: e.target.value })} />
                  <Input label="Currency (e.g. INR)" value={general.currency} onChange={(e) => setGeneral({ ...general, currency: e.target.value })} />
                  <Input label="Symbol (e.g. ₹)" value={general.symbol} onChange={(e) => setGeneral({ ...general, symbol: e.target.value })} />
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium mb-1.5">Address</label>
                    <textarea
                      value={general.address}
                      onChange={(e) => setGeneral({ ...general, address: e.target.value })}
                      rows={2}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Button
                      loading={saveGeneralMutation.isPending}
                      onClick={() => saveGeneralMutation.mutate()}
                    >
                      Save Settings
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Logo upload panel */}
          <div className="space-y-3">
            <p className="text-sm font-semibold">Branch Logo</p>
            <Card>
              <CardContent className="pt-5 space-y-4">
                {/* Current logo */}
                {settings.logo && !logoPreview && (
                  <div className="flex flex-col items-center gap-2">
                    <div className="border border-border rounded-xl p-3 bg-muted/30">
                      <img
                        src={`/uploads/${settings.logo}`}
                        alt="Branch logo"
                        className="max-h-24 max-w-full object-contain"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">Current logo</p>
                  </div>
                )}

                {/* New logo preview */}
                {logoPreview && (
                  <div className="flex flex-col items-center gap-2">
                    <div className="relative border-2 border-primary/40 rounded-xl p-3 bg-primary/5">
                      <img
                        src={logoPreview}
                        alt="New logo preview"
                        className="max-h-24 max-w-full object-contain"
                      />
                      <button
                        onClick={() => { setLogoFile(null); setLogoPreview(null); if (logoInputRef.current) logoInputRef.current.value = ''; }}
                        className="absolute -top-2 -right-2 p-0.5 rounded-full bg-destructive text-destructive-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-primary font-medium">New logo selected</p>
                  </div>
                )}

                {!settings.logo && !logoPreview && (
                  <div className="flex flex-col items-center gap-2 py-4">
                    <div className="w-16 h-16 rounded-xl bg-muted flex items-center justify-center">
                      <Building2 className="h-8 w-8 text-muted-foreground/40" />
                    </div>
                    <p className="text-xs text-muted-foreground">No logo uploaded</p>
                  </div>
                )}

                {/* Upload button */}
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setLogoFile(file);
                    setLogoPreview(URL.createObjectURL(file));
                  }}
                />
                <Button
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => logoInputRef.current?.click()}
                >
                  <Upload className="h-4 w-4" />
                  {settings.logo ? 'Change Logo' : 'Upload Logo'}
                </Button>
                <p className="text-xs text-muted-foreground text-center">PNG, JPG, SVG — max 2MB<br />Recommended: square, min 200×200px</p>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* ── Receipt Settings ── */}
      {tab === 'receipt' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left: Controls */}
          <div className="lg:col-span-2 space-y-4">
            {/* Paper Size */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Printer className="h-4 w-4 text-primary" />
                  Paper Size
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {PAPER_SIZES.map((p) => (
                    <button
                      key={p.value}
                      onClick={() => setR('receiptPaperSize', p.value)}
                      className={cn(
                        'flex flex-col items-center p-3 rounded-xl border-2 transition-all text-center',
                        receipt.receiptPaperSize === p.value
                          ? 'border-primary bg-primary/5 text-primary'
                          : 'border-border hover:border-primary/40 hover:bg-muted',
                      )}
                    >
                      {/* Paper icon */}
                      <div className={cn(
                        'rounded border-2 mb-2 flex items-center justify-center text-[8px] font-bold',
                        receipt.receiptPaperSize === p.value ? 'border-primary bg-primary/10 text-primary' : 'border-muted-foreground/30 text-muted-foreground',
                        p.value === '58mm' ? 'w-7 h-9' : p.value === '80mm' ? 'w-9 h-10' : p.value === 'A5' ? 'w-10 h-14' : 'w-12 h-16',
                      )}>
                        {p.value}
                      </div>
                      <p className="text-xs font-semibold">{p.label}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">{p.desc}</p>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Header Content */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Header Content</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Toggle
                  checked={receipt.receiptShowLogo ?? true}
                  onChange={(v) => setR('receiptShowLogo', v)}
                  label="Show Branch Logo"
                  desc="Prints the branch logo at the top of receipt"
                />
                <Toggle
                  checked={receipt.receiptShowAddress ?? true}
                  onChange={(v) => setR('receiptShowAddress', v)}
                  label="Show Address"
                  desc="Prints the branch address on receipt"
                />
                <Toggle
                  checked={receipt.receiptShowContact ?? true}
                  onChange={(v) => setR('receiptShowContact', v)}
                  label="Show Phone / Contact"
                />
                <Toggle
                  checked={receipt.receiptShowEmail ?? false}
                  onChange={(v) => setR('receiptShowEmail', v)}
                  label="Show Email"
                />
                <div>
                  <label className="text-sm font-medium block mb-1.5">Custom Header Text</label>
                  <input
                    type="text"
                    value={receipt.receiptHeaderText || ''}
                    onChange={(e) => setR('receiptHeaderText', e.target.value)}
                    placeholder="e.g. Licensed Pharmacy · Reg. No: 12345"
                    className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background"
                  />
                </div>
              </CardContent>
            </Card>

            {/* Item Display */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Item Display</CardTitle>
              </CardHeader>
              <CardContent>
                <Toggle
                  checked={receipt.receiptShowMRP ?? true}
                  onChange={(v) => setR('receiptShowMRP', v)}
                  label="Show MRP / Unit Price"
                />
                <Toggle
                  checked={receipt.receiptShowDiscount ?? true}
                  onChange={(v) => setR('receiptShowDiscount', v)}
                  label="Show Discount Column"
                />
                <Toggle
                  checked={receipt.receiptShowTax ?? false}
                  onChange={(v) => setR('receiptShowTax', v)}
                  label="Show Tax"
                />
                {receipt.receiptShowTax && (
                  <div className="mt-3 ml-4">
                    <input
                      type="text"
                      value={receipt.receiptTaxLabel || ''}
                      onChange={(e) => setR('receiptTaxLabel', e.target.value)}
                      placeholder="Tax label (e.g. GST 5%)"
                      className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background"
                    />
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Footer & Signature */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Footer & Signature</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label className="text-sm font-medium block mb-1.5">Footer Message</label>
                  <input
                    type="text"
                    value={receipt.receiptFooterText || ''}
                    onChange={(e) => setR('receiptFooterText', e.target.value)}
                    placeholder="Thank you for your purchase!"
                    className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background"
                  />
                </div>
                <Toggle
                  checked={receipt.receiptShowSignature ?? false}
                  onChange={(v) => setR('receiptShowSignature', v)}
                  label="Show Signature Line"
                  desc="Adds a signature block at the bottom"
                />
                {receipt.receiptShowSignature && (
                  <div className="ml-4">
                    <input
                      type="text"
                      value={receipt.receiptSignatureLabel || ''}
                      onChange={(e) => setR('receiptSignatureLabel', e.target.value)}
                      placeholder="Authorised Signatory"
                      className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background"
                    />
                  </div>
                )}
                <div>
                  <label className="text-sm font-medium block mb-1.5">Default Print Copies</label>
                  <select
                    value={receipt.receiptCopies ?? 1}
                    onChange={(e) => setR('receiptCopies', parseInt(e.target.value))}
                    className="h-9 px-3 text-sm rounded-lg border border-input bg-background"
                  >
                    {[1, 2, 3].map((n) => (
                      <option key={n} value={n}>{n} {n === 1 ? 'copy' : 'copies'}</option>
                    ))}
                  </select>
                </div>
              </CardContent>
            </Card>

            <div className="flex items-center gap-3">
              <Button
                loading={saveReceiptMutation.isPending}
                onClick={() => saveReceiptMutation.mutate()}
                disabled={!receiptDirty}
              >
                Save Receipt Settings
              </Button>
              {receiptDirty && (
                <p className="text-xs text-amber-600 font-medium">Unsaved changes</p>
              )}
            </div>
          </div>

          {/* Right: Live Preview */}
          <div className="space-y-3">
            <p className="text-sm font-semibold flex items-center gap-2">
              <Eye className="h-4 w-4 text-muted-foreground" />
              Live Preview
            </p>
            <div className="bg-muted/30 rounded-2xl border border-border p-4 flex justify-center overflow-hidden">
              <ReceiptPreview receipt={receipt} settings={settings} />
            </div>
          </div>
        </div>
      )}

      {/* ── GST & Compliance ── */}
      {tab === 'compliance' && (
        <div className="space-y-5">
          {/* Branch Compliance Info */}
          <Card>
            <CardHeader><CardTitle className="text-sm flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />Branch Compliance Info</CardTitle></CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input label="GST Number (GSTIN)" value={general.gstNumber} onChange={(e) => setGeneral({ ...general, gstNumber: e.target.value })} placeholder="e.g. 29AABCU9603R1ZX" />
                <Input label="Drug License No." value={general.drugLicenseNo} onChange={(e) => setGeneral({ ...general, drugLicenseNo: e.target.value })} placeholder="e.g. KA/DL/123456" />
                <Input label="State Code" value={general.stateCode} onChange={(e) => setGeneral({ ...general, stateCode: e.target.value })} placeholder="e.g. 37 (Andhra Pradesh)" />
                <Input label="PAN Number" value={general.panNumber} onChange={(e) => setGeneral({ ...general, panNumber: e.target.value })} placeholder="e.g. AABCU9603R" />
                <div className="sm:col-span-2">
                  <Button loading={saveGeneralMutation.isPending} onClick={() => saveGeneralMutation.mutate()}>Save Compliance Info</Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {settings && <DiscountSlabsCard settings={settings} />}

          {/* Billing controls */}
          <Card>
            <CardHeader><CardTitle className="text-sm flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />Billing, purchasing & loyalty</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Toggle
                checked={gstSettings.requirePrescription ?? true}
                onChange={(v) => setG('requirePrescription', v)}
                label="Require prescription for scheduled drugs"
                desc="Schedule H needs patient and doctor; H1, X and narcotics also need the prescription number. Details go into the Schedule H register."
              />
              <div className="max-w-xs">
                <Input label="Maximum discount a salesman can give (%)" type="number" min={0} max={100} step="0.5"
                  placeholder="No limit"
                  value={gstSettings.maxDiscountPercent ?? ''}
                  onChange={(e) => setG('maxDiscountPercent', e.target.value === '' ? '' : Number(e.target.value))} />
                <p className="text-xs text-muted-foreground mt-1">Managers and admins are not limited.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border">
                <p className="sm:col-span-3 text-sm font-semibold">Purchase planning</p>
                <Input label="Budget per purchase plan" type="number" min={0} placeholder="No limit"
                  value={gstSettings.purchaseBudget ?? ''} onChange={(e) => setG('purchaseBudget', e.target.value === '' ? '' : Number(e.target.value))} />
                <Input label="Stock to cover (days)" type="number" min={7} max={180}
                  value={gstSettings.coverDays ?? 30} onChange={(e) => setG('coverDays', Number(e.target.value))} />
                <Input label="Safety stock (days)" type="number" min={0} max={90}
                  value={gstSettings.safetyStockDays ?? 7} onChange={(e) => setG('safetyStockDays', Number(e.target.value))} />
                <p className="sm:col-span-3 text-xs text-muted-foreground">Reorder suggestions keep enough stock for the supplier's lead time + safety days, and order up to the cover days.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-border">
                <div className="sm:col-span-4"><Toggle checked={gstSettings.loyaltyEnabled ?? false} onChange={(v) => setG('loyaltyEnabled', v)} label="Loyalty points" desc="Customers earn points on bills and can redeem them as a discount. Your rules — set them below." /></div>
                <Input label="Points per ₹100 billed" type="number" min={0} step="0.5" value={gstSettings.loyaltyEarnPer100 ?? 1} onChange={(e) => setG('loyaltyEarnPer100', Number(e.target.value))} />
                <Input label="₹ value of 1 point" type="number" min={0} step="0.1" value={gstSettings.loyaltyPointValue ?? 1} onChange={(e) => setG('loyaltyPointValue', Number(e.target.value))} />
                <Input label="Minimum points to redeem" type="number" min={1} value={gstSettings.loyaltyMinRedeem ?? 100} onChange={(e) => setG('loyaltyMinRedeem', Number(e.target.value))} />
                <Input label="Reminders per customer per week" type="number" min={0} max={7} value={gstSettings.reminderMaxPerWeek ?? 1} onChange={(e) => setG('reminderMaxPerWeek', Number(e.target.value))} />
              </div>
              {gstDirty && (
                <Button loading={saveGstMutation.isPending} onClick={() => saveGstMutation.mutate()}>Save controls</Button>
              )}
            </CardContent>
          </Card>

          {/* GST Settings */}
          <Card>
            <CardHeader><CardTitle className="text-sm flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />GST Settings</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Toggle
                checked={gstSettings.enableGst ?? false}
                onChange={(v) => setG('enableGst', v)}
                label="Enable GST"
                desc="Apply GST calculations on sales and generate GST reports"
              />
              {gstSettings.enableGst && (
                <div>
                  <label className="text-sm font-medium block mb-2">GST Type</label>
                  <div className="grid grid-cols-2 gap-3 max-w-xs">
                    {(['CGST_SGST', 'IGST'] as GstType[]).map((t) => (
                      <button key={t} onClick={() => setG('gstType', t)}
                        className={`py-2.5 rounded-xl border-2 text-sm font-semibold transition-colors ${gstSettings.gstType === t ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>
                        {t === 'CGST_SGST' ? 'CGST + SGST' : 'IGST'}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">Use CGST+SGST for intra-state, IGST for inter-state sales</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Notification Settings */}
          <Card>
            <CardHeader><CardTitle className="text-sm flex items-center gap-2"><Bell className="h-4 w-4 text-primary" />Alert & Notification Settings</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Toggle
                checked={gstSettings.notifyLowStock ?? true}
                onChange={(v) => setG('notifyLowStock', v)}
                label="Low Stock Alerts"
                desc="Generate alerts when medicine stock falls below threshold"
              />
              {gstSettings.notifyLowStock && (
                <div className="ml-4">
                  <label className="text-xs font-medium text-muted-foreground block mb-1">Low Stock Threshold (units)</label>
                  <input type="number" min={1} max={1000}
                    value={gstSettings.lowStockThreshold ?? 10}
                    onChange={(e) => setG('lowStockThreshold', parseInt(e.target.value))}
                    className="w-32 h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                </div>
              )}
              <Toggle
                checked={gstSettings.notifyExpiry ?? true}
                onChange={(v) => setG('notifyExpiry', v)}
                label="Expiry Alerts"
                desc="Generate alerts for medicines expiring soon"
              />
              {gstSettings.notifyExpiry && (
                <div className="ml-4">
                  <label className="text-xs font-medium text-muted-foreground block mb-1">Alert Days Before Expiry</label>
                  <input type="number" min={1} max={180}
                    value={gstSettings.expiryAlertDays ?? 30}
                    onChange={(e) => setG('expiryAlertDays', parseInt(e.target.value))}
                    className="w-32 h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                </div>
              )}
              <div>
                <label className="text-sm font-medium block mb-1.5">Notification Email</label>
                <input type="email"
                  value={gstSettings.notifyEmail ?? ''}
                  onChange={(e) => setG('notifyEmail', e.target.value)}
                  placeholder="alerts@yourpharmacy.com"
                  className="w-full max-w-sm h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                <p className="text-xs text-muted-foreground mt-1">Leave empty to disable email notifications</p>
              </div>
              <div className="flex items-center gap-3 pt-1">
                <Button loading={saveGstMutation.isPending} onClick={() => saveGstMutation.mutate()} disabled={!gstDirty}>
                  Save GST & Notification Settings
                </Button>
                {gstDirty && <p className="text-xs text-amber-600 font-medium">Unsaved changes</p>}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── Banks ── */}
      {tab === 'banks' && (
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-sm">{editingBankId ? 'Edit Bank Account' : 'Add Bank Account'}</CardTitle></CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input label="Bank Name" value={bankForm.name} onChange={(e) => setBankForm({ ...bankForm, name: e.target.value })} />
                <Input label="Account Name" value={bankForm.accountName} onChange={(e) => setBankForm({ ...bankForm, accountName: e.target.value })} />
                <Input label="Account Number" value={bankForm.accountNumber} onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })} />
                <Input label="Bank Branch" value={bankForm.bankBranch} onChange={(e) => setBankForm({ ...bankForm, bankBranch: e.target.value })} />
                <div className="sm:col-span-2">
                  <div className="flex gap-2">
                    <Button onClick={() => (editingBankId ? updateBankMutation.mutate() : createBankMutation.mutate())} loading={createBankMutation.isPending || updateBankMutation.isPending}>
                      <Plus className="h-4 w-4" />{editingBankId ? 'Save changes' : 'Add Bank'}
                    </Button>
                    {editingBankId && (
                      <Button variant="outline" onClick={() => { setEditingBankId(null); setBankForm({ name: '', accountName: '', accountNumber: '', bankBranch: '' }); }}>Cancel</Button>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-0">
              <table className="w-full text-sm table-sticky-actions">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Bank</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Account Name</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden md:table-cell">Account No.</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {banks.map((b: { id: string; name: string; accountName?: string | null; accountNumber?: string | null }) => (
                    <tr key={b.id} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5 font-medium">{b.name}</td>
                      <td className="px-4 py-2.5 text-muted-foreground hidden sm:table-cell">{b.accountName || '—'}</td>
                      <td className="px-4 py-2.5 text-muted-foreground hidden md:table-cell">{b.accountNumber || '—'}</td>
                      <td className="px-4 py-2.5 text-center">
                        <button title="Edit" onClick={() => { setEditingBankId(b.id); setBankForm({ name: b.name, accountName: b.accountName || '', accountNumber: b.accountNumber || '', bankBranch: (b as { bankBranch?: string | null }).bankBranch || '' }); }} className="p-1 hover:text-primary"><Edit className="h-4 w-4" /></button>
                        <button title="Delete" onClick={() => { if (confirm('Delete bank?')) deleteBankMutation.mutate(b.id); }} className="p-1 hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
                      </td>
                    </tr>
                  ))}
                  {banks.length === 0 && <tr><td colSpan={4} className="text-center py-6 text-muted-foreground">No banks added</td></tr>}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'contacts' && <ContactsTab />}
      {tab === 'data' && <DataTab />}

      {/* ── Racks ── */}
      {tab === 'racks' && (
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-sm">Add Storage Rack</CardTitle></CardHeader>
            <CardContent>
              <div className="flex gap-3 flex-wrap">
                <Input label="Row Name" value={rackForm.rowName} onChange={(e) => setRackForm({ ...rackForm, rowName: e.target.value })} />
                <Input label="Column Name" value={rackForm.colName} onChange={(e) => setRackForm({ ...rackForm, colName: e.target.value })} />
                <div className="flex items-end">
                  <Button onClick={() => createRackMutation.mutate()} loading={createRackMutation.isPending}>
                    <Plus className="h-4 w-4" />Add
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {racks.map((r: { id: string; rowName: string; colName?: string | null; _count?: { medicines: number } }) => (
              <div key={r.id} className="bg-card border border-border rounded-xl p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium text-sm">{r.rowName}{r.colName ? `-${r.colName}` : ''}</p>
                  <p className="text-xs text-muted-foreground">{r._count?.medicines || 0} medicines</p>
                </div>
                <button onClick={() => { if (confirm('Delete rack?')) deleteRackMutation.mutate(r.id); }} className="p-1 hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {racks.length === 0 && (
              <div className="col-span-full text-center py-8 text-muted-foreground"><Package className="h-10 w-10 mx-auto mb-2 opacity-30" /><p>No racks configured</p></div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Live receipt preview (simplified static version) ─────────────────────────
function ReceiptPreview({ receipt, settings }: { receipt: Partial<BranchSettings>; settings?: BranchSettings }) {
  const isThermal = receipt.receiptPaperSize === '58mm' || receipt.receiptPaperSize === '80mm';
  const sym = settings?.symbol || '$';

  return (
    <div
      className="font-mono text-black bg-white shadow border border-gray-200 text-[10px] leading-tight"
      style={{
        width: receipt.receiptPaperSize === '58mm' ? 116 : receipt.receiptPaperSize === '80mm' ? 160 : 220,
        padding: isThermal ? 8 : 16,
        fontSize: isThermal ? 9 : 10,
      }}
    >
      {/* Header */}
      <div className="text-center mb-2">
        {receipt.receiptShowLogo && settings?.logo && (
          <img
            src={`/uploads/${settings.logo}`}
            alt="logo"
            style={{ maxHeight: 40, maxWidth: 80, objectFit: 'contain', margin: '0 auto 4px', display: 'block' }}
          />
        )}
        <div className="font-bold text-[11px]">{settings?.siteName || 'Pharmacy Name'}</div>
        {receipt.receiptShowAddress && <div className="opacity-60">{settings?.address || '123 Main Street, City'}</div>}
        {receipt.receiptShowContact && <div className="opacity-60">{settings?.contact || '+1 234 567 8900'}</div>}
        {receipt.receiptHeaderText && <div className="opacity-70">{receipt.receiptHeaderText}</div>}
      </div>
      <div className="border-t border-dashed border-black my-1" />
      <div className="mb-1">
        <div className="flex justify-between"><span>Invoice</span><span className="font-bold">INV-00001</span></div>
        <div className="flex justify-between opacity-60"><span>Date</span><span>Apr 04, 2026</span></div>
        <div className="flex justify-between opacity-60"><span>Customer</span><span>John Doe</span></div>
      </div>
      <div className="border-t border-dashed border-black my-1" />
      {/* Item header */}
      <div className="flex font-bold border-b border-black pb-0.5 mb-1">
        <span className="flex-grow">Item</span>
        {receipt.receiptShowMRP && <span className="w-8 text-right">MRP</span>}
        <span className="w-5 text-center">Qty</span>
        <span className="w-10 text-right">Amt</span>
      </div>
      {/* Sample items */}
      {[['Amoxicillin 500mg', '2.50', 2, '5.00'], ['Paracetamol 500mg', '0.80', 5, '4.00']].map(([name, mrp, qty, amt]) => (
        <div key={name as string} className="mb-0.5">
          <div className="font-semibold truncate">{name}</div>
          <div className="flex">
            <span className="flex-grow" />
            {receipt.receiptShowMRP && <span className="w-8 text-right opacity-70">{sym}{mrp}</span>}
            <span className="w-5 text-center">{qty}</span>
            <span className="w-10 text-right font-bold">{sym}{amt}</span>
          </div>
        </div>
      ))}
      <div className="border-t border-black my-1" />
      {/* Totals */}
      <div className="flex justify-between"><span>Subtotal</span><span>{sym}9.00</span></div>
      {receipt.receiptShowDiscount && <div className="flex justify-between"><span>Discount</span><span>-{sym}0.90</span></div>}
      <div className="flex justify-between font-bold text-[11px] border-t border-dashed border-black pt-0.5 mt-0.5">
        <span>TOTAL</span><span>{sym}8.10</span>
      </div>
      <div className="flex justify-between"><span>Paid</span><span>{sym}10.00</span></div>
      <div className="border-t border-dashed border-black my-1" />
      {receipt.receiptShowSignature && (
        <div className="text-center mt-3 mb-1">
          <div className="border-t border-black w-16 mx-auto pt-0.5 text-[8px] opacity-60">{receipt.receiptSignatureLabel || 'Authorised Signatory'}</div>
        </div>
      )}
      {receipt.receiptFooterText && (
        <div className="text-center opacity-60 mt-1">{receipt.receiptFooterText}</div>
      )}
    </div>
  );
}
