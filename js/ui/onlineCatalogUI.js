import { state } from '../state.js';
import { PHOSHCO_SOURCES } from '../data/onlineSources.js';
import {
  fetchPhoshcoCatalog,
  fetchCustomRepoCatalog,
  addCustomGitHubRepo,
  removeCustomGitHubRepo,
  getCustomRepos,
} from '../storage/onlineCatalog.js';
import {
  getAllCalibratedModelNames,
  getAllSavedOfflineCalibKeys,
} from '../storage/modelStore.js';
import {
  loadOnlineModelItem,
  saveCurrentOnlineModelOffline,
} from '../engine/modelLoader.js';
import { abortActiveOnlineLoad } from '../engine/mmdLoader.js';

let uiCallbacks = {
  showToast: () => {},
  onAfterFinalize: () => {},
  closeAllDrawers: () => {},
  openOfflinePanel: () => {},
  runDemoFallback: () => {},
  refreshSavedModels: () => {},
};

let currentItems = [];
let currentCalibratedSet = new Set();
let currentSavedOfflineSet = new Set();
let isSavingOffline = false;
let visibleLimit = 60;
let activeLoadToken = 0;
let loadedTabId = null;

function formatBytesMB(bytes) {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function updateConnectivityUI() {
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  state.isOnline = isOnline;

  const dot = document.getElementById('online-status-dot');
  if (dot) {
    dot.classList.toggle('is-online', isOnline);
    dot.classList.toggle('is-offline', !isOnline);
  }
  const pill = document.getElementById('btn-online-catalog');
  if (pill) {
    pill.title = isOnline ? 'คลังโมเดลออนไลน์ (เชื่อมต่อแล้ว)' : 'ขณะนี้ออฟไลน์ (ดูแคชเดิมหรือใช้โหมดออฟไลน์)';
  }
}

function showProgressOverlay(title, pct = 0, stageText = 'กำลังเตรียมข้อมูล...') {
  const wrap = document.getElementById('model-progress-bar');
  if (!wrap) return;
  wrap.classList.remove('hidden');
  const titleEl = document.getElementById('progress-model-name');
  const stageEl = document.getElementById('progress-stage-text');
  const pctEl = document.getElementById('progress-pct');
  const fillEl = document.getElementById('progress-fill');

  if (titleEl) titleEl.textContent = title;
  if (stageEl) stageEl.textContent = stageText;
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  if (pctEl) pctEl.textContent = `${clamped}%`;
  if (fillEl) fillEl.style.width = `${clamped}%`;
}

function hideProgressOverlay() {
  document.getElementById('model-progress-bar')?.classList.add('hidden');
}

function renderStatusBanner(text, showFallbackAction = false, tone = 'warn') {
  const banner = document.getElementById('online-status-banner');
  if (!banner) return;
  if (!text) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }
  banner.className = `online-status-banner is-${tone}`;
  banner.classList.remove('hidden');

  const msgSpan = document.createElement('span');
  msgSpan.textContent = text;
  banner.innerHTML = '';
  banner.appendChild(msgSpan);

  if (showFallbackAction) {
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.id = 'btn-online-fallback-offline';
    actionBtn.className = 'mini-link-btn is-accent';
    actionBtn.textContent = 'ใช้โมเดลในเครื่อง / ตัวอย่าง';
    actionBtn.addEventListener('click', () => {
      uiCallbacks.openOfflinePanel();
    });
    banner.appendChild(actionBtn);
  }
}

function renderTabs() {
  const tabsWrap = document.getElementById('online-tabs');
  if (!tabsWrap) return;
  tabsWrap.innerHTML = '';

  const baseTabs = [
    ...Object.values(PHOSHCO_SOURCES).map((s) => ({ id: s.id, label: s.label })),
    { id: 'custom', label: '+ Repo เอง' },
  ];

  baseTabs.forEach((t) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'online-tab-btn';
    btn.dataset.onlineTab = t.id;
    btn.textContent = t.label;
    if (state.onlineActiveTab === t.id || (t.id === 'custom' && state.onlineActiveTab.startsWith('custom:'))) {
      btn.classList.add('is-active');
    }
    btn.addEventListener('click', () => {
      state.onlineActiveTab = t.id;
      visibleLimit = 60;
      const searchEl = document.getElementById('online-search');
      if (searchEl) searchEl.value = '';
      loadActiveTabCatalog({ forceRefresh: false });
    });
    tabsWrap.appendChild(btn);
  });
}

function renderCustomRepoList() {
  const box = document.getElementById('online-custom-box');
  const listEl = document.getElementById('custom-repo-list');
  const showCustom = state.onlineActiveTab === 'custom' || state.onlineActiveTab.startsWith('custom:');
  box?.classList.toggle('hidden', !showCustom);
  if (!showCustom || !listEl) return;

  const repos = getCustomRepos();
  listEl.innerHTML = '';
  if (repos.length === 0) {
    const note = document.createElement('div');
    note.className = 'empty-note';
    note.textContent = 'ยังไม่มี Repo เพิ่มเติม — ใส่เช่น owner/repo แล้วกดสแกน';
    listEl.appendChild(note);
    return;
  }

  repos.forEach((r) => {
    const row = document.createElement('div');
    row.className = 'custom-repo-row';
    if (state.onlineActiveTab === r.id) row.classList.add('is-active');

    const selBtn = document.createElement('button');
    selBtn.type = 'button';
    selBtn.className = 'custom-repo-select';
    selBtn.textContent = `${r.owner}/${r.repo}`;
    selBtn.addEventListener('click', () => {
      state.onlineActiveTab = r.id;
      visibleLimit = 60;
      loadActiveTabCatalog({ forceRefresh: false });
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'saved-model-del';
    delBtn.textContent = '✕';
    delBtn.title = 'ลบ Repo นี้';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeCustomGitHubRepo(r.id);
      if (state.onlineActiveTab === r.id) {
        state.onlineActiveTab = 'custom';
        loadedTabId = null;
        currentItems = [];
      }
      renderCustomRepoList();
      renderCharacterGrid();
      uiCallbacks.showToast(`ลบ ${r.owner}/${r.repo} แล้ว`);
    });

    row.append(selBtn, delBtn);
    listEl.appendChild(row);
  });
}

let activeSelectSeq = 0;

async function handleSelectCharacter(item) {
  const mySeq = ++activeSelectSeq;
  if (state.onlineLoading) {
    abortActiveOnlineLoad();
  }
  uiCallbacks.closeAllDrawers();

  const label = item.variant && item.isSkin ? `${item.name} (${item.variant})` : item.name;
  showProgressOverlay(label, 2, 'กำลังดาวน์โหลดโมเดล...');

  let res = null;
  try {
    res = await loadOnlineModelItem(item, {
      showToast: uiCallbacks.showToast,
      onAfterFinalize: () => {
        uiCallbacks.onAfterFinalize();
        refreshOnlineCatalogBadges();
      },
      onProgress: ({ stage, loaded, total, percent }) => {
        if (mySeq !== activeSelectSeq) return;
        let stageText = 'กำลังเตรียมข้อมูล...';
        if (stage === 'download') {
          stageText = total > 0
            ? `ดาวน์โหลดไฟล์ ${formatBytesMB(loaded)} / ${formatBytesMB(total)}`
            : `กำลังดาวน์โหลด... ${formatBytesMB(loaded)}`;
        } else if (stage === 'parse') {
          stageText = 'กำลังสร้างโครงกระดูกและโมเดล 3D...';
        } else if (stage === 'textures') {
          stageText = `กำลังโหลดพื้นผิว (${loaded}/${total})...`;
        } else if (stage === 'done') {
          stageText = 'เสร็จสมบูรณ์';
        }
        showProgressOverlay(label, percent, stageText);
      },
    });
  } finally {
    if (mySeq === activeSelectSeq) {
      hideProgressOverlay();
    }
  }

  if (mySeq === activeSelectSeq && !res?.ok && !res?.aborted) {
    renderStatusBanner(res?.error || 'ไม่สามารถโหลดตัวละครนี้ได้', true, 'error');
  }
}

function renderCharacterGrid() {
  const grid = document.getElementById('online-catalog-grid');
  const countEl = document.getElementById('online-catalog-count');
  if (!grid) return;

  const q = (document.getElementById('online-search')?.value || '').trim().toLowerCase();
  const includeSkins = state.onlineIncludeSkins !== false;

  const filtered = currentItems.filter((item) => {
    if (!includeSkins && item.isSkin) return false;
    if (!q) return true;
    return (
      (item.name || '').toLowerCase().includes(q) ||
      (item.variant || '').toLowerCase().includes(q) ||
      (item.element || '').toLowerCase().includes(q) ||
      (item.weaponType || '').toLowerCase().includes(q)
    );
  });

  if (countEl) {
    countEl.textContent = filtered.length > 0
      ? `แสดง ${Math.min(visibleLimit, filtered.length)} / ${filtered.length} รายการ`
      : '0 รายการ';
  }

  grid.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    if (state.onlineActiveTab === 'custom') {
      const customRepos = getCustomRepos();
      empty.textContent = customRepos.length === 0
        ? 'ใส่ URL หรือ owner/repo ด้านบนเพื่อสแกนไฟล์ .pmx / .glb'
        : 'แตะเลือก Repo ที่เพิ่มไว้ด้านบน หรือเพิ่ม Repo ใหม่';
    } else {
      empty.textContent = q ? 'ไม่พบตัวละครที่ตรงกับคำค้นหา' : 'ไม่มีรายการโมเดลในหมวดนี้';
    }
    grid.appendChild(empty);
    return;
  }

  const slice = filtered.slice(0, visibleLimit);
  slice.forEach((item) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'online-char-card';
    if (state.currentCalibKey && state.currentCalibKey === item.calibKey) {
      card.classList.add('is-current');
    }

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'online-thumb-wrap';
    if (item.thumbUrl) {
      const img = document.createElement('img');
      img.src = item.thumbUrl;
      img.alt = item.name;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', () => {
        img.remove();
        thumbWrap.textContent = (item.name || '?').slice(0, 2).toUpperCase();
        thumbWrap.classList.add('is-fallback');
      });
      thumbWrap.appendChild(img);
    } else {
      thumbWrap.textContent = (item.name || '?').slice(0, 2).toUpperCase();
      thumbWrap.classList.add('is-fallback');
    }

    if (currentCalibratedSet.has(item.calibKey)) {
      const calBadge = document.createElement('span');
      calBadge.className = 'online-cal-badge';
      calBadge.textContent = '✓';
      calBadge.title = 'ปรับเทียบค่าเดิมแล้ว';
      thumbWrap.appendChild(calBadge);
    }

    if (currentSavedOfflineSet.has(item.calibKey) || currentSavedOfflineSet.has(item.id)) {
      const offBadge = document.createElement('span');
      offBadge.className = 'online-offline-badge';
      offBadge.textContent = 'ออฟไลน์';
      offBadge.title = 'บันทึกไว้ในเครื่องแล้ว (เปิดใช้แบบไม่ง้อเน็ตได้)';
      thumbWrap.appendChild(offBadge);
    }

    const metaWrap = document.createElement('div');
    metaWrap.className = 'online-card-meta';

    const title = document.createElement('div');
    title.className = 'online-card-name';
    title.textContent = item.name;

    const sub = document.createElement('div');
    sub.className = 'online-card-sub';
    const parts = [];
    if (item.isSkin) parts.push(item.variant);
    else if (item.element) parts.push(item.element);
    if (item.weaponType) parts.push(item.weaponType);
    if (parts.length === 0 && item.variant && item.variant !== 'Default') parts.push(item.variant);
    if (parts.length === 0) parts.push(`.${item.format}`);
    sub.textContent = parts.join(' • ');

    metaWrap.append(title, sub);
    card.append(thumbWrap, metaWrap);

    card.addEventListener('click', () => handleSelectCharacter(item));
    grid.appendChild(card);
  });

  if (filtered.length > visibleLimit) {
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'action-btn is-subtle online-more-btn';
    moreBtn.textContent = `แสดงเพิ่มอีก (${filtered.length - visibleLimit} ตัวละคร)`;
    moreBtn.addEventListener('click', () => {
      visibleLimit += 60;
      renderCharacterGrid();
    });
    grid.appendChild(moreBtn);
  }
}

export function syncSaveOfflineButtons() {
  const session = state.activeOnlineSession;
  const hasOnlineSession = Boolean(session && session.modelBuffer && state.currentModelSource === 'online');
  const storeKey = session?.calibKey || session?.item?.id || '';
  const alreadySaved = Boolean(storeKey && currentSavedOfflineSet.has(storeKey));

  const quickBtn = document.getElementById('btn-quick-save-offline');
  const quickLabel = document.getElementById('quick-save-offline-label');
  if (quickBtn) {
    quickBtn.classList.toggle('hidden', !hasOnlineSession);
    quickBtn.classList.toggle('is-saved', alreadySaved);
    quickBtn.disabled = isSavingOffline;
    if (quickLabel) {
      quickLabel.textContent = isSavingOffline
        ? 'กำลังบันทึก...'
        : (alreadySaved ? 'บันทึกออฟไลน์แล้ว ✓' : 'บันทึกใช้ออฟไลน์');
    }
  }

  const bar = document.getElementById('online-active-save-bar');
  const barName = document.getElementById('online-active-save-name');
  const barBtn = document.getElementById('btn-save-current-offline');
  if (bar) {
    bar.classList.toggle('hidden', !hasOnlineSession);
    if (barName && session) barName.textContent = session.displayName || state.currentModelName || '-';
    if (barBtn) {
      barBtn.disabled = isSavingOffline;
      barBtn.textContent = isSavingOffline
        ? 'กำลังบันทึก...'
        : (alreadySaved ? 'อัปเดตออฟไลน์ ✓' : 'บันทึกใช้ออฟไลน์');
    }
  }
}

async function handleSaveCurrentOffline() {
  if (isSavingOffline) return;
  const session = state.activeOnlineSession;
  if (!session || !session.modelBuffer) {
    uiCallbacks.showToast('กรุณาเปิดโมเดลจากคลังออนไลน์ก่อนบันทึก');
    return;
  }

  isSavingOffline = true;
  syncSaveOfflineButtons();
  const label = session.displayName || state.currentModelName || 'โมเดล';
  showProgressOverlay(`บันทึกออฟไลน์: ${label}`, 5, 'กำลังเตรียมไฟล์และพื้นผิว...');

  try {
    await saveCurrentOnlineModelOffline({
      showToast: uiCallbacks.showToast,
      onProgress: ({ stage, loaded, total, percent }) => {
        let stageText = 'กำลังเตรียมข้อมูล...';
        if (stage === 'textures') {
          stageText = `กำลังเก็บพื้นผิวออฟไลน์ (${loaded}/${total})...`;
        } else if (stage === 'save') {
          stageText = 'กำลังบันทึกลง IndexedDB ในเครื่อง...';
        } else if (stage === 'done') {
          stageText = 'บันทึกเสร็จสมบูรณ์';
        }
        showProgressOverlay(`บันทึกออฟไลน์: ${label}`, percent, stageText);
      },
      onSaved: async () => {
        await uiCallbacks.refreshSavedModels();
        await refreshOnlineCatalogBadges();
      },
    });
  } finally {
    isSavingOffline = false;
    hideProgressOverlay();
    syncSaveOfflineButtons();
  }
}

export async function refreshOnlineCatalogBadges() {
  try {
    const [calSet, savedSet] = await Promise.all([
      getAllCalibratedModelNames(),
      getAllSavedOfflineCalibKeys(),
    ]);
    currentCalibratedSet = calSet;
    currentSavedOfflineSet = savedSet;
    syncSaveOfflineButtons();
    const panel = document.getElementById('online-catalog-panel');
    if (panel && !panel.classList.contains('hidden')) {
      renderCharacterGrid();
    }
  } catch {
    // Ignore IDB badge read failures cleanly
  }
}

export async function loadActiveTabCatalog({ forceRefresh = false } = {}) {
  const token = ++activeLoadToken;
  updateConnectivityUI();
  renderTabs();
  renderCustomRepoList();

  const tab = state.onlineActiveTab;
  const grid = document.getElementById('online-catalog-grid');
  const countEl = document.getElementById('online-catalog-count');

  if (tab === 'custom') {
    const repos = getCustomRepos();
    if (repos.length > 0) {
      state.onlineActiveTab = repos[0].id;
      return loadActiveTabCatalog({ forceRefresh });
    }
    loadedTabId = 'custom';
    currentItems = [];
    renderStatusBanner(null);
    renderCharacterGrid();
    return;
  }

  // Fast path: keep current DOM intact when reopening the same loaded tab while online
  if (!forceRefresh && state.isOnline && loadedTabId === tab && currentItems.length > 0) {
    refreshOnlineCatalogBadges();
    return;
  }

  if (grid && loadedTabId !== tab) {
    grid.innerHTML = '<div class="empty-note">กำลังโหลดรายชื่อตัวละคร...</div>';
  }
  if (countEl && loadedTabId !== tab) countEl.textContent = '...';

  let result;
  const isCustom = tab.startsWith('custom:');
  if (isCustom) {
    const repoMeta = getCustomRepos().find((r) => r.id === tab);
    if (!repoMeta) {
      state.onlineActiveTab = 'custom';
      loadedTabId = null;
      currentItems = [];
      renderCustomRepoList();
      renderCharacterGrid();
      return;
    }
    const [res, calSet, savedSet] = await Promise.all([
      fetchCustomRepoCatalog(repoMeta, { forceRefresh }),
      getAllCalibratedModelNames(),
      getAllSavedOfflineCalibKeys(),
    ]);
    result = res;
    currentCalibratedSet = calSet;
    currentSavedOfflineSet = savedSet;
  } else {
    const [res, calSet, savedSet] = await Promise.all([
      fetchPhoshcoCatalog(tab, { forceRefresh }),
      getAllCalibratedModelNames(),
      getAllSavedOfflineCalibKeys(),
    ]);
    result = res;
    currentCalibratedSet = calSet;
    currentSavedOfflineSet = savedSet;
  }

  if (token !== activeLoadToken) return;

  loadedTabId = tab;
  currentItems = result.items || [];

  if (result.error) {
    renderStatusBanner(result.error, true, result.fromCache ? 'warn' : 'error');
  } else if (result.unsupportedBpmxCount > 0 && currentItems.length === 0) {
    renderStatusBanner(
      `พบเฉพาะไฟล์ .bpmx จำนวน ${result.unsupportedBpmxCount} ไฟล์ (ไม่รองรับบนเว็บ)`,
      true,
      'warn'
    );
  } else if (!state.isOnline && result.fromCache) {
    renderStatusBanner('ออฟไลน์ — แสดงรายชื่อที่แคชไว้ล่าสุด (การโหลดโมเดลใหม่ต้องใช้อินเทอร์เน็ต)', true, 'warn');
  } else {
    renderStatusBanner(null);
  }

  syncSaveOfflineButtons();
  renderCharacterGrid();
}

export function initOnlineCatalogUI(callbacks = {}) {
  uiCallbacks = { ...uiCallbacks, ...callbacks };
  updateConnectivityUI();

  document.getElementById('online-search')?.addEventListener('input', () => {
    visibleLimit = 60;
    renderCharacterGrid();
  });

  const skinBtn = document.getElementById('btn-online-skins');
  skinBtn?.addEventListener('click', () => {
    state.onlineIncludeSkins = !state.onlineIncludeSkins;
    skinBtn.classList.toggle('is-active', state.onlineIncludeSkins);
    skinBtn.textContent = state.onlineIncludeSkins ? 'สกิน: แสดง' : 'สกิน: ซ่อน';
    visibleLimit = 60;
    renderCharacterGrid();
  });

  document.getElementById('btn-online-refresh')?.addEventListener('click', () => {
    loadActiveTabCatalog({ forceRefresh: true });
    uiCallbacks.showToast('กำลังอัปเดตรายชื่อจากคลังออนไลน์...');
  });

  document.getElementById('btn-save-current-offline')?.addEventListener('click', handleSaveCurrentOffline);
  document.getElementById('btn-quick-save-offline')?.addEventListener('click', handleSaveCurrentOffline);

  document.getElementById('btn-progress-cancel')?.addEventListener('click', () => {
    abortActiveOnlineLoad();
    hideProgressOverlay();
  });

  const addCustomBtn = document.getElementById('btn-add-custom-repo');
  const customInput = document.getElementById('custom-repo-input');

  const submitCustomRepo = async () => {
    const val = (customInput?.value || '').trim();
    if (!val) {
      uiCallbacks.showToast('กรุณาใส่ GitHub URL หรือ owner/repo');
      return;
    }
    if (addCustomBtn) {
      addCustomBtn.disabled = true;
      addCustomBtn.textContent = 'กำลังสแกน...';
    }

    const res = await addCustomGitHubRepo(val);

    if (addCustomBtn) {
      addCustomBtn.disabled = false;
      addCustomBtn.textContent = '+ สแกน';
    }

    if (!res.ok) {
      renderStatusBanner(res.error, true, 'error');
      uiCallbacks.showToast(res.error);
      return;
    }

    if (customInput) customInput.value = '';
    state.onlineActiveTab = res.repo.id;
    loadedTabId = null;
    renderCustomRepoList();

    if (res.count === 0 && res.unsupportedBpmxCount > 0) {
      const msg = `เพิ่ม ${res.repo.owner}/${res.repo.repo} แล้ว แต่พบเฉพาะ .bpmx (${res.unsupportedBpmxCount} ไฟล์) ไม่พบ .pmx/.glb`;
      uiCallbacks.showToast(msg);
    } else if (res.count === 0) {
      uiCallbacks.showToast(`ไม่พบไฟล์ .pmx/.glb/.gltf ใน ${res.repo.owner}/${res.repo.repo}`);
    } else {
      uiCallbacks.showToast(`เพิ่ม ${res.repo.owner}/${res.repo.repo} สำเร็จ (${res.count} โมเดล)`);
    }

    await loadActiveTabCatalog({ forceRefresh: false });
  };

  addCustomBtn?.addEventListener('click', submitCustomRepo);
  customInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitCustomRepo();
    }
  });

  syncSaveOfflineButtons();
  renderTabs();
}
