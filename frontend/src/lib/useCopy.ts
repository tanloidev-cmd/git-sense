/**
 * Copy-to-clipboard hook with a transient "copied!" state.
 * Phase 5 requirement: one-click copy of generated Markdown.
 */
import { useCallback, useState } from 'react';

export function useCopy(timeoutMs = 1400) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), timeoutMs);
        return true;
      } catch {
        return false;
      }
    },
    [timeoutMs],
  );
  return { copied, copy };
}
