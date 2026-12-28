'use client';

import { createContext, useContext } from 'react';

/** True on a page where the admin has "See only" access: looking is fine, changing is not. */
const ViewOnlyContext = createContext(false);
export const ViewOnlyProvider = ViewOnlyContext.Provider;
export function useViewOnly() {
  return useContext(ViewOnlyContext);
}

/** Buttons whose label says they change something are switched off on a See only page. The server refuses the change anyway. */
const CHANGE_WORDS = /^(save|create|add|approve|reject|send|confirm|delete|remove|set\b|publish|schedule|apply|reverse|change|release|record|pay|mark|suspend|reactivate|block|unblock|activate|start|end|stop|cancel|call now|verify|revoke|reset|বাদ|অনুম|সম|সেভ|সংরক্ষণ|সংশোধন|পাঠান|নতুন|\+|active|dujoner|.* (suspend|bondho))/i;
export function looksLikeChange(label: string): boolean {
  return CHANGE_WORDS.test(label.trim());
}
