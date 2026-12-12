import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit, Plus, Stethoscope, Phone, Trash2, X } from 'lucide-react';
import { settingsApi } from '@/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';

interface Doctor { id: string; name: string; contact?: string | null; email?: string | null; address?: string | null }
interface Contact { id: string; type: string; name: string; contact?: string | null; email?: string | null; address?: string | null; notes?: string | null }

const CONTACT_TYPES = ['Hospital', 'Ambulance', 'Police', 'Fire', 'Blood Bank', 'Poison Control', 'Distributor', 'Other'];
const errMsg = (e: unknown) => (e as { response?: { data?: { message?: string } } }).response?.data?.message || 'Action failed';

/** Doctors (picked at billing / prescription register) and emergency contacts */
export function ContactsTab() {
  const qc = useQueryClient();
  const emptyDoc = { name: '', contact: '', email: '', address: '' };
  const emptyContact = { type: 'Hospital', name: '', contact: '', email: '', address: '', notes: '' };
  const [doc, setDoc] = useState(emptyDoc);
  const [docEditId, setDocEditId] = useState<string | null>(null);
  const [con, setCon] = useState(emptyContact);
  const [conEditId, setConEditId] = useState<string | null>(null);

  const { data: doctors = [] } = useQuery<Doctor[]>({ queryKey: ['doctors'], queryFn: () => settingsApi.getDoctors().then((r) => r.data.data) });
  const { data: contacts = [] } = useQuery<Contact[]>({ queryKey: ['emergency-contacts'], queryFn: () => settingsApi.getEmergencyContacts().then((r) => r.data.data) });

  const saveDoc = useMutation({
    mutationFn: () => (docEditId ? settingsApi.updateDoctor(docEditId, doc) : settingsApi.createDoctor(doc)),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['doctors'] }); toast({ title: docEditId ? 'Doctor updated' : 'Doctor added', variant: 'success' }); setDoc(emptyDoc); setDocEditId(null); },
    onError: (e) => toast({ title: errMsg(e), variant: 'destructive' }),
  });
  const delDoc = useMutation({
    mutationFn: (id: string) => settingsApi.deleteDoctor(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['doctors'] }),
    onError: (e) => toast({ title: errMsg(e), variant: 'destructive' }),
  });
  const saveCon = useMutation({
    mutationFn: () => (conEditId ? settingsApi.updateEmergencyContact(conEditId, con) : settingsApi.createEmergencyContact(con)),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['emergency-contacts'] }); toast({ title: conEditId ? 'Contact updated' : 'Contact added', variant: 'success' }); setCon(emptyContact); setConEditId(null); },
    onError: (e) => toast({ title: errMsg(e), variant: 'destructive' }),
  });
  const delCon = useMutation({
    mutationFn: (id: string) => settingsApi.deleteEmergencyContact(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['emergency-contacts'] }),
    onError: (e) => toast({ title: errMsg(e), variant: 'destructive' }),
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card>
        <CardHeader><CardTitle className="text-sm flex items-center gap-2"><Stethoscope className="h-4 w-4 text-primary" />Doctors</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Doctor name *" value={doc.name} onChange={(e) => setDoc({ ...doc, name: e.target.value })} />
            <Input label="Phone" value={doc.contact} onChange={(e) => setDoc({ ...doc, contact: e.target.value })} />
            <Input label="Email" type="email" value={doc.email} onChange={(e) => setDoc({ ...doc, email: e.target.value })} />
            <Input label="Clinic / address" value={doc.address} onChange={(e) => setDoc({ ...doc, address: e.target.value })} />
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => saveDoc.mutate()} loading={saveDoc.isPending} disabled={!doc.name.trim()}>
              <Plus className="h-4 w-4" />{docEditId ? 'Save changes' : 'Add doctor'}
            </Button>
            {docEditId && <Button size="sm" variant="outline" onClick={() => { setDoc(emptyDoc); setDocEditId(null); }}><X className="h-4 w-4" />Cancel</Button>}
          </div>
          <ul className="divide-y divide-border border border-border rounded-xl">
            {doctors.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-sm truncate">{d.name}</p>
                  <p className="text-xs text-muted-foreground truncate">{[d.contact, d.email, d.address].filter(Boolean).join(' · ') || '—'}</p>
                </div>
                <button title="Edit" className="p-1 hover:text-primary" onClick={() => { setDocEditId(d.id); setDoc({ name: d.name, contact: d.contact || '', email: d.email || '', address: d.address || '' }); }}><Edit className="h-4 w-4" /></button>
                <button title="Delete" className="p-1 hover:text-destructive" onClick={() => { if (confirm(`Delete ${d.name}?`)) delDoc.mutate(d.id); }}><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
            {doctors.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">No doctors added</li>}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-sm flex items-center gap-2"><Phone className="h-4 w-4 text-primary" />Emergency & useful contacts</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-1.5">Type</label>
              <select value={con.type} onChange={(e) => setCon({ ...con, type: e.target.value })} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm">
                {CONTACT_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
            <Input label="Name *" value={con.name} onChange={(e) => setCon({ ...con, name: e.target.value })} />
            <Input label="Phone" value={con.contact} onChange={(e) => setCon({ ...con, contact: e.target.value })} />
            <Input label="Email" type="email" value={con.email} onChange={(e) => setCon({ ...con, email: e.target.value })} />
            <div className="sm:col-span-2"><Input label="Address / notes" value={con.notes} onChange={(e) => setCon({ ...con, notes: e.target.value })} /></div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => saveCon.mutate()} loading={saveCon.isPending} disabled={!con.name.trim()}>
              <Plus className="h-4 w-4" />{conEditId ? 'Save changes' : 'Add contact'}
            </Button>
            {conEditId && <Button size="sm" variant="outline" onClick={() => { setCon(emptyContact); setConEditId(null); }}><X className="h-4 w-4" />Cancel</Button>}
          </div>
          <ul className="divide-y divide-border border border-border rounded-xl">
            {contacts.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-sm truncate"><span className="text-[11px] font-semibold uppercase text-primary mr-1.5">{c.type}</span>{c.name}</p>
                  <p className="text-xs text-muted-foreground truncate">{[c.contact, c.email, c.notes].filter(Boolean).join(' · ') || '—'}</p>
                </div>
                {c.contact && <a href={`tel:${c.contact}`} className="p-1 hover:text-primary" title="Call"><Phone className="h-4 w-4" /></a>}
                <button title="Edit" className="p-1 hover:text-primary" onClick={() => { setConEditId(c.id); setCon({ type: c.type, name: c.name, contact: c.contact || '', email: c.email || '', address: c.address || '', notes: c.notes || '' }); }}><Edit className="h-4 w-4" /></button>
                <button title="Delete" className="p-1 hover:text-destructive" onClick={() => { if (confirm(`Delete ${c.name}?`)) delCon.mutate(c.id); }}><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
            {contacts.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">No contacts added</li>}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
