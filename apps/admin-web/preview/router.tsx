'use client';
// Preview-only: in-page router standing in for next/navigation and next/link (no real URLs change).
import { createContext, createElement, useContext, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

let path = '/';
const subs = new Set<() => void>();
export function navigate(to: string) { path = to.split('?')[0] || '/'; subs.forEach((f) => f()); try { window.scrollTo(0, 0); } catch {} }
export function usePath() { return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => path, () => path); }

const router = { push: navigate, replace: navigate, back: () => navigate('/'), forward: () => {}, refresh: () => {}, prefetch: () => {} };
export const useRouter = () => router;
export const usePathname = () => usePath();
export const ParamsContext = createContext<Record<string, string>>({});
export const useParams = () => useContext(ParamsContext);
export const useSearchParams = () => new URLSearchParams();
export const redirect = navigate;
export const notFound = () => navigate('/');

export default function Link({ href, onClick, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) {
  delete (rest as { prefetch?: boolean }).prefetch;
  return createElement('a', { ...rest, href: '#', onClick: (e: MouseEvent<HTMLAnchorElement>) => { e.preventDefault(); onClick?.(e); navigate(href); } }, children);
}
