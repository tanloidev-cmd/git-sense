import { useCopy } from '../lib/useCopy.js';
import { useI18n } from '../i18n/I18nProvider.js';

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const { copied, copy } = useCopy();
  const { t } = useI18n();
  return (
    <button className="btn" onClick={() => void copy(text)} title={t('copy.title')}>
      {copied ? t('copy.copied') : (label ?? t('copy.action'))}
    </button>
  );
}
