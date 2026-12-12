import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supplierApi } from '@/api';
import { Supplier } from '@/types';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';

const schema = z.object({
  name: z.string().min(1, 'Name required'),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().optional(),
  address: z.string().optional(),
  note: z.string().optional(),
  gstNumber: z.string().optional(),
  returnPolicyDays: z.string().optional(),
  leadTimeDays: z.string().optional(),
  productType: z.string().optional(),
});

type FormData = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onClose: () => void;
  supplier?: Supplier | null;
}

export function SupplierForm({ open, onClose, supplier }: Props) {
  const qc = useQueryClient();

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
  });

  useEffect(() => {
    if (supplier) {
      reset({
        name: supplier.name,
        email: supplier.email || '',
        phone: supplier.phone || '',
        address: supplier.address || '',
        note: supplier.note || '',
        gstNumber: supplier.gstNumber || '',
        returnPolicyDays: supplier.returnPolicyDays?.toString() ?? '',
        leadTimeDays: supplier.leadTimeDays?.toString() ?? '',
        productType: supplier.productType ?? '',
      });
    } else {
      reset({ name: '', email: '', phone: '', address: '', note: '', gstNumber: '', returnPolicyDays: '', leadTimeDays: '', productType: '' });
    }
  }, [supplier, reset, open]);

  const mutation = useMutation({
    mutationFn: (data: FormData) => {
      const fd = new FormData();
      Object.entries(data).forEach(([k, v]) => { if (v !== undefined && (v !== '' || (k === 'productType' && supplier))) fd.append(k, String(v)); });
      return supplier ? supplierApi.update(supplier.id, fd) : supplierApi.create(fd);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      toast({ title: supplier ? 'Supplier updated' : 'Supplier added', variant: 'success' });
      onClose();
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast({ title: 'Error', description: err?.response?.data?.message, variant: 'destructive' });
    },
  });

  return (
    <Dialog open={open} onClose={onClose} title={supplier ? 'Edit Supplier' : 'Add Supplier'} size="md">
      <form onSubmit={handleSubmit((d) => mutation.mutate(d))}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="Supplier Name *" error={errors.name?.message} {...register('name')} className="sm:col-span-2" />
          <Input label="Email" type="email" {...register('email')} />
          <Input label="Phone" {...register('phone')} />
          <Input label="GSTIN" {...register('gstNumber')} />
          <Select label="Supplies" options={[{ value: '', label: 'Mixed / not set' }, { value: 'BRANDED', label: 'Ethical / Branded' }, { value: 'GENERIC', label: 'Generic' }, { value: 'GENERAL', label: 'General products' }]} {...register('productType')} />
          <Input label="Delivery lead time (days)" type="number" min={0} placeholder="e.g. 2" {...register('leadTimeDays')} />
          <Input label="Takes expired stock back for (days after expiry)" type="number" min={0} placeholder="Leave empty if unknown" {...register('returnPolicyDays')} />
          <p className="sm:col-span-2 -mt-2 text-xs text-muted-foreground">"Supplies" sets the discount category for this supplier's medicines that don't have one of their own.</p>
          <div className="sm:col-span-2">
            <Textarea label="Address" rows={2} {...register('address')} />
          </div>
          <div className="sm:col-span-2">
            <Textarea label="Note" rows={2} {...register('note')} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={mutation.isPending || isSubmitting}>
            {supplier ? 'Update' : 'Add Supplier'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
