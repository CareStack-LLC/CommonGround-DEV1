'use client';

import { createContext, useContext } from 'react';

/**
 * KidSpace is light only: one warm, cream palette (tokens live under
 * `.child-portal` in globals.css). This provider never writes `.dark` (or
 * removes it) on <html>; the rest of the app owns that class.
 *
 * The context keeps its old shape so existing callers keep compiling, but
 * `resolvedTheme` is always 'light' and the setters do nothing.
 */
type KidSpaceTheme = 'light';

interface KidSpaceThemeContextType {
  theme: KidSpaceTheme;
  resolvedTheme: KidSpaceTheme;
  setTheme: (theme: KidSpaceTheme) => void;
  toggleTheme: () => void;
}

const noop = () => {};

const LIGHT_ONLY: KidSpaceThemeContextType = {
  theme: 'light',
  resolvedTheme: 'light',
  setTheme: noop,
  toggleTheme: noop,
};

const KidSpaceThemeContext = createContext<KidSpaceThemeContextType>(LIGHT_ONLY);

export function KidSpaceThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <KidSpaceThemeContext.Provider value={LIGHT_ONLY}>
      <div className="child-portal min-h-dvh">{children}</div>
    </KidSpaceThemeContext.Provider>
  );
}

export function useKidSpaceTheme() {
  return useContext(KidSpaceThemeContext);
}
