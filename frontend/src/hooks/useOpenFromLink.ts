'use client';

import { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/**
 * `?open=<id>` (the header search): hands that record to `show` once the list has it, then drops the parameter, so a
 * closed drawer stays closed and the same result can be picked again.
 */
export function useOpenFromLink<T extends { id: string }>(items: T[] | undefined, show: (item: T) => void) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const id = params.get('open');
  useEffect(() => {
    if (!id || !items) return;
    const item = items.find((x) => x.id === id);
    if (item) show(item);
    const rest = new URLSearchParams(params.toString());
    rest.delete('open');
    router.replace(`${pathname}?${rest.toString()}`, { scroll: false });
  }, [id, items]); // show() and the URL helpers are read at that moment
}
