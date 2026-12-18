// ============================================================
// ACADHUB SUITE - PART 3 of 3: APP SHELL & DATA
// (library UI, auth, recall/MCQ overlays, home dashboard,
//  SRS, XP/progress, deadlines, meta sheet, extend, credits,
//  app bootstrap)
// LOAD ORDER: load this file LAST
// ============================================================

// ============================================================
// AUTHENTICATION
// ============================================================
function closeAuthModal() {
  document.getElementById('authModal').classList.add('hidden');
  // If the user dismissed the modal without signing in, forget the pending action
  if (!isUserSignedIn()) {
    clearPendingAuth();
  }
}

function updateAuthUI() {
  const user = (firebaseAvailable && auth) ? auth.currentUser : null;
  showAuthReason();
  const emailInput = document.getElementById('authEmail');
  const passInput = document.getElementById('authPassword');
  const nameFields = document.getElementById('authNameFields');
  const btn = document.getElementById('authBtnText');
  const title = document.getElementById('authTitle');
  const subtitle = document.getElementById('authSubtitle');
  const toggleText = document.getElementById('authToggleText');
  const toggleBtn = document.getElementById('authToggleBtn');

  if (user) {
    title.textContent = 'Account';
    subtitle.textContent = 'You are logged in as ' + user.email;
    emailInput.classList.add('hidden');
    passInput.classList.add('hidden');
    nameFields.classList.add('hidden');
    toggleText.textContent = '';
    toggleBtn.textContent = '';
    btn.textContent = 'Logout';
    // NEW: Show credit container in modal
    const modalCred = document.getElementById('modalCreditsContainer');
    if (modalCred) modalCred.classList.remove('hidden');
  } else {
    // NEW: Hide credit container in modal
    const modalCred = document.getElementById('modalCreditsContainer');
    if (modalCred) modalCred.classList.add('hidden');
    title.textContent = isSignUpMode ? 'Sign Up' : 'Login';
    subtitle.textContent = isSignUpMode ? 'Create an account to save your data.' : 'Login to save your data and access all features.';
    emailInput.classList.remove('hidden');
    passInput.classList.remove('hidden');
    nameFields.classList.toggle('hidden', !isSignUpMode);
    toggleText.textContent = isSignUpMode ? 'Already have an account?' : 'Don\'t have an account?';
    toggleBtn.textContent = isSignUpMode ? 'Login' : 'Sign Up';
    btn.textContent = isSignUpMode ? 'Sign Up' : 'Login';
  }

  document.getElementById('authError').classList.add('hidden');
}
function toggleAuthMode() {
  isSignUpMode = !isSignUpMode;
  updateAuthUI();
}

async function handleAuth() {
  if (!firebaseAvailable) {
    showNotification('Firebase authentication is not available offline.', 'warning');
    return;
  }

  if (auth.currentUser) {
    await logout();
    return;
  }

  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value.trim();
  const errorEl = document.getElementById('authError');
  const authBtn = document.querySelector('#authModal button.btn-primary');
  const btnText = document.getElementById('authBtnText');

  errorEl.classList.add('hidden');

  if (!email || !password) {
    errorEl.textContent = 'Please fill in all fields.';
    errorEl.classList.remove('hidden');
    return;
  }

  // Add loading state
  if (authBtn) authBtn.disabled = true;
  if (btnText) {
    btnText.innerHTML = '<i class="fa-solid fa-spinner animate-spin mr-2"></i>' + 
      (isSignUpMode ? 'Signing Up...' : 'Logging In...');
  }

  try {
    if (isSignUpMode) {
      const firstName = document.getElementById('authFirstName').value.trim();
      const lastName = document.getElementById('authLastName').value.trim();
      const institution = document.getElementById('authInstitution').value.trim();
      const course = document.getElementById('authCourse').value.trim();

      if (!firstName || !lastName || !institution || !course) {
        errorEl.textContent = 'Please complete your name, institution, and course/program.';
        errorEl.classList.remove('hidden');
        return;
      }

      const userCredential = await auth.createUserWithEmailAndPassword(email, password);
      await db.collection('users').doc(userCredential.user.uid).set({
        firstName,
        lastName,
        institution,
        course,
        email,
        credits: 0, // <--- NEW USERS START WITH 0 CREDITS
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      showNotification('Account created successfully!', 'success');
    } else {
      await auth.signInWithEmailAndPassword(email, password);
      showNotification('Logged in successfully!', 'success');
    }

    closeAuthModal();

    // Run the action the user originally tried to perform
    const action = pendingAuthAction;
    pendingAuthAction = null;
    pendingAuthReason = '';
    if (action) {
      try { action(); } catch (e) { console.error('Pending auth action failed:', e); }
    }
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
  } finally {
    // Restore button state (even if it failed)
    if (authBtn) authBtn.disabled = false;
    updateAuthUI(); // This function automatically resets the button text to "Login" or "Sign Up"
  }
}

async function logout() {
  if (firebaseAvailable && auth) {
    try {
      await auth.signOut();
    } catch (err) {
      console.error('Logout error:', err);
    }
  }
  cachedAuthorName = null;
  currentSharedTitle = '';
  currentSharedAuthor = null;
  currentSharedSubject = null;
  invalidateDeadlinesCache();
  invalidateProgressCache();

  closeAuthModal();
  showNotification('Logged out successfully.', 'info');
}

// Log out from the profile panel and clear any modal overlay state.
async function logoutFromProfile() {
  if (typeof closeProfileManagement === 'function') closeProfileManagement();
  await logout();
}

// Switch accounts by signing out, then returning directly to the login form.
// The existing Sign Up toggle remains available from that form.
async function switchAccount() {
  if (typeof closeProfileManagement === 'function') closeProfileManagement();
  await logout();
  isSignUpMode = false;
  const emailInput = document.getElementById('authEmail');
  const passwordInput = document.getElementById('authPassword');
  if (emailInput) emailInput.value = '';
  if (passwordInput) passwordInput.value = '';
  openAuthModal();
  updateAuthUI();
  showNotification('Signed out. Log in with another account or create a new one.', 'info');
}
async function migrateFirestoreData(user) {
  if (!firebaseAvailable || !db || !user) return;
  const collections = ['library'];
  for (const col of collections) {
    const snapshot = await db.collection('users').doc(user.uid).collection(col).get();
    const batch = db.batch();
    let needsCommit = false;

    snapshot.forEach(doc => {
      const data = doc.data();
      // If the document has an `id` field that does not match its Firestore doc ID,
      // we need to move the data to a new document whose ID is the old `id`.
      if (data.id && data.id !== doc.id) {
        const newDocRef = db.collection('users').doc(user.uid).collection(col).doc(data.id);
        // Write data to the new document with the correct ID
        batch.set(newDocRef, { ...data, id: data.id });
        // Delete the old document
        batch.delete(doc.ref);
        needsCommit = true;
      }
      // If the document has no `id` field, set it to the Firestore doc ID
      else if (!data.id) {
        batch.set(doc.ref, { ...data, id: doc.id }, { merge: true });
        needsCommit = true;
      }
    });

    if (needsCommit) await batch.commit();
  }
}
// ============================================================
// FIREBASE AUTH STATE LISTENER
// ============================================================
if (firebaseAvailable && auth) {
  auth.onAuthStateChanged(async user => {
    if (user) {
      document.getElementById('userIcon').classList.remove('fa-user');
      document.getElementById('userIcon').classList.add('fa-user-check');
      document.getElementById('profileButton').title = 'Logged in as ' + user.email;
const _logoutBtn = document.getElementById('logoutButton');
if (_logoutBtn) _logoutBtn.classList.remove('hidden');

      // Hide the "Sign in to unlock AI" banner
      const aiBanner = document.getElementById('aiSignInBanner');
      if (aiBanner) aiBanner.classList.add('hidden');
      try {
  // 🔥 Run migration to fix old Firestore document IDs
  await migrateFirestoreData(user);

// NEW: Listen for real-time credit notifications
db.collection('users').doc(user.uid).collection('notifications')
  .where('read', '==', false)
  .onSnapshot(snap => {
    snap.docChanges().forEach(change => {
      if (change.type === 'added') {
        const data = change.doc.data();
        // Show the notification to the user
        showNotification(data.message, 'success');
        // Mark it as read so it doesn't show up again
        change.doc.ref.update({ read: true }).catch(err => console.warn(err));
      }
    });
  });

// Load collections from Firestore
const firestoreLibrary = await loadFromFirestore('library');

      // ---- Library (just replace with Firestore if available) ----
      // Firestore is authoritative while signed in, including an empty library.
      safeLocalStorageSet('acadhub_saved', firestoreLibrary);
        migrateSavedFlashcardOrder();

   
   
   // ---- SRS schedule sync ----
   const firestoreSrs = await loadFromFirestore('srs');
   if (firestoreSrs.length > 0) {
     const localSrs = getSrsData();
     const merged = { ...localSrs };
     firestoreSrs.forEach(rec => {
       if (rec.id) merged[rec.id] = { ...(merged[rec.id] || {}), ...rec };
     });
     setSrsData(merged);
   }
   
// ---- Deadlines sync ----
const firestoreDeadlines = await loadFromFirestore('deadlines');
if (firestoreDeadlines.length > 0) {
  safeLocalStorageSet('acadhub_deadlines', firestoreDeadlines);
  invalidateDeadlinesCache();   // ← forces next read to re-hydrate from storage
}

// ---- Progress / Streak / XP sync ----
try {
  const firestoreProgress = await loadFromFirestore('progress');
  const serverStats = firestoreProgress.find(x => x.id === 'stats');
  if (serverStats) {
    const local = safeLocalStorageGet(PROGRESS_LS_KEY, null);
    const serverTotal = serverStats.totalXp || 0;
    const localTotal  = (local && local.totalXp) || 0;
    if (!local || serverTotal > localTotal) {
  // Server has more — use it
  const clean = { ...serverStats };
  delete clean.id;
  safeLocalStorageSet(PROGRESS_LS_KEY, clean);
  invalidateProgressCache();   // ← ADD THIS
} else if (localTotal > serverTotal) {
  // Local has more — push up
  syncProgressToFirestore(local);
}
  }
} catch (err) {
  console.warn('Progress load failed:', err);
}

renderHomeDashboard();

        // ---- Load user document (settings & profile) ----
const userDoc = await db.collection('users').doc(user.uid).get();
if (userDoc.exists) {
  const userData = userDoc.data();
  
  // NEW: Sync the credit balances
  updateCreditDisplay(userData.credits || 0);

  if (userData.mode) {
    document.documentElement.classList.remove('dark', 'light');
    document.documentElement.classList.add(userData.mode);
    safeLocalStorageSet('theme', userData.mode);
  }
  
  if (userData.theme) {
    currentTheme = userData.theme;
    applyTheme(currentTheme);
    safeLocalStorageSet('acadhub_theme', currentTheme);
    syncThemeControls();
    renderThemePresets();
  }

}

        // Re-render UI
        renderSavedList();
        renderCalendar();
        updateSettingsUI();
      } catch (err) {
        console.error('Error loading Firestore data:', err);
        // Fall back to local data on error
        renderSavedList();
      }
    } else {
      document.getElementById('userIcon').classList.remove('fa-user-check');
      document.getElementById('userIcon').classList.add('fa-user');
      document.getElementById('profileButton').title = 'Login / Sign Up';
      // NEW: Hide credit displays when logged out
      const hc = document.getElementById('headerCredits');
      if (hc) { hc.classList.add('hidden'); hc.classList.remove('flex'); }
const _logoutBtn2 = document.getElementById('logoutButton');
if (_logoutBtn2) _logoutBtn2.classList.add('hidden');

      // Show the "Sign in to unlock AI" banner
      const aiBanner2 = document.getElementById('aiSignInBanner');
      if (aiBanner2) aiBanner2.classList.remove('hidden');
    }

    updateAuthUI();
  });
}
async function deleteSavedItem(index) {
  if (!confirm('Delete this saved reviewer?')) return;

  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[index];
  if (!item) return;

  // Delete remotely first so a failed cloud request never leaves local and
  // Firestore libraries disagreeing.
  if (firebaseAvailable && auth && auth.currentUser && item.id) {
    try {
      const uid = auth.currentUser.uid;
      await db.collection('users').doc(uid).collection('library').doc(item.id).delete();
      await db.collection('public_materials').doc(`${uid}_${item.id}`).delete().catch(err => {
        if (err.code !== 'not-found') throw err;
      });
      const nextSaved = saved.filter(entry => entry.id !== item.id);
      if (!safeLocalStorageSet('acadhub_saved', nextSaved)) {
        throw new Error('Could not update the local library after cloud deletion.');
      }

      const { orphaned } = pruneOrphanedSrs();
      if (orphaned.length) {
        const batch = db.batch();
        orphaned.forEach(key => batch.delete(
          db.collection('users').doc(uid).collection('srs').doc(srsDocId(key))
        ));
        await batch.commit().catch(err => console.warn('SRS cloud cleanup failed:', err));
      }
    } catch (err) {
      console.error('Error deleting saved item from Firebase:', err);
      showNotification('Could not fully delete this item. Refresh and try again.', 'error');
      return;
    }
  } else {
    saved.splice(index, 1);
    safeLocalStorageSet('acadhub_saved', saved);
    pruneOrphanedSrs();
  }

  renderSavedList();
  renderHomeDashboard();
  showNotification('Reviewer deleted from your library.', 'success');
}

// Prune SRS entries whose keys no longer appear in ANY saved deck.
// Returns { live, orphaned } so callers can sync the change to Firestore.
function pruneOrphanedSrs() {
  const all = safeLocalStorageGet('acadhub_saved', []);
  const live = new Set();

  all.forEach(it => {
    (it?.data?.flashcards || []).forEach(c => {
      const k = flashcardKey(c);
      if (k) live.add(k);
    });
  });

  const srs = getSrsData();
  const orphaned = [];
  Object.keys(srs).forEach(k => {
    if (!live.has(k)) {
      orphaned.push(k);
      delete srs[k];
    }
  });

  if (orphaned.length) {
    setSrsData(srs);
    console.log(`🧹 Pruned ${orphaned.length} orphaned SRS record(s)`);
  }

  return { live, orphaned };
}
async function loadFromFirestore(collectionName) {
  if (!firebaseAvailable || !auth || !auth.currentUser) return [];

  try {
    const snapshot = await db.collection('users').doc(auth.currentUser.uid).collection(collectionName).get();
    const items = [];
    snapshot.forEach(doc => {
      items.push({ id: doc.id, ...doc.data() });
    });
    return items;
  } catch (err) {
    console.error(`Error loading ${collectionName}:`, err);
    return [];
  }
}
// ============================================================
// EVALUATION FUNCTIONS
// ============================================================
function toggleEvalModal() {
  const modal = document.getElementById('evalModal');
  modal.classList.toggle('hidden');
}

// Tracks the auto-hide timer so a fresh save can cancel a stale one.
let _libraryUploadHideTimer = null;

async function saveLibraryResource(event) {
  event.preventDefault();

  const subject = document.getElementById('librarySubjectInput').value.trim();
  const title   = document.getElementById('libraryTitleInput').value.trim();
  let   textContent = document.getElementById('libraryTextInput').value.trim();
  const fileInput = document.getElementById('libraryFileInput');
  const files = Array.from(fileInput.files || []);

  // UI Loading state
  const submitBtn = event.target.querySelector('button[type="submit"]');
  const originalText = submitBtn.innerHTML;
  submitBtn.disabled = true;
  fileInput.disabled = true;

  // Progress UI refs
  const progressBox      = document.getElementById('libraryUploadProgress');
  const progressFill     = document.getElementById('libraryUploadFill');
  const progressTrack    = document.getElementById('libraryUploadTrack');
  const progressPercent  = document.getElementById('libraryUploadPercent');
  const progressLabel    = document.getElementById('libraryUploadLabel');
  const progressFileList = document.getElementById('libraryUploadFileList');

  // Cancel any pending auto-hide from a previous run
  if (_libraryUploadHideTimer) {
    clearTimeout(_libraryUploadHideTimer);
    _libraryUploadHideTimer = null;
  }
  if (progressFileList) progressFileList.innerHTML = '';

  const setProgress = (pct, label) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    if (progressFill)    progressFill.style.width = clamped + '%';
    if (progressPercent) progressPercent.textContent = clamped + '%';
    if (progressTrack)   progressTrack.setAttribute('aria-valuenow', String(clamped));
    if (label != null && progressLabel) progressLabel.textContent = label;
  };

  try {
    if (files.length > 0) {
      // Show progress UI
      if (progressBox) progressBox.classList.remove('hidden');
      submitBtn.innerHTML = '<i class="fa-solid fa-spinner animate-spin mr-2"></i>Extracting…';
      setProgress(0, `Processing ${files.length} file${files.length === 1 ? '' : 's'}…`);

      // One status row per selected file
      const rows = files.map(f => {
        const li = document.createElement('li');
        li.className = 'flex items-center gap-2 opacity-70';
        li.innerHTML = `
          <i class="fa-solid fa-circle-notch fa-spin text-indigo-400 shrink-0"></i>
          <span class="truncate flex-1">${escapeHtml(f.name)}</span>
          <span class="text-[10px] opacity-60 shrink-0">queued</span>
        `;
        if (progressFileList) progressFileList.appendChild(li);
        return li;
      });

      const total = files.length;
      let succeeded = 0;
      let failed    = 0;

      for (let i = 0; i < total; i++) {
        const file = files[i];
        const row  = rows[i];
        const iconEl = row ? row.querySelector('i') : null;
        const pctEl  = row ? row.querySelector('span:last-child') : null;

        setProgress((i / total) * 100, `Extracting ${i + 1} of ${total}…`);
        if (row) row.classList.remove('opacity-70');
        if (pctEl) pctEl.textContent = '…';

        try {
          // extractTextFromFile doesn't expose byte-level progress, so we
          // update the bar at file boundaries. If it gains a progress
          // callback later, wire it into setProgress() here.
          const extractedText = await extractTextFromFile(file);
          textContent += `\n\n--- Extracted from ${file.name} ---\n\n` + extractedText;
          succeeded++;
          if (iconEl) iconEl.className = 'fa-solid fa-circle-check text-emerald-400 shrink-0';
          if (pctEl) pctEl.textContent = '100%';
        } catch (err) {
          console.error(`Extraction failed for ${file.name}:`, err);
          failed++;
          if (iconEl) iconEl.className = 'fa-solid fa-circle-exclamation text-rose-400 shrink-0';
          if (pctEl) pctEl.textContent = 'error';
          // Keep going with remaining files.
        }

        setProgress(((i + 1) / total) * 100, `Extracting ${i + 1} of ${total}…`);
      }

      setProgress(100, failed > 0
        ? `Saving… (${succeeded} ok, ${failed} failed)`
        : 'Saving to library…');

    } else {
      submitBtn.innerHTML = '<i class="fa-solid fa-spinner animate-spin mr-2"></i>Saving…';
    }

    // Save to library
    const newResource = {
      id: generateId(),
      subject: subject,
      title: title,
      text: textContent,
      date: new Date().toISOString()
    };

    const existingLibrary = safeLocalStorageGet('acadhub_library_resources', []);
    existingLibrary.push(newResource);
    safeLocalStorageSet('acadhub_library_resources', existingLibrary);

    // Reset form and refresh UI
    event.target.reset();
    if (typeof renderSubjectLibrary === 'function') renderSubjectLibrary();
    showNotification('Saved! Text extracted and ready for AI.', 'success');

  } catch (error) {
    console.error("Extraction failed:", error);
    showNotification('Failed to extract text from the file.', 'error');
  } finally {
    // Restore button
    submitBtn.innerHTML = originalText;
    submitBtn.disabled = false;
    fileInput.disabled = false;

    // Keep the bar visible briefly, then hide & reset
    if (progressBox && !progressBox.classList.contains('hidden')) {
      setProgress(100, 'Done');
      _libraryUploadHideTimer = setTimeout(() => {
        if (progressBox) progressBox.classList.add('hidden');
        setProgress(0, 'Preparing…');
        if (progressFileList) progressFileList.innerHTML = '';
        _libraryUploadHideTimer = null;
      }, 1500);
    }
  }
}
function submitEval() {
  const suggestions = document.getElementById('evalSuggestions').value;
  const user = (firebaseAvailable && auth) ? auth.currentUser : null;
  const profileName = user ? (user.displayName || user.email || 'Anonymous') : 'Anonymous';

  console.log('Evaluation submitted:', { rating: selectedRating, suggestions, profileName });

  if (user) {
    db.collection('evaluations').add({
      rating: selectedRating,
      suggestions,
      profileName,
      userId: user.uid,
      timestamp: firebase.firestore.FieldValue.serverTimestamp()
    }).catch(err => console.error('Error saving evaluation:', err));
  }

  toggleEvalModal();
  showNotification('Thank you for your feedback!', 'success');
}


// Star rating functionality
document.addEventListener('DOMContentLoaded', function() {
  const stars = document.querySelectorAll('.star');
  stars.forEach(star => {
    star.addEventListener('click', function() {
      selectedRating = parseInt(this.dataset.value);
      stars.forEach(s => {
        if (parseInt(s.dataset.value) <= selectedRating) {
          s.classList.remove('fa-regular');
          s.classList.add('fa-solid', 'text-amber-400');
        } else {
          s.classList.remove('fa-solid', 'text-amber-400');
          s.classList.add('fa-regular');
        }
      });
    });
  });
});

function checkForSavedItemView() {
  const params = new URLSearchParams(window.location.search);
  const viewId = params.get('view');
  if (!viewId) return false;

  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved.find(s => s.id === viewId);

  if (!item || !item.data) {
    document.body.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:center;min-height:100vh;padding:2rem;text-align:center;font-family:'Inter',system-ui,sans-serif;">
        <div>
          <h1 style="font-size:1.5rem;margin-bottom:0.5rem;">Reviewer not found</h1>
          <p style="opacity:0.6;">This saved reviewer could not be loaded. It may have been deleted.</p>
        </div>
      </div>`;
    return true;
  }

  // Viewer mode
  document.body.classList.add('viewer-mode');
  document.title = (item.title || 'Reviewer') + ' — AcadHub';

  switchTab('reviewer');

  // Hide shared banner (that's for shared reviewers, not saved items)
  const banner = document.getElementById('sharedBanner');
  if (banner) banner.classList.add('hidden');

  const resultsContainer = document.getElementById('resultsContainer');
  resultsContainer.classList.remove('hidden');
  renderSummary(item.data.summary);
  renderFlashcards(item.data.flashcards);
  renderQuiz(item.data.quiz);

  if (item.data.quality) {
    const qualityEl = document.getElementById('generationQuality');
    if (qualityEl) {
      const providerName = item.data.provider === 'gemini' ? 'Gemini'
                         : item.data.provider === 'groq'   ? 'Groq'
                         : null;
      const badge = providerName ? ` · Powered by ${providerName}` : '';
      qualityEl.textContent = `Generation quality: ${item.data.quality.score}% (source and answer consistency)${badge}`;
    }
  }

  currentResults = {
    ...item.data,
    title: item.title,
    author: item.author || null,
    subject: item.subject || null,
  };
  if (typeof registerSavedView === 'function') registerSavedView(item.id);

  document.getElementById('saveToLibraryBtn').classList.add('hidden');
  document.getElementById('saveAsNoteBtn').classList.remove('hidden');
  document.getElementById('shareReviewerBtn').classList.remove('hidden');

  updateResultsNavCounts();
  initResultsNav();

  return true;
}
// ---- Escape key closes any open sheet ----
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;

  // Highest z-index first
  const editSubjectSheet = document.getElementById('editSubjectSheet');
  if (editSubjectSheet && !editSubjectSheet.classList.contains('hidden')) {
    closeEditSubject(); return;
  }

  const metaSheet = document.getElementById('generateMetaSheet');
  if (metaSheet && !metaSheet.classList.contains('hidden')) {
    closeGenerateMetaSheet(); return;
  }

  const deadlineSheet = document.getElementById('deadlineSheet');
  if (deadlineSheet && !deadlineSheet.classList.contains('hidden')) {
    closeDeadlineSheet(); return;
  }

  const subjectPicker = document.getElementById('subjectPickerSheet');
  if (subjectPicker && !subjectPicker.classList.contains('hidden')) {
    closeSubjectPicker(); return;
  }
});

// ============================================================
// MIGRATION: normalize old saved flashcards to new order
// ============================================================
function migrateSavedFlashcardOrder() {
  const saved = safeLocalStorageGet('acadhub_saved', []);
  if (!Array.isArray(saved) || saved.length === 0) return;
  
  let changed = false;
  
  saved.forEach(item => {
    const cards = item?.data?.flashcards;
    if (!Array.isArray(cards)) return;
    
    cards.forEach(card => {
      if (card._answerFirst) return; // already migrated
      
      // Legacy card: front = term, back = description. Swap them.
      const oldFront = card.front;
      card.front = card.back;
      card.back = oldFront;
      card._answerFirst = true;
      changed = true;
    });
  });
  
  if (changed) {
    safeLocalStorageSet('acadhub_saved', saved);
    console.log('✅ Migrated saved flashcards to new order');
    
    // Best-effort: push migrated items back to Firestore
    if (firebaseAvailable && auth && auth.currentUser && db) {
      saved.forEach(item => {
        if (item?.id && item?.data?.flashcards?.some(c => c._answerFirst)) {
          db.collection('users').doc(auth.currentUser.uid)
            .collection('library').doc(item.id)
            .set(item, { merge: true })
            .catch(err => console.warn('Migration sync failed for', item.id, err));
        }
      });
    }
  }
}
// ============================================================
// INITIALIZATION - FIXED VERSION
// ============================================================
function initializeApp() {
  console.log('🚀 Initializing AcadHub Suite...');
  console.log('📡 Backend URL:', API_BASE_URL);

  // Show offline banner if we start offline
  updateOfflineBanner();

  // Move full-screen overlays to <body> so hidden view containers don't hide them
  ensureOverlaysAtBodyLevel();

  // --- Load theme + accent (needed in every mode) ---

  // --- Load theme + accent (needed in every mode) ---
  const savedTheme = safeLocalStorageGet('theme', 'light');
  document.documentElement.classList.remove('dark', 'light');
  document.documentElement.classList.add(savedTheme);

 loadTheme();
syncThemeControls();
renderThemePresets();
  // --- Viewer mode? Skip splash, skip full app init ---
  const params = new URLSearchParams(window.location.search);
  if (params.get('view')) {
    const splash = document.getElementById('splashScreen');
    if (splash) splash.remove();
    checkBackendHealth();
    checkForSavedItemView();
    return;
  }

  // --- Normal app init (unchanged from here down) ---
  startSplashProgress();
  startTipCarousel();

  checkBackendHealth().then(available => {
    backendAvailable = available;
    console.log(available ? '✅ Backend available' : '⚠️ Backend offline - using local mode');
  });

  offlineQueue = safeLocalStorageGet('offline_queue', []);
  migrateSavedFlashcardOrder();

  // Fresh caches on cold start
  invalidateDeadlinesCache();
  invalidateProgressCache();

  // Restore calendar view preferences
  currentCalendarView = safeLocalStorageGet('acadhub_calendar_view', 'month');
  currentTypeFilter = safeLocalStorageGet('acadhub_calendar_type_filter', 'all');
  setTimeout(() => setCalendarView(currentCalendarView), 50);

  loadSavedFilters();
  renderSavedList();
  renderCalendar();
  renderNotesList();
  renderSubjectFilters();
  renderHomeDashboard();
  updateSettingsUI();
  updateSoundToggleUI();
  updateParticlesToggleUI();
  updateSavedCount();
  loadTestHistory();
  restoreTestAttemptPrompt();

  setTimeout(() => {
    enableTabButtons();
    console.log('✅ Tab buttons force-enabled');
  }, 100);

  window.addEventListener('load', () => {
    enableTabButtons();
  });

  switchTab('home');
checkForSharedReviewer();
hideSplashScreen();

console.log('✅ AcadHub Suite initialized successfully');
}
// ============================================================
// SAVED ITEM ACTION SHEET
// ============================================================
function openItemActionSheet(index) {
  actionSheetIndex = index;
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[index];
  if (!item) return;

  document.getElementById('actionSheetTitle').textContent = item.title || 'Untitled Reviewer';
  document.getElementById('itemActionSheet').classList.remove('hidden');
}

function closeActionSheet() {
  document.getElementById('itemActionSheet').classList.add('hidden');
}

function closeActionSheetBackdrop(e) {
  if (e.target.id === 'itemActionSheet') closeActionSheet();
}

function actionViewItem() {
  if (actionSheetIndex === null) return;
  const index = actionSheetIndex;
  closeActionSheet();
  loadSavedItem(index);          
}

async function actionShareSavedItem() {
  if (actionSheetIndex === null) return;
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[actionSheetIndex];
  if (!item?.data) {
    showNotification('This saved item cannot be shared.', 'error');
    return;
  }
  closeActionSheet();
  currentResults = {
    ...item.data,
    title: item.title || 'Shared Reviewer',
    author: item.author || null,
    subject: item.subject || null
  };
  await openShareModal();
}

function actionViewItemNewWindow() {
  if (actionSheetIndex === null) return;
  const index = actionSheetIndex;
  closeActionSheet();
  openItemInNewWindow(index);    
}

function actionDeleteItem() {
  if (actionSheetIndex === null) return;
  const index = actionSheetIndex;
  closeActionSheet();
  deleteSavedItem(index);
}

// ---- Edit Name ----
function openEditNameSheet() {
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[actionSheetIndex];
  if (!item) return;

  closeActionSheet();
  document.getElementById('editNameInput').value = item.title || '';
  document.getElementById('editNameSheet').classList.remove('hidden');
  setTimeout(() => document.getElementById('editNameInput').focus(), 100);
}

function closeEditNameSheet() {
  document.getElementById('editNameSheet').classList.add('hidden');
}

function closeEditNameSheetBackdrop(e) {
  if (e.target.id === 'editNameSheet') closeEditNameSheet();
}

async function saveEditedName() {
  const newName = document.getElementById('editNameInput').value.trim();
  if (!newName) {
    showNotification('Name cannot be empty.', 'warning');
    return;
  }
  if (actionSheetIndex === null) return;

  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[actionSheetIndex];
  if (!item) return;
  const previousTitle = item.title;
  item.title = newName;

  if (firebaseAvailable && auth && auth.currentUser && item.id) {
    try {
      await db.collection('users').doc(auth.currentUser.uid)
        .collection('library').doc(item.id).set(item);
      if (item.visibility === 'public') {
        await db.collection('public_materials').doc(`${auth.currentUser.uid}_${item.id}`)
          .set({ title: newName, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      }
    } catch (err) {
      item.title = previousTitle;
      console.error('Error updating name in Firebase:', err);
      showNotification('Could not update your account. The title change was not saved.', 'error');
      return;
    }
  }
  if (!safeLocalStorageSet('acadhub_saved', saved)) {
    item.title = previousTitle;
    showNotification('Could not save the title locally.', 'error');
    return;
  }
  closeEditNameSheet();
  renderSavedList();
  showNotification('Name updated.', 'success');
}

// ---- Subject / Category ----
function openSubjectSheet() {
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[actionSheetIndex];
  if (!item) return;

  closeActionSheet();
  document.getElementById('subjectNameInput').value = item.subject?.name || '';

  const swatchContainer = document.getElementById('subjectColorSwatches');
  swatchContainer.innerHTML = '';
  let selectedColor = item.subject?.color || SUBJECT_COLORS[0];

  SUBJECT_COLORS.forEach(color => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'w-8 h-8 rounded-full border-2 transition btn-hover';
    swatch.style.background = color;
    swatch.style.borderColor = (color === selectedColor) ? '#fff' : 'transparent';
    swatch.onclick = () => {
      selectedColor = color;
      swatchContainer.querySelectorAll('button').forEach(b => b.style.borderColor = 'transparent');
      swatch.style.borderColor = '#fff';
      swatchContainer.dataset.selected = color;
    };
    swatchContainer.appendChild(swatch);
  });
  swatchContainer.dataset.selected = selectedColor;

  document.getElementById('subjectSheet').classList.remove('hidden');
}

function closeSubjectSheet() {
  document.getElementById('subjectSheet').classList.add('hidden');
}

function closeSubjectSheetBackdrop(e) {
  if (e.target.id === 'subjectSheet') closeSubjectSheet();
}

async function saveSubjectDetails() {
  if (actionSheetIndex === null) return;
  const name = document.getElementById('subjectNameInput').value.trim();
  const color = document.getElementById('subjectColorSwatches').dataset.selected || SUBJECT_COLORS[0];
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[actionSheetIndex];
  if (!item) return;
  const previousSubject = item.subject;
  item.subject = name ? { name, color } : null;

  if (firebaseAvailable && auth && auth.currentUser && item.id) {
    try {
      await db.collection('users').doc(auth.currentUser.uid)
        .collection('library').doc(item.id).set(item);
      if (item.visibility === 'public') {
        const userDoc = await db.collection('users').doc(auth.currentUser.uid).get();
        const profile = userDoc.exists ? userDoc.data() : {};
        await db.collection('public_materials').doc(`${auth.currentUser.uid}_${item.id}`).set({
          id: `${auth.currentUser.uid}_${item.id}`,
          ownerUid: auth.currentUser.uid,
          sourceItemId: item.id,
          title: item.title || 'Untitled reviewer',
          subject: item.subject?.name || '',
          type: 'reviewer',
          authorName: communityName(profile),
          data: item.data || {},
          flashcardCount: item.data?.flashcards?.length || 0,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
      }
    } catch (err) {
      item.subject = previousSubject;
      console.error('Error updating subject in Firebase:', err);
      showNotification('Could not update your account. The subject change was not saved.', 'error');
      return;
    }
  }
  if (!safeLocalStorageSet('acadhub_saved', saved)) {
    item.subject = previousSubject;
    showNotification('Could not save the subject locally.', 'error');
    return;
  }
  closeSubjectSheet();
  renderSavedList();
  showNotification('Subject updated.', 'success');
}

/* ============ SPLASH FOOTER TIP CAROUSEL ============ */
const studyTips = [
  "Loading study tools…",
  "Did you know? Spaced repetition can boost retention by up to 200%.",
  "Tip: Upload PDFs to generate instant AI quizzes.",
  "Did you know? Teaching concepts to others is the best way to learn.",
  "Tip: Use the Pomodoro technique for focused study sessions.",
  "Syncing your flashcards...",
  "Did you know? Sleep is crucial for memory consolidation.",
  "Preparing your workspace..."
];

let tipIndex = 0;
let tipInterval = null;
const footerTextEl = document.getElementById('splashFooterText');

function startTipCarousel() {
  // Wait 1.5 seconds before starting the rotation (lets the splash screen finish its intro animation)
  setTimeout(() => {
    tipInterval = setInterval(() => {
      if (!footerTextEl) return;

      // 1. Fade out current text
      footerTextEl.classList.add('fade-out');
      
      // 2. Wait for fade out to finish (400ms matches CSS), then change text and fade in
      setTimeout(() => {
        tipIndex = (tipIndex + 1) % studyTips.length;
        footerTextEl.textContent = studyTips[tipIndex];
        
        footerTextEl.classList.remove('fade-out');
        footerTextEl.classList.add('fade-in');
        
        // 3. Clean up the fade-in class after transition
        setTimeout(() => {
          footerTextEl.classList.remove('fade-in');
        }, 400);
      }, 400);
      
    }, 4000); // Changes every 4 seconds
  }, 1500);
}
// ============================================================
// THEME UI
// ============================================================
function renderThemePresets() {
  const grid = document.getElementById('themePresetGrid');
  if (!grid) return;
  
  grid.innerHTML = Object.entries(THEME_PRESETS).map(([key, preset]) => `
    <button type="button"
            class="theme-preset-card ${currentTheme.preset === key ? 'active' : ''}"
            onclick="selectThemePreset('${key}')">
      <span class="theme-preset-swatch" style="background: linear-gradient(135deg, ${preset.accent}, ${preset.bgBody});"></span>
      <span class="theme-preset-label">${preset.label}</span>
    </button>
  `).join('');
}

function syncThemeControls() {
  const t = resolveTheme(currentTheme);
  
  const accentPicker = document.getElementById('accentPicker');
  if (accentPicker) accentPicker.value = t.accent;
  
  const bgPicker = document.getElementById('bgPicker');
  if (bgPicker) bgPicker.value = t.bgBody || '#0a0a12';
  
  const densitySelect = document.getElementById('densitySelect');
  if (densitySelect) densitySelect.value = String(t.density);
}

function toggleSettingsModal() {
  const modal = document.getElementById('settingsModal');
  modal.classList.toggle('hidden');
  if (!modal.classList.contains('hidden')) {
    updateSettingsUI();
    syncThemeControls();
    renderThemePresets();
    updateVolumeSliderUI();
    if (typeof refreshLibraryBackupSettings === 'function') refreshLibraryBackupSettings();
  }
}

// ============================================================
// AI keys are now server-side (Vercel env vars) — no client management
// ============================================================

function stopTipCarousel() {
  if (tipInterval) {
    clearInterval(tipInterval);
    tipInterval = null;
  }
}

// ============================================================
// RECALL STUDY MODE (Identification + Enumeration)
// ============================================================
let recallQueue = [];
let recallOriginalQueue = [];
let recallIndex = 0;
let recallRevealed = false;
let recallSessionStats = { easy: 0, hard: 0, forgot: 0 };
let recallKbBound = false;

function recallKey(item) {
  return String(item.question || '').trim().toLowerCase();
}

function buildRecallQueue(mode = 'all') {
  const quiz = (currentResults && currentResults.quiz) || {};
  const pool = [];
  
  if (mode === 'all' || mode === 'identification') {
    (quiz.identification || []).forEach(q => {
      pool.push({
        kind: 'id',
        question: q.question,
        answer: q.answer,
        key: 'id:' + recallKey(q)
      });
    });
  }
  
  if (mode === 'all' || mode === 'enumeration') {
    (quiz.enumeration || []).forEach(q => {
      pool.push({
        kind: 'enum',
        question: q.question,
        answer: q.answer,
        key: 'en:' + recallKey(q)
      });
    });
  }
  
  return pool;
}

function openRecallStudyMode(mode = 'all') {
  const pool = buildRecallQueue(mode);
  if (!pool.length) {
    showNotification('No recall questions available.', 'warning');
    return;
  }
  
  recallQueue = pool;
  recallOriginalQueue = [...pool];
  recallIndex = 0;
  recallRevealed = false;
  recallSessionStats = { easy: 0, hard: 0, forgot: 0 };
  
  document.getElementById('recallModeOverlay').classList.remove('hidden');
  document.getElementById('recallCompleteOverlay').classList.add('hidden');
  document.body.style.overflow = 'hidden';
  
  bindRecallKeyboard();
  renderRecallCard();
}

function exitRecallStudyMode() {
  document.getElementById('recallModeOverlay').classList.add('hidden');
  document.getElementById('recallCompleteOverlay').classList.add('hidden');
  document.body.style.overflow = '';
}

function renderRecallCard() {
  if (!recallQueue.length || recallIndex >= recallQueue.length) {
    showRecallComplete();
    return;
  }
  
  const item = recallQueue[recallIndex];
  
  document.getElementById('recallCurrent').textContent = recallIndex + 1;
  document.getElementById('recallTotal').textContent = recallQueue.length;
  
  const pct = Math.round((recallIndex / recallQueue.length) * 100);
  document.getElementById('recallProgressFill').style.width = pct + '%';
  
  const badge = document.getElementById('recallTypeBadge');
  if (item.kind === 'id') {
    badge.textContent = 'Identification';
    badge.className = 'inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-indigo-500/15 text-indigo-300 border border-indigo-500/30';
  } else {
    badge.textContent = 'Enumeration';
    badge.className = 'inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30';
  }
  
  document.getElementById('recallQuestion').textContent = item.question;
  
  const input = document.getElementById('recallInput');
  input.value = '';
  input.disabled = false;
  
  document.getElementById('recallFeedback').classList.add('hidden');
  document.getElementById('recallCheckBtn').classList.remove('hidden');
  
  recallRevealed = false;
  
  if (window.matchMedia('(min-width: 640px)').matches) {
    setTimeout(() => input.focus(), 100);
  }
}

function checkRecallAnswer() {
  if (recallRevealed) return;
  const item = recallQueue[recallIndex];
  if (!item) return;
  
  const input = document.getElementById('recallInput');
  const userAnswer = input.value.trim();
  
  if (!userAnswer) {
    showNotification('Type your answer first.', 'warning');
    return;
  }
  
  recallRevealed = true;
  input.disabled = true;
  
  document.getElementById('recallUserAnswer').textContent = userAnswer || '(blank)';
  document.getElementById('recallCorrectAnswer').textContent = item.answer;
  
  document.getElementById('recallCheckBtn').classList.add('hidden');
  document.getElementById('recallFeedback').classList.remove('hidden');
}

function rateRecallCard(rating) {
  if (!recallRevealed) return;
  const item = recallQueue[recallIndex];
  if (!item) return;
  
  const ratings = safeLocalStorageGet('acadhub_flashcard_ratings', {});
  ratings[item.key] = rating;
  safeLocalStorageSet('acadhub_flashcard_ratings', ratings);
  
  recallSessionStats[rating]++;

// XP: +2 per rated recall item (silent)
addXp(XP_REWARDS.recallItem, { silent: true });

recallIndex++;
  recallRevealed = false;
  
  if (recallIndex >= recallQueue.length) {
    showRecallComplete();
  } else {
    renderRecallCard();
  }
}

function skipRecallCard() {
  recallIndex++;
  recallRevealed = false;
  if (recallIndex >= recallQueue.length) {
    showRecallComplete();
  } else {
    renderRecallCard();
  }
}

function showRecallComplete() {
  document.getElementById('recallSummaryEasy').textContent = recallSessionStats.easy;
  document.getElementById('recallSummaryHard').textContent = recallSessionStats.hard;
  document.getElementById('recallSummaryForgot').textContent = recallSessionStats.forgot;
  document.getElementById('recallMissedCount').textContent = recallSessionStats.hard + recallSessionStats.forgot;
  
  document.getElementById('recallReviewMissedBtn').style.display =
  (recallSessionStats.hard + recallSessionStats.forgot > 0) ? 'block' : 'none';

// XP: +15 recall session bonus
const _recallTotal = recallSessionStats.easy + recallSessionStats.hard + recallSessionStats.forgot;
if (_recallTotal > 0) {
  addXp(XP_REWARDS.recallSession);
}

document.getElementById('recallCompleteOverlay').classList.remove('hidden');
}

function recallReviewMissed() {
  const ratings = safeLocalStorageGet('acadhub_flashcard_ratings', {});
  recallQueue = recallOriginalQueue.filter(item => {
    const r = ratings[item.key];
    return r === 'forgot' || r === 'hard';
  });
  
  if (!recallQueue.length) {
    showNotification('No missed items to review.', 'info');
    return;
  }
  
  recallIndex = 0;
  recallRevealed = false;
  recallSessionStats = { easy: 0, hard: 0, forgot: 0 };
  document.getElementById('recallCompleteOverlay').classList.add('hidden');
  renderRecallCard();
}
function restartRecallSession() {
  recallQueue = [...recallOriginalQueue];
  recallIndex = 0;
  recallRevealed = false;
  recallSessionStats = { easy: 0, hard: 0, forgot: 0 };
  document.getElementById('recallCompleteOverlay').classList.add('hidden');
  renderRecallCard();
}

function bindRecallKeyboard() {
  if (recallKbBound) return;
  recallKbBound = true;
  
  document.addEventListener('keydown', (e) => {
    const overlay = document.getElementById('recallModeOverlay');
    if (!overlay || overlay.classList.contains('hidden')) return;
    
    const tag = document.activeElement && document.activeElement.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA';
    
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!recallRevealed) checkRecallAnswer();
      else skipRecallCard();
      return;
    }
    
    if (recallRevealed) {
      if (e.key === '1') { rateRecallCard('forgot'); return; }
      if (e.key === '2') { rateRecallCard('hard'); return; }
      if (e.key === '3') { rateRecallCard('easy'); return; }
    }
    
    if (e.key === 'Escape' && !typing) exitRecallStudyMode();
  });
}

// ============================================================
// MCQ STUDY MODE (Multiple Choice Drill)
// ============================================================
let mcqQueue = [];
let mcqOriginalQueue = [];
let mcqIndex = 0;
let mcqAnswered = false;
let mcqCanAdvance = false;          // false while the learner must "lock in" the right answer
let mcqSessionStats = { correct: 0, wrong: 0 };   // first attempts only
let mcqSessionMissed = new Set();   // keys missed this session (drives "Review missed")
let mcqSeen = new Set();            // keys already attempted this session
let mcqUniqueTotal = 0;
let mcqKbBound = false;

// ------------------------------------------------------------
// MISS BANK  (psychology: spacing effect + retrieval practice)
//  - A wrong answer is saved and comes back FIRST next session.
//  - It re-appears a few cards later in the same session.
//  - It leaves the bank only after being answered correctly on
//    2 separate occasions (>= 6h apart), so it's truly learned.
// ------------------------------------------------------------
const MCQ_BANK_KEY = 'acadhub_mcq_bank';
const MCQ_MASTER_STREAK = 2;
const MCQ_GAP_MS = 6 * 60 * 60 * 1000;     // min gap for a "separate occasion"
const MCQ_NEXT_DUE_MS = 24 * 60 * 60 * 1000;
const MCQ_RETRY_GAP = 4;                    // cards later a missed question returns
const MCQ_MAX_RETRIES = 3;

function mcqKeyFor(text) {
  return 'mcq:' + String(text || '').trim().toLowerCase();
}
function getMcqBank() { return safeLocalStorageGet(MCQ_BANK_KEY, {}) || {}; }
function setMcqBank(b) { safeLocalStorageSet(MCQ_BANK_KEY, b); }

function recordMcqBankResult(key, isCorrect) {
  const bank = getMcqBank();
  const now = Date.now();
  const e = bank[key];
  if (!isCorrect) {
    bank[key] = { misses: ((e && e.misses) || 0) + 1, streak: 0, last: now, due: now };
  } else if (e && now - (e.last || 0) >= MCQ_GAP_MS) {
    e.streak = (e.streak || 0) + 1;
    e.last = now;
    if (e.streak >= MCQ_MASTER_STREAK) delete bank[key];
    else e.due = now + MCQ_NEXT_DUE_MS;
  }
  setMcqBank(bank);
}

function mcqDueKeys() {
  const bank = getMcqBank();
  const now = Date.now();
  return new Set(buildMcqQueue().map(q => q.key).filter(k => bank[k] && bank[k].due <= now));
}

// "Start now?" call-to-action on the Practice quiz card
function updateMcqCta() {
  const btn = document.getElementById('mcqStudyBtn');
  if (!btn) return;
  const total = (currentResults && currentResults.quiz && currentResults.quiz.multipleChoice || []).length;
  const due = total ? mcqDueKeys().size : 0;
  const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  if (due > 0) {
    set('mcqCtaBadge', '<i class="fa-solid fa-brain"></i> Recommended');
    set('mcqCtaTitle', `Start now — ${due} to review first`);
    set('mcqCtaSub', `You missed ${due === 1 ? 'this one' : 'these'} before. Retrying ${due === 1 ? 'it' : 'them'} now is what makes memory stick.`);
  } else {
    set('mcqCtaBadge', '<i class="fa-solid fa-bolt"></i> Recommended');
    set('mcqCtaTitle', 'Start now?');
    set('mcqCtaSub', `Drill all <span id="mcqStudyCount">${total}</span> questions, shuffled. Tap here to begin. Wrong answers come back until you know them.`);
  }
}

function buildMcqQueue() {
  const quiz = (currentResults && currentResults.quiz) || {};
  return (quiz.multipleChoice || []).map((q, i) => ({
    index: i,
    question: q.question,
    options: q.options || [],
    correct: q.correct,
    key: mcqKeyFor(q.question)
  }));
}

// Auto-shuffle; previously-missed (due) questions are placed first.
function orderMcqPool(pool) {
  const due = mcqDueKeys();
  const first = shuffleArray(pool.filter(q => due.has(q.key)));
  const rest = shuffleArray(pool.filter(q => !due.has(q.key)));
  return first.concat(rest);
}

function resetMcqSession(queue) {
  mcqQueue = queue.map(q => ({ ...q, retries: 0, isRetry: false }));
  mcqIndex = 0;
  mcqAnswered = false;
  mcqCanAdvance = false;
  mcqSessionStats = { correct: 0, wrong: 0 };
  mcqSessionMissed = new Set();
  mcqSeen = new Set();
  mcqUniqueTotal = queue.length;
}

function openMcqStudyMode() {
  const pool = buildMcqQueue();
  if (!pool.length) {
    showNotification('No multiple choice questions available.', 'warning');
    return;
  }

  mcqOriginalQueue = [...pool];
  resetMcqSession(orderMcqPool(pool));

  document.getElementById('mcqStudyOverlay').classList.remove('hidden');
  document.getElementById('mcqCompleteOverlay').classList.add('hidden');
  document.body.style.overflow = 'hidden';

  bindMcqKeyboard();
  renderMcqCard();
}

function exitMcqStudyMode() {
  document.getElementById('mcqStudyOverlay').classList.add('hidden');
  document.getElementById('mcqCompleteOverlay').classList.add('hidden');
  document.body.style.overflow = '';
  updateMcqCta();
}

function renderMcqCard() {
  if (!mcqQueue.length || mcqIndex >= mcqQueue.length) {
    showMcqComplete();
    return;
  }

  const item = mcqQueue[mcqIndex];

  const seenCount = mcqSeen.size;
  document.getElementById('mcqCurrent').textContent = item.isRetry ? seenCount : Math.min(seenCount + 1, mcqUniqueTotal);
  document.getElementById('mcqTotal').textContent = mcqUniqueTotal;

  const pct = Math.round((seenCount / mcqUniqueTotal) * 100);
  document.getElementById('mcqProgressFill').style.width = pct + '%';

  // Badge: retry (same session) or due from an earlier session
  const tag = document.getElementById('mcqRetryTag');
  if (tag) {
    const wasMissedBefore = !item.isRetry && !!getMcqBank()[item.key];
    if (item.isRetry) {
      tag.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Second chance — you\'ve got this';
      tag.classList.remove('hidden');
    } else if (wasMissedBefore) {
      tag.innerHTML = '<i class="fa-solid fa-brain"></i> Review — you missed this before';
      tag.classList.remove('hidden');
    } else {
      tag.classList.add('hidden');
    }
  }

  document.getElementById('mcqQuestion').textContent = item.question;

  const optionsContainer = document.getElementById('mcqOptions');
  optionsContainer.innerHTML = '';

  (item.options || []).forEach((opt, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mcq-study-option w-full text-left px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-sm transition';
    btn.dataset.index = i;
    btn.innerHTML = `<span class="font-semibold mr-2 text-indigo-400">${String.fromCharCode(65 + i)}.</span>${opt}`;
    btn.onclick = () => selectMcqOption(i);
    optionsContainer.appendChild(btn);
  });

  document.getElementById('mcqFeedback').classList.add('hidden');
  mcqAnswered = false;
  mcqCanAdvance = false;
}

function selectMcqOption(index) {
  if (mcqAnswered) {
    // After a miss, tapping the correct option "locks it in"
    const cur = mcqQueue[mcqIndex];
    if (!mcqCanAdvance && cur && index === cur.correct) lockInMcqAnswer();
    return;
  }
  mcqAnswered = true;

  const item = mcqQueue[mcqIndex];
  const buttons = document.querySelectorAll('#mcqOptions .mcq-study-option');
  const isCorrect = index === item.correct;
  const firstAttempt = !mcqSeen.has(item.key);

  buttons.forEach((btn, i) => {
    if (i === item.correct) {
      btn.classList.add('mcq-correct');
    } else if (i === index) {
      btn.classList.add('mcq-wrong');
    } else {
      btn.classList.add('opacity-40');
    }
    // Wrong answer: keep ONLY the right option tappable ("lock it in")
    if (isCorrect || i !== item.correct) {
      btn.disabled = true;
      btn.style.cursor = 'default';
    } else {
      btn.classList.add('mcq-lockin');
    }
  });

  if (firstAttempt) {
    mcqSeen.add(item.key);
    if (isCorrect) mcqSessionStats.correct++;
    else mcqSessionStats.wrong++;
    // Only the first attempt of a question feeds the long-term miss bank
    recordMcqBankResult(item.key, isCorrect);
  }

  if (!isCorrect) {
    mcqSessionMissed.add(item.key);
    // Spacing effect: bring it back a few cards later (capped)
    if ((item.retries || 0) < MCQ_MAX_RETRIES) {
      const pos = Math.min(mcqIndex + 1 + MCQ_RETRY_GAP, mcqQueue.length);
      mcqQueue.splice(pos, 0, { ...item, retries: (item.retries || 0) + 1, isRetry: true });
    }
  }

  // Persist rating so browse-mode flashcards show a badge
  if (firstAttempt) {
    const ratings = safeLocalStorageGet('acadhub_flashcard_ratings', {});
    ratings[item.key] = isCorrect ? 'easy' : 'forgot';
    safeLocalStorageSet('acadhub_flashcard_ratings', ratings);
    // XP: +2 per question
    addXp(XP_REWARDS.recallItem, { silent: true });
  }

  const feedback = document.getElementById('mcqFeedback');
  const msg = document.getElementById('mcqFeedbackMsg');
  const nextBtn = document.getElementById('mcqNextBtn');

  if (isCorrect) {
    msg.className = 'p-3 rounded-xl text-sm bg-emerald-500/10 border border-emerald-500/30 text-emerald-300';
    msg.innerHTML = item.isRetry
      ? '<i class="fa-solid fa-circle-check mr-2"></i>Correct — you fixed it! That\'s how memory is built.'
      : '<i class="fa-solid fa-circle-check mr-2"></i>Correct!';
    mcqCanAdvance = true;
    if (nextBtn) nextBtn.classList.remove('hidden');
  } else {
    const letter = String.fromCharCode(65 + item.correct);
    msg.className = 'p-3 rounded-xl text-sm bg-rose-500/10 border border-rose-500/30 text-rose-300';
    msg.innerHTML = `<i class="fa-solid fa-circle-xmark mr-2"></i>Not quite. Mistakes are where learning happens.<br>` +
      `<span class="block mt-1">Tap <strong>${letter}. ${item.options[item.correct] || ''}</strong> to lock it in. This question will come back shortly.</span>`;
    mcqCanAdvance = false;
    if (nextBtn) nextBtn.classList.add('hidden');
  }
  feedback.classList.remove('hidden');
  updateMcqNextLabel();

  SoundEngine.play(isCorrect ? 'success' : 'error');
}

// Learner re-selects the correct answer after a miss (error-correction / generation effect)
function lockInMcqAnswer() {
  if (!mcqAnswered || mcqCanAdvance) return;
  const item = mcqQueue[mcqIndex];
  mcqCanAdvance = true;

  const btns = document.querySelectorAll('#mcqOptions .mcq-study-option');
  btns.forEach(b => { b.disabled = true; b.style.cursor = 'default'; b.classList.remove('mcq-lockin'); });

  const msg = document.getElementById('mcqFeedbackMsg');
  msg.className = 'p-3 rounded-xl text-sm bg-emerald-500/10 border border-emerald-500/30 text-emerald-300';
  msg.innerHTML = `<i class="fa-solid fa-lock mr-2"></i>Locked in: <strong>${String.fromCharCode(65 + item.correct)}. ${item.options[item.correct] || ''}</strong>. We'll ask it again soon.`;

  const nextBtn = document.getElementById('mcqNextBtn');
  if (nextBtn) nextBtn.classList.remove('hidden');
  updateMcqNextLabel();
  SoundEngine.play('success');
}

function updateMcqNextLabel() {
  const nextBtn = document.getElementById('mcqNextBtn');
  if (!nextBtn) return;
  nextBtn.innerHTML = (mcqIndex === mcqQueue.length - 1)
    ? '<i class="fa-solid fa-flag-checkered mr-2"></i>Finish'
    : 'Next Question <i class="fa-solid fa-arrow-right ml-2"></i>';
}

function nextMcqCard() {
  if (!mcqAnswered || !mcqCanAdvance) return;
  mcqIndex++;
  mcqAnswered = false;
  mcqCanAdvance = false;
  if (mcqIndex >= mcqQueue.length) {
    showMcqComplete();
  } else {
    renderMcqCard();
  }
}

function showMcqComplete() {
  const total = mcqSessionStats.correct + mcqSessionStats.wrong;
  const pct = total ? Math.round((mcqSessionStats.correct / total) * 100) : 0;

  document.getElementById('mcqSummaryCorrect').textContent = mcqSessionStats.correct;
  document.getElementById('mcqSummaryWrong').textContent = mcqSessionStats.wrong;
  document.getElementById('mcqSummaryScore').textContent = pct + '%';
  document.getElementById('mcqMissedCount').textContent = mcqSessionMissed.size;

  const reviewBtn = document.getElementById('mcqReviewWrongBtn');
  if (reviewBtn) reviewBtn.style.display = mcqSessionMissed.size > 0 ? 'block' : 'none';

  const insight = document.getElementById('mcqInsight');
  if (insight) {
    const bankSize = Object.keys(getMcqBank()).filter(k => mcqOriginalQueue.some(q => q.key === k)).length;
    if (mcqSessionMissed.size > 0) {
      insight.innerHTML = `<i class="fa-solid fa-brain mr-1"></i><strong>${mcqSessionMissed.size}</strong> missed question${mcqSessionMissed.size === 1 ? '' : 's'} saved. They'll show up first next time. Spaced retries are the fastest way to remember them.`;
      insight.classList.remove('hidden');
    } else if (bankSize > 0) {
      insight.innerHTML = `<i class="fa-solid fa-seedling mr-1"></i>Great round! <strong>${bankSize}</strong> earlier miss${bankSize === 1 ? '' : 'es'} will return later for one more check before they count as learned.`;
      insight.classList.remove('hidden');
    } else {
      insight.classList.add('hidden');
    }
  }

  // Session XP bonus
  if (total > 0) addXp(XP_REWARDS.recallSession);

  document.getElementById('mcqStudyOverlay').classList.add('hidden');
  document.getElementById('mcqCompleteOverlay').classList.remove('hidden');
  updateMcqCta();
}

function restartMcqSession() {
  // Fresh shuffle every time
  resetMcqSession(orderMcqPool(mcqOriginalQueue));
  document.getElementById('mcqCompleteOverlay').classList.add('hidden');
  document.getElementById('mcqStudyOverlay').classList.remove('hidden');
  renderMcqCard();
}

function mcqReviewWrong() {
  const missed = mcqOriginalQueue.filter(item => mcqSessionMissed.has(item.key));

  if (!missed.length) {
    showNotification('No missed questions to review.', 'info');
    return;
  }

  resetMcqSession(shuffleArray(missed));
  document.getElementById('mcqCompleteOverlay').classList.add('hidden');
  document.getElementById('mcqStudyOverlay').classList.remove('hidden');
  renderMcqCard();
}

function bindMcqKeyboard() {
  if (mcqKbBound) return;
  mcqKbBound = true;

  document.addEventListener('keydown', (e) => {
    const overlay = document.getElementById('mcqStudyOverlay');
    if (!overlay || overlay.classList.contains('hidden')) return;

    if (e.key === 'Escape') { exitMcqStudyMode(); return; }

    const item = mcqQueue[mcqIndex];
    const letterIdx = (e.key.length === 1 && /[a-z]/i.test(e.key))
      ? e.key.toUpperCase().charCodeAt(0) - 65 : -1;

    if (!mcqAnswered) {
      if (item && letterIdx >= 0 && letterIdx < item.options.length) selectMcqOption(letterIdx);
    } else if (!mcqCanAdvance) {
      if (item && letterIdx === item.correct) lockInMcqAnswer();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      nextMcqCard();
    }
  });
}

// ============================================================
// OFFLINE / ONLINE DETECTION
// ============================================================
function updateOfflineBanner() {
  const banner = document.getElementById('offlineBanner');
  if (!banner) return;
  banner.classList.toggle('hidden', navigator.onLine);
}

window.addEventListener('online', () => {
  updateOfflineBanner();
  showNotification('Back online', 'success');
  checkBackendHealth();
});

window.addEventListener('offline', () => {
  updateOfflineBanner();
  showNotification('You are offline — AI features will be unavailable', 'warning');
});

// ============================================================
// BOOTSTRAP
// ============================================================
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeApp);
} else {
  initializeApp();
}

// ============================================================
// HOME DASHBOARD + SPACED REPETITION QUEUE
// ============================================================

// ---- SRS storage ----
const SRS_LS_KEY = 'acadhub_srs';

let dueReviewMode = false;
let dueReviewSubjectMap = {};
let __preDueResults = undefined;
let homeRecentItems = [];

function getSrsData() {
  return safeLocalStorageGet(SRS_LS_KEY, {});
}

function setSrsData(data) {
  safeLocalStorageSet(SRS_LS_KEY, data);
}

function srsDocId(cardKey) {
  // Firestore doc IDs cannot contain '/'
  return String(cardKey).replace(/[\/]/g, '_').slice(0, 1400);
}

// ---- SM-2 inspired scheduler ----
function scheduleNext(cardKey, rating, subject) {
  if (!cardKey) return;

  const all = getSrsData();
  const existing = all[cardKey] || {
    interval: 0,
    easeFactor: 2.5,
    reviewCount: 0,
    lapses: 0,
    subject: subject || null,
  };

  let interval = existing.interval || 0;
  let easeFactor = existing.easeFactor || 2.5;
  let reviewCount = existing.reviewCount || 0;
  let lapses = existing.lapses || 0;

  if (rating === 'forgot') {
    interval = 1;
    easeFactor = Math.max(1.3, easeFactor - 0.20);
    lapses += 1;
  } else if (rating === 'hard') {
    interval = interval === 0 ? 1 : Math.max(1, Math.round(interval * 1.2));
    easeFactor = Math.max(1.3, easeFactor - 0.15);
  } else if (rating === 'easy') {
    interval = interval === 0 ? 3 : Math.max(2, Math.round(interval * easeFactor));
    easeFactor = Math.min(3.0, easeFactor + 0.15);
  }

  reviewCount += 1;

  const nextReviewAt = new Date(
    Date.now() + interval * 24 * 60 * 60 * 1000
  ).toISOString();

  all[cardKey] = {
    interval,
    easeFactor: Math.round(easeFactor * 100) / 100,
    nextReviewAt,
    lastRating: rating,
    reviewCount,
    lapses,
    subject: subject || existing.subject || null,
    updatedAt: new Date().toISOString(),
  };

  setSrsData(all);

  if (firebaseAvailable && auth && auth.currentUser) {
    db.collection('users').doc(auth.currentUser.uid)
      .collection('srs').doc(srsDocId(cardKey))
      .set(all[cardKey], { merge: true })
      .catch(err => console.warn('SRS sync failed:', err));
  }
}

// ---- Compute the due queue ----
function computeDueQueue() {
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const srs = getSrsData();
  const now = Date.now();
  const due = [];
  const seen = new Set();

  saved.forEach(item => {
    const cards = (item && item.data && item.data.flashcards) || [];
    const subject = item.subject || null;

    cards.forEach(card => {
      const key = flashcardKey(card);
      if (!key || seen.has(key)) return;
      seen.add(key);

      const record = srs[key];

      if (!record) {
        due.push({
          key,
          front: card.front,
          back: card.back,
          subject,
          isNew: true,
          lastRating: null,
          lastReviewedAt: null,
        });
        return;
      }

      const nextAt = record.nextReviewAt
        ? new Date(record.nextReviewAt).getTime()
        : 0;

      if (nextAt <= now) {
        due.push({
          key,
          front: card.front,
          back: card.back,
          subject: record.subject && !subject
            ? { name: record.subject, color: '#94a3b8' }
            : subject,
          isNew: false,
          lastRating: record.lastRating,
          lastReviewedAt: record.updatedAt,
        });
      }
    });
  });

  return due;
}

// ---- Greeting helper ----
function getHomeGreetingName() {
  if (cachedAuthorName) return cachedAuthorName;
  if (firebaseAvailable && auth && auth.currentUser) {
    const u = auth.currentUser;
    if (u.displayName) return u.displayName;
    if (u.email) return u.email.split('@')[0];
  }
  return '';
}

// ---- Render subject breakdown bars ----
function renderDueBySubject(due) {
  const container = document.getElementById('dueBySubject');
  if (!container) return;

  const groups = {};
  due.forEach(card => {
    const name = (card.subject && card.subject.name) || 'Uncategorized';
    const color = (card.subject && card.subject.color) || '#94a3b8';
    if (!groups[name]) groups[name] = { name, color, count: 0 };
    groups[name].count++;
  });

  const sorted = Object.values(groups).sort((a, b) => b.count - a.count);
  const max = Math.max(...sorted.map(g => g.count), 1);

  container.innerHTML = sorted.map(g => {
    // escapeHtml handles &, <, >, ", ' — safe inside a double-quoted attribute.
    // The browser decodes entities when exposing `dataset.subject` as a string,
    // so no JS-string escaping is needed at all.
    const safeName = escapeHtml(g.name);
    return `
      <div class="sp-subject-row"
           role="button"
           tabindex="0"
           data-subject="${safeName}"
           onclick="startSubjectSession(this.dataset.subject)"
           onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();startSubjectSession(this.dataset.subject)}">
        <span class="sp-subject-dot" style="background:${g.color};"></span>
        <span class="sp-subject-name">
          ${safeName}
          <span class="sp-subject-start">Start →</span>
        </span>
        <div class="sp-subject-right">
          <div class="sp-subject-bar"><span style="background:${g.color}; width:${(g.count / max) * 100}%"></span></div>
          <span class="sp-subject-count">${g.count}</span>
        </div>
      </div>
    `;
  }).join('');
}

// ---- Study just one subject's due cards ----
function startSubjectSession(subjectName) {
  const due = computeDueQueue();
  const want = String(subjectName || '').trim().toLowerCase();
  const cards = due.filter(c => {
    const name = ((c.subject && c.subject.name) || 'Uncategorized').toLowerCase();
    return name === want;
  });
  if (!cards.length) {
    showNotification('No cards due for "' + subjectName + '".', 'info');
    return;
  }
  launchDueSession(cards);
}

// ---- Review estimate helpers ----
function estimateReviewMinutes(n) {
  // ~20s per card average, rounded up, min 1
  return Math.max(1, Math.round(n * 20 / 60));
}
function estimateReviewXp(n) {
  if (n <= 0) return 0;
  return n * XP_REWARDS.flashcard + XP_REWARDS.session;
}

// ---- Render recent items ----
function renderRecentItems() {
  const container = document.getElementById('recentItemsList');
  if (!container) return;

  const saved = safeLocalStorageGet('acadhub_saved', []);
  const notes = getNotes();
  const items = [];

  saved.forEach((item, idx) => {
    items.push({
      type: 'reviewer',
      idx,
      title: item.title || 'Untitled Reviewer',
      subtitle: `${(item.data && item.data.flashcards ? item.data.flashcards.length : 0)} flashcards · ${formatRelativeTime(item.date)}`,
      timestamp: item.date,
    });
  });

  notes.forEach(note => {
    items.push({
      type: 'note',
      id: note.id,
      title: note.title || 'Untitled note',
      subtitle: `Edited ${formatRelativeTime(note.updatedAt)}`,
      timestamp: note.updatedAt,
    });
  });

  const recent = items
    .filter(i => i.timestamp)
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .slice(0, 3);

  homeRecentItems = recent;

  if (recent.length === 0) {
    container.innerHTML = `
      <p class="text-xs opacity-50 text-center py-6 glass-card">
        Nothing here yet. Create a note or generate a reviewer to get started.
      </p>`;
    return;
  }

  container.innerHTML = recent.map((item, i) => `
    <div class="glass-card flex items-center gap-3 py-3 cursor-pointer note-card"
         onclick="openHomeRecent(${i})">
      <div class="w-9 h-9 rounded-lg ${
        item.type === 'reviewer'
          ? 'bg-indigo-500/15 text-indigo-400'
          : 'bg-cyan-500/15 text-cyan-400'
      } flex items-center justify-center shrink-0">
        <i class="fa-solid ${
          item.type === 'reviewer' ? 'fa-clone' : 'fa-file-lines'
        } text-sm"></i>
      </div>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-medium truncate">${escapeHtml(item.title)}</p>
        <p class="text-xs opacity-50 truncate">${escapeHtml(item.subtitle)}</p>
      </div>
      <i class="fa-solid fa-chevron-right text-xs opacity-40"></i>
    </div>
  `).join('');
}

function openHomeRecent(index) {
  const item = homeRecentItems[index];
  if (!item) return;
  if (item.type === 'reviewer') {
    loadSavedItem(item.idx);
  } else if (item.type === 'note') {
    openNoteEditor(item.id);
  }
}

// ============================================================
// PROGRESS TRACKING (Streak + Weekly XP)
// ============================================================
const PROGRESS_LS_KEY = 'acadhub_progress';

const XP_REWARDS = {
  flashcard: 2,       // per rated flashcard
  session: 10,        // completed study session
  recallItem: 2,      // per rated recall item
  recallSession: 15,  // completed recall quiz
  test: 20,           // completed Test My Limits
  saveReviewer: 5,    // saved a reviewer to library
  newNote: 3,         // created a new note
};

function localDateStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getMondayOfWeek(d = new Date()) {
  const day = d.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diff);
  return localDateStr(monday);
}

function getProgress() {
  // Fast path: cached copy survives between reads
  if (_progressCache) {
    // Still run the cheap rollover checks — they're microseconds
    const today = localDateStr();
    const thisMonday = getMondayOfWeek();
    let dirty = false;
    if (_progressCache.weekStart !== thisMonday) {
      _progressCache.weeklyXp = 0;
      _progressCache.weekStart = thisMonday;
      dirty = true;
    }
    if (_progressCache.lastStudyDate && _progressCache.streak > 0) {
      const gap = daysBetween(_progressCache.lastStudyDate, today);
      if (gap > 1) { _progressCache.streak = 0; dirty = true; }
    }
    if (dirty) safeLocalStorageSet(PROGRESS_LS_KEY, _progressCache);
    return _progressCache;
  }

  // Slow path: hydrate from storage
  let p = safeLocalStorageGet(PROGRESS_LS_KEY, null);
  const today = localDateStr();
  const thisMonday = getMondayOfWeek();

  if (!p || typeof p !== 'object') {
    p = { streak: 0, lastStudyDate: null, weeklyXp: 0, weekStart: thisMonday, totalXp: 0, dailyXp: {} };
  }

  p.streak = Number(p.streak) || 0;
  p.weeklyXp = Number(p.weeklyXp) || 0;
  p.totalXp = Number(p.totalXp) || 0;
  p.weekStart = p.weekStart || thisMonday;
  p.lastStudyDate = p.lastStudyDate || null;
  p.dailyXp = (p.dailyXp && typeof p.dailyXp === 'object') ? p.dailyXp : {};

  let dirty = false;

  if (p.weekStart !== thisMonday) {
    p.weeklyXp = 0;
    p.weekStart = thisMonday;
    dirty = true;
  }

  if (p.lastStudyDate && p.streak > 0) {
    const gap = daysBetween(p.lastStudyDate, today);
    if (gap > 1) {
      p.streak = 0;
      dirty = true;
    }
  }

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  const cutoffStr = localDateStr(cutoff);
  Object.keys(p.dailyXp).forEach(d => {
    if (d < cutoffStr) { delete p.dailyXp[d]; dirty = true; }
  });

  if (dirty) safeLocalStorageSet(PROGRESS_LS_KEY, p);
  _progressCache = p;
  return p;
}

function syncProgressToFirestore(p) {
  if (!firebaseAvailable || !auth || !auth.currentUser) return;
  db.collection('users').doc(auth.currentUser.uid)
    .collection('progress').doc('stats')
    .set(p, { merge: true })
    .catch(err => console.warn('Progress sync failed:', err));
}

function addXp(amount, opts = {}) {
  const num = Number(amount);
  if (!num || num <= 0) return;
  const silent = !!opts.silent;

  const p = getProgress();
  const today = localDateStr();

  // Update streak on first activity today
  if (p.lastStudyDate !== today) {
    if (p.lastStudyDate && daysBetween(p.lastStudyDate, today) === 1) {
      p.streak = (p.streak || 0) + 1;
    } else {
      p.streak = 1;
    }
    p.lastStudyDate = today;
  }

  p.weeklyXp = (p.weeklyXp || 0) + num;
  p.totalXp = (p.totalXp || 0) + num;

  if (!p.dailyXp) p.dailyXp = {};
  p.dailyXp[today] = (p.dailyXp[today] || 0) + num;

  safeLocalStorageSet(PROGRESS_LS_KEY, p);

  if (!silent) {
    syncProgressToFirestore(p);
    renderHomeProgress();
  }
}

// ---- XP Level system ----
const XP_PER_LEVEL = 100;

const LEVEL_RANKS = [
  { min: 1,  max: 2,  label: 'Novice'   },
  { min: 3,  max: 4,  label: 'Learner'  },
  { min: 5,  max: 6,  label: 'Scholar'  },
  { min: 7,  max: 9,  label: 'Expert'   },
  { min: 10, max: 14, label: 'Master'   },
  { min: 15, max: Infinity, label: 'Legend' },
];

function getLevelInfo(totalXp) {
  const level = Math.floor(totalXp / XP_PER_LEVEL) + 1;
  const xpInLevel = totalXp % XP_PER_LEVEL;
  const xpForNext = XP_PER_LEVEL;
  const rank = LEVEL_RANKS.find(r => level >= r.min && level <= r.max) || LEVEL_RANKS[0];
  return { level, xpInLevel, xpForNext, rank: rank.label };
}

// ---- Cards mastered: SRS interval >= MASTERY_THRESHOLD_DAYS ----
function countMasteredCards() {
  const srs = getSrsData();
  return Object.values(srs).filter(r => (r.interval || 0) >= MASTERY_THRESHOLD_DAYS).length;
}

// ---- Weekly activity: last 7 days ----
function getWeeklyXpData() {
  const p = getProgress();
  const out = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = localDateStr(d);
    out.push({
      date: key,
      xp: p.dailyXp[key] || 0,
      dayLabel: d.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 1),
      isToday: i === 0,
    });
  }
  return out;
}

function renderHomeStats() {
  const p = getProgress();
  const notes = getNotes();
  const saved = safeLocalStorageGet('acadhub_saved', []);

  const notesEl = document.getElementById('statNotes');
  if (notesEl) notesEl.textContent = notes.length;

  const revEl = document.getElementById('statReviewers');
  if (revEl) revEl.textContent = saved.length;

  const mastEl = document.getElementById('statMastered');
  if (mastEl) mastEl.textContent = countMasteredCards();

  const xpEl = document.getElementById('statTotalXp');
  if (xpEl) xpEl.textContent = p.totalXp;
}

function renderWeeklyChart() {
  const container = document.getElementById('weeklyActivityChart');
  const totalEl = document.getElementById('weeklyActivityTotal');
  if (!container) return;

  const data = getWeeklyXpData();
  const max = Math.max(...data.map(d => d.xp), 1);
  const sum = data.reduce((a, d) => a + d.xp, 0);

  if (totalEl) totalEl.textContent = `${sum} XP earned`;

  container.innerHTML = data.map(d => {
    const heightPct = d.xp > 0 ? Math.max(8, (d.xp / max) * 100) : 4;
    return `
      <div class="weekly-bar-wrap" title="${d.date}: ${d.xp} XP">
        <div class="weekly-bar ${d.xp > 0 ? 'has-xp' : 'no-xp'} ${d.isToday ? 'is-today' : ''}" style="height:${heightPct}%"></div>
        <span class="weekly-bar-label ${d.isToday ? 'is-today' : ''}">${d.dayLabel}</span>
      </div>
    `;
  }).join('');
}

function renderHomeProgress() {
  const strip = document.getElementById('homeProgressStrip');
  const streakPill = document.getElementById('streakPill');
  const xpPill = document.getElementById('xpPill');
  const p = getProgress();

  // ---- Level badge ----
  const info = getLevelInfo(p.totalXp);
  const levelNum = document.getElementById('homeLevelNum');
  const levelRank = document.getElementById('homeLevelRank');
  const levelFill = document.getElementById('homeLevelFill');
  const levelProgressLabel = document.getElementById('homeLevelProgressLabel');
  const totalXpLabel = document.getElementById('homeTotalXpLabel');

  if (levelNum) levelNum.textContent = info.level;
  if (levelRank) levelRank.textContent = info.rank;
  if (levelFill) levelFill.style.width = ((info.xpInLevel / info.xpForNext) * 100) + '%';
  if (levelProgressLabel) levelProgressLabel.textContent = `${info.xpInLevel} / ${info.xpForNext} XP to Lv ${info.level + 1}`;
  if (totalXpLabel) totalXpLabel.textContent = `${p.totalXp} XP total`;

  // ---- Pills (existing) ----
  if (strip && streakPill && xpPill) {
    if (p.streak > 0) {
      streakPill.style.display = 'inline-flex';
      const cnt = document.getElementById('streakCount');
      const pl = document.getElementById('streakPlural');
      if (cnt) cnt.textContent = p.streak;
      if (pl) pl.textContent = p.streak === 1 ? '' : 's';
    } else {
      streakPill.style.display = 'none';
    }

    if (p.weeklyXp > 0) {
      xpPill.style.display = 'inline-flex';
      const xp = document.getElementById('weeklyXp');
      if (xp) xp.textContent = p.weeklyXp;
    } else {
      xpPill.style.display = 'none';
    }

    const bothHidden = streakPill.style.display === 'none'
                    && xpPill.style.display === 'none';
    strip.style.display = bothHidden ? 'none' : 'flex';
  }

  // ---- Stats + chart ----
  renderHomeStats();
  renderWeeklyChart();
}


// ---- Main renderer ----
function renderHomeDashboard() {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning'
                 : hour < 18 ? 'Good afternoon'
                 : 'Good evening';
  const name = getHomeGreetingName();

  const greetingEl = document.getElementById('homeGreeting');
  const sublineEl = document.getElementById('homeSubline');
  if (greetingEl) {
    greetingEl.textContent = name ? `${greeting}, ${name} 👋` : `${greeting} 👋`;
  }

  // Hide loading (it's a placeholder for future async)
  const loadingEl = document.getElementById('dueLoading');
  if (loadingEl) loadingEl.classList.add('hidden');

  const due = computeDueQueue();
  const allSaved = safeLocalStorageGet('acadhub_saved', []);
  const hasAnyCards = allSaved.some(item =>
    item && item.data && item.data.flashcards && item.data.flashcards.length > 0
  );

  const emptyEl = document.getElementById('dueEmpty');
  const caughtUpEl = document.getElementById('dueCaughtUp');
  const contentEl = document.getElementById('dueContent');
  const badgeEl = document.getElementById('studyPlanBadge');
  const planSubline = document.getElementById('studyPlanSubline');

  if (!hasAnyCards) {
    if (sublineEl) sublineEl.textContent = "Let's get started.";
    if (planSubline) planSubline.textContent = 'No cards yet — create some to begin.';
    if (badgeEl) badgeEl.classList.add('hidden');
    if (emptyEl) emptyEl.classList.remove('hidden');
    if (caughtUpEl) caughtUpEl.classList.add('hidden');
    if (contentEl) contentEl.classList.add('hidden');
  } else if (due.length === 0) {
    if (sublineEl) sublineEl.textContent = "You're all caught up. 🎉";
    if (planSubline) planSubline.textContent = 'Nothing due right now.';
    if (badgeEl) {
      badgeEl.textContent = '✓ Done';
      badgeEl.className = 'text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
      badgeEl.classList.remove('hidden');
    }
    if (emptyEl) emptyEl.classList.add('hidden');
    if (caughtUpEl) caughtUpEl.classList.remove('hidden');
    if (contentEl) contentEl.classList.add('hidden');

    // Next-review hint
    const srs = getSrsData();
    const futureTimes = Object.values(srs)
      .map(r => r.nextReviewAt ? new Date(r.nextReviewAt).getTime() : 0)
      .filter(t => t > Date.now())
      .sort((a, b) => a - b);

    const infoEl = document.getElementById('nextReviewInfo');
    if (infoEl) {
      if (futureTimes.length === 0) {
        infoEl.textContent = 'No cards scheduled yet.';
      } else {
        const next = new Date(futureTimes[0]);
        const diffMs = next.getTime() - Date.now();
        const hours = Math.round(diffMs / (60 * 60 * 1000));
        let label;
        if (hours < 1) label = 'in less than an hour';
        else if (hours < 24) label = `in ${hours} hour${hours === 1 ? '' : 's'}`;
        else if (hours < 48) label = 'tomorrow';
        else {
          const days = Math.round(hours / 24);
          label = `in ${days} days`;
        }
        infoEl.textContent = `Next review ${label}.`;
      }
    }
  } else {
    // Shared header text
    if (sublineEl) sublineEl.textContent = `${due.length} card${due.length === 1 ? '' : 's'} waiting for you.`;
    if (planSubline) planSubline.textContent = 'Your daily review queue is ready.';
    if (badgeEl) {
      badgeEl.textContent = `${due.length} due`;
      badgeEl.className = 'text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30';
      badgeEl.classList.remove('hidden');
    }
    if (emptyEl) emptyEl.classList.add('hidden');
    if (caughtUpEl) caughtUpEl.classList.add('hidden');
    if (contentEl) contentEl.classList.remove('hidden');

    // ---- Split new vs review ----
    const newCount    = due.filter(c => c.isNew).length;
    const reviewCount = due.length - newCount;

    // ---- Big count ----
    const countEl = document.getElementById('dueCount');
    if (countEl) countEl.textContent = due.length;

    // ---- Subline inside hero ----
    const subEl = document.getElementById('spDueSub');
    if (subEl) {
      subEl.textContent = reviewCount > 0
        ? 'Mix of new and review'
        : 'All new cards today';
    }

    // ---- Chips ----
    const chipNew    = document.getElementById('spChipNew');
    const chipReview = document.getElementById('spChipReview');
    const chipTime   = document.getElementById('spChipTime');
    const chipXp     = document.getElementById('spChipXp');

    if (chipNew) {
      chipNew.classList.toggle('is-empty', newCount === 0);
      const span = chipNew.querySelector('span');
      if (span) span.textContent = `${newCount} new`;
    }
    if (chipReview) {
      chipReview.classList.toggle('is-empty', reviewCount === 0);
      const span = chipReview.querySelector('span');
      if (span) span.textContent = `${reviewCount} review`;
    }
    if (chipTime) {
      const mins = estimateReviewMinutes(due.length);
      const span = chipTime.querySelector('span');
      if (span) span.textContent = `~${mins} min`;
    }
    if (chipXp) {
      const xp = estimateReviewXp(due.length);
      const span = chipXp.querySelector('span');
      if (span) span.textContent = `+${xp} XP`;
    }

    // ---- Mix bar ----
    const mixNew = document.getElementById('spMixNew');
    const mixRev = document.getElementById('spMixReview');
    const total  = Math.max(1, due.length);
    if (mixNew) mixNew.style.width = (newCount / total * 100).toFixed(1) + '%';
    if (mixRev) mixRev.style.width = (reviewCount / total * 100).toFixed(1) + '%';

    // ---- Progress ring ----
    // Track today's starting queue size so the ring reflects daily progress.
    const todayKey = localDateStr();
    let dayStart = safeLocalStorageGet('acadhub_daily_start', null);
    if (!dayStart || dayStart.date !== todayKey || dayStart.count < due.length) {
      dayStart = { date: todayKey, count: due.length };
      safeLocalStorageSet('acadhub_daily_start', dayStart);
    }
    const sessionStart   = Math.max(dayStart.count, due.length);
    const completedToday = Math.max(0, sessionStart - due.length);
    const progressPct    = sessionStart > 0 ? completedToday / sessionStart : 0;

    const ringFill = document.getElementById('spRingFill');
    if (ringFill) {
      // Ensure a minimum visible portion (2%) so it never looks empty/broken
      const displayPct = Math.max(progressPct, 0.02); 
      ringFill.style.strokeDashoffset = String(100 - (displayPct * 100));
    }

    // ---- Footline ----
    const footEl = document.getElementById('spFootlineText');
    if (footEl) {
      const totalXp = estimateReviewXp(due.length);
      footEl.textContent = `Finish the queue to earn up to +${totalXp} XP`;
    }

    // ---- Subject list ----
    renderDueBySubject(due);
  }

  renderUpcomingDeadlines();
  renderRecentItems();
  renderHomeProgress();
}
// ---- Study ahead (ignore scheduling) ----
// ---- Study ahead (ignore scheduling) ----
function studyAhead() {
  const overlay = document.getElementById('studyModeOverlay');
  if (overlay) overlay.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const saved = safeLocalStorageGet('acadhub_saved', []);
      const allCards = [];
      const seen = new Set();

      saved.forEach(item => {
        const cards = (item && item.data && item.data.flashcards) || [];
        const subject = item.subject || null;
        cards.forEach(card => {
          const key = flashcardKey(card);
          if (!key || seen.has(key)) return;
          seen.add(key);
          allCards.push({
            key,
            front: card.front,
            back: card.back,
            subject,
          });
        });
      });

      if (!allCards.length) {
        if (overlay) overlay.classList.add('hidden');
        document.body.style.overflow = '';
        showNotification('No flashcards to study.', 'warning');
        return;
      }

      launchDueSession(allCards);
    });
  });
}// ---- Start the review session ----
function startDueReviewSession() {
  // Paint the overlay shell first so the user sees instant feedback
  const overlay = document.getElementById('studyModeOverlay');
  if (overlay) overlay.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  // Defer heavy work to the next frame
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const due = computeDueQueue();
      if (!due.length) {
        if (overlay) overlay.classList.add('hidden');
        document.body.style.overflow = '';
        showNotification('No cards due right now.', 'info');
        return;
      }
      launchDueSession(due);  // openStudyMode() re-shows overlay (harmless)
    });
  });
}


function launchDueSession(cards) {
  // Reset any prior session state
  dueReviewSubjectMap = {};
  cards.forEach(c => { dueReviewSubjectMap[c.key] = c.subject || null; });

  __preDueResults = currentResults;
  dueReviewMode = true;

  // Feed Study Mode a synthetic "results" object
  currentResults = {
    flashcards: cards.map(c => ({
      front: c.front,
      back: c.back,
      _answerFirst: true,
    })),
    summary: [],
    quiz: {},
  };

  openStudyMode();
}

// ============================================================
// DEADLINES (Home + Calendar integration)
// ============================================================
const DEADLINES_LS_KEY = 'acadhub_deadlines';

let editingDeadlineId = null;
let editingDeadlineColor = SUBJECT_COLORS[0];
let editingDeadlineType = 'personal';

// ---- In-memory cache (kills repeated JSON.parse in hot paths) ----
let _deadlinesCache = null;
let _progressCache = null;

function getDeadlines() {
  if (_deadlinesCache !== null) return _deadlinesCache;
  _deadlinesCache = safeLocalStorageGet(DEADLINES_LS_KEY, []) || [];
  return _deadlinesCache;
}
function setDeadlines(list) {
  _deadlinesCache = list;
  safeLocalStorageSet(DEADLINES_LS_KEY, list);
}
function invalidateDeadlinesCache() {
  _deadlinesCache = null;
}
function invalidateProgressCache() {
  _progressCache = null;
}

// Date helpers
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysBetween(dateStr1, dateStr2) {
  const d1 = new Date(dateStr1 + 'T00:00:00');
  const d2 = new Date(dateStr2 + 'T00:00:00');
  return Math.round((d2 - d1) / (24 * 60 * 60 * 1000));
}

function formatDeadlineCountdown(dateStr) {
  const diff = daysBetween(todayStr(), dateStr);
  if (diff < 0) return `${Math.abs(diff)}d overdue`;
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff < 7) return `in ${diff} days`;
  if (diff < 30) return `in ${Math.round(diff / 7)} wk`;
  return `in ${Math.round(diff / 30)} mo`;
}

// ---- Home render ----
function renderUpcomingDeadlines() {
  const card = document.getElementById('upcomingDeadlinesCard');
  const list = document.getElementById('homeDeadlineList');
  if (!card || !list) return;

  const now = todayStr();
  const upcoming = getDeadlines()
    .filter(d => d.date && !d.completed)
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter(d => {
      const diff = daysBetween(now, d.date);
      return diff >= -7 && diff <= 30;
    })
    .slice(0, 3);

  if (upcoming.length === 0) {
    card.classList.add('hidden');
    return;
  }

  card.classList.remove('hidden');
  list.innerHTML = upcoming.map(d => {
    const t = getDeadlineTypeInfo(d.type);
    const countdown = formatDeadlineCountdown(d.date);
    return `
      <div class="deadline-row flex items-center gap-3 cursor-pointer"
           onclick="openDeadlineFromHome('${d.id}')">
        <span class="deadline-type-icon deadline-type-icon-sm" style="background:${t.color};">
          <i class="fa-solid ${t.icon}"></i>
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium truncate">${escapeHtml(d.title || 'Deadline')}</p>
          <p class="text-xs opacity-50 truncate">
            ${t.label}${d.subject ? ' · ' + escapeHtml(d.subject) : ''}
          </p>
        </div>
        <span class="text-xs font-semibold shrink-0" style="color:${t.color};">
          ${escapeHtml(countdown)}
        </span>
      </div>
    `;
  }).join('');
}

function openDeadlineFromHome(id) {
  const d = getDeadlines().find(x => x.id === id);
  if (!d) return;
  const [y, m] = d.date.split('-').map(Number);
  calendarYear = y;
  calendarMonth = m - 1;
  selectedCalendarDate = d.date;
  switchTab('calendar');
}

// ---- Calendar: render selected day's deadlines ----
function renderSelectedDayDeadlines(dateStr) {
  const container = document.getElementById('selectedDayTasks');
  if (!container) return;

  if (!dateStr) {
    container.innerHTML = '<p class="text-sm opacity-50">Select a date to see deadlines.</p>';
    return;
  }

  const list = getDeadlines().filter(d => d.date === dateStr);
  const dateLabel = new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', {
    weekday: 'long', month: 'short', day: 'numeric'
  });

  const countBadge = list.length > 0
    ? `<span class="deadline-count-badge">${list.length}</span>`
    : '';

  let html = `
    <div class="flex items-center justify-between mb-3 gap-2">
      <div class="flex items-center gap-2 min-w-0">
        <p class="text-sm font-semibold truncate">${escapeHtml(dateLabel)}</p>
        ${countBadge}
      </div>
      <button onclick="openDeadlineSheet('${dateStr}')" class="text-xs text-indigo-400 hover:underline shrink-0">
        <i class="fa-solid fa-plus mr-1"></i>Add
      </button>
    </div>
  `;

  if (list.length === 0) {
    html += `
      <div class="empty-day-state">
        <i class="fa-regular fa-calendar text-2xl opacity-30"></i>
        <p class="text-xs opacity-50 mt-2">No deadlines on this day</p>
        <p class="text-[10px] opacity-40 mt-1">Long-press a day to quick-add</p>
      </div>
    `;
  } else {
    html += '<div class="space-y-2">';
    list.forEach(d => {
      const t = getDeadlineTypeInfo(d.type);
      const countdown = formatDeadlineCountdown(d.date);
      const cardCls = d.completed ? 'deadline-card is-done' : 'deadline-card';
      html += `
        <div class="${cardCls}" onclick="openDeadlineSheet(null, '${d.id}')">
          <span class="deadline-type-icon" style="background:${t.color};">
            <i class="fa-solid ${t.icon}"></i>
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium truncate">${escapeHtml(d.title || 'Deadline')}</p>
            <div class="flex items-center gap-2 mt-0.5 flex-wrap">
              <span class="text-[10px] font-semibold" style="color:${t.color};">${t.label}</span>
              <span class="text-[10px] ${d.date < todayStr() && !d.completed ? 'text-rose-400 font-semibold' : 'opacity-50'}">· ${escapeHtml(countdown)}</span>
              ${d.subject ? `<span class="text-[10px] opacity-50 truncate">· ${escapeHtml(d.subject)}</span>` : ''}
            </div>
            ${d.notes ? `<p class="text-xs opacity-50 truncate mt-1">${escapeHtml(d.notes)}</p>` : ''}
          </div>
          <button class="deadline-check ${d.completed ? 'is-done' : ''}"
                  onclick="event.stopPropagation(); toggleDeadlineComplete('${d.id}')"
                  title="${d.completed ? 'Mark as not done' : 'Mark as done'}">
            <i class="fa-solid fa-check"></i>
          </button>
        </div>
      `;
    });
    html += '</div>';
  }

  container.innerHTML = html;
}

// ---- Sheet: create / edit ----
function openDeadlineSheet(dateStr, id) {
  editingDeadlineId = id || null;
  const sheet = document.getElementById('deadlineSheet');
  const titleEl = document.getElementById('deadlineSheetTitle');
  const titleInput = document.getElementById('deadlineTitleInput');
  const dateInput = document.getElementById('deadlineDateInput');
  const subjectInput = document.getElementById('deadlineSubjectInput');
  const notesInput = document.getElementById('deadlineNotesInput');
  const deleteBtn = document.getElementById('deadlineDeleteBtn');

  if (id) {
    const d = getDeadlines().find(x => x.id === id);
    if (!d) return;
    titleEl.textContent = 'Edit Deadline';
    titleInput.value = d.title || '';
    dateInput.value = d.date || todayStr();
    subjectInput.value = d.subject || '';
    notesInput.value = d.notes || '';
    editingDeadlineColor = d.color || SUBJECT_COLORS[0];
    editingDeadlineType = d.type || 'personal';
    deleteBtn.classList.remove('hidden');
  } else {
    titleEl.textContent = 'New Deadline';
    titleInput.value = '';
    dateInput.value = dateStr || todayStr();
    subjectInput.value = '';
    notesInput.value = '';
    editingDeadlineType = 'personal';
    editingDeadlineColor = DEADLINE_TYPES.personal.color;
    deleteBtn.classList.add('hidden');
  }

  renderDeadlineTypeChips();
  renderDeadlineColorSwatches();
  sheet.classList.remove('hidden');
  setTimeout(() => titleInput.focus(), 100);
}

function closeDeadlineSheet() {
  document.getElementById('deadlineSheet').classList.add('hidden');
  editingDeadlineId = null;
}

function closeDeadlineSheetBackdrop(e) {
  if (e.target.id === 'deadlineSheet') closeDeadlineSheet();
}

function renderDeadlineColorSwatches() {
  const container = document.getElementById('deadlineColorSwatches');
  if (!container) return;
  container.innerHTML = '';
  SUBJECT_COLORS.forEach(color => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'w-8 h-8 rounded-full border-2 transition btn-hover';
    btn.style.background = color;
    btn.style.borderColor = (color === editingDeadlineColor) ? '#fff' : 'transparent';
    btn.onclick = () => { editingDeadlineColor = color; renderDeadlineColorSwatches(); };
    container.appendChild(btn);
  });
}

async function saveDeadline() {
  const title = document.getElementById('deadlineTitleInput').value.trim();
  const date = document.getElementById('deadlineDateInput').value;
  const subject = document.getElementById('deadlineSubjectInput').value.trim();
  const notes = document.getElementById('deadlineNotesInput').value.trim();

  if (!title) { showNotification('Please enter a title.', 'warning'); return; }
  if (!date) { showNotification('Please pick a date.', 'warning'); return; }

  const all = getDeadlines();
  const now = new Date().toISOString();
  let savedItem = null;
  const wasEditing = !!editingDeadlineId;

  if (editingDeadlineId) {
    const d = all.find(x => x.id === editingDeadlineId);
    if (d) {
      d.title = title;
      d.date = date;
      d.subject = subject || '';
      d.notes = notes || '';
      d.color = editingDeadlineColor;
      d.type = editingDeadlineType;
      d.updatedAt = now;
      savedItem = d;
    }
  } else {
    savedItem = {
      id: generateId(),
      title, date,
      subject: subject || '',
      notes: notes || '',
      color: editingDeadlineColor,
      type: editingDeadlineType,
      completed: false,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    all.push(savedItem);
  }

  setDeadlines(all);

  if (firebaseAvailable && auth && auth.currentUser && savedItem) {
    try {
      await db.collection('users').doc(auth.currentUser.uid)
        .collection('deadlines').doc(savedItem.id).set(savedItem);
    } catch (err) {
      console.error('Deadline cloud sync failed:', err);
      showNotification('Saved locally, cloud sync failed.', 'warning');
    }
  }

  closeDeadlineSheet();
  renderUpcomingDeadlines();
  if (currentTab === 'calendar') renderCalendar();
  showNotification(wasEditing ? 'Deadline updated.' : 'Deadline added.', 'success');
}
  
  async function deleteDeadlineFromSheet() {
    if (!editingDeadlineId) return;
    if (!confirm('Delete this deadline?')) return;
    
    const all = getDeadlines();
  const idx = all.findIndex(x => x.id === editingDeadlineId);
  if (idx === -1) return;
  const removed = all[idx];
  all.splice(idx, 1);
  setDeadlines(all);

  if (firebaseAvailable && auth && auth.currentUser && removed?.id) {
    try {
      await db.collection('users').doc(auth.currentUser.uid)
        .collection('deadlines').doc(removed.id).delete();
    } catch (err) {
      console.error('Deadline delete failed:', err);
    }
  }

  closeDeadlineSheet();
  renderUpcomingDeadlines();
  if (currentTab === 'calendar') renderCalendar();
  showNotification('Deadline deleted.', 'info');
}

// ============================================================
// GENERATE METADATA — ask Subject / Term / Semester before generating
// ============================================================
const GEN_TERMS = ['Prelim', 'Midterm', 'Semi-Final', 'Finals'];
const GEN_SEMESTERS = ['1st Sem', '2nd Sem', 'Summer'];

// Holds the choices while the sheet is open
let pendingGenerateMeta = null;

function openGenerateMetaSheet() {
  const sheet = document.getElementById('generateMetaSheet');
  if (!sheet) return;
  
  // Reset pending state
  pendingGenerateMeta = {
    subjectId: null,
    term: null,
    semester: null,
    schoolYear: '',
  };
  
// Populate subject dropdown from ALL subjects the user has ever used
const select = document.getElementById('genMetaSubject');
const subjects = getAllUserSubjects();
select.innerHTML = '<option value="">— No subject —</option>' +
  subjects.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  
  // Reset school year
  const syInput = document.getElementById('genMetaSchoolYear');
  if (syInput) syInput.value = '';
  
  renderGenMetaTermTiles();
  renderGenMetaSemTiles();
  
  sheet.classList.remove('hidden');
}

function closeGenerateMetaSheet() {
  const sheet = document.getElementById('generateMetaSheet');
  if (sheet) sheet.classList.add('hidden');
}

function closeGenerateMetaSheetBackdrop(e) {
  if (e.target.id === 'generateMetaSheet') closeGenerateMetaSheet();
}

function renderGenMetaTermTiles() {
  const c = document.getElementById('genMetaTermTiles');
  if (!c) return;
  c.innerHTML = GEN_TERMS.map(t => `
    <button type="button"
            class="gen-meta-tile ${pendingGenerateMeta?.term === t ? 'active' : ''}"
            onclick="pickGenTerm('${t}')">${t}</button>
  `).join('');
}

function renderGenMetaSemTiles() {
  const c = document.getElementById('genMetaSemTiles');
  if (!c) return;
  c.innerHTML = GEN_SEMESTERS.map(s => `
    <button type="button"
            class="gen-meta-tile ${pendingGenerateMeta?.semester === s ? 'active' : ''}"
            onclick="pickGenSem('${s}')">${s}</button>
  `).join('');
}

function pickGenTerm(term) {
  if (!pendingGenerateMeta) pendingGenerateMeta = {};
  pendingGenerateMeta.term = pendingGenerateMeta.term === term ? null : term;
  renderGenMetaTermTiles();
}

function pickGenSem(sem) {
  if (!pendingGenerateMeta) pendingGenerateMeta = {};
  pendingGenerateMeta.semester = pendingGenerateMeta.semester === sem ? null : sem;
  renderGenMetaSemTiles();
}

// Called by the "Generate" button inside the sheet
async function confirmGenerateMeta() {
  if (!pendingGenerateMeta) pendingGenerateMeta = {};
  
  const subjectId = document.getElementById('genMetaSubject').value || null;
  const schoolYear = (document.getElementById('genMetaSchoolYear').value || '').trim();
  
  pendingGenerateMeta.subjectId = subjectId;
  pendingGenerateMeta.schoolYear = schoolYear;
  
  closeGenerateMetaSheet();
  
  // Hand off to the real generation routine
  await runGenerateWithMeta({ ...pendingGenerateMeta });
}

// Returns every subject the user has ever used:
// - ones they created in the Notes tab
// - ones they attached to saved library items
// Deduped by lowercase name. Library-only subjects get a synthetic
// `lib:<lowercasedName>` id so they can still be picked here.
function getAllUserSubjects() {
  const out = [];
  const seen = new Map();
  
  // 1. Note subjects (canonical — have real ids + colors)
  getNoteSubjects().forEach(s => {
    const key = String(s.name || '').trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.set(key, s);
    out.push(s);
  });
  
  // 2. Subjects from saved library items (only if not already listed above)
  const savedRaw = safeLocalStorageGet('acadhub_saved', []);
  const saved = Array.isArray(savedRaw) ? savedRaw : [];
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

// Full-screen overlays must be direct children of <body>.
// Otherwise a hidden parent (`#viewReviewer`, `#resultsContainer`)
// makes `display: none` cascade down and the overlay can't render.
function ensureOverlaysAtBodyLevel() {
  ['studyModeOverlay', 'studyCompleteOverlay', 'recallModeOverlay', 'recallCompleteOverlay', 'mcqStudyOverlay', 'mcqCompleteOverlay']
    .forEach(id => {
      const el = document.getElementById(id);
      if (el && el.parentElement !== document.body) {
        document.body.appendChild(el);
      }
    });
}

// ============================================================
// EXTEND DECK — add more cards / quiz to an existing saved deck
// ============================================================
function extendDeck(index) {
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[index];
  if (!item) return;

  extendingItemId = item.id;

  switchTab('reviewer');
  switchReviewerPane('generate');

  // Clear previous input so the user starts fresh with new material
  const notesEl = document.getElementById('studyNotes');
  if (notesEl) notesEl.value = '';

  // Change button label — keep it short so it doesn't wrap
  const btnLabel = document.getElementById('btnContent');
  if (btnLabel) {
    const fullTitle = item.title || 'deck';
    // Prefer the first segment (before " — " / " · ") for a clean single line
    const shortTitle = fullTitle.split(/\s+[—·]\s+/)[0].trim().slice(0, 14);
    btnLabel.textContent = `Add to "${shortTitle}"`;
  }

  // Hide the card/quiz counter while extending — it crowds the button
  const genPrevHide = document.getElementById('genPreview');
  if (genPrevHide) genPrevHide.classList.add('hidden');

  // Inject / show the extend banner above the generator form
  let banner = document.getElementById('extendBanner');
  const pane = document.getElementById('reviewerGeneratePane');
  if (!banner && pane) {
    banner = document.createElement('div');
    banner.id = 'extendBanner';
    banner.innerHTML = `
      <div class="flex items-center gap-2 min-w-0">
        <i class="fa-solid fa-plus text-emerald-400"></i>
        <div class="min-w-0">
          <p class="text-xs font-semibold">Extending deck</p>
          <p id="extendBannerTitle" class="text-xs opacity-60 truncate"></p>
        </div>
      </div>
      <button onclick="cancelExtend()" class="text-xs opacity-60 hover:opacity-100 shrink-0">Cancel</button>
    `;
    pane.insertBefore(banner, pane.firstChild);
  }
  const titleEl = document.getElementById('extendBannerTitle');
  if (titleEl) titleEl.textContent = item.title || 'Untitled Reviewer';
  if (banner) banner.classList.remove('hidden');

  showNotification('Paste new notes and tap Generate — we\'ll merge into "' + (item.title || 'deck') + '".', 'info');
}

function cancelExtend() {
  extendingItemId = null;
  const btnLabel = document.getElementById('btnContent');
  if (btnLabel) btnLabel.textContent = 'Generate';
  const banner = document.getElementById('extendBanner');
  if (banner) banner.classList.add('hidden');

  // Bring back the "10 cards · 11 quiz" preview
  const gp = document.getElementById('genPreview');
  if (gp) gp.classList.remove('hidden');
}

async function mergeExtendIntoExisting(newData) {
  if (extendingItemId === null) return;
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved.find(x => x.id === extendingItemId);
  if (!item) { cancelExtend(); return; }

  const existing = item.data || {};

  // Dedupe flashcards by term
  const existingCards = existing.flashcards || [];
  const seen = new Set(existingCards.map(c => String(flashcardKey(c)).toLowerCase()));
  const newCards = (newData.flashcards || []).filter(c => {
    const k = String(flashcardKey(c)).toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // Merge quiz arrays (dedupe by question text)
  const oldQuiz = existing.quiz || {};
  const newQuiz = newData.quiz || {};
  const mergeQ = (a = [], b = []) => {
    const qSeen = new Set(a.map(x => String(x.question || '').toLowerCase()));
    return [...a, ...b.filter(x => {
      const k = String(x.question || '').toLowerCase();
      if (qSeen.has(k)) return false;
      qSeen.add(k);
      return true;
    })];
  };

  item.data = {
    ...existing,
    summary: [...(existing.summary || []), ...(newData.summary || [])].slice(0, 12),
    flashcards: [...existingCards, ...newCards],
    quiz: {
      trueFalse:       mergeQ(oldQuiz.trueFalse,       newQuiz.trueFalse),
      identification:  mergeQ(oldQuiz.identification,  newQuiz.identification),
      multipleChoice:  mergeQ(oldQuiz.multipleChoice,  newQuiz.multipleChoice),
      enumeration:     mergeQ(oldQuiz.enumeration,     newQuiz.enumeration),
      fillBlank:       mergeQ(oldQuiz.fillBlank,       newQuiz.fillBlank),
    },
    quality: newData.quality || existing.quality,
  };
  item.date = new Date().toISOString();

  safeLocalStorageSet('acadhub_saved', saved);

  if (firebaseAvailable && auth && auth.currentUser && item.id) {
    try {
      await db.collection('users').doc(auth.currentUser.uid)
        .collection('library').doc(item.id).set(item, { merge: true });
    } catch (err) { console.warn('Extend sync failed:', err); }
  }

  const added = newCards.length;
  showNotification(
    added > 0
      ? `Added ${added} new card${added === 1 ? '' : 's'} to "${item.title}"`
      : 'No new cards added (all duplicates)',
    added > 0 ? 'success' : 'info'
  );

  cancelExtend();
  renderSavedList();
  renderHomeDashboard();
}

// ============================================================
// USAGE HINT — shown under the Generate button after AI calls
// ============================================================
function updateUsageHintFromResponse(res) {
  // The backend returns X-Usage-Remaining via fetch, but our apiCall
  // returns JSON only. So we read the stored header from a side channel.
  // Simpler: read a dedicated response header if apiCall exposes it.
  // Fallback: refresh from Firestore.
  refreshUsageHint();
}

function updateUsageHintFromResponseFromSummary() {
  refreshUsageHint();
}

async function refreshUsageHint() {
  const el = document.getElementById('usageHint');
  if (!el) return;
  if (!firebaseAvailable || !auth || !auth.currentUser) {
    el.textContent = '';
    return;
  }
  try {
    const snap = await db.collection('users').doc(auth.currentUser.uid).get();
    const credits = snap.exists ? Number((snap.data() || {}).credits || 0) : 0;
    
    // If admin, show infinity symbol
    if (auth.currentUser.email === 'gabrielagsamosam@gmail.com') {
       el.textContent = `∞ credits`;
       el.style.color = '#10b981';
    } else {
      el.textContent = `${credits} credits left`;
      el.style.color = credits <= 0 ? '#f87171' : '';
    }

    // NEW: Update the header badge and modal
    updateCreditDisplay(credits);

  } catch (e) {
    el.textContent = '';
  }
}
// ============================================================
// CREDIT UI DISPLAY
// ============================================================
function updateCreditDisplay(amount) {
  const headerEl = document.getElementById('headerCredits');
  const headerCount = document.getElementById('headerCreditsCount');
  const modalCount = document.getElementById('modalCreditsCount');
  const isAdmin = auth && auth.currentUser && auth.currentUser.email === 'gabrielagsamosam@gmail.com';

  // Update Header Badge
  if (headerEl) {
    headerEl.classList.remove('hidden');
    headerEl.classList.add('flex');
    
    if (isAdmin) {
      headerEl.className = 'flex items-center justify-center px-2 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-xs font-bold text-emerald-400';
      if (headerCount) headerCount.textContent = '∞';
    } else {
      if (amount <= 0) {
        headerEl.className = 'flex items-center justify-center px-2 py-1 rounded-full bg-rose-500/10 border border-rose-500/30 text-xs font-bold text-rose-400';
      } else {
        headerEl.className = 'flex items-center justify-center px-2 py-1 rounded-full bg-white/10 border border-white/10 text-xs font-bold';
      }
      if (headerCount) headerCount.textContent = amount;
    }
  }

  // Update Modal Badge
  if (modalCount) {
    modalCount.textContent = isAdmin ? '∞' : amount;
    if (isAdmin || amount > 0) {
      modalCount.className = 'text-2xl font-bold text-emerald-300';
      if (modalCount.parentElement.parentElement) {
        modalCount.parentElement.parentElement.className = 'mb-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-center';
      }
    } else {
      modalCount.className = 'text-2xl font-bold text-rose-400';
      if (modalCount.parentElement.parentElement) {
        modalCount.parentElement.parentElement.className = 'mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-center';
      }
    }
  }
}

// ============================================================
// CREDIT PRICING MODAL LOGIC
// ============================================================
function openCreditsModal() {
  if (typeof SoundEngine !== 'undefined') SoundEngine.play('open');
  document.getElementById('creditsModal').classList.remove('hidden');
}
async function submitLibraryChat(event) {
  event.preventDefault();
  const input = document.getElementById('libraryChatInput');
  const question = input.value.trim();
  if (!question) return;

  // 1. Show user message
  appendChatMessage('user', question); 
  input.value = '';

  // 2. Search your saved library resources
  const library = safeLocalStorageGet('acadhub_library_resources', []);
  const keywords = question.toLowerCase().split(' ').filter(w => w.length > 3);
  
  let relevantContext = "";
  const matches = library.filter(item => {
    const textToSearch = (item.text + " " + item.title + " " + item.subject).toLowerCase();
    return keywords.some(kw => textToSearch.includes(kw));
  });

  matches.slice(0, 3).forEach(match => {
    relevantContext += `[Source: ${match.title}]\n${match.text}\n\n`;
  });

  const prompt = relevantContext 
    ? `Answer the user's question using ONLY the context below from their notes:\n\n${relevantContext}\n\nQuestion: ${question}`
    : `Tell the user you couldn't find an answer in their uploaded notes. Question: ${question}`;

  // 3. Show loading state
  const loadingBubble = appendChatMessage('ai', 'Thinking...');

  try {
    const response = await apiCall(API_ENDPOINTS.chat, {
      json: { prompt: prompt }
    });
    
    // 4. Show AI response
    updateChatMessage(loadingBubble, response.reply || "I couldn't generate a response.");

  } catch (err) {
    console.error("Chat error:", err);
    updateChatMessage(loadingBubble, "Error connecting to AI. Please try again.");
  }
}
function normalizeChatDisplayText(value) {
  return String(value ?? '')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n\n')
    .replace(/<p\s*>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function appendChatMessage(role, text) {
  const container = document.getElementById('libraryChatMessages');
  if (!container) return;

  // Remove the welcome message if it exists
  const welcome = container.querySelector('.chat-welcome');
  if (welcome) welcome.remove();

  const bubble = document.createElement('div');
  bubble.className = `chat-bubble ${role === 'user' ? 'chat-user' : 'chat-ai'}`;
  const isThinking = text === 'Thinking...';
  const avatar = document.createElement('div');
  avatar.className = 'chat-bubble-avatar';
  avatar.innerHTML = `<i class="fa-solid ${role === 'user' ? 'fa-user' : 'fa-robot'}"></i>`;
  const content = document.createElement('div');
  content.className = `chat-bubble-content${isThinking ? ' chat-thinking-inline' : ''}`;
  if (isThinking) {
    content.innerHTML = '<span class="chat-thinking-label">Thinking</span><span class="chat-thinking-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    content.setAttribute('role', 'status');
    content.setAttribute('aria-label', 'Assistant is thinking');
  } else {
    content.textContent = normalizeChatDisplayText(text);
  }
  bubble.append(avatar, content);
  container.appendChild(bubble);
  container.scrollTop = container.scrollHeight;
  return bubble;
}

function updateChatMessage(bubbleElement, newText) {
  if (!bubbleElement) return;
  const content = bubbleElement.querySelector('.chat-bubble-content');
  if (content) {
    content.classList.remove('animate-pulse', 'chat-thinking-inline');
    content.removeAttribute('role');
    content.removeAttribute('aria-label');
    content.textContent = normalizeChatDisplayText(newText);
  }
  const container = document.getElementById('libraryChatMessages');
  if (container) container.scrollTop = container.scrollHeight;
}
function closeCreditsModal() {
  if (typeof SoundEngine !== 'undefined') SoundEngine.play('close');
  document.getElementById('creditsModal').classList.add('hidden');
}
function renderSubjectLibrary() {
  const container = document.getElementById('libraryResourceList');
  if (!container) return;

  const library = safeLocalStorageGet('acadhub_library_resources', []);
  
  if (library.length === 0) {
    container.innerHTML = '<p class="text-sm opacity-50 text-center py-4">No resources saved yet.</p>';
    return;
  }

  container.innerHTML = library.map(item => `
    <div class="glass-card p-3 mb-2 flex items-start gap-3">
      <div class="w-8 h-8 rounded-lg bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0">
        <i class="fa-solid fa-file-lines"></i>
      </div>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-semibold truncate">${escapeHtml(item.title)}</p>
        <p class="text-xs opacity-50 truncate">${escapeHtml(item.subject || 'Uncategorized')} · ${new Date(item.date).toLocaleDateString()}</p>
        <p class="text-xs opacity-70 mt-1 line-clamp-2">${escapeHtml(item.text.substring(0, 100))}...</p>
      </div>
    </div>
  `).join('');
}
