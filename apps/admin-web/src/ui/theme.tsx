'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cx } from './primitives';

type ThemeChoice = 'light' | 'dark' | 'system';
const STORAGE_KEY = 'opurnota-admin-theme';

/** Runs before paint (inlined in <head>) so the page never flashes the wrong theme. */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem('${STORAGE_KEY}');var d=t==='dark'||((!t||t==='system')&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

const OPTIONS: Array<{ id: ThemeChoice; label: string; Icon: typeof Sun }> = [
  { id: 'light', label: "Light", Icon: Sun },
  { id: 'dark', label: "Dark", Icon: Moon },
  { id: 'system', label: "System", Icon: Monitor },
];

export function ThemeToggle() {
  const [choice, setChoice] = useState<ThemeChoice>('system');

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') setChoice(saved);
  }, []);

  useEffect(() => {
    if (choice !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => apply('system');
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [choice]);

  return (
    <div role="radiogroup" aria-label="Color theme" className="inline-flex rounded-xl border border-line bg-surface-2 p-0.5">
      {OPTIONS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={choice === id}
          title={label}
          onClick={() => {
            setChoice(id);
            localStorage.setItem(STORAGE_KEY, id);
            apply(id);
          }}
          className={cx(
            'inline-flex size-8 items-center justify-center rounded-lg transition',
            choice === id ? 'bg-surface text-primary-ink shadow-sm' : 'text-ink-soft hover:text-ink',
          )}
        >
          <Icon size={16} aria-hidden />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
