import { Capacitor, SystemBars, SystemBarsStyle, type PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';
import { getHomeUrl } from './post-url';
import { getPublishedUrl } from './post-source';

/** Shared by the desktop and the standalone article pages. */
export function setupNativeShell(handleBack?: () => boolean, onResume?: () => void): () => void {
  if (Capacitor.getPlatform() !== 'android') return () => {};

  let disposed = false;
  let backListener: PluginListenerHandle | undefined;
  let resumeListener: PluginListenerHandle | undefined;
  const root = document.documentElement;
  root.dataset.native = 'android';

  const syncSystemBars = () => {
    void SystemBars.setStyle({ style: root.dataset.theme === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark })
      .catch(error => console.error('Unable to update system bars', error));
  };
  syncSystemBars();
  const themeObserver = new MutationObserver(syncSystemBars);
  themeObserver.observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  // Capacitor's local server sends extensionless paths to the homepage.
  // Explicit filenames keep Astro's static article pages inside the APK.
  const handleLink = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!link || link.hasAttribute('download')) return;
    const url = new URL(link.href, window.location.href);
    if (!['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol)) return;

    if (url.origin === window.location.origin) {
      // Packaged standalone pages are snapshots. Use the published reading page.
      if (url.pathname.startsWith(`${getHomeUrl()}posts/`)) {
        event.preventDefault();
        window.location.assign(getPublishedUrl(url.pathname + url.search + url.hash));
        return;
      }
      if (url.pathname.endsWith('/') && url.pathname !== getHomeUrl()) {
        url.pathname += 'index.html';
      }
      if (url.href === link.href && link.target !== '_blank') return;
    }

    event.preventDefault();
    // The native bridge sends external hosts/mail/tel to Android ACTION_VIEW.
    // Internal target=_blank links navigate in this WebView instead of a popup.
    window.location.assign(url.href);
  };
  // Article-list permalinks stop bubbling in React to avoid selecting the row.
  document.addEventListener('click', handleLink, true);

  void App.addListener('backButton', ({ canGoBack }) => {
    if (disposed || handleBack?.()) return;
    const isHome = window.location.pathname === getHomeUrl()
      || window.location.pathname === `${getHomeUrl()}index.html`;
    if (!isHome) {
      if (canGoBack) window.history.back();
      else window.location.replace(getHomeUrl());
    } else {
      void App.minimizeApp().catch(error => console.error('Unable to minimize app', error));
    }
  }).then(listener => {
    if (disposed) void listener.remove();
    else backListener = listener;
  }).catch(error => console.error('Unable to register Android back button', error));

  if (onResume) {
    void App.addListener('appStateChange', ({ isActive }) => { if (isActive && !disposed) onResume(); })
      .then(listener => {
        if (disposed) void listener.remove();
        else resumeListener = listener;
      }).catch(error => console.error('Unable to register app resume', error));
  }

  return () => {
    disposed = true;
    document.removeEventListener('click', handleLink, true);
    themeObserver.disconnect();
    void backListener?.remove();
    void resumeListener?.remove();
  };
}
