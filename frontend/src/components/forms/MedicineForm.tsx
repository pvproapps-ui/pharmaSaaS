import { useEffect, useState } from 'react';
import { ScanBarcode } from 'lucide-react';
import { BarcodeScanner } from '@/components/shared/BarcodeScanner';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { medicineApi, supplierApi, settingsApi } from '@/api';
import { Medicine } from '@/types';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { CompositionPicker, CompositionRef } from '@/components/catalog/CompositionPicker';

const schema = z.object({
  productName: z.string().min(1, 'Name required'),
  barcode: z.string().optional().refine((v) => !v || /^[A-Za-z0-9-]+$/.test(v), 'Letters, digits and dashes only'),
  genericName: z.string().optional(),
  compositionId: z.string().optional(),
  productType: z.string().optional(),
  strength: z.string().optional(),
  form: z.string().optional(),
  boxSize: z.string().optional(),
  tradePrice: z.string().min(1, 'Cost price required'),
  mrp: z.string().min(1, 'MRP required'),
  boxPrice: z.string().optional(),
  instock: z.string().default('0'),
  shortStock: z.string().default('10'),
  supplierId: z.string().optional(),
  rackId: z.string().optional(),
  batchNo: z.string().optional(),
  expireDate: z.string().optional(),
  discount: z.string().optional(),
  wDiscount: z.string().optional(),
  productDetails: z.string().optional(),
  sideEffect: z.string().optional(),
  favourite: z.boolean().optional(),
  hsnCode: z.string().optional(),
  gstRate: z.string().optional(),
  manufacturer: z.string().optional(),
  category: z.string().optional(),
  schedule: z.string().optional(),
  reorderLevel: z.string().optional(),
  reorderQty: z.string().optional(),
  minOrderQty: z.string().optional(),
  isActive: z.boolean().optional(),
});

type FormData = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onClose: () => void;
  medicine?: Medicine | null;
}

const GST_RATES = ['0', '5', '12', '18', '28'];
const SCHEDULES = [
  { value: 'OTC', label: 'OTC — over the counter' },
  { value: 'G', label: 'Schedule G' },
  { value: 'H', label: 'Schedule H — prescription' },
  { value: 'H1', label: 'Schedule H1 — prescription + register' },
  { value: 'X', label: 'Schedule X — narcotic/psychotropic' },
  { value: 'NARCOTIC', label: 'Narcotic (NDPS)' },
];

const FORMS = ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Cream', 'Ointment', 'Drop', 'Powder', 'Inhaler', 'Patch', 'Other'];

export function MedicineForm({ open, onClose, medicine }: Props) {
  const qc = useQueryClient();

  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers-list'],
    queryFn: () => supplierApi.getAll({ limit: 100 }).then((r) => r.data.data),
    enabled: open,
  });

  const { data: racks = [] } = useQuery({
    queryKey: ['racks-list'],
    queryFn: () => settingsApi.getRacks().then((r) => r.data.data),
    enabled: open,
  });

  const [scanOpen, setScanOpen] = useState(false);
  const [composition, setComposition] = useState<CompositionRef | null>(null);
  const { register, handleSubmit, reset, setValue, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { instock: '0', shortStock: '10' },
  });

  useEffect(() => {
    if (medicine) {
      reset({
        productName: medicine.productName,
        barcode: medicine.barcode || '',
        genericName: medicine.genericName || '',
        productType: medicine.productType || '',
        strength: medicine.strength || '',
        form: medicine.form || '',
        boxSize: medicine.boxSize?.toString() || '',
        tradePrice: medicine.tradePrice.toString(),
        mrp: medicine.mrp.toString(),
        boxPrice: medicine.boxPrice?.toString() || '',
        instock: medicine.instock.toString(),
        shortStock: medicine.shortStock.toString(),
        supplierId: medicine.supplierId || '',
        rackId: medicine.rackId || '',
        batchNo: medicine.batchNo || '',
        expireDate: medicine.expireDate ? medicine.expireDate.split('T')[0] : '',
        discount: medicine.discount?.toString() || '',
        wDiscount: medicine.wDiscount?.toString() || '',
        productDetails: medicine.productDetails || '',
        sideEffect: medicine.sideEffect || '',
        favourite: medicine.favourite,
        hsnCode: medicine.hsnCode || '',
        gstRate: medicine.gstRate != null ? String(Number(medicine.gstRate)) : '',
        manufacturer: medicine.manufacturer || '',
        category: medicine.category || '',
        schedule: medicine.schedule || 'OTC',
        reorderLevel: medicine.reorderLevel?.toString() || '',
        reorderQty: medicine.reorderQty?.toString() || '',
        minOrderQty: medicine.minOrderQty?.toString() || '',
        isActive: medicine.isActive !== false,
      });
    } else {
      reset({ instock: '0', shortStock: '10', schedule: 'OTC' });
    }
    setComposition(medicine?.composition ?? null);
  }, [medicine, reset, open]);
  // The picked composition fills the generic name and strength on the server
  useEffect(() => { setValue('compositionId', composition?.id ?? ''); }, [composition, setValue]);

  const mutation = useMutation({
    mutationFn: (data: FormData) => {
      const fd = new FormData();
      // On edit, blank fields are sent so they can be cleared; stock changes go through Stock Adjustments
      Object.entries(data).forEach(([k, v]) => {
        if (medicine && k === 'instock') return;
        if (v === undefined || (!medicine && v === '')) return;
        fd.append(k, String(v));
      });
      return medicine
        ? medicineApi.update(medicine.id, fd)
        : medicineApi.create(fd);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['medicines'] });
      qc.invalidateQueries({ queryKey: ['medicine-stock-summary'] });
      toast({ title: medicine ? 'Medicine updated' : 'Medicine added', variant: 'success' });
      onClose();
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast({ title: 'Error', description: err?.response?.data?.message, variant: 'destructive' });
    },
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={medicine ? 'Edit Medicine' : 'Add Medicine'}
      size="xl"
    >
      <form onSubmit={handleSubmit((d) => mutation.mutate(d))}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto pr-1">
          <Input label="Product Name *" error={errors.productName?.message} {...register('productName')} />
          <div>
            <div className="flex items-end gap-2">
              <div className="flex-1"><Input label="Barcode" placeholder="Scan or type the pack barcode" error={errors.barcode?.message} {...register('barcode')} /></div>
              <Button type="button" variant="outline" size="icon" aria-label="Scan barcode with camera" onClick={() => setScanOpen(true)}><ScanBarcode className="h-4 w-4" /></Button>
            </div>
          </div>
          <div className="sm:col-span-2"><CompositionPicker value={composition} onChange={setComposition} /></div>
          {!composition && (
            <>
              <Input label="Generic name (if no composition yet)" {...register('genericName')} />
              <Input label="Strength" placeholder="e.g. 500mg" {...register('strength')} />
            </>
          )}
          <Select label="Category (for discounts)" options={[{ value: '', label: 'Not set (use supplier’s)' }, { value: 'BRANDED', label: 'Ethical / Branded' }, { value: 'GENERIC', label: 'Generic' }, { value: 'GENERAL', label: 'General products' }]} {...register('productType')} />
          <Select
            label="Form"
            options={FORMS.map((f) => ({ value: f, label: f }))}
            placeholder="Select form"
            {...register('form')}
          />
          <Input label="Batch No" {...register('batchNo')} />
          <Input label="Box Size" type="number" min={1} {...register('boxSize')} />
          <Input label="Cost price / Trade price (CP) per pack *" type="number" step="0.01" error={errors.tradePrice?.message} {...register('tradePrice')} />
          <Input label="MRP *" type="number" step="0.01" error={errors.mrp?.message} {...register('mrp')} />
          <Input label="Box Price" type="number" step="0.01" {...register('boxPrice')} />
          <Input label="Expire Date" type="date" {...register('expireDate')} />
          {!medicine && <Input label="Opening Stock" type="number" min={0} {...register('instock')} />}
          <Input label="HSN Code" placeholder="e.g. 3004" {...register('hsnCode')} />
          <Select
            label="GST Rate (included in MRP)"
            options={GST_RATES.map((r) => ({ value: r, label: `${r}%` }))}
            placeholder="Select GST rate"
            {...register('gstRate')}
          />
          <Input label="Manufacturer" {...register('manufacturer')} />
          <Input label="Category" placeholder="e.g. Antibiotic" {...register('category')} />
          <Select label="Drug schedule" options={SCHEDULES} {...register('schedule')} />
          <Input label="Reorder level" type="number" min={0} placeholder="Defaults to low-stock threshold" {...register('reorderLevel')} />
          <Input label="Reorder quantity" type="number" min={1} placeholder="Auto from sales" {...register('reorderQty')} />
          <Input label="Minimum order / pack (units)" type="number" min={1} placeholder="e.g. 10" {...register('minOrderQty')} />
          <Input label="Short Stock Threshold" type="number" min={1} {...register('shortStock')} />
          <Input label="Discount %" type="number" step="0.01" min={0} max={100} {...register('discount')} />
          <Input label="Wholesale Discount %" type="number" step="0.01" min={0} max={100} {...register('wDiscount')} />
          <Select
            label="Supplier"
            options={suppliers.map((s: { id: string; name: string }) => ({ value: s.id, label: s.name }))}
            placeholder="Select supplier"
            {...register('supplierId')}
          />
          <Select
            label="Rack"
            options={racks.map((r: { id: string; rowName: string; colName?: string | null }) => ({
              value: r.id,
              label: `${r.rowName}${r.colName ? `-${r.colName}` : ''}`,
            }))}
            placeholder="Select rack"
            {...register('rackId')}
          />
          <div className="sm:col-span-2">
            <Textarea label="Product Details" rows={2} {...register('productDetails')} />
          </div>
          <div className="sm:col-span-2">
            <Textarea label="Side Effects" rows={2} {...register('sideEffect')} />
          </div>
          <div className="sm:col-span-2 flex items-center gap-2">
            <input type="checkbox" id="favourite" {...register('favourite')} className="h-4 w-4 rounded border-input" />
            <label htmlFor="favourite" className="text-sm font-medium">Mark as Favourite</label>
          </div>
          {medicine && (
            <div className="sm:col-span-2 flex items-center gap-2">
              <input type="checkbox" id="isActive" {...register('isActive')} className="h-4 w-4 rounded border-input" />
              <label htmlFor="isActive" className="text-sm font-medium">Active — untick to stop selling this medicine (history is kept)</label>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={mutation.isPending || isSubmitting}>
            {medicine ? 'Update' : 'Add Medicine'}
          </Button>
        </DialogFooter>
      </form>
      <BarcodeScanner open={scanOpen} onClose={() => setScanOpen(false)} onDetected={(code) => setValue('barcode', code, { shouldDirty: true })} />
    </Dialog>
  );
}
