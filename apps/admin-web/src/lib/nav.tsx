'use client';

/**
 * One shared place for how the admin web moves between pages:
 *  - a page opened by tapping a link/menu always starts at the top;
 *  - Back (on-page "‹" button or the phone's Back) returns to the page the admin came from, at the same scroll
 *    position, and pages that use useKeptState get their tab / filter / period / open card back too;
 *  - a page opened directly (no earlier admin page) goes to its natural parent.
 */
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode, type MouseEvent } from 'react';

const SCROLL_KEY = 'adm-scroll';
const STACK_KEY = 'adm-stack';
const KEPT_PREFIX = 'adm-kept:';

let restoring = typeof window !== 'undefined'; // true on first load (reload) and right after Back/Forward
let restoreTimer: ReturnType<typeof setTimeout> | undefined;
let currentKey = '';
let popHint = false; // set by our own Back buttons, which Next may render before the popstate event arrives

function armRestore() {
  restoring = true;
  clearTimeout(restoreTimer);
  restoreTimer = setTimeout(() => { restoring = false; }, 4000);
}

const read = <T,>(key: string, fallback: T): T => {
  try { const v = window.sessionStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
};
const write = (key: string, value: unknown) => { try { window.sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } };

export function canGoBack(): boolean {
  return typeof window !== 'undefined' && read<string[]>(STACK_KEY, []).length > 1;
}

/** Drop-in for useState for view state (tab, filter, period, page, opened card): comes back after Back, fresh otherwise. */
export function useKeptState<T>(name: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const pathname = usePathname();
  const storeKey = KEPT_PREFIX + pathname + ':' + name;
  const [value, setValue] = useState<T>(() => {
    if (typeof window === 'undefined' || !restoring) return initial;
    return read<{ v: T } | null>(storeKey, null)?.v ?? initial;
  });
  useEffect(() => { write(storeKey, { v: value }); }, [storeKey, value]);
  return [value, setValue];
}

function KeeperInner() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const key = pathname + (search ? '?' + search : '');
  const popped = useRef(false);
  const frozen = useRef(false); // kept for clarity: true while a page change is in flight
  const quietUntil = useRef(0);
  const decided = useRef<{ key: string; isPop: boolean } | null>(null);
  const first = useRef(true);
  const cancel = useRef<(() => void) | null>(null);

  // Global listeners, once.
  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    const save = () => { if (!frozen.current && performance.now() >= quietUntil.current && currentKey) write(SCROLL_KEY, { ...read<Record<string, number>>(SCROLL_KEY, {}), [currentKey]: window.scrollY }); };
    let raf = 0;
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; save(); }); };
    const onClick = (e: globalThis.MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.origin !== window.location.origin || e.defaultPrevented) return;
      save(); frozen.current = true; quietUntil.current = performance.now() + 1500; restoring = false; popped.current = false;
      setTimeout(() => { frozen.current = false; }, 1200); // same-page link: no page change to unfreeze
    };
    const onPop = () => { save(); frozen.current = true; quietUntil.current = performance.now() + 1500; popped.current = true; armRestore(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onPop, true);
    armRestore();
    return () => { window.removeEventListener('scroll', onScroll); document.removeEventListener('click', onClick, true); window.removeEventListener('popstate', onPop, true); };
  }, []);

  // Each page change.
  useEffect(() => {
    currentKey = key;
    // Computed once per page change (React may run this effect twice in development).
    if (decided.current?.key !== key) {
      const isPop = popped.current || popHint || first.current;
      first.current = false; popped.current = false; popHint = false;
      const stack = read<string[]>(STACK_KEY, []);
      if (isPop) {
        if (stack.length > 1 && stack[stack.length - 2] === key) stack.pop();
        else if (stack[stack.length - 1] !== key) stack.push(key);
      } else if (stack[stack.length - 1] !== key) stack.push(key);
      write(STACK_KEY, stack.slice(-50));
      decided.current = { key, isPop };
    }
    const isPop = decided.current.isPop;

    const target = isPop ? read<Record<string, number>>(SCROLL_KEY, {})[key] ?? 0 : 0;
    cancel.current?.();
    let stop = false;
    const apply = () => {
      if (stop) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.min(target, Math.max(max, 0)));
    };
    apply();
    const done = () => {
      stop = true; ro.disconnect(); clearTimeout(timer);
      window.removeEventListener('wheel', done); window.removeEventListener('touchstart', done); window.removeEventListener('keydown', done);
    };
    // Late-loading content changes the height: keep placing the page until it settles (or the admin scrolls by hand).
    const ro = new ResizeObserver(apply);
    ro.observe(document.body);
    const timer = setTimeout(done, isPop && target > 0 ? 6000 : 1500);
    window.addEventListener('wheel', done, { passive: true }); window.addEventListener('touchstart', done, { passive: true }); window.addEventListener('keydown', done);
    cancel.current = done;
    quietUntil.current = performance.now() + 600;
    requestAnimationFrame(() => { frozen.current = false; apply(); });
    return done;
  }, [key]);

  return null;
}

export function NavKeeper() {
  return <Suspense fallback={null}><KeeperInner /></Suspense>;
}

/** The on-page Back button: goes to the page the admin came from; with none (opened directly) goes to `fallback`. */
export function useGoBack(fallback: string) {
  const router = useRouter();
  return useCallback(() => {
    if (canGoBack()) { popHint = true; armRestore(); router.back(); } else router.push(fallback);
  }, [router, fallback]);
}

export function BackLink({ fallback, className, children, 'aria-label': label }: { fallback: string; className?: string; children: ReactNode; 'aria-label'?: string }) {
  const back = useGoBack(fallback);
  const onClick = (e: MouseEvent) => { e.preventDefault(); back(); };
  return <Link href={fallback} onClick={onClick} className={className} aria-label={label}>{children}</Link>;
}
