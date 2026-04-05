import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { employeeApi } from '@/api';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';

const createSchema = z.object({
  name: z.string().min(1, 'Name required'),
  email: z.string().email('Valid email required'),
  password: z.string().min(6, 'Min 6 characters'),
  role: z.enum(['BRANCH_ADMIN', 'MANAGER', 'SALESMAN']),
  contact: z.string().optional(),
  address: z.string().optional(),
  details: z.string().optional(),
});

const editSchema = createSchema.extend({
  password: z.string().optional(),
});

type CreateForm = z.infer<typeof createSchema>;
type EditForm = z.infer<typeof editSchema>;

interface Employee {
  id: string;
  name: string;
  email: string;
  role: string;
  contact?: string;
  address?: string;
  details?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  employee?: Employee | null;
}

export function EmployeeForm({ open, onClose, employee }: Props) {
  const qc = useQueryClient();
  const isEdit = !!employee;

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<EditForm>({
    resolver: zodResolver(isEdit ? editSchema : createSchema),
    defaultValues: { role: 'SALESMAN' },
  });

  useEffect(() => {
    if (employee) {
      reset({
        name: employee.name,
        email: employee.email,
        role: employee.role as 'BRANCH_ADMIN' | 'MANAGER' | 'SALESMAN',
        contact: employee.contact || '',
        address: employee.address || '',
        details: employee.details || '',
        password: '',
      });
    } else {
      reset({ role: 'SALESMAN' });
    }
  }, [employee, reset, open]);

  const mutation = useMutation({
    mutationFn: (data: EditForm) => {
      const fd = new FormData();
      Object.entries(data).forEach(([k, v]) => { if (v !== undefined && v !== '') fd.append(k, String(v)); });
      return isEdit ? employeeApi.update(employee!.id, fd) : employeeApi.create(fd);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employees'] });
      toast({ title: isEdit ? 'Employee updated' : 'Employee added', variant: 'success' });
      onClose();
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast({ title: 'Error', description: err?.response?.data?.message, variant: 'destructive' });
    },
  });

  return (
    <Dialog open={open} onClose={onClose} title={isEdit ? 'Edit Employee' : 'Add Employee'} size="lg">
      <form onSubmit={handleSubmit((d) => mutation.mutate(d))}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="Full Name *" error={errors.name?.message} {...register('name')} />
          <Input label="Email *" type="email" error={errors.email?.message} {...register('email')} />
          <Input
            label={isEdit ? 'New Password (leave blank to keep)' : 'Password *'}
            type="password"
            error={errors.password?.message}
            {...register('password')}
          />
          <Select
            label="Role"
            options={[
              { value: 'BRANCH_ADMIN', label: 'Branch Admin' },
              { value: 'MANAGER', label: 'Manager' },
              { value: 'SALESMAN', label: 'Salesman' },
            ]}
            {...register('role')}
          />
          <Input label="Contact" {...register('contact')} />
          <div className="sm:col-span-2">
            <Textarea label="Address" rows={2} {...register('address')} />
          </div>
          <div className="sm:col-span-2">
            <Textarea label="Details / Notes" rows={2} {...register('details')} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={mutation.isPending || isSubmitting}>
            {isEdit ? 'Update' : 'Add Employee'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
