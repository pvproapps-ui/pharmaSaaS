import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { customerApi } from '@/api';
import { Customer } from '@/types';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';

const schema = z.object({
  name: z.string().min(1, 'Name required'),
  pharmacyName: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  type: z.enum(['REGULAR', 'WHOLESALE']),
  contact: z.string().optional(),
  address: z.string().optional(),
  note: z.string().optional(),
  regularDiscount: z.string().optional(),
  targetAmount: z.string().optional(),
  targetDiscount: z.string().optional(),
  gstNumber: z.string().optional().refine((v) => !v || /^[0-9]{2}[A-Za-z0-9]{13}$/.test(v), 'GSTIN must be 15 characters, starting with the 2-digit state code'),
  stateCode: z.string().optional(),
});

type FormData = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onClose: () => void;
  customer?: Customer | null;
}

export function CustomerForm({ open, onClose, customer }: Props) {
  const qc = useQueryClient();

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { type: 'REGULAR' },
  });

  useEffect(() => {
    if (customer) {
      reset({
        name: customer.name,
        pharmacyName: customer.pharmacyName || '',
        email: customer.email || '',
        type: customer.type,
        contact: customer.contact || '',
        address: customer.address || '',
        note: customer.note || '',
        regularDiscount: customer.regularDiscount?.toString() || '',
        targetAmount: customer.targetAmount?.toString() || '',
        targetDiscount: customer.targetDiscount?.toString() || '',
        gstNumber: customer.gstNumber || '',
        stateCode: customer.stateCode || '',
      });
    } else {
      reset({ type: 'REGULAR' });
    }
  }, [customer, reset, open]);

  const mutation = useMutation({
    mutationFn: (data: FormData) => {
      const fd = new FormData();
      Object.entries(data).forEach(([k, v]) => { if (v !== undefined && v !== '') fd.append(k, String(v)); });
      return customer ? customerApi.update(customer.id, fd) : customerApi.create(fd);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      toast({ title: customer ? 'Customer updated' : 'Customer added', variant: 'success' });
      onClose();
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast({ title: 'Error', description: err?.response?.data?.message, variant: 'destructive' });
    },
  });

  return (
    <Dialog open={open} onClose={onClose} title={customer ? 'Edit Customer' : 'Add Customer'} size="lg">
      <form onSubmit={handleSubmit((d) => mutation.mutate(d))}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="Full Name *" error={errors.name?.message} {...register('name')} />
          <Input label="Pharmacy Name" {...register('pharmacyName')} />
          <Input label="Email" type="email" {...register('email')} />
          <Select
            label="Customer Type"
            options={[{ value: 'REGULAR', label: 'Regular' }, { value: 'WHOLESALE', label: 'Wholesale' }]}
            {...register('type')}
          />
          <Input label="Contact" {...register('contact')} />
          <Input label="Regular Discount %" type="number" step="0.01" min={0} max={100} {...register('regularDiscount')} />
          <Input label="Target Amount" type="number" step="0.01" {...register('targetAmount')} />
          <Input label="Target Discount %" type="number" step="0.01" min={0} max={100} {...register('targetDiscount')} />
          <Input label="GSTIN (for B2B invoices)" placeholder="e.g. 36ABCDE1234F1Z5" error={errors.gstNumber?.message} {...register('gstNumber')} />
          <Input label="State code" placeholder="From GSTIN if blank, e.g. 36" maxLength={2} {...register('stateCode')} />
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
            {customer ? 'Update' : 'Add Customer'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
