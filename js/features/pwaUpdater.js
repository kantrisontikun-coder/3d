let initialized = false;
let refreshing = false;
let pendingWaitingWorker = null;

function ensureUpdateBannerElement() {
  let banner = document.getElementById('pwa-update-banner');
  if (banner) return banner;

  banner = document.createElement('aside');
  banner.id = 'pwa-update-banner';
  banner.className = 'pwa-update-banner glass-surface hidden';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');
  banner.innerHTML = `
    <span class="pwa-update-dot" aria-hidden="true"></span>
    <span class="pwa-update-text">มีเวอร์ชันใหม่พร้อมใช้งาน</span>
    <button id="btn-pwa-refresh" type="button" class="pwa-update-btn">รีเฟรชเพื่ออัปเดต</button>
    <button id="btn-pwa-dismiss" type="button" class="pwa-update-close" aria-label="ปิดการแจ้งเตือนอัปเดต">✕</button>
  `;
  document.body.appendChild(banner);
  return banner;
}

function showUpdateBanner(worker) {
  if (!worker) return;
  pendingWaitingWorker = worker;
  const banner = ensureUpdateBannerElement();
  banner.classList.remove('hidden');

  const refreshBtn = document.getElementById('btn-pwa-refresh');
  const dismissBtn = document.getElementById('btn-pwa-dismiss');

  if (refreshBtn && !refreshBtn.dataset.bound) {
    refreshBtn.dataset.bound = '1';
    refreshBtn.addEventListener('click', () => {
      if (!pendingWaitingWorker) {
        window.location.reload();
        return;
      }
      refreshBtn.disabled = true;
      refreshBtn.textContent = 'กำลังอัปเดต...';
      pendingWaitingWorker.postMessage({ type: 'SKIP_WAITING' });
    });
  }

  if (dismissBtn && !dismissBtn.dataset.bound) {
    dismissBtn.dataset.bound = '1';
    dismissBtn.addEventListener('click', () => {
      banner.classList.add('hidden');
    });
  }
}

function trackInstallingWorker(worker) {
  if (!worker) return;
  worker.addEventListener('statechange', () => {
    // Only prompt update when an older SW was already controlling the page (not first-ever install)
    if (worker.state === 'installed' && navigator.serviceWorker.controller) {
      showUpdateBanner(worker);
    }
  });
}

/**
 * Registers ./sw.js for True Offline PWA operation and listens safely for updates
 * using explicit SKIP_WAITING handoff to guarantee zero reload loops.
 */
export async function initPwaUpdater({ showToast } = {}) {
  if (initialized) return null;
  initialized = true;

  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  // Safe single-shot reload when user-approved waiting worker takes control
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing || !pendingWaitingWorker) return;
    refreshing = true;
    window.location.reload();
  });

  try {
    const registration = await navigator.serviceWorker.register('./sw.js', {
      scope: './',
      updateViaCache: 'none',
    });

    if (registration.waiting && navigator.serviceWorker.controller) {
      showUpdateBanner(registration.waiting);
    }

    if (registration.installing) {
      trackInstallingWorker(registration.installing);
    }

    registration.addEventListener('updatefound', () => {
      trackInstallingWorker(registration.installing);
    });

    // Periodically check for updates when user returns to the app online
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && navigator.onLine) {
        registration.update().catch(() => null);
      }
    });

    window.addEventListener('offline', () => {
      if (showToast) showToast('โหมดออฟไลน์ — แอปและโมเดล .glb ในเครื่องพร้อมใช้งานปกติ');
    });

    return registration;
  } catch (err) {
    console.warn('Service Worker registration skipped:', err);
    return null;
  }
}
