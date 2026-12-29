'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Chip } from '@/components/ui/Chip';
import { Icon } from '@/components/ui/Icon';
import { useFleetSearch, useQuickSearch } from '@/hooks/useQuickSearch';
import { CARRIER_JUMPS, SHIPPER_JUMPS } from '@/constants/search.constants';
import { CARRIER_NAV, SHIPPER_NAV } from '@/constants/nav.constants';
import { NavIcon } from '@/components/shell/NavIcon';

/**
 * Header search and quick-jump: Ctrl/Cmd+K or "/" focuses it, typing lists matching shipments and pages, arrows and
 * Enter open one. Enter with nothing highlighted goes to the shipments list with the text.
 */
export function ShipmentSearch({ carrier, autoFocus = false, onDone }: { carrier: boolean; autoFocus?: boolean; onDone?: () => void }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [shortcut, setShortcut] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const q = text.trim().toLowerCase();
  const { rows, pending } = useQuickSearch(text, carrier);
  const fleet = useFleetSearch(text, carrier);
  const nav = carrier ? CARRIER_NAV : SHIPPER_NAV;
  const pages = q
    ? [
        ...nav.map((n) => ({ href: n.href, label: n.label, icon: <NavIcon name={n.icon} size={15} /> })),
        ...(carrier ? CARRIER_JUMPS : SHIPPER_JUMPS).map((p) => ({ href: p.href, label: p.label, icon: <Icon name={p.icon} size={15} /> })),
      ]
        .filter((p) => p.label.toLowerCase().includes(q))
        .slice(0, 5)
    : [];
  const hrefs = [...rows.map((r) => r.href), ...fleet.map((f) => f.href), ...pages.map((p) => p.href)];
  const shown = open && !!q;

  useEffect(() => setActive(-1), [q]);
  useEffect(() => {
    if (autoFocus) input.current?.focus();
    setShortcut(/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K');
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
      const k = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k';
      if (!k && !(e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !document.querySelector('[aria-modal="true"]'))) return;
      if (!input.current?.offsetParent) return; // the hidden desktop box on phones
      e.preventDefault();
      input.current.focus();
      input.current.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [autoFocus]);

  const go = (href: string) => {
    setOpen(false);
    setText('');
    input.current?.blur();
    onDone?.();
    router.push(href);
  };
  const toList = () => {
    const value = text.trim();
    const base = carrier ? '/carrier/shipments' : '/shipments';
    setOpen(false);
    onDone?.();
    router.push(value ? `${base}?q=${encodeURIComponent(value)}&days=all` : base);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hrefs.length) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => {
        const n = hrefs.length;
        if (e.key === 'ArrowDown') return a >= n - 1 ? 0 : a + 1;
        return a <= 0 ? n - 1 : a - 1;
      });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (shown) setOpen(false);
      else {
        input.current?.blur();
        onDone?.();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const href = shown && active >= 0 ? hrefs[active] : undefined;
      if (href) go(href);
      else toList();
    }
  };

  const option = (i: number) => ({
    id: `${listId}-${i}`,
    role: 'option' as const,
    'aria-selected': i === active,
    onMouseMove: () => setActive(i),
    onClick: () => go(hrefs[i]!),
    className: `flex min-h-[36px] cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1 text-sm touch:min-h-[44px] ${i === active ? 'bg-hover' : ''}`,
  });
  const caption = 'px-2.5 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wider text-ink-muted';

  return (
    <form
      role="search"
      className="relative w-full"
      onSubmit={(e) => {
        e.preventDefault();
        toList();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <label className="flex min-h-[36px] w-full items-center gap-2 rounded-btn border border-line bg-subtle px-2.5 focus-within:border-brand focus-within:bg-surface focus-within:outline focus-within:outline-2 focus-within:outline-brand touch:min-h-[44px]">
        <Icon name="search" size={15} className="text-ink-muted" />
        <input
          ref={input}
          aria-label="Search all shipments"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={carrier ? 'Search shipment, city, truck or driver mobile' : 'Search shipment, city, carrier, ref.'}
          className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-ink-muted/80 focus-visible:outline-none"
        />
        {shortcut && !autoFocus && (
          <kbd aria-hidden="true" className="hidden shrink-0 rounded border border-line bg-surface px-1.5 font-sans text-2xs font-medium text-ink-muted md:block">
            {shortcut}
          </kbd>
        )}
      </label>
      <div
        id={listId}
        role="listbox"
        aria-label="Quick results"
        hidden={!shown}
        onMouseDown={(e) => e.preventDefault()}
        className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-[70vh] overflow-y-auto rounded-card border border-line bg-surface p-1 shadow-float"
      >
        {shown && (
          <>
            {rows.length > 0 && (
              <div role="group" aria-label="Shipments">
                <div aria-hidden="true" className={caption}>Shipments</div>
                {rows.map((r, i) => (
                  <div key={r.href} {...option(i)}>
                    <span className="tabular shrink-0 whitespace-nowrap font-semibold">{r.number}</span>
                    <span className="min-w-0 flex-1 truncate text-ink-muted">{r.lane}</span>
                    <Chip tone={r.tone}>{r.status}</Chip>
                  </div>
                ))}
              </div>
            )}
            {fleet.length > 0 && (
              <div role="group" aria-label="Trucks and drivers">
                <div aria-hidden="true" className={caption}>Trucks and drivers</div>
                {fleet.map((f, i) => (
                  <div key={f.href} {...option(rows.length + i)}>
                    <span className="tabular shrink-0 whitespace-nowrap font-semibold">{f.number}</span>
                    <span className="min-w-0 flex-1 truncate text-ink-muted">{f.note}</span>
                    <span className="text-xs text-ink-muted">{f.kind}</span>
                  </div>
                ))}
              </div>
            )}
            {pages.length > 0 && (
              <div role="group" aria-label="Go to">
                <div aria-hidden="true" className={caption}>Go to</div>
                {pages.map((p, i) => (
                  <div key={p.href} {...option(rows.length + fleet.length + i)}>
                    <span className="text-ink-muted">{p.icon}</span>
                    {p.label}
                  </div>
                ))}
              </div>
            )}
            <div aria-hidden="true" className="px-2.5 py-1.5 text-xs text-ink-muted">
              {pending ? 'Searching…' : rows.length ? 'Enter shows all matches in the list.' : fleet.length ? 'Choose a result to open it.' : 'No quick matches. Enter searches the list.'}
            </div>
          </>
        )}
      </div>
    </form>
  );
}
