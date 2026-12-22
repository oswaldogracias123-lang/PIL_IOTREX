import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { onNotice, type Notice } from '@/lib/notice';
import { cn } from '@/lib/utils';

export function AppNotice() {
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => onNotice(setNotice), []);

  if (!notice) return null;
  return (
    <div
      role={notice.tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'mx-3 mt-3 flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-sm sm:mx-5 lg:mx-6 xl:mx-7',
        notice.tone === 'error'
          ? 'border-red-200 bg-red-50 text-red-900'
          : 'border-emerald-200 bg-emerald-50 text-emerald-900'
      )}
    >
      <p>{notice.text}</p>
      <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message" className="mt-0.5 shrink-0">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
