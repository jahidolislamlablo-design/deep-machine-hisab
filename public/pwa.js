(function () {
  const DISMISS_KEY = 'pwa_install_dismissed_at';
  const DISMISS_DAYS = 3;

  const banner = document.getElementById('pwaInstallBanner');
  const installBtn = document.getElementById('pwaInstallBtn');
  const dismissBtn = document.getElementById('pwaDismissBtn');
  const hintEl = document.getElementById('pwaInstallHint');

  if (!banner || !installBtn || !dismissBtn) return;

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  if (isStandalone) return;

  const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || 0);
  if (dismissedAt && Date.now() - dismissedAt < DISMISS_DAYS * 24 * 60 * 60 * 1000) {
    return;
  }

  let deferredPrompt = null;

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.error('ServiceWorker registration failed:', err);
      });
    });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.classList.remove('hidden');
    if (hintEl) {
      hintEl.textContent = 'সহজে ব্যবহার করতে ফোনের হোম স্ক্রিনে যোগ করুন';
    }
    banner.classList.remove('hidden');
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    if (outcome === 'accepted') {
      banner.classList.add('hidden');
    }
  });

  dismissBtn.addEventListener('click', () => {
    banner.classList.add('hidden');
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    banner.classList.add('hidden');
  });

  // iOS Safari fallback (no beforeinstallprompt event)
  const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  const isSafari = /safari/i.test(window.navigator.userAgent) && !/crios|fxios|edgios/i.test(window.navigator.userAgent);
  if (isIos && isSafari) {
    installBtn.classList.add('hidden');
    if (hintEl) {
      hintEl.textContent = 'নিচের Share বাটনে ট্যাপ করে "Add to Home Screen" নির্বাচন করুন';
    }
    banner.classList.remove('hidden');
  }
})();
