import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { Mic, Sparkles, X, ClipboardCheck, Loader2, CheckCircle2, AlertTriangle, SendHorizontal } from 'lucide-react';
import { pendingSaleApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { ParsedLine, medLabel } from './types';
import { useTranslation } from 'react-i18next';

// Browser speech recognition (Chrome / Edge / Android Chrome); typed input is the fallback
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
const SpeechRecognitionCtor = w.SpeechRecognition ?? w.webkitSpeechRecognition;

/** Stop listening this long after the last word, so short pauses between items are fine */
const SILENCE_MS = 2000;

interface SavedNote { id: string; transcript: string; lines: ParsedLine[] }

/**
 * Floating "quick sale note" assistant for branch admins. One tap on the mic:
 * speak ("Dolo 650 10 qty and Pan 40 2 strips"), and after a short silence the
 * note is matched against inventory and saved to Pending Sales automatically.
 * Corrections happen later on the Pending Sales page.
 */
export function QuickSaleWidget() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const { pathname } = useLocation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [heard, setHeard] = useState('');
  const [listening, setListening] = useState(false);
  const [saved, setSaved] = useState<SavedNote | null>(null);
  const recRef = useRef<Recognition | null>(null);
  const silenceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const enabled = user?.role === 'BRANCH_ADMIN' && !!user.branchId;
  const { data: countData } = useQuery({
    queryKey: ['pending-sales-count'],
    queryFn: () => pendingSaleApi.count().then((r) => r.data.data.count as number),
    enabled,
    refetchInterval: 60_000,
  });

  const refreshPending = () => {
    qc.invalidateQueries({ queryKey: ['pending-sales'] });
    qc.invalidateQueries({ queryKey: ['pending-sales-count'] });
  };

  /** Match the note against inventory and save it straight to Pending Sales */
  const record = useMutation({
    mutationFn: async (transcript: string): Promise<SavedNote> => {
      const lines = (await pendingSaleApi.parse(transcript)).data.data as ParsedLine[];
      if (!lines.length) throw new Error('No items heard — try “Dolo 650 10 qty”');
      const res = await pendingSaleApi.create({
        transcript,
        items: lines.map((l) => ({ spokenText: l.spokenText, medicineId: l.match?.id ?? null, qty: l.qty, matchScore: l.match?.score ?? null })),
      });
      return { id: res.data.data.id, transcript, lines };
    },
    onSuccess: (note) => { setSaved(note); setText(''); setHeard(''); refreshPending(); },
    onError: (e: Error & { response?: { data?: { message?: string } } }) =>
      toast({ title: e.response?.data?.message || e.message || 'Could not save the note', variant: 'destructive' }),
  });

  const undo = useMutation({
    mutationFn: (id: string) => pendingSaleApi.discard(id, 'Undone right after recording'),
    onSuccess: () => { setSaved(null); refreshPending(); toast({ title: 'Note removed', variant: 'success' }); },
    onError: (e: { response?: { data?: { message?: string } } }) => toast({ title: e.response?.data?.message || 'Could not undo', variant: 'destructive' }),
  });

  const clearSilence = () => { if (silenceRef.current) clearTimeout(silenceRef.current); silenceRef.current = null; };

  const startListening = () => {
    if (!SpeechRecognitionCtor) {
      toast({ title: 'Voice needs Chrome or Edge', description: 'Type the sale below and press Enter instead.', variant: 'destructive' });
      return;
    }
    if (listening || record.isPending) return;
    const rec = new SpeechRecognitionCtor();
    rec.lang = 'en-IN';
    rec.continuous = true;
    rec.interimResults = true;
    let finalText = '';
    const armSilence = () => { clearSilence(); silenceRef.current = setTimeout(() => rec.stop(), SILENCE_MS); };

    rec.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += `${r[0].transcript.trim()} `;
        else live += r[0].transcript;
      }
      setHeard(`${finalText}${live}`.trim());
      armSilence();
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        toast({ title: 'Microphone blocked', description: 'Allow microphone access for this site in the browser settings.', variant: 'destructive' });
      } else if (e.error === 'no-speech') {
        toast({ title: "Didn't hear anything", description: 'Tap the mic and speak again.' });
      } else if (e.error !== 'aborted') {
        toast({ title: `Voice error: ${e.error}`, variant: 'destructive' });
      }
    };
    rec.onend = () => {
      clearSilence();
      setListening(false);
      recRef.current = null;
      const note = finalText.trim();
      if (note.length >= 2) record.mutate(note);
      else setHeard('');
    };

    recRef.current = rec;
    setSaved(null);
    setHeard('');
    setListening(true);
    rec.start();
    // If nothing is said at all, give up after a while
    silenceRef.current = setTimeout(() => rec.stop(), 8000);
  };

  // Opening the widget starts listening right away
  const openAndListen = () => { setOpen(true); setTimeout(startListening, 150); };

  useEffect(() => () => { clearSilence(); recRef.current?.abort(); }, []);
  useEffect(() => { if (!open) { clearSilence(); recRef.current?.abort(); } }, [open]);

  if (!enabled || pathname === '/sales/new') return null;

  const count = countData ?? 0;
  const busy = listening || record.isPending;

  return (
    <>
      {/* Launcher — sits above the phone tab bar */}
      {!open && (
        <button
          type="button"
          onClick={openAndListen}
          aria-label="Quick sale note"
          className="fixed z-40 right-4 bottom-24 lg:bottom-6 w-14 h-14 rounded-full text-white shadow-xl flex items-center justify-center hover:scale-105 transition-transform"
          style={{ background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 60%, #db2777 100%)' }}
        >
          <Mic className="h-6 w-6" />
          {count > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-amber-500 text-[11px] font-bold flex items-center justify-center ring-2 ring-background">{count}</span>
          )}
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Quick sale note"
          className="fixed z-50 inset-x-2 bottom-20 lg:inset-x-auto lg:right-6 lg:bottom-6 lg:w-[380px] max-h-[78dvh] flex flex-col rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
        >
          <div className="flex items-center gap-2 px-4 py-3 text-white" style={{ background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 60%, #db2777 100%)' }}>
            <Sparkles className="h-4 w-4" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-tight">{t('quick.title')}</p>
              <p className="text-[11px] opacity-85 truncate">{t('quick.subtitle')}</p>
            </div>
            <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="p-1 rounded-lg hover:bg-white/15"><X className="h-4 w-4" /></button>
          </div>

          <div className="p-4 space-y-3 overflow-y-auto">
            <div className="flex flex-col items-center gap-2 py-1">
              <button
                type="button"
                onClick={startListening}
                disabled={busy}
                aria-label={listening ? 'Listening' : 'Tap to speak'}
                className={cn('relative w-16 h-16 rounded-full flex items-center justify-center text-white shadow-lg transition-colors disabled:cursor-default',
                  listening ? 'bg-red-500' : 'bg-primary hover:bg-primary/90')}
              >
                {listening && <span className="absolute inset-0 rounded-full bg-red-500/40 animate-ping" />}
                {record.isPending ? <Loader2 className="h-7 w-7 animate-spin" /> : <Mic className="h-7 w-7 relative" />}
              </button>
              <p className="text-xs text-muted-foreground text-center min-h-[1rem]">
                {listening ? t('quick.listening')
                  : record.isPending ? t('quick.saving')
                  : SpeechRecognitionCtor ? t('quick.tap') : t('quick.noVoice')}
              </p>
              {heard && <p className="text-sm text-center font-medium">“{heard}”</p>}
            </div>

            {saved && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-900/15 dark:border-emerald-800 p-3 space-y-1.5">
                <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />{t('quick.saved')}
                </p>
                <ul className="text-sm space-y-0.5">
                  {saved.lines.map((l, i) => (
                    <li key={i} className="flex justify-between gap-2">
                      {l.match
                        ? <span className="truncate">{medLabel(l.match)}</span>
                        : <span className="truncate text-amber-700 dark:text-amber-400 flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />“{l.query || l.spokenText}” — {t('quick.pickLater')}</span>}
                      <span className="font-semibold whitespace-nowrap">× {l.qty}</span>
                    </li>
                  ))}
                </ul>
                <button type="button" className="text-[11px] text-muted-foreground underline hover:text-destructive" disabled={undo.isPending} onClick={() => undo.mutate(saved.id)}>
                  {t('quick.undo')}
                </button>
              </div>
            )}

            <form
              className="flex gap-2"
              onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 2 && !busy) record.mutate(text.trim()); }}
            >
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t('quick.type')}
                aria-label="Type a sale note"
                className="flex-1 min-w-0 h-10 px-3 text-sm rounded-xl border border-input bg-background"
              />
              <button type="submit" aria-label="Save typed note" disabled={text.trim().length < 2 || busy}
                className="w-10 h-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center disabled:opacity-40">
                <SendHorizontal className="h-4 w-4" />
              </button>
            </form>
          </div>

          <div className="px-4 py-2.5 border-t border-border">
            <Link to="/sales/pending" onClick={() => setOpen(false)} className="text-xs text-primary hover:underline flex items-center gap-1">
              <ClipboardCheck className="h-3.5 w-3.5" />{t('quick.review')}{count ? ` (${count})` : ''}
            </Link>
          </div>
        </div>
      )}
    </>
  );
}
