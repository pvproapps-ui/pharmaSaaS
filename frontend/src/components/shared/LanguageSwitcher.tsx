import { Languages } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LANGUAGES, Language, setLanguage } from '@/i18n';
import { cn } from '@/lib/utils';

/** English / తెలుగు / हिन्दी switch. `persist` saves it on the account (off on the login page). */
export function LanguageSwitcher({ persist = true, compact = false, className, onPick }: { persist?: boolean; compact?: boolean; className?: string; onPick?: (l: Language) => void }) {
  const { t, i18n } = useTranslation();
  return (
    <label className={cn('relative inline-flex items-center gap-1 text-sm', className)} title={t('lang.label')}>
      <Languages className="h-4 w-4 text-muted-foreground pointer-events-none" aria-hidden />
      <select
        aria-label={t('lang.label')}
        value={i18n.language}
        onChange={(e) => { setLanguage(e.target.value as Language, persist); onPick?.(e.target.value as Language); }}
        className={cn('bg-transparent text-sm font-medium cursor-pointer focus:outline-none', compact && 'w-[4.5rem]')}
      >
        {LANGUAGES.map((l) => <option key={l} value={l}>{t(`lang.${l}`)}</option>)}
      </select>
    </label>
  );
}
