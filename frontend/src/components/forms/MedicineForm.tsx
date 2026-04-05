import { useEffect } from 'react';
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

const schema = z.object({
  productName: z.string().min(1, 'Name required'),
  genericName: z.string().optional(),
  strength: z.string().optional(),
  form: z.string().optional(),
  boxSize: z.string().optional(),
  tradePrice: z.string().min(1, 'Trade price required'),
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
});

type FormData = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onClose: () => void;
  medicine?: Medicine | null;
}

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

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { instock: '0', shortStock: '10' },
  });

  useEffect(() => {
    if (medicine) {
      reset({
        productName: medicine.productName,
        genericName: medicine.genericName || '',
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
      });
    } else {
      reset({ instock: '0', shortStock: '10' });
    }
  }, [medicine, reset, open]);

  const mutation = useMutation({
    mutationFn: (data: FormData) => {
      const fd = new FormData();
      Object.entries(data).forEach(([k, v]) => { if (v !== undefined && v !== '') fd.append(k, String(v)); });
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
          <Input label="Generic Name" {...register('genericName')} />
          <Input label="Strength" placeholder="e.g. 500mg" {...register('strength')} />
          <Select
            label="Form"
            options={FORMS.map((f) => ({ value: f, label: f }))}
            placeholder="Select form"
            {...register('form')}
          />
          <Input label="Batch No" {...register('batchNo')} />
          <Input label="Box Size" type="number" min={1} {...register('boxSize')} />
          <Input label="Trade Price *" type="number" step="0.01" error={errors.tradePrice?.message} {...register('tradePrice')} />
          <Input label="MRP *" type="number" step="0.01" error={errors.mrp?.message} {...register('mrp')} />
          <Input label="Box Price" type="number" step="0.01" {...register('boxPrice')} />
          <Input label="Expire Date" type="date" {...register('expireDate')} />
          <Input label="In Stock" type="number" min={0} {...register('instock')} />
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
        </div>
        <DialogFooter>
          <Button variant="outline" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={mutation.isPending || isSubmitting}>
            {medicine ? 'Update' : 'Add Medicine'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
