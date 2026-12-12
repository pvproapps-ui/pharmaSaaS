import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { X, Camera } from 'lucide-react';

/**
 * Camera barcode scanner. Calls onDetected once per new code, then keeps
 * scanning (so several packs can be scanned in a row) until closed.
 */
export function BarcodeScanner({ open, onClose, onDetected, continuous = false }: {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  continuous?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const lastAt = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLast(null);
    let controls: IScannerControls | null = null;
    let cancelled = false;
    const reader = new BrowserMultiFormatReader();

    const handle = (code: string) => {
      // Ignore the same code read again within 2s (camera sees it many times a second)
      const now = Date.now();
      if (code === lastAt.current.code && now - lastAt.current.at < 2000) return;
      lastAt.current = { code, at: now };
      if (navigator.vibrate) navigator.vibrate(60);
      setLast(code);
      onDetectedRef.current(code);
      if (!continuous) onCloseRef.current();
    };

    reader
      .decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, videoRef.current!, (result) => {
        if (result && !cancelled) handle(result.getText());
      })
      .then((c) => { if (cancelled) c.stop(); else controls = c; })
      .catch((e: Error) => {
        setError(e.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access for this site in the browser settings.'
          : e.name === 'NotFoundError' ? 'No camera found on this device.' : `Camera error: ${e.message}`);
      });

    return () => { cancelled = true; controls?.stop(); };
  }, [open, continuous]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] bg-black/90 flex flex-col" role="dialog" aria-label="Scan barcode">
      <div className="flex items-center justify-between p-4 text-white">
        <p className="font-semibold flex items-center gap-2"><Camera className="h-4 w-4" />Point the camera at the barcode</p>
        <button type="button" aria-label="Close scanner" onClick={onClose} className="p-2 rounded-full hover:bg-white/10"><X className="h-5 w-5" /></button>
      </div>
      <div className="relative flex-1 flex items-center justify-center overflow-hidden">
        <video ref={videoRef} className="max-h-full max-w-full object-contain" muted playsInline />
        {/* aiming box */}
        <div className="pointer-events-none absolute w-[78%] max-w-md aspect-[2/1] border-2 border-emerald-400 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
      </div>
      <div className="p-4 text-center text-sm text-white/80 min-h-[3.5rem]">
        {error ? <span className="text-red-300">{error}</span>
          : last ? <span className="text-emerald-300">Scanned {last}{continuous ? ' — scan the next one or close' : ''}</span>
          : 'Hold steady about 10–15 cm away'}
      </div>
    </div>
  );
}
