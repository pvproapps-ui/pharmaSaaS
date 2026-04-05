import { useState, useEffect } from 'react';

export type ToastVariant = 'default' | 'destructive' | 'success';

export interface Toast {
  id: string;
  title?: string;
  description?: string;
  variant?: ToastVariant;
  duration?: number;
}

type Listener = (toasts: Toast[]) => void;

let toasts: Toast[] = [];
const listeners = new Set<Listener>();

function notifyListeners() {
  const snapshot = [...toasts];
  listeners.forEach((l) => l(snapshot));
}

export function toast(opts: Omit<Toast, 'id'>) {
  const id = Math.random().toString(36).slice(2);
  toasts = [...toasts, { ...opts, id }];
  notifyListeners();
  const duration = opts.duration ?? 4000;
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    notifyListeners();
  }, duration);
  return id;
}

export function dismissToast(id: string) {
  toasts = toasts.filter((t) => t.id !== id);
  notifyListeners();
}

export function useToast() {
  const [localToasts, setLocalToasts] = useState<Toast[]>(() => [...toasts]);

  useEffect(() => {
    const listener: Listener = (updated) => setLocalToasts(updated);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);

  return { toasts: localToasts, toast, dismiss: dismissToast };
}
