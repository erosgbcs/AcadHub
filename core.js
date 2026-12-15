
// ============================================================
// ACADHUB SUITE - PART 1 of 3: CORE & CONTENT
// (config, firebase, utils, theme, API, tabs, file upload,
//  skeleton, reviewer generation, share, results nav, notes)
// LOAD ORDER: load this file FIRST, then acadhub-study.js,
// then acadhub-app.js
// ============================================================

// ============================================================
// FIREBASE CONFIGURATION
// ============================================================
const firebaseConfig = {
  apiKey: "AIzaSyDQA4BN_3jyBWPQGWbYaHhq-aswIP7NvNg",
  authDomain: "acadhub-visitors-69180.firebaseapp.com",
  projectId: "acadhub-visitors-69180",
  storageBucket: "acadhub-visitors-69180.firebasestorage.app",
  messagingSenderId: "292893836149",
  appId: "1:292893836149:web:8345f25b7c68974eaec93c",
  measurementId: "G-CY6WD8V98H"
};

// ============================================================
// SAFE FIREBASE INITIALIZATION (works offline)
// ============================================================
let db = null;
let auth = null;
let firebaseAvailable = false;
const SUBJECT_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#ef4444', '#8b5cf6', '#64748b'];

// ---- Mastery threshold ----
// A card is considered "mastered" once its spaced-repetition interval
// reaches this many days. Lower = easier to fill the bar (more motivating);
// higher = stricter (closer to Anki's classic 21-day "mature" cutoff).
const MASTERY_THRESHOLD_DAYS = 7;   // ← change this to 3, 7, 14, 21, 30 …

// ---- Saved list filter/sort state ----
const SAVED_FILTERS_LS = 'acadhub_saved_filters';
let savedSortMode = 'newest';
let savedTypeFilter = 'all';
let savedSubjectFilter = 'all';
let extendingItemId = null;   // ← stable ID instead of volatile array index

function loadSavedFilters() {
  const s = safeLocalStorageGet(SAVED_FILTERS_LS, {});
  savedSortMode = s.sort || 'newest';
  savedTypeFilter = s.type || 'all';
  savedSubjectFilter = s.subject || 'all';
}
function persistSavedFilters() {
  safeLocalStorageSet(SAVED_FILTERS_LS, {
    sort: savedSortMode,
    type: savedTypeFilter,
    subject: savedSubjectFilter,
  });
}
function setSavedSort(v) { savedSortMode = v; persistSavedFilters(); renderSavedList(); }
function setSavedTypeFilter(v) { savedTypeFilter = v; persistSavedFilters(); renderSavedList(); }
function setSavedSubjectFilter(v) { savedSubjectFilter = v; persistSavedFilters(); renderSavedList(); }
function resetSavedFilters() {
  savedSortMode = 'newest';
  savedTypeFilter = 'all';
  savedSubjectFilter = 'all';
  persistSavedFilters();
  renderSavedList();
}

function getSavedItemType(item) {
  const hasCards = (item?.data?.flashcards?.length || 0) > 0;
  const q = item?.data?.quiz || {};
  const hasQuiz = Object.values(q).some(arr => Array.isArray(arr) && arr.length > 0);
  return (hasCards || hasQuiz) ? 'reviewer' : 'summary';
}

function getDeckMastery(item) {
  const cards = item?.data?.flashcards || [];
  if (!cards.length) return null;
  const srs = getSrsData();
  const seen = new Set();
  let mastered = 0;
  cards.forEach(c => {
    const key = flashcardKey(c);
    if (!key || seen.has(key)) return;
    seen.add(key);
    const r = srs[key];
    if (r && (r.interval || 0) >= MASTERY_THRESHOLD_DAYS) mastered++;
  });
  return { mastered, total: seen.size };
}


let actionSheetIndex = null;

// ---- Auth gating helpers ----
// Holds the action to run after a successful sign-in / sign-up
let pendingAuthAction = null;
let pendingAuthReason = '';

function isUserSignedIn() {
  return !!(firebaseAvailable && auth && auth.currentUser);
}

/**
 * Gate an action behind sign-in.
 * @param {string} reason     — message shown in the auth modal
 * @param {function} callback — run after successful login/signup
 * @returns {boolean} true if the user was signed in and callback ran immediately
 */
function requireAuth(reason, callback) {
  if (!firebaseAvailable) {
    showNotification('Sign-in is unavailable right now. Please try again later.', 'warning');
    return false;
  }
  if (isUserSignedIn()) {
    try { callback(); } catch (e) {
      console.error('Post-auth action failed:', e);
      showNotification('Something went wrong: ' + ((e && e.message) || e), 'error');
    }
    return true;
  }
  pendingAuthAction = typeof callback === 'function' ? callback : null;
  pendingAuthReason = reason || 'Sign in to continue.';
  openAuthModal();
  return false;
}

function showAuthReason() {
  const reasonEl = document.getElementById('authReason');
  if (!reasonEl) return;
  if (pendingAuthReason) {
    reasonEl.textContent = pendingAuthReason;
    reasonEl.classList.remove('hidden');
  } else {
    reasonEl.textContent = '';
    reasonEl.classList.add('hidden');
  }
}

function clearPendingAuth() {
  pendingAuthAction = null;
  pendingAuthReason = '';
  showAuthReason();
}
try {
  if (typeof firebase !== 'undefined') {
    firebase.initializeApp(firebaseConfig);
    db = firebase.firestore();
    auth = firebase.auth();
    firebaseAvailable = true;

    // Enable offline persistence
    db.enablePersistence()
      .then(() => console.log('✅ Firebase offline persistence enabled'))
      .catch((err) => {
        if (err.code === 'failed-precondition') {
          console.warn('⚠️ Multiple tabs open - persistence disabled');
        } else if (err.code === 'unimplemented') {
          console.warn('⚠️ Browser does not support offline persistence');
        }
      });
  } else {
    console.warn('⚠️ Firebase SDK not loaded. Running in offline mode.');
  }
} catch (err) {
  console.error('Firebase initialization failed:', err);
  firebaseAvailable = false;
}


// ============================================================
// BACKEND API CONFIGURATION
// ============================================================
const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
const API_BASE_URL = window.ACADHUB_API_URL || (isLocalHost ? 'http://127.0.0.1:8000' : 'https://acad-hub-rho.vercel.app');

const API_ENDPOINTS = {
  health: '/api/health',
  generateAI: '/api/generate-reviewer',
  generateTest: '/api/generate-test',
  chat: '/api/chat',
  flashcards: '/api/flashcards',
  quiz: '/api/quiz',
  enrich: '/api/enrich'
};

// ============================================================
// GLOBAL VARIABLES
// ============================================================
let isSignUpMode = false;
let selectedRating = 0;
let currentTab = 'notes';
// Splash screen timing
const splashStartTime = Date.now();
const SPLASH_MIN_VISIBLE_MS = 3500;
let splashProgressTimer = null;
let splashProgress = 0;

function startSplashProgress() {
  const fill = document.getElementById('splashProgressFill');
  const text = document.getElementById('splashProgressText');
  if (!fill || !text) return;

  splashProgress = 0;
  splashProgressTimer = setInterval(() => {
    const remaining = 90 - splashProgress;
    const step = Math.max(0.3, remaining * 0.08);
    splashProgress = Math.min(90, splashProgress + step);
    fill.style.width = splashProgress + '%';
    text.textContent = Math.round(splashProgress) + '%';
  }, 120);
}

function completeSplashProgress() {
  if (splashProgressTimer) {
    clearInterval(splashProgressTimer);
    splashProgressTimer = null;
  }
  const fill = document.getElementById('splashProgressFill');
  const text = document.getElementById('splashProgressText');
  if (fill) fill.style.width = '100%';
  if (text) text.textContent = '100%';
}







let testQuestions = [];
let currentQuestionIndex = 0;
let testScore = 0;
let testDifficulty = 'easy';
let testTimer = null;
let testSecondsRemaining = 0;
let testQuestionStartedAt = 0;
let testPaused = false;
let testElapsedSeconds = 0;
let testMode = 'standard';
let testQuestionTimes = [];
let testHistory = [];
let testKeyboardBound = false;
const TEST_ATTEMPT_LS = 'acadhub_test_attempt';
const TEST_HISTORY_LS = 'acadhub_test_history';
const TEST_TIME_LIMITS = { easy: 0, medium: 20, hard: 15 };
let currentResults = null;
let offlineQueue = [];
let backendAvailable = false;
let calendarMonth = new Date().getMonth();
let calendarYear = new Date().getFullYear();
let selectedCalendarDate = null;
// ============================================================
// UTILITY FUNCTIONS
// ============================================================
// ============================================================
// THEME SYSTEM
// ============================================================
const THEME_PRESETS = {
  midnight: { label: 'Midnight', accent: '#6366f1', bgBody: '#0a0a12', bgCardSolid: '#1a1a2e', radiusCard: 1.5, radiusBtn: 0.75, blur: 12, density: 1 },
  ocean:    { label: 'Ocean',    accent: '#0ea5e9', bgBody: '#0a1420', bgCardSolid: '#132436', radiusCard: 1.5, radiusBtn: 0.75, blur: 12, density: 1 },
  forest:   { label: 'Forest',   accent: '#10b981', bgBody: '#0a1410', bgCardSolid: '#15261e', radiusCard: 1.5, radiusBtn: 0.75, blur: 12, density: 1 },
  sunset:   { label: 'Sunset',   accent: '#f97316', bgBody: '#150a08', bgCardSolid: '#2a1612', radiusCard: 1.5, radiusBtn: 0.75, blur: 12, density: 1 },
  rose:     { label: 'Rose',     accent: '#ec4899', bgBody: '#130a12', bgCardSolid: '#251323', radiusCard: 1.5, radiusBtn: 0.75, blur: 12, density: 1 },
  mono:     { label: 'Mono',     accent: '#64748b', bgBody: '#0e0e11', bgCardSolid: '#1c1c22', radiusCard: 1.5, radiusBtn: 0.75, blur: 12, density: 1 },
};

let currentTheme = { preset: 'midnight', overrides: {} };

// ---- Color math ----
function lightenHex(hex, amount) {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 0xff) + (255 - ((n >> 16) & 0xff)) * amount));
  const g = Math.min(255, Math.round(((n >> 8) & 0xff) + (255 - ((n >> 8) & 0xff)) * amount));
  const b = Math.min(255, Math.round((n & 0xff) + (255 - (n & 0xff)) * amount));
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}
// ---- Apply theme ----
function resolveTheme(theme) {
  const base = THEME_PRESETS[theme.preset] || THEME_PRESETS.midnight;
  return { ...base, ...(theme.overrides || {}) };
}

function applyTheme(theme) {
  const t = resolveTheme(theme);
  const root = document.documentElement;
  
  // Accent + derived
  root.style.setProperty('--accent', t.accent);
  root.style.setProperty('--accent2', lightenHex(t.accent, 0.15));
  
  // NEW: RGB components for rgba() consumption
  const rgb = (hex) => {
    const n = parseInt(hex.replace('#', ''), 16);
    return `${(n >> 16) & 0xff}, ${(n >> 8) & 0xff}, ${n & 0xff}`;
  };
  root.style.setProperty('--accent-rgb', rgb(t.accent));
  root.style.setProperty('--accent2-rgb', rgb(lightenHex(t.accent, 0.15)));

// Backgrounds (dark mode only — light mode uses CSS defaults)
if (!root.classList.contains('light')) {
  if (t.bgBody) root.style.setProperty('--bg-body', t.bgBody);
  if (t.bgCardSolid) root.style.setProperty('--bg-card-solid', t.bgCardSolid);
} else {
  root.style.removeProperty('--bg-body');
  root.style.removeProperty('--bg-card-solid');
}

  // Radius
  if (t.radiusCard !== undefined) root.style.setProperty('--radius-card', t.radiusCard + 'rem');
  if (t.radiusBtn !== undefined) {
    root.style.setProperty('--radius-btn', t.radiusBtn + 'rem');
    root.style.setProperty('--radius-input', t.radiusBtn + 'rem');
    root.style.setProperty('--radius-lg', (t.radiusBtn + 0.25) + 'rem');
  }

  // Blur
  if (t.blur !== undefined) root.style.setProperty('--card-blur', t.blur + 'px');

  // Density
  root.classList.remove('density-compact', 'density-comfy', 'density-spacious');
  const densityClass = t.density === 0.85 ? 'density-compact'
                     : t.density === 1.15 ? 'density-spacious'
                     : 'density-comfy';
  root.classList.add(densityClass);

  // Update meta theme-color for Android status bar
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', t.accent);
}

// ---- Persist ----
function saveTheme(theme) {
  safeLocalStorageSet('acadhub_theme', theme);
  if (firebaseAvailable && auth && auth.currentUser) {
    db.collection('users').doc(auth.currentUser.uid)
      .set({ theme: theme }, { merge: true })
      .catch(err => console.error('Error saving theme:', err));
  }
}

// ---- User actions ----
function selectThemePreset(presetKey) {
  currentTheme = { preset: presetKey, overrides: {} };
  applyTheme(currentTheme);
  saveTheme(currentTheme);
  renderThemePresets();
}

function updateThemeOverride(key, value) {
  currentTheme.overrides = { ...currentTheme.overrides, [key]: value };
  applyTheme(currentTheme);
  saveTheme(currentTheme);
  renderThemePresets();  // in case it affects active state
}

function resetThemeOverrides() {
  currentTheme.overrides = {};
  applyTheme(currentTheme);
  saveTheme(currentTheme);
  renderThemePresets();
  syncThemeControls();
}

// ---- Init ----
function loadTheme() {
  // Migration: if user had old accent_color only, seed a theme
  const existing = safeLocalStorageGet('acadhub_theme', null);
  if (existing && existing.preset) {
    currentTheme = existing;
  } else {
    const legacyAccent = safeLocalStorageGet('accent_color', null);
    if (legacyAccent) {
      currentTheme = {
        preset: 'midnight',
        overrides: { accent: legacyAccent },
      };
    }
  }
  applyTheme(currentTheme);
}



function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.error(`Error saving to localStorage (${key}):`, err);
    return false;
  }
}
// ---- Compose the share message ----
function buildShareMessage() {
  const authorName = (currentSharedAuthor && currentSharedAuthor.name) ? currentSharedAuthor.name : 'Anonymous';
  const subjectName = (currentSharedSubject && currentSharedSubject.name) ? currentSharedSubject.name : null;

  const lines = [];
  lines.push('Hey! Try to check out this study reviewer 👇');
  lines.push('');
  if (currentSharedTitle) lines.push(`📘 ${currentSharedTitle}`);
  lines.push(`✍️ Made by ${authorName}`);
  if (subjectName) lines.push(`🏷️ Subject: ${subjectName}`);
  lines.push('');
  lines.push(currentSharedLink);
  return lines.join('\n');
}

function safeLocalStorageGet(key, defaultValue = null) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : defaultValue;
  } catch (err) {
    console.error(`Error reading from localStorage (${key}):`, err);
    return defaultValue;
  }
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
}

function shuffleArray(array) {
  const newArray = [...array];
  for (let i = newArray.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
  }
  return newArray;
}
function hideSplashScreen() {
  const splash = document.getElementById('splashScreen');
  if (!splash) return;

  const elapsed = Date.now() - splashStartTime;
  const waitFor = Math.max(0, SPLASH_MIN_VISIBLE_MS - elapsed);

  setTimeout(() => {
    completeSplashProgress();
    
    // ✅ FIX: Stop the carousel before hiding the splash screen
    stopTipCarousel(); 
    
    setTimeout(() => {
      splash.classList.add('splash-hide');
      setTimeout(() => splash.remove(), 500);
    }, 250);
  }, waitFor);
}
// NOTIFICATION SYSTEM
// ============================================================
function showNotification(message, type = 'success') {
  // Play matching sound
  const soundMap = { success: 'success', error: 'error', warning: 'warning', info: 'info' };
  if (typeof SoundEngine !== 'undefined') SoundEngine.play(soundMap[type] || 'info');

  const existing = document.getElementById('appNotification');
  if (existing) existing.remove();

  const styles = {
    success: { bg: 'rgba(16, 185, 129, 0.15)', border: 'rgba(16, 185, 129, 0.3)', color: '#34d399', icon: 'fa-circle-check' },
    error: { bg: 'rgba(239, 68, 68, 0.15)', border: 'rgba(239, 68, 68, 0.3)', color: '#f87171', icon: 'fa-circle-xmark' },
    warning: { bg: 'rgba(245, 158, 11, 0.15)', border: 'rgba(245, 158, 11, 0.3)', color: '#fbbf24', icon: 'fa-triangle-exclamation' },
    info: { bg: 'rgba(99, 102, 241, 0.15)', border: 'rgba(99, 102, 241, 0.3)', color: '#a5b4fc', icon: 'fa-circle-info' }
  };

  const style = styles[type] || styles.success;
  const notification = document.createElement('div');
  notification.id = 'appNotification';
  notification.style.cssText = `
    position: fixed; top: 1rem; right: 1rem; z-index: 1000;
    padding: 1rem 1.25rem; background: ${style.bg};
    border: 1px solid ${style.border}; border-radius: 0.75rem;
    color: ${style.color}; font-size: 0.9rem; font-weight: 600;
    display: flex; align-items: center; gap: 0.75rem;
    min-width: 280px; max-width: 400px;
    animation: slideInRight 0.3s ease;
    backdrop-filter: blur(12px);
    box-shadow: 0 8px 24px rgba(0,0,0,0.2);
  `;
  notification.innerHTML = `
    <i class="fa-solid ${style.icon} text-lg"></i>
    <span style="flex:1;">${message}</span>
    <button onclick="this.parentElement.remove()"
            style="background:none;border:none;color:${style.color};cursor:pointer;font-size:1.1rem;">
      ×
    </button>
  `;
  document.body.appendChild(notification);

  setTimeout(() => {
    if (notification.parentElement) {
      notification.style.opacity = '0';
      notification.style.transition = 'opacity 0.3s ease';
      setTimeout(() => notification.remove(), 300);
    }
  }, 4000);
}

// ============================================================
// API CALL FUNCTIONS
// ============================================================
async function apiCall(endpoint, options = {}) {
  // Fail fast with a friendly message when offline
  if (!navigator.onLine) {
    throw new Error('You are offline. AI features need an internet connection.');
  }

  const url = API_BASE_URL + endpoint;
  
  const config = {
    method: options.method || 'POST',
    headers: {
      ...options.headers
    }
  };

  // Attach Firebase ID token so the backend can enforce per-user limits.
  if (firebaseAvailable && auth && auth.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken();
      config.headers['Authorization'] = 'Bearer ' + idToken;
    } catch (e) {
      console.warn('Could not get auth token:', e);
    }
  }

  if (options.formData) {
  config.body = options.formData;
} else if (options.json) {
  config.headers['Content-Type'] = 'application/json';
  config.body = JSON.stringify(options.json);
}

  // Abort after a generous timeout so a hung AI provider never freezes the UI
  const timeoutMs = options.timeoutMs ?? 120000;
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);

  // Combine caller-provided signal with our timeout signal
  const combinedSignal = options.signal
    ? (() => {
        const ac = new AbortController();
        const unregister = () => ac.abort();
        options.signal.addEventListener('abort', unregister, { once: true });
        timeoutController.signal.addEventListener('abort', unregister, { once: true });
        return ac.signal;
      })()
    : timeoutController.signal;

  config.signal = combinedSignal;

  try {
    const response = await fetch(url, config);
    clearTimeout(timeoutId);
    if (!response.ok) {
      const errorData = await response.json().catch(() => null);
      throw new Error(errorData?.detail || `API error: ${response.status}`);
    }
    return await response.json();
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error(`Request timed out after ${timeoutMs / 1000}s. The AI provider may be slow or unreachable.`);
    }
    console.error(`API call failed (${endpoint}):`, err);
    throw err;
  }
}

async function checkBackendHealth() {
  const statusEl = document.getElementById('backendStatus');

  const setStatus = (state) => {
    if (!statusEl) return;
    statusEl.className = 'status-dot ' + state;
    statusEl.title =
      state === 'online'  ? 'Backend online' :
      state === 'offline' ? 'Backend offline — using local mode' :
                            'Checking connection…';
  };

  // Fast-fail when navigator reports no connection
  if (!navigator.onLine) {
    backendAvailable = false;
    setStatus('offline');
    return false;
  }

  setStatus('checking');

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    const response = await fetch(API_BASE_URL + API_ENDPOINTS.health, {
      method: 'GET',
      signal: controller.signal
    });

    clearTimeout(timeoutId);
    backendAvailable = response.ok;
    setStatus(backendAvailable ? 'online' : 'offline');
    return backendAvailable;
  } catch (err) {
    backendAvailable = false;
    setStatus('offline');
    return false;
  }
}
// ============================================================
// WAKE-UP OVERLAY - FIXED VERSION
// ============================================================

// NEW: Function to properly hide the overlay
function hideWakeUpOverlay() {
  const overlay = document.getElementById('wakeUpOverlay');
  if (overlay) {
    overlay.style.display = 'none';
    overlay.style.visibility = 'hidden';
    overlay.style.pointerEvents = 'none';
    overlay.setAttribute('aria-hidden', 'true');
  }
}

// NEW: Function to enable tab buttons
function enableTabButtons() {
  const tabButtons = document.querySelectorAll('#tabContainer button');
  tabButtons.forEach(btn => {
    btn.disabled = false;
    btn.style.pointerEvents = 'auto';
    btn.style.cursor = 'pointer';
    btn.style.zIndex = '101';
  });
  console.log('✅ Tab buttons enabled');
}

async function retryWakeUp() {
  const statusEl = document.getElementById('wakeUpStatus');
  const btn = document.getElementById('retryWakeBtn');
  const overlay = document.getElementById('wakeUpOverlay');

  btn.innerHTML = '<span class="loading-spinner"></span>Checking...';
  btn.classList.add('loading');
  btn.disabled = true;

  statusEl.innerHTML = '<span class="loading-spinner"></span>Connecting to services...';
  statusEl.className = 'loading';
  statusEl.style.color = '#94a3b8';

  let secondsLeft = 30;
  const countdownInterval = setInterval(() => {
    secondsLeft--;
    if (secondsLeft > 0) {
      statusEl.innerHTML = `<span class="loading-spinner"></span>Connecting... (${secondsLeft}s timeout)`;
      if (secondsLeft < 10) statusEl.style.color = '#f59e0b';
      if (secondsLeft < 5) statusEl.style.color = '#ef4444';
    }
  }, 1000);

  try {
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('TIMEOUT')), 30000);
    });

    const backendCheck = checkBackendHealth();
    
    await Promise.race([backendCheck, timeoutPromise]);

    clearInterval(countdownInterval);
    
    if (backendAvailable) {
      statusEl.innerHTML = '<i class="fa-solid fa-circle-check mr-2"></i>Backend is ready!';
    } else {
      statusEl.innerHTML = '<i class="fa-solid fa-circle-check mr-2"></i>Services ready! (Using local mode)';
    }
    
    statusEl.className = 'success';
    statusEl.style.color = '#10b981';
    btn.innerHTML = '<i class="fa-solid fa-check mr-2"></i>Connected!';
    btn.classList.remove('loading');

    await new Promise(resolve => setTimeout(resolve, 1000));
    overlay.classList.add('fade-out');
    await new Promise(resolve => setTimeout(resolve, 500));
    
    // FIXED: Use hideWakeUpOverlay instead of just display:none
    hideWakeUpOverlay();
    enableTabButtons();

    console.log('✅ Services ready!');

  } catch (err) {
    clearInterval(countdownInterval);
    console.error('Wake-up error:', err);

    if (err.message.includes('TIMEOUT') || err.name === 'AbortError') {
      statusEl.innerHTML = '<i class="fa-solid fa-clock mr-2"></i>Server took too long. You can continue offline.';
      statusEl.style.color = '#f59e0b';
    } else {
      statusEl.innerHTML = '<i class="fa-solid fa-triangle-exclamation mr-2"></i>Backend offline. You can continue in offline mode.';
      statusEl.style.color = '#ef4444';
    }

    statusEl.className = 'error';
    btn.innerHTML = '<i class="fa-solid fa-arrow-right mr-2"></i>Continue to Dashboard';
    btn.classList.remove('loading');
    btn.disabled = false;
    btn.onclick = skipToDashboard;

    const skipLink = document.createElement('button');
    skipLink.id = 'skipOfflineBtn';
    skipLink.textContent = 'Skip and continue offline';
    skipLink.style.cssText = `
      display: block; margin: 1rem auto 0; padding: 0.5rem 1rem;
      background: transparent; border: 1px solid rgba(255,255,255,0.2);
      color: #94a3b8; border-radius: 0.5rem; font-size: 0.8rem;
      cursor: pointer; transition: all 0.2s;
    `;
    skipLink.onclick = skipToDashboard;

    const oldSkip = document.getElementById('skipOfflineBtn');
    if (oldSkip) oldSkip.remove();
    statusEl.parentElement.appendChild(skipLink);

  } finally {
    btn.disabled = false;
    btn.classList.remove('loading');
  }
}

// FIXED: Updated skipToDashboard
function skipToDashboard() {
  const overlay = document.getElementById('wakeUpOverlay');
  const statusEl = document.getElementById('wakeUpStatus');

  statusEl.innerHTML = '<i class="fa-solid fa-check mr-2"></i>Continuing...';
  statusEl.style.color = '#10b981';
  overlay.classList.add('fade-out');

  setTimeout(() => {
    hideWakeUpOverlay();
    enableTabButtons();
    console.log('📴 Continuing to dashboard');
  }, 500);
}
// ============================================================
// TAB MANAGEMENT - FIXED VERSION
// ============================================================
function switchTab(tab) {
  // Redirect 'library' → Reviewer tab + Saved pane
  if (tab === 'library') {
    switchTab('reviewer');
    switchReviewerPane('saved');
    return;
  }

  closeMoreMenu();

  // Play tab switch sound (skip if it's a re-render of the same tab)
  if (currentTab !== tab) SoundEngine.play('swipe');

  // Close any full-screen overlay if user switches tabs mid-study
  ['studyModeOverlay', 'studyCompleteOverlay', 'recallModeOverlay', 'recallCompleteOverlay', 'mcqStudyOverlay', 'mcqCompleteOverlay']
  .forEach(id => document.getElementById(id)?.classList.add('hidden'));
  document.body.style.overflow = '';
  
  currentTab = tab;

  // Hide only the direct child view sections, not the parent container
  document.querySelectorAll('#viewsContainer > [id^="view"]').forEach(view => {
    view.classList.add('hidden');
  });

const viewMap = {
  'home': 'viewHome',
  'community': 'viewCommunity',
  'notes': 'viewNotes',
  'reviewer': 'viewReviewer',
  'library': 'viewLibrary',
  'converter': 'viewConverter',
  'subjectLibrary': 'viewSubjectLibrary',
  'studyChat': 'viewStudyChat',
  'test': 'viewTest',
  'calendar': 'viewCalendar'
};

   
  const viewId = viewMap[tab];
  if (viewId) {
    const viewElement = document.getElementById(viewId);
    if (viewElement) {
      viewElement.classList.remove('hidden');
    }
  }

  // Update tab button styles
  document.querySelectorAll('#tabContainer button').forEach(btn => {
    btn.classList.remove('tab-active');
    btn.classList.add('tab-inactive');
  });

const tabMap = {
  'home': 'tabHome',
  'community': 'tabCommunity',
  'notes': 'tabNotes',
  'reviewer': 'tabReviewer',
  'library': 'tabLibrary',
  'converter': 'tabMore',
  'subjectLibrary': 'tabMore',
  'test': 'tabMore',
  'calendar': 'tabCalendar'
};

  
  const tabId = tabMap[tab];
  if (tabId) {
    const tabButton = document.getElementById(tabId);
    if (tabButton) {
      tabButton.classList.remove('tab-inactive');
      tabButton.classList.add('tab-active');
    }
  }

  // Refresh data for certain tabs
  // Refresh data for certain tabs
  if (tab === 'home') renderHomeDashboard();
  if (tab === 'community' && typeof renderCommunity === 'function') renderCommunity();
  if (tab === 'calendar') renderCalendar();
  if (tab === 'notes') { renderNotesList(); renderSubjectFilters(); }
  if (tab === 'reviewer') updateSavedCount();
  if (tab === 'converter') updateConverterAccept();
  if (tab === 'subjectLibrary') renderSubjectLibrary();

  // The Ask AI bubble is hidden while its own view is open
  document.getElementById('askAiBubble')?.classList.toggle('hidden', tab === 'studyChat');
}

function toggleMoreMenu() {
  const menu = document.getElementById('moreMenu');
  const button = document.getElementById('tabMore');
  if (!menu || !button) return;
  if (window.Tour && !window.Tour.isFinished()) window.Tour.finish();
  const isOpening = menu.classList.contains('hidden');
  menu.classList.toggle('hidden', !isOpening);
  button.setAttribute('aria-expanded', String(isOpening));
}

function closeMoreMenu() {
  document.getElementById('moreMenu')?.classList.add('hidden');
  document.getElementById('tabMore')?.setAttribute('aria-expanded', 'false');
}

function openMoreSettings() {
  closeMoreMenu();
  toggleSettingsModal();
}

function openMoreTool(tab) {
  closeMoreMenu();
  switchTab(tab);
}

document.addEventListener('click', event => {
  const target = event.target;
  if (target instanceof Element && !target.closest('#moreMenu, #tabMore')) closeMoreMenu();
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeMoreMenu();
});

// ============================================================
// REVIEWER PANE TOGGLE (Generate | Saved)
// ============================================================
function switchReviewerPane(pane) {
  const genPane = document.getElementById('reviewerGeneratePane');
  const savedPane = document.getElementById('reviewerSavedPane');
  const genBtn = document.getElementById('reviewerPaneGenerate');
  const savedBtn = document.getElementById('reviewerPaneSaved');
  if (!genPane || !savedPane) return;

  const showSaved = pane === 'saved';

  genPane.classList.toggle('hidden', showSaved);
  savedPane.classList.toggle('hidden', !showSaved);

  genBtn.classList.toggle('tab-active', !showSaved);
  genBtn.classList.toggle('tab-inactive', showSaved);
  savedBtn.classList.toggle('tab-active', showSaved);
  savedBtn.classList.toggle('tab-inactive', !showSaved);

  if (showSaved) {
    renderSavedList();
    updateSavedCount();
  }
}

function updateSavedCount() {
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const el = document.getElementById('reviewerSavedCount');
  if (el) el.textContent = saved.length;
}

// FIXED: Improved initTabListeners with direct onclick
function initTabListeners() {
  const tabMappings = {
    'tabReviewer': 'reviewer',
    'tabLibrary': 'library',
    'tabTest': 'test',
    'tabCalendar': 'calendar'
  };
  
  Object.keys(tabMappings).forEach(tabId => {
    const button = document.getElementById(tabId);
    if (button) {
      // Remove any previous listeners to avoid duplicates
      button.onclick = null;
      
      // Add a single click listener
      button.addEventListener('click', function(event) {
        event.preventDefault();
        event.stopPropagation();
        switchTab(tabMappings[tabId]);
      });
      
      // Ensure the button is clickable
      button.style.pointerEvents = 'auto';
      button.style.cursor = 'pointer';
      button.style.zIndex = '101';
    }
  });
}


// AUTH MODAL (login / signup only)
function openAuthModal() {
  SoundEngine.play('open');
  document.getElementById('authModal').classList.remove('hidden');
  updateAuthUI();
}

// ============================================================
// SOUND CONTROLS
// ============================================================
function toggleSounds() {
  const next = !SoundEngine.isEnabled();
  SoundEngine.setEnabled(next);
  updateSoundToggleUI();
  showNotification(next ? 'Sound effects on' : 'Sound effects muted', 'info');
}

function previewSound() {
  if (!SoundEngine.isEnabled()) {
    showNotification('Enable sounds first', 'warning');
    return;
  }
  SoundEngine.play('success');
}

function updateSoundToggleUI() {
  const dot = document.getElementById('settingsSoundDot');
  if (!dot) return;
  const on = SoundEngine.isEnabled();
  dot.style.left = on ? '1.25rem' : '0.25rem';
}

function updateVolumeSliderUI() {
  if (typeof SoundEngine === 'undefined') return;
  const slider = document.getElementById('settingsVolumeSlider');
  const valueEl = document.getElementById('settingsVolumeValue');
  if (!slider) return;
  const vol = Math.round(SoundEngine.getVolume() * 100);
  slider.value = vol;
  if (valueEl) valueEl.textContent = vol + '%';
}

function onVolumeSliderChange(v) {
  if (typeof SoundEngine === 'undefined') return;
  SoundEngine.setVolume(parseFloat(v) / 100);
  const valueEl = document.getElementById('settingsVolumeValue');
  if (valueEl) valueEl.textContent = v + '%';
}

function onVolumeSliderCommit(v) {
  if (typeof SoundEngine === 'undefined') return;
  if (SoundEngine.isEnabled() && Number(v) > 0) {
    SoundEngine.play('tapSoft');
  }
}

// ============================================================
// PARTICLE CONTROLS
// ============================================================
function toggleParticles() {
  if (typeof TouchParticles === 'undefined') return;
  const next = !TouchParticles.isEnabled();
  TouchParticles.setEnabled(next);
  updateParticlesToggleUI();
  showNotification(next ? 'Touch effects on' : 'Touch effects off', 'info');
  if (next) {
    // Immediate feedback — play a preview burst
    setTimeout(() => TouchParticles.preview(), 120);
  }
}

function previewParticles() {
  if (typeof TouchParticles === 'undefined') return;
  if (!TouchParticles.isEnabled()) {
    showNotification('Enable touch effects first', 'warning');
    return;
  }
  TouchParticles.preview();
}

function updateParticlesToggleUI() {
  const dot = document.getElementById('settingsParticlesDot');
  if (!dot) return;
  const on = (typeof TouchParticles !== 'undefined') && TouchParticles.isEnabled();
  dot.style.left = on ? '1.25rem' : '0.25rem';
}

function closeSettingsModal() {
  document.getElementById('settingsModal').classList.add('hidden');
}

function toggleTheme() {
  const html = document.documentElement;
  const isDark = html.classList.contains('dark');
  
  if (isDark) {
    html.classList.remove('dark');
    html.classList.add('light');
  } else {
    html.classList.remove('light');
    html.classList.add('dark');
  }
  
  const mode = html.classList.contains('dark') ? 'dark' : 'light';
  safeLocalStorageSet('theme', mode);
  
  if (firebaseAvailable && auth && auth.currentUser) {
    db.collection('users').doc(auth.currentUser.uid)
      .set({ mode }, { merge: true }) // ← renamed field
      .catch(err => console.error('Error saving theme mode:', err));
  }
  
  applyTheme(currentTheme); // ← add this
  updateSettingsUI();
}



function updateSettingsUI() {
  const html = document.documentElement;
  const isDark = html.classList.contains('dark');
  const dot = document.getElementById('settingsThemeDot');
  if (dot) dot.style.left = isDark ? '0.25rem' : '1.25rem';
  const icon = document.getElementById('headerThemeIcon');
  const toggle = document.getElementById('headerThemeToggle');
  if (icon) icon.className = isDark ? 'fa-solid fa-moon text-xs' : 'fa-solid fa-sun text-xs';
  if (toggle) toggle.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
}


function toggleAccuracyInfo() {
  const info = document.getElementById('accuracyInfo');
  info.classList.toggle('hidden');
}
// ============================================================
// MULTI-FILE HANDLING (shared by Reviewer + Test modes)
// ============================================================
const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.pptx', '.txt', '.md', '.rtf', '.html', '.htm', '.png', '.jpg', '.jpeg', '.webp'];

const fileStore = {
  reviewer: [],
  test: []
};

function getFileRefs(mode) {
  const isTest = mode === 'test';
  return {
    input:   document.getElementById(isTest ? 'testFileInput'        : 'fileInput'),
    list:    document.getElementById(isTest ? 'testFileListContainer': 'fileListContainer'),
    clear:   document.getElementById(isTest ? 'clearTestFilesBtn'    : 'clearFilesBtn'),
    drop:    document.getElementById(isTest ? 'testFileDropZone'     : 'fileDropZone'),
    display: document.getElementById(isTest ? 'testFileNameDisplay'  : 'fileNameDisplay')
  };
}

function validateFile(file) {
  const ext = '.' + file.name.split('.').pop().toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return `"${file.name}" has an unsupported type`;
  }
  return null;
}

function handleFilesAdded(mode, fileList) {
  if (!fileStore[mode]) fileStore[mode] = [];
  const errors = [];
  const files = Array.from(fileList || []);

  for (const file of files) {
    const err = validateFile(file);
    if (err) { errors.push(err); continue; }

    // skip duplicates (same name + size)
    const dup = fileStore[mode].some(f => f.name === file.name && f.size === file.size);
    if (dup) continue;

    fileStore[mode].push(file);
  }

  if (errors.length) showNotification(errors[0], 'error');
  renderFileList(mode);
}

function removeFile(mode, index) {
  if (!fileStore[mode]) return;
  fileStore[mode].splice(index, 1);
  renderFileList(mode);
}

function clearSelectedFiles(mode) {
  if (!fileStore[mode]) return;
  fileStore[mode] = [];
  const { input } = getFileRefs(mode);
  if (input) input.value = '';
  renderFileList(mode);
}

function renderFileList(mode) {
  const { list, clear, display } = getFileRefs(mode);
  if (!list) return;

  list.innerHTML = '';
  const files = fileStore[mode] || [];

  if (files.length === 0) {
    list.classList.add('hidden');
    if (clear) clear.classList.add('hidden');
    if (display) display.textContent = 'Drop files or click to browse';
    return;
  }

  list.classList.remove('hidden');
  if (clear) clear.classList.remove('hidden');
  if (display) {
    display.textContent = `${files.length} file${files.length > 1 ? 's' : ''} selected`;
  }

  files.forEach((file, index) => {
    const item = document.createElement('div');
    item.className = 'flex items-center gap-2 px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-xs';
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-file-lines text-indigo-400 shrink-0';
    const name = document.createElement('span');
    name.className = 'truncate flex-1';
    name.textContent = file.name;
    const size = document.createElement('span');
    size.className = 'opacity-50 shrink-0';
    size.textContent = `${(file.size / 1024).toFixed(0)} KB`;
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'text-rose-400 hover:text-rose-300 shrink-0 btn-hover';
    removeButton.title = 'Remove';
    removeButton.setAttribute('aria-label', `Remove ${file.name}`);
    removeButton.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    removeButton.addEventListener('click', () => removeFile(mode, index));
    item.append(icon, name, size, removeButton);
    list.appendChild(item);
  });
}

// ---- Drag & drop ----
function handleDragOver(event) {
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.classList.add('drag-over');
}

function handleDragLeave(event) {
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.classList.remove('drag-over');
}

function handleDrop(event, mode) {
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.classList.remove('drag-over');
  const files = event.dataTransfer?.files;
  if (files && files.length) handleFilesAdded(mode, files);
}

function updateFileName(fileInput, pane = 'reviewer') {
  // Hand off the file to the global fileStore so the backend can extract it
  handleFilesAdded(pane, fileInput.files);
  
  // Reset input so the same file can be selected again
  fileInput.value = '';
}

function updateTestFileName(input) {
  handleFilesAdded('test', input.files);
  input.value = '';
}
// ============================================================
// SKELETON LOADER
// ============================================================
const SKELETON_STAGES = [
  'Reading your notes…',
  'Extracting key concepts…',
  'Generating flashcards…',
  'Drafting quiz questions…',
  'Checking answers…'
];
const MIN_SKELETON_MS = 600;
const SKELETON_STAGE_MS = 4500;   // advance a stage roughly every 4.5s
let skeletonStageTimer = null;
let skeletonShownAt = 0;
let generationAbortController = null;

function renderGenSteps(active) {
  const list = document.getElementById('genSteps');
  if (!list) return;
  list.innerHTML = SKELETON_STAGES.map((label, i) => {
    const state = i < active ? 'done' : (i === active ? 'active' : '');
    const icon = i < active ? 'fa-check' : (i === active ? 'fa-circle-notch fa-spin' : 'fa-circle');
    return `<li class="${state}"><i class="fa-solid ${icon}"></i><span>${label.replace('…', '')}</span></li>`;
  }).join('');
}

function updateGenProgress(stage) {
  const txt = document.getElementById('skeletonStatusText');
  if (txt) txt.textContent = SKELETON_STAGES[stage];
  const fill = document.getElementById('genBarFill');
  // Cap below 100% — the bar only completes when results actually arrive.
  if (fill) fill.style.width = Math.min(92, 10 + stage * 20) + '%';
  renderGenSteps(stage);
}

function showSkeleton() {
  // Guard against re-entry stacking timers
  if (skeletonStageTimer) {
    clearInterval(skeletonStageTimer);
    skeletonStageTimer = null;
  }

  const sk = document.getElementById('skeletonContainer');
  const results = document.getElementById('resultsContainer');
  if (results) results.classList.add('hidden');
  if (!sk) return;

  sk.classList.remove('hidden');
  skeletonShownAt = Date.now();

  let stage = 0;
  updateGenProgress(stage);
  const elapsedEl = document.getElementById('genElapsed');
  if (elapsedEl) elapsedEl.textContent = '0s';

  skeletonStageTimer = setInterval(() => {
    const secs = Math.floor((Date.now() - skeletonShownAt) / 1000);
    const el = document.getElementById('genElapsed');
    if (el) el.textContent = secs + 's';
    const next = Math.min(Math.floor((Date.now() - skeletonShownAt) / SKELETON_STAGE_MS), SKELETON_STAGES.length - 1);
    if (next !== stage) { stage = next; updateGenProgress(stage); }
  }, 500);
}

function hideSkeleton() {
  if (skeletonStageTimer) {
    clearInterval(skeletonStageTimer);
    skeletonStageTimer = null;
  }
  const sk = document.getElementById('skeletonContainer');
  if (sk) sk.classList.add('hidden');
}

function cancelGeneration() {
  if (!generationAbortController) return;
  exitSavedView();   // aborts the request, hides the skeleton, restores the form
  showNotification('Generation cancelled.', 'info');
}

async function hideSkeletonRespectingMin() {
  const elapsed = Date.now() - skeletonShownAt;
  if (elapsed < MIN_SKELETON_MS) {
    await new Promise(r => setTimeout(r, MIN_SKELETON_MS - elapsed));
  }
  hideSkeleton();
}
// ============================================================
// REVIEWER REDESIGN — Approach A
// ============================================================

function switchInputMethod(method, btn) {
  // Update tab active state
  const tabs = document.querySelectorAll('.input-method-tabs button');
  tabs.forEach(b => b.classList.remove('active'));
  btn.classList.add('active');

  // Show/hide sections
  const textEl = document.getElementById('inputTextMethod');
  const fileEl = document.getElementById('inputFileMethod');
  if (textEl) textEl.classList.toggle('hidden', method !== 'text');
  if (fileEl) fileEl.classList.toggle('hidden', method !== 'file');
}

function updateCounter() {
  const ta = document.getElementById('studyNotes');
  if (!ta) return;
  const v = ta.value;
  const cc = document.getElementById('charCount');
  const wc = document.getElementById('wordCount');
  if (cc) cc.textContent = v.length.toLocaleString() + ' characters';
  if (wc) wc.textContent = '~' + (v.trim() ? v.trim().split(/\s+/).length : 0) + ' words';
}

const REVIEWER_CONFIG_KEY = 'acadhub_reviewer_config';
const REVIEWER_CONFIG_FIELDS = [
  { use: 'useFlashcards',      num: 'numFlashcards',      key: 'flashcards',     label: 'flashcard' },
  { use: 'useTrueFalse',       num: 'numTrueFalse',       key: 'truefalse',      label: 'True/False' },
  { use: 'useIdentification',  num: 'numIdentification',  key: 'identification', label: 'identification' },
  { use: 'useEnumeration',     num: 'numEnumeration',     key: 'enumeration',    label: 'enumeration' },
  { use: 'useMultipleChoice',  num: 'numMultipleChoice',  key: 'multiplechoice', label: 'multiple choice' }
];
const MAX_PER_TYPE = 50;

function clampCount(v) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, MAX_PER_TYPE);
}

// Effective counts: a type only counts when it is ticked AND has a value above 0.
function getReviewerConfig() {
  const counts = {};
  let total = 0;
  REVIEWER_CONFIG_FIELDS.forEach(f => {
    const cb = document.getElementById(f.use);
    const num = document.getElementById(f.num);
    const n = cb && cb.checked ? clampCount(num && num.value) : 0;
    counts[f.key] = n;
    total += n;
  });
  return { counts, total };
}

function syncPill(f, count) {
  const cb = document.getElementById(f.use);
  const num = document.getElementById(f.num);
  if (num) num.value = count;
  if (cb) {
    cb.checked = count > 0;
    const pill = cb.closest('.quiz-pill');
    if (pill) pill.classList.toggle('active', cb.checked);
  }
}

function toggleQuizPillClass(pill) {
  if (!pill) return;
  const cb = pill.querySelector('input[type="checkbox"]');
  const num = pill.querySelector('input[type="number"]');
  if (cb) pill.classList.toggle('active', cb.checked);
  // Ticked with nothing entered yet → jump straight to the number field
  if (cb && cb.checked && num && clampCount(num.value) === 0) {
    num.value = '';
    setTimeout(() => { try { num.focus(); } catch (e) {} }, 0);
  }
  updateSummaryLine();
}

// Typing a number ticks/unticks its checkbox and clamps to 0–50
function onQuizCountInput(input) {
  if (input.value !== '') {
    const n = clampCount(input.value);
    if (String(n) !== input.value) input.value = n;
  }
  const cb = input.closest('.quiz-pill')?.querySelector('input[type="checkbox"]');
  const n = clampCount(input.value);
  if (cb) {
    cb.checked = n > 0;
    cb.closest('.quiz-pill').classList.toggle('active', cb.checked);
  }
  updateSummaryLine();
}

function updateSummaryLine() {
  const { counts, total } = getReviewerConfig();
  const quiz = counts.truefalse + counts.identification + counts.enumeration + counts.multiplechoice;

  const preview = document.getElementById('genPreview');
  if (preview) preview.textContent = total ? `${counts.flashcards} cards · ${quiz} quiz` : 'Set up first';

  const summary = document.getElementById('configSummaryText');
  if (summary) {
    const parts = [];
    if (counts.flashcards) parts.push(`${counts.flashcards} flashcard${counts.flashcards === 1 ? '' : 's'}`);
    if (quiz) parts.push(`${quiz} question${quiz === 1 ? '' : 's'}`);
    summary.textContent = parts.join(' · ') || 'Not set — tap Edit';
  }
}

function saveReviewerConfig() {
  const { counts } = getReviewerConfig();
  safeLocalStorageSet(REVIEWER_CONFIG_KEY, counts);
}

function loadReviewerConfig() {
  const saved = safeLocalStorageGet(REVIEWER_CONFIG_KEY, null);
  if (!saved || typeof saved !== 'object') return;
  REVIEWER_CONFIG_FIELDS.forEach(f => syncPill(f, clampCount(saved[f.key])));
}

function openConfigPanel() {
  const body = document.getElementById('configBody');
  const btn = document.getElementById('configToggle');
  if (!body || !btn) return;
  body.classList.remove('hidden');
  btn.setAttribute('aria-expanded', 'true');
  btn.classList.add('open');
}

function toggleConfigPanel() {
  const body = document.getElementById('configBody');
  if (!body) return;
  if (body.classList.contains('hidden')) openConfigPanel();
  else {
    body.classList.add('hidden');
    const btn = document.getElementById('configToggle');
    if (btn) { btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('open'); }
  }
}

// Initialize listeners once DOM is ready
function initReviewerRedesign() {
  updateCounter();
  loadReviewerConfig();
  updateSummaryLine();
}
window.addEventListener('DOMContentLoaded', initReviewerRedesign);

// AI REVIEWER - MAIN GENERATION FUNCTION
// AI REVIEWER - MAIN GENERATION FUNCTION
async function handleGenerate() {
  const notes = document.getElementById('studyNotes').value.trim();
  const hasFile = fileStore.reviewer.length > 0;
  
  if (!notes && !hasFile) {
    showNotification('Please paste notes or upload a document.', 'warning');
    return;
  }

  // Nothing chosen yet → ask the user to configure first
  if (getReviewerConfig().total === 0) {
    showNotification('Choose what to generate first — set at least one amount (up to 50 each).', 'warning');
    openConfigPanel();
    const card = document.getElementById('configCard');
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.remove('cfg-attention');
      void card.offsetWidth;
      card.classList.add('cfg-attention');
    }
    return;
  }

  // ✅ NEW: Prevent tiny inputs from failing on the backend
  if (notes.length < 50 && !hasFile) {
    showNotification('Please provide at least a paragraph (50+ characters) of notes.', 'warning');
    return;
  }

  requireAuth('Sign in to generate your reviewer. It\'s free and takes 10 seconds.', () => {
    openGenerateMetaSheet();
  });
}

// ---- Client-side PDF text extraction (keeps large PDFs off the serverless upload path) ----

async function extractPdfTextForReviewer(file) {
  const pdfjs = window.pdfjsLib;
  if (!pdfjs) return '';
  if (pdfjs.GlobalWorkerOptions && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const text = content.items.map(i => i.str || '').join(' ').replace(/\s+/g, ' ').trim();
    if (text) { pages.push(text); }
  }
  return pages.join('\n\n').trim();
}

async function runGenerateWithMeta(meta = {}) {
  const submitBtn = document.getElementById('submitBtn');
  const btnContent = document.getElementById('btnContent');
  const resultsContainer = document.getElementById('resultsContainer');
  
  const notes = document.getElementById('studyNotes').value.trim();
  const selectedFiles = fileStore.reviewer;
  const hasFile = selectedFiles.length > 0;
  
  submitBtn.disabled = true;
  btnContent.innerHTML = '<i class="fa-solid fa-spinner animate-spin mr-2"></i>Generating...';
  const _genPrev = document.getElementById('genPreview');
  if (_genPrev) _genPrev.classList.add('hidden');
  resultsContainer.classList.add('hidden');
  
  const viewReviewer = document.getElementById('viewReviewer');
  if (viewReviewer) viewReviewer.classList.add('saved-view-mode');
  const backBtn = document.getElementById('backToGeneratorBtn');
  if (backBtn) backBtn.classList.remove('hidden');
  
  const controller = new AbortController();
  generationAbortController = controller;
  const signal = controller.signal;
  
  showSkeleton();

  // Animate button press
  submitBtn.classList.add('animate-ios-pop-in');
  setTimeout(() => submitBtn.classList.remove('animate-ios-pop-in'), 320);

  // Animate skeleton entrance
  const skeleton = document.getElementById('skeletonContainer');
  if (skeleton) {
    skeleton.classList.add('animate-ios-pop-in');
    setTimeout(() => skeleton.classList.remove('animate-ios-pop-in'), 320);
  }
  
  try {
    const formData = new FormData();
    let combinedNotes = notes;
    const filesToUpload = [];
    if (hasFile) {
      // PDFs are read in the browser (pdf.js) and sent as plain text. Uploading the raw
      // PDF to the serverless backend is what fails on larger files (request rejected
      // before it reaches the API). Only scanned/unreadable PDFs and other file types
      // are still uploaded as files.
      for (const f of selectedFiles) {
        if (f.name.toLowerCase().endsWith('.pdf')) {
          let pdfText = '';
          try {
            pdfText = await extractPdfTextForReviewer(f);
          } catch (pdfErr) {
            console.warn('Client-side PDF read failed, will upload instead:', f.name, pdfErr);
          }
          if (pdfText) {
            combinedNotes += (combinedNotes ? '\n\n' : '') + `--- ${f.name} ---\n` + pdfText;
            continue;
          }
        }
        filesToUpload.push(f);
      }
    }
    if (combinedNotes) formData.append('notes', combinedNotes);

    filesToUpload.forEach(f => formData.append('file', f, f.name));
    
    const { counts: genCounts } = getReviewerConfig();
    const quizTypes = {
      truefalse: genCounts.truefalse,
      identification: genCounts.identification,
      enumeration: genCounts.enumeration,
      multiplechoice: genCounts.multiplechoice
    };
    
    formData.append('quiz_types', JSON.stringify(quizTypes));
formData.append('num_flashcards', String(genCounts.flashcards));
formData.append('use_internet', String(!!document.getElementById('useInternet')?.checked));
formData.append('enrich_count', String(document.getElementById('enrichCount')?.value || '5'));
    
    const result = await apiCall(API_ENDPOINTS.generateAI, { formData, signal });
    updateUsageHintFromResponse(result);
    
    const transformedData = transformBackendResponse(result);
    
    renderSummary(transformedData.summary);
    renderFlashcards(transformedData.flashcards);
    renderQuiz(transformedData.quiz);
    
    const qualityEl = document.getElementById('generationQuality');
    if (qualityEl && transformedData.quality) {
      const providerName = transformedData.provider === 'gemini' ? 'Gemini'
                         : transformedData.provider === 'groq'   ? 'Groq'
                         : null;
      const badge = providerName ? ` · Powered by ${providerName}` : '';
      qualityEl.textContent = `Generation quality: ${transformedData.quality.score}% (source and answer consistency)${badge}`;
    }
    
    // ---- Extend mode: merge into an existing saved deck instead ----
    if (extendingItemId !== null) {
      await hideSkeletonRespectingMin();
      await mergeExtendIntoExisting(transformedData);
      // Restore the normal generate button
      const bl = document.getElementById('btnContent');
      if (bl) bl.textContent = 'Generate';

      // Exit saved-view-mode so the generator form returns next time
      const vr = document.getElementById('viewReviewer');
      if (vr) vr.classList.remove('saved-view-mode');
      const backBtn = document.getElementById('backToGeneratorBtn');
      if (backBtn) backBtn.classList.add('hidden');

      // Hide the stale results container
      const rc = document.getElementById('resultsContainer');

      // Animate saved pane entrance
      const savedPane = document.getElementById('reviewerSavedPane');
      if (savedPane) {
        savedPane.classList.add('animate-ios-pop-in');
        setTimeout(() => savedPane.classList.remove('animate-ios-pop-in'), 320);
      }

      // Take the user to the Saved pane so they see the updated deck
      switchReviewerPane('saved');

      return;
    }

    // ---- Attach the metadata collected from the meta sheet ----
    const subjectObj = meta.subjectId ? getNoteSubject(meta.subjectId) : null;
    
    currentResults = {
      ...transformedData,
      timestamp: new Date().toISOString(),
      subject: subjectObj ?
        { id: subjectObj.id, name: subjectObj.name, color: subjectObj.color } :
        null,
      term: meta.term || null,
      semester: meta.semester || null,
      schoolYear: meta.schoolYear || null,
    };
    
    await hideSkeletonRespectingMin();
    
    resultsContainer.classList.remove('hidden');

    // Animate results entrance
    if (resultsContainer) {
      resultsContainer.classList.add('animate-ios-pop-in');
      setTimeout(() => resultsContainer.classList.remove('animate-ios-pop-in'), 320);
    }
    document.getElementById('saveToLibraryBtn').classList.remove('hidden');
    document.getElementById('shareReviewerBtn').classList.remove('hidden');
    document.getElementById('saveAsNoteBtn').classList.remove('hidden');
    
    updateResultsNavCounts();
    initResultsNav();
    
    currentSharedReviewer = null;
    const sharedBanner = document.getElementById('sharedBanner');
    if (sharedBanner) sharedBanner.classList.add('hidden');

    // Reset the "today's start" anchor so the ring reflects the new queue
    safeLocalStorageSet('acadhub_daily_start', {
      date: localDateStr(),
      count: 0,
    });

    saveReviewerConfig();   // remember the user's choices for next time
    showNotification('Study materials generated successfully!', 'success');
    
  } catch (err) {
    if (err.name === 'AbortError') {
      console.log('Generation cancelled by user');
      return;
    }
    
    console.error('Error generating materials:', err);
    showNotification(err.message || 'Error generating study materials. Please try again.', 'error');
    
    if (generationAbortController === controller) {
      const v = document.getElementById('viewReviewer');
      if (v) v.classList.remove('saved-view-mode');
      const b = document.getElementById('backToGeneratorBtn');
      if (b) b.classList.add('hidden');
    }
  } finally {
    if (generationAbortController === controller) {
      generationAbortController = null;
      submitBtn.disabled = false;
      btnContent.innerHTML = 'Generate';
      const _genPrev2 = document.getElementById('genPreview');
      if (_genPrev2) _genPrev2.classList.remove('hidden');
      hideSkeleton();
    }
  }
}
// ============================================================
// SHARE FEATURE — Firebase with URL-encoded fallback
// ============================================================
const SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SHARE_URL_PREFIX = 'u.';
const SHARE_COLLECTION = 'shared_reviewers';

let currentSharedReviewer = null;
let currentSharedLink = '';
let cachedAuthorName = null;
let currentSharedTitle = '';
let currentSharedAuthor = null;
let currentSharedSubject = null;

// ---- Author helper ----
async function getCurrentAuthorInfo() {
  if (!auth || !auth.currentUser) return { name: 'Anonymous', uid: null };
  if (cachedAuthorName) return { name: cachedAuthorName, uid: auth.currentUser.uid };

  const u = auth.currentUser;
  try {
    if (firebaseAvailable && db) {
      const doc = await db.collection('users').doc(u.uid).get();
      if (doc.exists) {
        const d = doc.data();
        const full = [d.firstName, d.lastName].filter(Boolean).join(' ').trim();
        if (full) { cachedAuthorName = full; return { name: full, uid: u.uid }; }
      }
    }
  } catch (e) { /* fall through */ }

  const fallback = u.displayName || (u.email ? u.email.split('@')[0] : 'Anonymous');
  cachedAuthorName = fallback;
  return { name: fallback, uid: u.uid };
}

// ---- URL-safe base64 helpers ----
function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function encodeSharePayload(obj) {
  const json = JSON.stringify(obj);
  const utf8 = new TextEncoder().encode(json);
  const compressed = (typeof pako !== 'undefined') ? pako.deflate(utf8, { level: 9 }) : utf8;
  return SHARE_URL_PREFIX + bytesToBase64Url(compressed);
}

function decodeSharePayload(encoded) {
  const payload = encoded.startsWith(SHARE_URL_PREFIX) ? encoded.slice(SHARE_URL_PREFIX.length) : encoded;
  const bytes = base64UrlToBytes(payload);
  const inflated = (typeof pako !== 'undefined') ? pako.inflate(bytes) : bytes;
  const json = new TextDecoder().decode(inflated);
  return JSON.parse(json);
}

// ---- Build link (meta = { title, author, subject }) ----
async function buildShareableLink(meta, data) {
  const baseUrl = window.location.origin + window.location.pathname;
  const payload = {
    title: meta.title || 'Shared Reviewer',
    author: meta.author || { name: 'Anonymous', uid: null },
    subject: meta.subject || null,
    data,
  };

  if (firebaseAvailable && db) {
    try {
      const docRef = db.collection(SHARE_COLLECTION).doc();
      await docRef.set({
        ...payload,
        createdAtMs: Date.now(),
        expiresAtMs: Date.now() + SHARE_TTL_MS,
      });
      return { url: `${baseUrl}?share=${docRef.id}`, mode: 'firebase' };
    } catch (err) {
      console.warn('Firebase share failed, falling back to URL encoding:', err);
    }
  }

  const encoded = encodeSharePayload(payload);
  const url = `${baseUrl}?share=${encoded}`;
  if (url.length > 7500) {
    throw new Error('Reviewer is too large to share as a link. Try generating fewer items.');
  }
  return { url, mode: 'url' };
}

// ---- Share modal ----
async function openShareModal() {
  if (!currentResults) {
    showNotification('Nothing to share yet.', 'warning');
    return;
  }

  // Gate share behind sign-in (writes to Firestore)
  const ok = requireAuth('Sign in to share reviewers with others.', () => {
    openShareModalForReal();
  });
  if (!ok) return;

  return;

  // (unreachable — kept for reference)
  document.getElementById('shareModal').classList.remove('hidden');
  document.getElementById('shareSetup').classList.remove('hidden');
  document.getElementById('shareResult').classList.add('hidden');
  document.getElementById('shareError').classList.add('hidden');
  document.getElementById('shareLoading').classList.add('hidden');
  document.getElementById('shareLinkInput').value = '';
  document.getElementById('shareModeNote').textContent = '';
  document.getElementById('shareNativeBtn').classList.add('hidden');

  const titleInput = document.getElementById('shareTitleInput');
  titleInput.value = currentResults.title || `Reviewer — ${new Date().toLocaleDateString()}`;

  const select = document.getElementById('shareSubjectSelect');
  const subjects = getNoteSubjects();
  select.innerHTML = '<option value="">— No subject —</option>' +
    subjects.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');

  if (currentResults.subject && currentResults.subject.id) {
    select.value = currentResults.subject.id;
  }

  const authorEl = document.getElementById('shareAuthorName');
  authorEl.textContent = 'Loading…';
  const author = await getCurrentAuthorInfo();
  authorEl.textContent = author.name;
}

async function openShareModalForReal() {
  if (!currentResults) {
    showNotification('Nothing to share yet.', 'warning');
    return;
  }

  document.getElementById('shareModal').classList.remove('hidden');
  document.getElementById('shareSetup').classList.remove('hidden');
  document.getElementById('shareResult').classList.add('hidden');
  document.getElementById('shareError').classList.add('hidden');
  document.getElementById('shareLoading').classList.add('hidden');
  document.getElementById('shareLinkInput').value = '';
  document.getElementById('shareModeNote').textContent = '';
  document.getElementById('shareNativeBtn').classList.add('hidden');

  const titleInput = document.getElementById('shareTitleInput');
  titleInput.value = currentResults.title || `Reviewer — ${new Date().toLocaleDateString()}`;

  const select = document.getElementById('shareSubjectSelect');
  const subjects = getNoteSubjects();
  select.innerHTML = '<option value="">— No subject —</option>' +
    subjects.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');

  if (currentResults.subject && currentResults.subject.id) {
    select.value = currentResults.subject.id;
  }

  const authorEl = document.getElementById('shareAuthorName');
  authorEl.textContent = 'Loading…';
  const author = await getCurrentAuthorInfo();
  authorEl.textContent = author.name;
}

function closeShareModal() {
  document.getElementById('shareModal').classList.add('hidden');
}

function closeShareModalBackdrop(e) {
  if (e.target.id === 'shareModal') closeShareModal();
}

async function createShareLink() {
  document.getElementById('shareSetup').classList.add('hidden');
  document.getElementById('shareLoading').classList.remove('hidden');
  document.getElementById('shareResult').classList.add('hidden');
  document.getElementById('shareError').classList.add('hidden');

  try {
    const title = document.getElementById('shareTitleInput').value.trim() || 'Shared Reviewer';
    const subjectId = document.getElementById('shareSubjectSelect').value;

    let subject = null;
    if (subjectId) {
      const found = getNoteSubject(subjectId);
      if (found) subject = { id: found.id, name: found.name, color: found.color };
    }

    const author = await getCurrentAuthorInfo();
    const { url, mode } = await buildShareableLink({ title, author, subject }, currentResults);
// ---- Compose the share message ----
   currentSharedLink = url;
currentSharedTitle = title;
currentSharedAuthor = author;
currentSharedSubject = subject;
document.getElementById('shareLinkInput').value = url;
    document.getElementById('shareModeNote').textContent = mode === 'firebase'
      ? 'Link expires in 30 days.'
      : 'Link contains the reviewer data — no expiration. Works offline.';

    if (navigator.share) {
      document.getElementById('shareNativeBtn').classList.remove('hidden');
    }
  } catch (err) {
    console.error('Share link creation failed:', err);
    document.getElementById('shareError').textContent = err.message || 'Could not create share link.';
    document.getElementById('shareError').classList.remove('hidden');
    document.getElementById('shareSetup').classList.remove('hidden');
  } finally {
    document.getElementById('shareLoading').classList.add('hidden');
    document.getElementById('shareResult').classList.remove('hidden');
  }
}

async function copyShareLink() {
  const input = document.getElementById('shareLinkInput');
  const url = input.value;
  if (!url) return;

  const text = buildShareMessage();

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      input.value = text;
      input.select();
      document.execCommand('copy');
      input.value = url;
      input.setSelectionRange(0, 0);
    }
    showNotification('Message copied!', 'success');
  } catch (err) {
    console.error('Copy failed:', err);
    input.select();
    showNotification('Long-press the link field to copy.', 'info');
  }
}


async function shareNative() {
  if (!currentSharedLink) return;

  const shareText = buildShareMessage();

  try {
    await navigator.share({
      title: currentSharedTitle || 'AcadHub Reviewer',
      text: shareText,
      url: currentSharedLink,
    });
  } catch (err) {
    if (err.name !== 'AbortError') {
      console.warn('Native share failed:', err);
    }
  }
}

// ---- Receiving side ----
function getShareParamFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get('share');
}

function removeShareParamFromUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete('share');
  window.history.replaceState({}, '', url.toString());
}

async function checkForSharedReviewer() {
  const shareParam = getShareParamFromUrl();
  if (!shareParam) return;

  try {
    let payload = null;

    if (shareParam.startsWith(SHARE_URL_PREFIX)) {
      payload = decodeSharePayload(shareParam);
    } else {
      if (!firebaseAvailable || !db) {
        throw new Error('This link requires an internet connection.');
      }
      const snap = await db.collection(SHARE_COLLECTION).doc(shareParam).get();
      if (!snap.exists) throw new Error('This shared reviewer no longer exists.');
      const doc = snap.data();
      if (doc.expiresAtMs && Date.now() > doc.expiresAtMs) {
        throw new Error('This shared reviewer has expired.');
      }
      payload = doc;
    }

    const data = payload.data || payload;
    if (!data || !data.summary) {
      throw new Error('The shared reviewer is empty or invalid.');
    }

    currentSharedReviewer = {
      title: payload.title || 'Shared Reviewer',
      author: payload.author || null,
      subject: payload.subject || null,
      createdAtMs: payload.createdAtMs || null,
      data,
    };

    showSharedReviewer();
  } catch (err) {
    console.error('Shared reviewer load failed:', err);
    showNotification(err.message || 'Could not load shared reviewer.', 'error');
    removeShareParamFromUrl();
  }
}


function showSharedReviewer() {
  if (!currentSharedReviewer) return;
  const { title, author, subject, createdAtMs, data } = currentSharedReviewer;

  switchTab('reviewer');

  // ✅ Hide the generator form while viewing a shared reviewer
  const viewReviewer = document.getElementById('viewReviewer');
  if (viewReviewer) viewReviewer.classList.add('saved-view-mode');

  const resultsContainer = document.getElementById('resultsContainer');
  resultsContainer.classList.remove('hidden');

    // Animate results entrance
    if (resultsContainer) {
      resultsContainer.classList.add('animate-ios-pop-in');
      setTimeout(() => resultsContainer.classList.remove('animate-ios-pop-in'), 320);
    }

  renderSummary(data.summary);
  renderFlashcards(data.flashcards);
  renderQuiz(data.quiz);

  if (data.quality) {
    const qualityEl = document.getElementById('generationQuality');
    if (qualityEl) {
      const providerName = data.provider === 'gemini' ? 'Gemini'
                         : data.provider === 'groq'   ? 'Groq'
                         : null;
      const badge = providerName ? ` · Powered by ${providerName}` : '';
      qualityEl.textContent = `Generation quality: ${data.quality.score}% (source and answer consistency)${badge}`;
    }
  }

  currentResults = {
    title,
    author,
    subject,
    summary: data.summary || [],
    flashcards: data.flashcards || [],
    quiz: data.quiz || {},
    quality: data.quality || null,
  };

  const banner = document.getElementById('sharedBanner');
  const titleEl = document.getElementById('sharedBannerTitle');
  const authorEl = document.getElementById('sharedBannerAuthor');
  const subjectEl = document.getElementById('sharedBannerSubject');
  const dateEl = document.getElementById('sharedBannerDate');

  if (titleEl) titleEl.textContent = title;

  if (authorEl) {
    const name = (author && author.name) ? author.name : 'Anonymous';
    authorEl.innerHTML = `<i class="fa-solid fa-user"></i><span>By ${escapeHtml(name)}</span>`;
  }

  if (subjectEl) {
    if (subject && subject.name) {
      const color = subject.color || '#94a3b8';
      subjectEl.classList.remove('hidden');
      subjectEl.innerHTML = `<span class="note-subject-dot" style="background:${color};"></span>${escapeHtml(subject.name)}`;
      subjectEl.style.background = color + '22';
      subjectEl.style.color = color;
      subjectEl.style.border = `1px solid ${color}55`;
    } else {
      subjectEl.classList.add('hidden');
    }
  }

  if (dateEl) {
    dateEl.textContent = createdAtMs ? new Date(createdAtMs).toLocaleDateString() : '';
  }

  if (banner) {
    banner.classList.remove('hidden', 'is-dismissing');
    banner.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ✅ Hide the redundant Save-to-Library button in the results toolbar.
  //    The banner already has one. Keep Share + Save-as-Note available.
  const saveBtn = document.getElementById('saveToLibraryBtn');
  if (saveBtn) saveBtn.classList.add('hidden');
  const noteBtn = document.getElementById('saveAsNoteBtn');
  if (noteBtn) noteBtn.classList.remove('hidden');
  const shareBtn = document.getElementById('shareReviewerBtn');
  if (shareBtn) shareBtn.classList.remove('hidden');

  showNotification('Shared reviewer loaded!', 'success');
  updateResultsNavCounts();
  initResultsNav();
}

async function saveSharedToLibrary() {
  if (!currentSharedReviewer) return;
  const { title, data, author, subject } = currentSharedReviewer;
  const ok = await persistLibraryItemWithMeta(title, data, { author, subject });
  if (ok) {
    dismissSharedReviewer();
    // Now it's saved — keep it hidden (already in library).
    const saveBtn = document.getElementById('saveToLibraryBtn');
    if (saveBtn) saveBtn.classList.add('hidden');
  }
}

function dismissSharedReviewer() {
  const banner = document.getElementById('sharedBanner');
  if (banner) {
    banner.classList.add('is-dismissing');
    setTimeout(() => banner.classList.add('hidden'), 250);
  }

  // ✅ Non-destructive: keep the reviewer visible and in memory.
  //    The user can still study it, save it, or share it after closing.
  currentSharedReviewer = null;
  removeShareParamFromUrl();

  // Bring back the toolbar "Save to Library" button, in case they closed
  // the banner without saving.
  const saveBtn = document.getElementById('saveToLibraryBtn');
  if (saveBtn) saveBtn.classList.remove('hidden');

  // Exit shared-view mode → generator form comes back for a fresh start
  // when they return to this tab later.
  const viewReviewer = document.getElementById('viewReviewer');
  if (viewReviewer) viewReviewer.classList.remove('saved-view-mode');
}

// ============================================================
// RESULTS NAV — sticky section navigation
// ============================================================
const RESULTS_SECTION_IDS = ['summary', 'flashcards', 'quiz'];
let activeResultsSection = 'summary';
let resultsObserver = null;
let resultsNavBound = false;

function getResultsSectionEl(id) {
  return document.getElementById('section' + id.charAt(0).toUpperCase() + id.slice(1));
}

function setActiveResultsNav(id) {
  if (activeResultsSection === id) return;
  activeResultsSection = id;
  document.querySelectorAll('.results-nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.section === id);
  });
}

function updateResultsNavCounts() {
  // Use data arrays for the full count, not the DOM
  const summaryCount = document.querySelectorAll('#summaryList > li').length;
  const flashcardCount = allFlashcards?.length || 0;
  const quizCount = allQuizItems?.length || 0;

  const map = { summary: summaryCount, flashcards: flashcardCount, quiz: quizCount };
  document.querySelectorAll('.results-nav-count').forEach(el => {
    const key = el.dataset.count;
    if (key in map) el.textContent = map[key];
  });

  // Recall Quiz button visibility + count
  const recallBtn = document.getElementById('recallQuizBtn');
  const recallCount = document.getElementById('recallQuizCount');
  if (recallBtn && recallCount) {
    const idCount = currentResults?.quiz?.identification?.length || 0;
    const enumCount = currentResults?.quiz?.enumeration?.length || 0;
    const total = idCount + enumCount;
    recallCount.textContent = total;
    recallBtn.classList.toggle('hidden', total === 0);
  }

  // MCQ Study button visibility + count
  const mcqBtn = document.getElementById('mcqStudyBtn');
  const mcqCountEl = document.getElementById('mcqStudyCount');
  if (mcqBtn && mcqCountEl) {
    const mcqCount = currentResults?.quiz?.multipleChoice?.length || 0;
    mcqCountEl.textContent = mcqCount;
    mcqBtn.classList.toggle('hidden', mcqCount === 0);
  }
}

function initResultsNav() {
  if (!resultsNavBound) {
    document.querySelectorAll('.results-nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.section;

        // Hide all sections
        RESULTS_SECTION_IDS.forEach(secId => {
          const el = getResultsSectionEl(secId);
          if (el) el.classList.add('hidden');
        });

        // Show target section
        const targetEl = getResultsSectionEl(id);
        if (targetEl) {
          targetEl.classList.add('animate-ios-pop-in');
          setTimeout(() => targetEl.classList.remove('animate-ios-pop-in'), 320);
        }
        if (targetEl) targetEl.classList.remove('hidden');

        setActiveResultsNav(id);

        // Scroll to top of results container for clean view
        const nav = document.getElementById('resultsNav');
        if (nav) {
          const top = nav.getBoundingClientRect().top + window.scrollY - 60;
          window.scrollTo({ top, behavior: 'smooth' });
        }
      });
    });
    resultsNavBound = true;
  }

  // Only offer tabs/sections that actually have content
  const counts = {
    summary: document.querySelectorAll('#summaryList > li').length,
    flashcards: allFlashcards?.length || 0,
    quiz: allQuizItems?.length || 0
  };
  const available = RESULTS_SECTION_IDS.filter(id => counts[id] > 0);

  document.querySelectorAll('.results-nav-btn').forEach(btn => {
    btn.classList.toggle('rq-hide', !(counts[btn.dataset.section] > 0));
  });
  // A single section needs no tab bar
  const navEl = document.getElementById('resultsNav');
  if (navEl) navEl.classList.toggle('rq-hide', available.length < 2);

  // Show the first section that has content (fall back to summary when everything is empty)
  const first = available[0] || 'summary';
  RESULTS_SECTION_IDS.forEach(secId => {
    const el = getResultsSectionEl(secId);
    if (el) el.classList.toggle('hidden', secId !== first);
  });
  activeResultsSection = null;
  setActiveResultsNav(first);

  // Remove the old IntersectionObserver (no longer needed)
  if (resultsObserver) {
    resultsObserver.disconnect();
    resultsObserver = null;
  }
}
// ============================================================
// NOTES FEATURE
// ============================================================
let currentEditingNoteId = null;
let currentEditingNoteIsNew = false;
let currentNoteSubjectId = null;
let currentNoteIsPinned = false;
let noteAutosaveTimer = null;
let noteLastSavedSnapshot = null;
let currentFilterSubjectId = 'all';
let currentNoteSearchQuery = '';
let currentActionNoteId = null;
let editingSubjectId = null;
let editingSubjectColor = SUBJECT_COLORS[0];

function getNotes() { return safeLocalStorageGet('acadhub_notes', []); }
function setNotes(notes) { safeLocalStorageSet('acadhub_notes', notes); }
function getNoteSubjects() { const v = safeLocalStorageGet('acadhub_note_subjects', []); return Array.isArray(v) ? v : []; }
function setNoteSubjects(subs) { safeLocalStorageSet('acadhub_note_subjects', subs); }

function getNoteSubject(id) {
  if (!id) return null;

  // Synthetic ids coming from saved library items
  if (typeof id === 'string' && id.startsWith('lib:')) {
    const key = id.slice(4);
    const saved = safeLocalStorageGet('acadhub_saved', []);
    for (const item of saved) {
      const s = item && item.subject;
      if (s && s.name && String(s.name).trim().toLowerCase() === key) {
        return { id, name: s.name, color: s.color || '#94a3b8' };
      }
    }
    return null;
  }

  return getNoteSubjects().find(s => s.id === id) || null;
}

// Returns every subject the user has ever used:
// - ones they created in the Notes tab
// - ones they attached to saved library items
// Deduped by lowercase name. Library-only subjects get a synthetic
// `lib:<lowercasedName>` id so they can still be picked in the meta sheet.
function getAllUserSubjects() {
  const out = [];
  const seen = new Map();

  getNoteSubjects().forEach(s => {
    const key = String(s.name || '').trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.set(key, s);
    out.push(s);
  });

  const saved = safeLocalStorageGet('acadhub_saved', []);
  saved.forEach(item => {
    const s = item && item.subject;
    if (!s || !s.name) return;
    const key = String(s.name).trim().toLowerCase();
    if (seen.has(key)) return;
    const synth = { id: 'lib:' + key, name: s.name, color: s.color || '#94a3b8' };
    seen.set(key, synth);
    out.push(synth);
  });

  return out;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function formatRelativeTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const sec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (sec < 60) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day === 1) return 'Yesterday';
  if (day < 30) return `${day} days ago`;
  return d.toLocaleDateString();
}

// ---- List ----
function renderNotesList() {
  const container = document.getElementById('notesList');
  const emptyMsg = document.getElementById('emptyNotes');
  const noResults = document.getElementById('noSearchResults');
  const countEl = document.getElementById('notesCount');
  if (!container) return;

  const allNotes = getNotes();
  const subjects = getNoteSubjects();

  const sorted = [...allNotes].sort((a, b) => {
    if (!!a.pinned !== !!b.pinned) return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  let filtered = sorted;
  if (currentFilterSubjectId === 'uncategorized') {
    filtered = filtered.filter(n => !n.subjectId);
  } else if (currentFilterSubjectId !== 'all') {
    filtered = filtered.filter(n => n.subjectId === currentFilterSubjectId);
  }

  if (currentNoteSearchQuery) {
    const q = currentNoteSearchQuery.toLowerCase();
    filtered = filtered.filter(n =>
      (n.title || '').toLowerCase().includes(q) ||
      noteBodyToText(n.body).toLowerCase().includes(q)
    );
  }

  if (allNotes.length === 0) {
    container.innerHTML = '';
    if (countEl) countEl.textContent = '0 notes';
    if (emptyMsg) emptyMsg.classList.remove('hidden');
    if (noResults) noResults.classList.add('hidden');
    return;
  }
  if (emptyMsg) emptyMsg.classList.add('hidden');

  if (filtered.length === 0 && currentNoteSearchQuery) {
    container.innerHTML = '';
    if (countEl) countEl.textContent = `0 of ${allNotes.length} notes`;
    if (noResults) {
      noResults.classList.remove('hidden');
      const t = document.getElementById('searchTermDisplay');
      if (t) t.textContent = `"${currentNoteSearchQuery}"`;
    }
    return;
  }
  if (noResults) noResults.classList.add('hidden');

  if (filtered.length === 0) {
    if (countEl) countEl.textContent = `0 of ${allNotes.length} notes`;
    container.innerHTML = '<div class="notes-filter-empty"><p class="text-sm opacity-60">No notes in this category.</p><button type="button" onclick="setNoteFilter(\'all\')" class="text-xs text-indigo-400 hover:underline mt-1">Show all notes</button></div>';
    return;
  }
  if (countEl) countEl.textContent = filtered.length === allNotes.length
    ? `${allNotes.length} note${allNotes.length === 1 ? '' : 's'}`
    : `${filtered.length} of ${allNotes.length} notes`;

  container.innerHTML = filtered.map(note => {
    const subject = note.subjectId ? subjects.find(s => s.id === note.subjectId) : null;
    const subjectPill = subject
      ? `<span class="note-subject-pill" style="background:${subject.color}22; color:${subject.color}; border:1px solid ${subject.color}55;"><span class="note-subject-dot" style="background:${subject.color};"></span>${escapeHtml(subject.name)}</span>`
      : `<span class="note-subject-pill" style="background:rgba(148,163,184,0.15); color:#94a3b8; border:1px solid rgba(148,163,184,0.3);"><span class="note-subject-dot" style="background:#94a3b8;"></span>Uncategorized</span>`;

    const preview = noteBodyToText(note.body).trim() || 'Empty note';
    const pinIcon = note.pinned ? '<i class="fa-solid fa-thumbtack text-amber-400 text-xs mr-1.5"></i>' : '';

    return `
      <article class="note-card bg-white/5 border border-white/10 rounded-lg p-3" role="button" tabindex="0" aria-label="Open note: ${escapeHtml(note.title || 'Untitled note')}" onclick="openNoteEditor('${note.id}')" onkeydown="if(event.key === 'Enter' || event.key === ' '){event.preventDefault();openNoteEditor('${note.id}')} ">
        <div class="flex items-start gap-2">
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium truncate">${pinIcon}${escapeHtml(note.title || 'Untitled note')}</p>
            <div class="flex items-center gap-2 mt-1 flex-wrap">
              ${subjectPill}
              <span class="text-xs opacity-50">${formatRelativeTime(note.updatedAt)}</span>
            </div>
            <p class="text-xs opacity-70 mt-2 line-clamp-2">${escapeHtml(preview)}</p>
          </div>
          <button class="card-menu-btn btn-hover shrink-0" onclick="event.stopPropagation(); openNoteActionSheet('${note.id}')" title="More">
            <i class="fa-solid fa-ellipsis-vertical text-xs"></i>
          </button>
        </div>
      </article>
    `;
  }).join('');
}

function noteBodyToText(html) {
  if (!html) return '';
  const template = document.createElement('template');
  template.innerHTML = sanitizeNoteHtml(html);
  return (template.content.textContent || '').replace(/\s+/g, ' ').trim();
}

function sanitizeNoteHtml(html) {
  const template = document.createElement('template');
  template.innerHTML = String(html || '');
  const allowed = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'P', 'DIV']);

  const clean = (node) => {
    [...node.childNodes].forEach(child => {
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      if (!allowed.has(child.tagName)) {
        while (child.firstChild) child.parentNode.insertBefore(child.firstChild, child);
        child.remove();
        return;
      }
      [...child.attributes].forEach(attr => child.removeAttribute(attr.name));
      clean(child);
    });
  };

  clean(template.content);
  return template.innerHTML;
}

function renderSubjectFilters() {
  const container = document.getElementById('noteSubjectFilters');
  if (!container) return;

  const subjects = getNoteSubjects();
  const notes = getNotes();
  const uncategorizedCount = notes.filter(n => !n.subjectId).length;

  const pills = [];
  pills.push(`<button class="subject-filter-pill ${currentFilterSubjectId === 'all' ? 'active' : ''}" onclick="setNoteFilter('all')"><i class="fa-solid fa-layer-group"></i> All <span class="opacity-60">${notes.length}</span></button>`);

  subjects.forEach(s => {
    const count = notes.filter(n => n.subjectId === s.id).length;
    if (count === 0 && currentFilterSubjectId !== s.id) return;
    pills.push(`<button class="subject-filter-pill ${currentFilterSubjectId === s.id ? 'active' : ''}" onclick="setNoteFilter('${s.id}')"><span class="note-subject-dot" style="background:${s.color};"></span>${escapeHtml(s.name)} <span class="opacity-60">${count}</span></button>`);
  });

  if (uncategorizedCount > 0) {
    pills.push(`<button class="subject-filter-pill ${currentFilterSubjectId === 'uncategorized' ? 'active' : ''}" onclick="setNoteFilter('uncategorized')"><span class="note-subject-dot" style="background:#94a3b8;"></span>Uncategorized <span class="opacity-60">${uncategorizedCount}</span></button>`);
  }

  pills.push(`<button class="subject-filter-pill" onclick="openEditSubject(null)" title="Manage subjects"><i class="fa-solid fa-plus"></i></button>`);
  container.innerHTML = pills.join('');
}

function setNoteFilter(id) {
  currentFilterSubjectId = id;
  renderSubjectFilters();
  renderNotesList();
}

function onNoteSearchInput() {
  currentNoteSearchQuery = document.getElementById('noteSearchInput').value.trim();
  renderNotesList();
}

function clearNoteSearch() {
  document.getElementById('noteSearchInput').value = '';
  currentNoteSearchQuery = '';
  renderNotesList();
}

// ---- Editor ----
function openNoteEditor(noteId) {
  const isNew = !noteId;
  const notes = getNotes();
  const note = isNew ? null : notes.find(n => n.id === noteId);
  if (!isNew && !note) return;

  currentEditingNoteId = isNew ? generateId() : noteId;
  currentEditingNoteIsNew = isNew;
  currentNoteSubjectId = note?.subjectId || null;
  currentNoteIsPinned = note?.pinned || false;

  document.getElementById('noteTitleInput').value = note?.title || '';
  const bodyEl = document.getElementById('noteBodyInput');
  bodyEl.innerHTML = note?.body && /<\/?(b|strong|i|em|u|br|p|div)\b/i.test(note.body)
    ? sanitizeNoteHtml(note.body)
    : escapeHtml(note?.body || '').replace(/\n/g, '<br>');

  noteLastSavedSnapshot = JSON.stringify({
    title: note?.title || '', body: sanitizeNoteHtml(bodyEl.innerHTML),
    subjectId: currentNoteSubjectId, pinned: currentNoteIsPinned
  });

  updateNoteSubjectUI();
  updateNotePinUI();
  updateNoteWordCount();
  setNoteSaveStatus(isNew ? 'New note' : 'Saved');

  document.getElementById('noteEditorSheet').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  if (isNew) setTimeout(() => document.getElementById('noteTitleInput').focus(), 100);
  attachNoteEditorListeners();
}

function attachNoteEditorListeners() {
  const titleEl = document.getElementById('noteTitleInput');
  const bodyEl = document.getElementById('noteBodyInput');
  if (titleEl.dataset.listenersAttached) return;
  titleEl.addEventListener('input', onNoteEditorInput);
  bodyEl.addEventListener('input', onNoteEditorInput);
  titleEl.dataset.listenersAttached = 'true';
}

function onNoteEditorInput() {
  updateNoteWordCount();
  setNoteSaveStatus('Unsaved changes');
  clearTimeout(noteAutosaveTimer);
  noteAutosaveTimer = setTimeout(autosaveNote, 1500);
}

function updateNoteWordCount() {
  const body = document.getElementById('noteBodyInput').innerText;
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  document.getElementById('noteWordCount').textContent = `${words} words · ${body.length} characters`;
}

function formatNoteText(command) {
  const bodyEl = document.getElementById('noteBodyInput');
  bodyEl.focus();
  document.execCommand(command, false);
  onNoteEditorInput();
}

function setNoteSaveStatus(text) {
  const el = document.getElementById('noteSaveStatus');
  if (el) el.textContent = text;
}

async function autosaveNote() {
  if (!currentEditingNoteId) return;
  const title = document.getElementById('noteTitleInput').value.trim();
  const body = sanitizeNoteHtml(document.getElementById('noteBodyInput').innerHTML);
  const snapshot = JSON.stringify({ title, body, subjectId: currentNoteSubjectId, pinned: currentNoteIsPinned });
  if (snapshot === noteLastSavedSnapshot) return;
  await doSaveNote({ title, body, silent: true });
  noteLastSavedSnapshot = snapshot;
}

async function doSaveNote({ title, body, silent }) {
  const notes = getNotes();
  const now = new Date().toISOString();
  let note = notes.find(n => n.id === currentEditingNoteId);
  const isNew = !note;

if (isNew) {
  note = { id: currentEditingNoteId, subjectId: currentNoteSubjectId, title: title || '', body: body || '', pinned: currentNoteIsPinned, createdAt: now, updatedAt: now };
  notes.unshift(note);

  // XP: +3 for creating a new note (awarded once per note)
  if (currentEditingNoteIsNew) {
    addXp(XP_REWARDS.newNote);
    currentEditingNoteIsNew = false;
  }
} else {
    note.title = title || '';
    note.body = body || '';
    note.subjectId = currentNoteSubjectId;
    note.pinned = currentNoteIsPinned;
    note.updatedAt = now;
    const idx = notes.findIndex(n => n.id === currentEditingNoteId);
    if (idx > 0) { const [n] = notes.splice(idx, 1); notes.unshift(n); }
  }
  setNotes(notes);

  if (firebaseAvailable && auth && auth.currentUser) {
    try { await db.collection('users').doc(auth.currentUser.uid).collection('notes').doc(note.id).set(note); }
    catch (err) { console.error('Firestore note save failed:', err); }
  }

  if (!silent) { setNoteSaveStatus('Saved'); showNotification('Note saved.', 'success'); }
  else setNoteSaveStatus('Saved ' + formatRelativeTime(now));

  renderNotesList();
  renderSubjectFilters();
}

async function saveNoteNow() {
  const title = document.getElementById('noteTitleInput').value.trim();
  const body = sanitizeNoteHtml(document.getElementById('noteBodyInput').innerHTML);
  if (!title && !body) { closeNoteEditor(); return; }
  clearTimeout(noteAutosaveTimer);
  await doSaveNote({ title, body, silent: false });
  closeNoteEditor();
}

function closeNoteEditor() {
  const title = document.getElementById('noteTitleInput').value.trim();
  const body = sanitizeNoteHtml(document.getElementById('noteBodyInput').innerHTML);
  const snapshot = JSON.stringify({ title, body, subjectId: currentNoteSubjectId, pinned: currentNoteIsPinned });
  if (snapshot !== noteLastSavedSnapshot && (title || body)) {
    if (!confirm('You have unsaved changes. Discard them?')) return;
  }
  document.getElementById('noteEditorSheet').classList.add('hidden');
  document.body.style.overflow = '';
  clearTimeout(noteAutosaveTimer);
  currentEditingNoteId = null;
  currentEditingNoteIsNew = false;
}

function updateNoteSubjectUI() {
  const dot = document.getElementById('noteSubjectDot');
  const name = document.getElementById('noteSubjectName');
  if (!dot || !name) return;
  if (currentNoteSubjectId) {
    const subj = getNoteSubject(currentNoteSubjectId);
    if (subj) { dot.style.background = subj.color; name.textContent = subj.name; return; }
  }
  dot.style.background = '#94a3b8';
  name.textContent = 'Uncategorized';
}

function updateNotePinUI() {
  const btn = document.getElementById('notePinBtn');
  if (!btn) return;
  btn.classList.toggle('active', !!currentNoteIsPinned);
}

function toggleNotePin() {
  currentNoteIsPinned = !currentNoteIsPinned;
  updateNotePinUI();
  onNoteEditorInput();
}

// ---- Subject picker ----
function openSubjectPicker() {
  const list = document.getElementById('subjectPickerList');
  const subjects = getNoteSubjects();
  const notes = getNotes();

  const items = [];
  items.push(`
    <button onclick="pickSubject(null)" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/10 text-sm text-left">
      <span class="note-subject-dot" style="background:#94a3b8;"></span>
      <span class="flex-1">Uncategorized</span>
      ${currentNoteSubjectId === null ? '<i class="fa-solid fa-check text-emerald-400 text-xs"></i>' : ''}
    </button>
  `);

  subjects.forEach(s => {
    const count = notes.filter(n => n.subjectId === s.id).length;
    items.push(`
      <div class="flex items-center gap-1">
        <button onclick="pickSubject('${s.id}')" class="flex-1 flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/10 text-sm text-left">
          <span class="note-subject-dot" style="background:${s.color};"></span>
          <span class="flex-1">${escapeHtml(s.name)} <span class="opacity-50 text-xs">(${count})</span></span>
          ${currentNoteSubjectId === s.id ? '<i class="fa-solid fa-check text-emerald-400 text-xs"></i>' : ''}
        </button>
        <button onclick="openEditSubject('${s.id}')" class="p-2 text-xs opacity-50 hover:opacity-100" title="Edit"><i class="fa-solid fa-pen"></i></button>
        <button onclick="deleteSubject('${s.id}')" class="p-2 text-xs opacity-50 hover:opacity-100 text-rose-400" title="Delete"><i class="fa-solid fa-trash"></i></button>
      </div>
    `);
  });

  list.innerHTML = items.join('');
  document.getElementById('subjectPickerSheet').classList.remove('hidden');
}

function closeSubjectPicker() {
  document.getElementById('subjectPickerSheet').classList.add('hidden');
}

function closeSubjectPickerBackdrop(e) {
  if (e.target.id === 'subjectPickerSheet') closeSubjectPicker();
}

function pickSubject(id) {
  currentNoteSubjectId = id;
  updateNoteSubjectUI();
  onNoteEditorInput();
  closeSubjectPicker();
}

// ---- Edit subject ----
function openEditSubject(id) {
  editingSubjectId = id;
  const existing = id ? getNoteSubject(id) : null;
  document.getElementById('editSubjectTitle').textContent = existing ? 'Edit Subject' : 'New Subject';
  document.getElementById('editSubjectNameInput').value = existing?.name || '';
  editingSubjectColor = existing?.color || SUBJECT_COLORS[0];
  renderSubjectColorSwatches();
  closeSubjectPicker();
  document.getElementById('editSubjectSheet').classList.remove('hidden');
  setTimeout(() => document.getElementById('editSubjectNameInput').focus(), 100);
}

function renderSubjectColorSwatches() {
  const container = document.getElementById('editSubjectColorSwatches');
  container.innerHTML = '';
  SUBJECT_COLORS.forEach(color => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'w-8 h-8 rounded-full border-2 transition btn-hover';
    swatch.style.background = color;
    swatch.style.borderColor = (color === editingSubjectColor) ? '#fff' : 'transparent';
    swatch.onclick = () => { editingSubjectColor = color; renderSubjectColorSwatches(); };
    container.appendChild(swatch);
  });
}

function closeEditSubject() {
  document.getElementById('editSubjectSheet').classList.add('hidden');
  editingSubjectId = null;
}

function closeEditSubjectBackdrop(e) {
  if (e.target.id === 'editSubjectSheet') closeEditSubject();
}

async function saveSubject() {
  const name = document.getElementById('editSubjectNameInput').value.trim();
  if (!name) { showNotification('Please enter a subject name.', 'warning'); return; }

  const subjects = getNoteSubjects();
  let savedSubj = null;

  if (editingSubjectId) {
    const subj = subjects.find(s => s.id === editingSubjectId);
    if (subj) { subj.name = name; subj.color = editingSubjectColor; savedSubj = subj; }
  } else {
    savedSubj = { id: generateId(), name, color: editingSubjectColor };
    subjects.push(savedSubj);
  }
  setNoteSubjects(subjects);

  if (firebaseAvailable && auth && auth.currentUser && savedSubj) {
    try {
      await db.collection('users').doc(auth.currentUser.uid)
        .collection('note_subjects').doc(savedSubj.id).set(savedSubj);
    } catch (err) { console.error(err); }
  }

  const wasEditing = !!editingSubjectId;
  closeEditSubject();
  updateNoteSubjectUI();
  renderSubjectFilters();
  renderNotesList();

  // If the meta sheet is open, refresh its subject dropdown
  const metaSheet = document.getElementById('generateMetaSheet');
  if (metaSheet && !metaSheet.classList.contains('hidden')) {
    const select = document.getElementById('genMetaSubject');
    if (select) {
      const prevValue = select.value;
      const subjects2 = getAllUserSubjects();
      select.innerHTML = '<option value="">— No subject —</option>' +
        subjects2.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');

      if (savedSubj && subjects2.some(s => s.id === savedSubj.id)) {
        select.value = savedSubj.id;
        if (pendingGenerateMeta) pendingGenerateMeta.subjectId = savedSubj.id;
      } else if (prevValue) {
        select.value = prevValue;
      }
    }
  }

  showNotification(wasEditing ? 'Subject updated.' : 'Subject created.', 'success');
}

async function deleteSubject(id) {
  if (!confirm('Delete this subject? Notes in it will become Uncategorized.')) return;
  const subjects = getNoteSubjects();
  const idx = subjects.findIndex(s => s.id === id);
  if (idx === -1) return;
  subjects.splice(idx, 1);
  setNoteSubjects(subjects);

  const notes = getNotes();
  notes.forEach(n => { if (n.subjectId === id) n.subjectId = null; });
  setNotes(notes);

  if (firebaseAvailable && auth && auth.currentUser) {
    try {
      const uid = auth.currentUser.uid;
      await db.collection('users').doc(uid).collection('note_subjects').doc(id).delete();
      for (const n of notes) {
        if (n.subjectId === null) {
          await db.collection('users').doc(uid).collection('notes').doc(n.id)
            .set({ subjectId: null }, { merge: true });
        }
      }
    } catch (err) { console.error(err); }
  }

  if (currentNoteSubjectId === id) { currentNoteSubjectId = null; updateNoteSubjectUI(); }
  closeSubjectPicker();
  renderSubjectFilters();
  renderNotesList();
  showNotification('Subject deleted.', 'info');
}
  
// ---- Note action sheet ----
function openNoteActionSheet(noteId) {
  const note = getNotes().find(n => n.id === noteId);
  if (!note) return;
  currentActionNoteId = noteId;
  document.getElementById('noteActionTitle').textContent = note.title || 'Untitled note';
  document.getElementById('noteActionPinText').textContent = note.pinned ? 'Unpin' : 'Pin to top';
  document.getElementById('noteActionSheet').classList.remove('hidden');
}

function closeNoteActionSheet() {
  document.getElementById('noteActionSheet').classList.add('hidden');
}

function closeNoteActionSheetBackdrop(e) {
  if (e.target.id === 'noteActionSheet') closeNoteActionSheet();
}

function actionEditNote() {
  const id = currentActionNoteId;
  closeNoteActionSheet();
  if (id) openNoteEditor(id);
}

async function actionTogglePin() {
  const id = currentActionNoteId;
  if (!id) return;
  const notes = getNotes();
  const note = notes.find(n => n.id === id);
  if (!note) return;
  note.pinned = !note.pinned;
  note.updatedAt = new Date().toISOString();
  setNotes(notes);

  if (firebaseAvailable && auth && auth.currentUser) {
    try { await db.collection('users').doc(auth.currentUser.uid).collection('notes').doc(id).set({ pinned: note.pinned, updatedAt: note.updatedAt }, { merge: true }); }
    catch (err) { console.error(err); }
  }
  closeNoteActionSheet();
  renderNotesList();
  showNotification(note.pinned ? 'Pinned.' : 'Unpinned.', 'success');
}

function actionChangeSubject() {
  const id = currentActionNoteId;
  if (!id) return;
  closeNoteActionSheet();
  openNoteEditor(id);
  setTimeout(() => openSubjectPicker(), 200);
}

async function actionDuplicateNote() {
  const id = currentActionNoteId;
  if (!id) return;
  const notes = getNotes();
  const note = notes.find(n => n.id === id);
  if (!note) return;
  const copy = { ...note, id: generateId(), title: (note.title || 'Untitled') + ' (copy)', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  notes.unshift(copy);
  setNotes(notes);

  if (firebaseAvailable && auth && auth.currentUser) {
    try { await db.collection('users').doc(auth.currentUser.uid).collection('notes').doc(copy.id).set(copy); }
    catch (err) { console.error(err); }
  }
  closeNoteActionSheet();
  renderNotesList();
  renderSubjectFilters();
  showNotification('Duplicated.', 'success');
}

async function actionShareNote() {
  const id = currentActionNoteId;
  if (!id) return;
  const note = getNotes().find(n => n.id === id);
  if (!note) return;
  const text = `${note.title || 'Note'}\n\n${noteBodyToText(note.body)}`;
  closeNoteActionSheet();

  if (navigator.share) {
    try { await navigator.share({ title: note.title || 'Note', text }); } catch (e) {}
  } else if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(text); showNotification('Copied to clipboard.', 'success'); }
    catch (e) { showNotification('Could not copy.', 'error'); }
  } else showNotification('Sharing not available.', 'info');
}

async function actionDeleteNote() {
  const id = currentActionNoteId;
  if (!id) return;
  if (!confirm('Delete this note?')) return;
  const notes = getNotes();
  const idx = notes.findIndex(n => n.id === id);
  if (idx === -1) return;
  notes.splice(idx, 1);
  setNotes(notes);

  if (firebaseAvailable && auth && auth.currentUser) {
    try { await db.collection('users').doc(auth.currentUser.uid).collection('notes').doc(id).delete(); }
    catch (err) { console.error(err); }
  }
  closeNoteActionSheet();
  renderNotesList();
  renderSubjectFilters();
  showNotification('Note deleted.', 'info');
}

// ---- Save as Note (from reviewer) ----
function openSaveAsNote() {
  if (!currentResults) { showNotification('Nothing to save.', 'warning'); return; }
  const r = currentResults;
  document.getElementById('saveAsNoteTitle').value = 'Reviewer — ' + new Date().toLocaleDateString();

  const select = document.getElementById('saveAsNoteSubject');
  const subjects = getNoteSubjects();
  select.innerHTML = '<option value="">Uncategorized</option>' +
    subjects.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');

  const summaryCount = (r.summary || []).length;
  const fCount = (r.flashcards || []).length;
  const q = r.quiz || {};
  const qTotal = (q.trueFalse?.length || 0) + (q.identification?.length || 0) + (q.multipleChoice?.length || 0) + (q.enumeration?.length || 0);

  document.getElementById('saveAsNoteSummaryCount').textContent = summaryCount;
  document.getElementById('saveAsNoteFlashcardsCount').textContent = fCount;
  document.getElementById('saveAsNoteQuizCount').textContent = qTotal;

  document.getElementById('saveAsNoteIncludeSummary').checked = summaryCount > 0;
  document.getElementById('saveAsNoteIncludeFlashcards').checked = fCount > 0;
  document.getElementById('saveAsNoteIncludeQuiz').checked = qTotal > 0;

  document.getElementById('saveAsNoteSheet').classList.remove('hidden');
}

function closeSaveAsNote() {
  document.getElementById('saveAsNoteSheet').classList.add('hidden');
}

function closeSaveAsNoteBackdrop(e) {
  if (e.target.id === 'saveAsNoteSheet') closeSaveAsNote();
}

async function confirmSaveAsNote() {
  if (!currentResults) return;
  const title = document.getElementById('saveAsNoteTitle').value.trim() || 'Reviewer';
  const subjectId = document.getElementById('saveAsNoteSubject').value || null;
  const includeSummary = document.getElementById('saveAsNoteIncludeSummary').checked;
  const includeFlashcards = document.getElementById('saveAsNoteIncludeFlashcards').checked;
  const includeQuiz = document.getElementById('saveAsNoteIncludeQuiz').checked;

  const body = formatReviewerAsNote(currentResults, { includeSummary, includeFlashcards, includeQuiz });
  const now = new Date().toISOString();
  const note = { id: generateId(), subjectId, title, body, pinned: false, createdAt: now, updatedAt: now };
  const notes = getNotes();
  notes.unshift(note);
  setNotes(notes);

  if (firebaseAvailable && auth && auth.currentUser) {
    try { await db.collection('users').doc(auth.currentUser.uid).collection('notes').doc(note.id).set(note); }
    catch (err) { console.error(err); }
  }
  closeSaveAsNote();
  renderNotesList();
  renderSubjectFilters();
  showNotification('Saved as note!', 'success');
}

function formatReviewerAsNote(results, { includeSummary, includeFlashcards, includeQuiz }) {
  const lines = [];
  if (includeSummary && results.summary?.length) {
    lines.push('## Key Concepts');
    results.summary.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    lines.push('');
  }
  if (includeFlashcards && results.flashcards?.length) {
    lines.push('## Flashcards');
    results.flashcards.forEach(c => lines.push(`- ${c.front} — ${c.back}`));
    lines.push('');
  }
  if (includeQuiz) {
    const q = results.quiz || {};
    const hasAny = (q.trueFalse?.length || 0) + (q.identification?.length || 0) + (q.multipleChoice?.length || 0) + (q.enumeration?.length || 0);
    if (hasAny) {
      lines.push('## Practice Quiz');
      let n = 0;
      (q.trueFalse || []).forEach(x => { n++; lines.push(`${n}. ${x.question}`); lines.push(`   Answer: ${x.answer ? 'True' : 'False'}`); });
      (q.identification || []).forEach(x => { n++; lines.push(`${n}. ${x.question}`); lines.push(`   Answer: ${x.answer}`); });
      (q.multipleChoice || []).forEach(x => {
        n++;
        lines.push(`${n}. ${x.question}`);
        (x.options || []).forEach((o, i) => lines.push(`   ${String.fromCharCode(65 + i)}. ${o}`));
        const correct = x.options && x.correct >= 0 ? x.options[x.correct] : '?';
        lines.push(`   Answer: ${correct}`);
      });
      (q.enumeration || []).forEach(x => { n++; lines.push(`${n}. ${x.question}`); lines.push(`   Answer: ${x.answer}`); });
    }
  }
  return lines.join('\n').trim();
}
