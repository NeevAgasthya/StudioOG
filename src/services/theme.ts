/**
 * Zero-flash theme controller ('light' | 'dark' | 'auto').
 * Persists user preference in localStorage under 'studio-arcade:theme'
 * and synchronizes `data-theme="light" | "dark"` on `document.documentElement`.
 */

export type ThemePreference = 'light' | 'dark' | 'auto';
export type ResolvedTheme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'studio-arcade:theme';

type ThemeListener = (pref: ThemePreference, resolved: ResolvedTheme) => void;

class ThemeController {
  private preference: ThemePreference = 'light';
  private resolved: ResolvedTheme = 'light';
  private readonly listeners = new Set<ThemeListener>();

  constructor() {
    this.initFromDomAndStorage();
  }

  private initFromDomAndStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'auto') {
        this.preference = saved;
      }
    } catch {
      // Ignore storage access errors
    }

    this.applyTheme();

    if (typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const onOsChange = () => {
        if (this.preference === 'auto') {
          this.applyTheme();
        }
      };
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', onOsChange);
      }
    }
  }

  private resolvePreference(pref: ThemePreference): ResolvedTheme {
    if (pref === 'light' || pref === 'dark') {
      return pref;
    }
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
    return 'light';
  }

  private applyTheme(): void {
    this.resolved = this.resolvePreference(this.preference);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', this.resolved);
      document.documentElement.style.colorScheme = this.resolved;
    }
    for (const listener of this.listeners) {
      listener(this.preference, this.resolved);
    }
  }

  public getPreference(): ThemePreference {
    return this.preference;
  }

  public getResolvedTheme(): ResolvedTheme {
    return this.resolved;
  }

  public setPreference(next: ThemePreference): void {
    this.preference = next;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore
      }
    }
    this.applyTheme();
  }

  public subscribe(listener: ThemeListener): () => void {
    this.listeners.add(listener);
    listener(this.preference, this.resolved);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const themeController = new ThemeController();
