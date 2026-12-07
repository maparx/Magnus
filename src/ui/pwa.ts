/**
 * App shell (spec, "Platform": installable, full-screen, landscape, offline).
 *
 * - Install: on Android Chrome the browser offers an install prompt once the
 *   manifest and service worker qualify; the game keeps it and shows an
 *   "Install app" button on the home menu instead of a banner.
 * - Landscape: the installed app is locked to landscape by the manifest. In
 *   a browser tab, "Play full screen" enters full screen and locks the
 *   orientation where the browser allows it; otherwise the "rotate your
 *   phone" screen shows in portrait (style.css).
 * - Offline: the service worker (public/sw.js, with the file list written at
 *   build time by vite.config.ts) caches the whole game on first load.
 */

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export class Pwa {
  private deferred: InstallPrompt | null = null;
  private listeners = new Set<() => void>();

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferred = e as InstallPrompt;
      this.changed();
    });
    window.addEventListener('appinstalled', () => {
      this.deferred = null;
      this.changed();
    });
    document.addEventListener('fullscreenchange', () => this.changed());
    if (this.installed) void this.lockLandscape();
  }

  onChange(fn: () => void): void {
    this.listeners.add(fn);
  }

  private changed(): void {
    this.listeners.forEach((fn) => fn());
  }

  /** Running as the installed app. */
  get installed(): boolean {
    const mm = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;
    return mm('(display-mode: fullscreen)') || mm('(display-mode: standalone)') || (navigator as { standalone?: boolean }).standalone === true;
  }

  get canInstall(): boolean {
    return this.deferred !== null && !this.installed;
  }

  async install(): Promise<void> {
    const d = this.deferred;
    if (!d) return;
    this.deferred = null;
    await d.prompt().catch(() => undefined);
    this.changed();
  }

  /** A browser tab on a touch device that could go full screen. */
  get canFullscreen(): boolean {
    return (
      !this.installed &&
      typeof document !== 'undefined' &&
      !!document.fullscreenEnabled &&
      !document.fullscreenElement &&
      typeof matchMedia === 'function' &&
      matchMedia('(pointer: coarse)').matches
    );
  }

  async fullscreen(): Promise<void> {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      return;
    }
    await this.lockLandscape();
  }

  private async lockLandscape(): Promise<void> {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    try {
      await o.lock?.('landscape');
    } catch {
      // Not allowed here (desktop, or not full screen): the rotate screen covers portrait.
    }
  }

  /** Registers the service worker (production builds). */
  register(): void {
    if (!('serviceWorker' in navigator)) return;
    const go = () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
    if (document.readyState === 'complete') go();
    else window.addEventListener('load', go);
  }
}
