// ============================================================
// SUBJECT LIBRARY (local IndexedDB storage)
// ============================================================
const SUBJECT_LIBRARY_DB = 'acadhub_subject_library';
const SUBJECT_LIBRARY_STORE = 'resources';
const SUBJECT_LIBRARY_BACKUP_STORE = 'backups';
const SUBJECT_LIBRARY_BACKUP_FORMAT = 'acadhub-subject-library-backup';
const SUBJECT_LIBRARY_BACKUP_VERSION = 1;
const SUBJECT_LIBRARY_AUTO_BACKUP_KEY = 'acadhub_library_auto_backup';
const MAX_SUBJECT_LIBRARY_BACKUPS = 3;
const MAX_BACKUP_FILE_BYTES = 100 * 1024 * 1024;
const MAX_BACKUP_ATTACHMENT_BYTES = 70 * 1024 * 1024;
let subjectLibraryDbPromise = null;
let subjectLibraryImageUrls = [];
let selectedLibrarySubject = '';
let libraryRenderVersion = 0;
let libraryBackupInitialization = null;
let libraryStoragePersistent = null;
const legacyLibraryIndexAttempts = new Set();

function openSubjectLibraryDb() {
  if (!window.indexedDB) {
    return Promise.reject(new Error('This browser does not support local library storage.'));
  }
  if (!subjectLibraryDbPromise) {
    subjectLibraryDbPromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(SUBJECT_LIBRARY_DB, 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SUBJECT_LIBRARY_STORE)) {
          db.createObjectStore(SUBJECT_LIBRARY_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(SUBJECT_LIBRARY_BACKUP_STORE)) {
          db.createObjectStore(SUBJECT_LIBRARY_BACKUP_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open the subject library.'));
      request.onblocked = () => reject(new Error('The subject library is busy in another tab. Close it and try again.'));
    });
    subjectLibraryDbPromise.catch(() => {
      subjectLibraryDbPromise = null;
    });
  }
  return subjectLibraryDbPromise;
}

async function subjectLibraryRequest(mode, method, value) {
  const db = await openSubjectLibraryDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(SUBJECT_LIBRARY_STORE, mode);
    const store = transaction.objectStore(SUBJECT_LIBRARY_STORE);
    let request;
    try {
      request = method === 'put' ? store.put(value)
        : method === 'get' ? store.get(value)
        : method === 'delete' ? store.delete(value)
        : store.getAll();
    } catch (error) {
      reject(error);
      return;
    }

    let result;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error || new Error('The subject library request failed.'));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error('The subject library could not be updated.'));
    transaction.onabort = () => reject(transaction.error || new Error('The subject library update was cancelled.'));
  });
}

async function subjectLibraryBackupRequest(mode, method, value) {
  const db = await openSubjectLibraryDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(SUBJECT_LIBRARY_BACKUP_STORE, mode);
    const store = transaction.objectStore(SUBJECT_LIBRARY_BACKUP_STORE);
    let request;
    try {
      request = method === 'put' ? store.put(value)
        : method === 'get' ? store.get(value)
        : method === 'delete' ? store.delete(value)
        : store.getAll();
    } catch (error) {
      reject(error);
      return;
    }

    let result;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error || new Error('The library backup request failed.'));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error('The library backup could not be updated.'));
    transaction.onabort = () => reject(transaction.error || new Error('The library backup update was cancelled.'));
  });
}

function isLibraryAutoBackupEnabled() {
  return safeLocalStorageGet(SUBJECT_LIBRARY_AUTO_BACKUP_KEY, true) !== false;
}

async function updateLibraryBackupStatus(backups) {
  const status = document.getElementById('libraryBackupStatus');
  const select = document.getElementById('libraryBackupSelect');
  if (!status || !select) return;

  const orderedBackups = (backups || await subjectLibraryBackupRequest('readonly', 'getAll'))
    .sort((a, b) => b.createdAt - a.createdAt);
  select.replaceChildren();
  if (!orderedBackups.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No local backups yet';
    select.appendChild(option);
  } else {
    orderedBackups.forEach(backup => {
      const option = document.createElement('option');
      option.value = backup.id;
      option.textContent = `${new Date(backup.createdAt).toLocaleString()} · ${backup.resources.length} item${backup.resources.length === 1 ? '' : 's'}`;
      select.appendChild(option);
    });
  }

  if (!orderedBackups.length) {
    status.textContent = isLibraryAutoBackupEnabled()
      ? 'Automatic backup is on. The first snapshot will be created when you save an item.'
      : 'Automatic backup is off. You can still create a backup file at any time.';
    return;
  }
  const latest = orderedBackups[0];
  const date = new Date(latest.createdAt).toLocaleString();
  const persistenceNote = libraryStoragePersistent === false
    ? ' Browser storage may be cleared by your device; download a copy for safekeeping.'
    : '';
  status.textContent = `${isLibraryAutoBackupEnabled() ? 'Automatic backup is on.' : 'Automatic backup is off.'} Last local snapshot: ${date} (${latest.resources.length} item${latest.resources.length === 1 ? '' : 's'}).${persistenceNote}`;
}

async function createLibraryBackup() {
  const resources = await subjectLibraryRequest('readonly', 'getAll');
  const backup = {
    id: `library-backup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    format: SUBJECT_LIBRARY_BACKUP_FORMAT,
    version: SUBJECT_LIBRARY_BACKUP_VERSION,
    resources,
  };
  await subjectLibraryBackupRequest('readwrite', 'put', backup);

  const backups = (await subjectLibraryBackupRequest('readonly', 'getAll'))
    .sort((a, b) => b.createdAt - a.createdAt);
  await Promise.all(backups.slice(MAX_SUBJECT_LIBRARY_BACKUPS)
    .map(item => subjectLibraryBackupRequest('readwrite', 'delete', item.id)));
  await updateLibraryBackupStatus(backups.slice(0, MAX_SUBJECT_LIBRARY_BACKUPS));
  return backup;
}

async function initializeLibraryBackups() {
  if (libraryBackupInitialization) return libraryBackupInitialization;
  libraryBackupInitialization = (async () => {
    const toggle = document.getElementById('libraryAutoBackupToggle');
    if (toggle) toggle.checked = isLibraryAutoBackupEnabled();
    try {
      if (navigator.storage?.persisted) {
        libraryStoragePersistent = await navigator.storage.persisted();
        if (!libraryStoragePersistent && isLibraryAutoBackupEnabled() && navigator.storage.persist) {
          libraryStoragePersistent = await navigator.storage.persist();
        }
      }
      const backups = await subjectLibraryBackupRequest('readonly', 'getAll');
      if (isLibraryAutoBackupEnabled() && !backups.length) {
        await createLibraryBackup();
      } else {
        await updateLibraryBackupStatus(backups);
      }
    } catch (error) {
      libraryBackupInitialization = null;
      console.error('Library backup initialization failed:', error);
      const status = document.getElementById('libraryBackupStatus');
      if (status) status.textContent = error.message || 'Could not initialize library backups.';
    }
  })();
  return libraryBackupInitialization;
}

async function refreshLibraryBackupSettings() {
  const toggle = document.getElementById('libraryAutoBackupToggle');
  const status = document.getElementById('libraryBackupStatus');
  try {
    if (toggle) toggle.checked = isLibraryAutoBackupEnabled();
    await initializeLibraryBackups();
    if (toggle) toggle.checked = isLibraryAutoBackupEnabled();
    await updateLibraryBackupStatus();
  } catch (error) {
    console.error('Could not refresh library backup settings:', error);
    if (status) status.textContent = error.message || 'Could not load backup settings.';
  }
}

async function setLibraryAutoBackup(enabled) {
  const toggle = document.getElementById('libraryAutoBackupToggle');
  try {
    if (!safeLocalStorageSet(SUBJECT_LIBRARY_AUTO_BACKUP_KEY, Boolean(enabled))) {
      throw new Error('Could not save your automatic backup setting.');
    }
    if (enabled && navigator.storage?.persist) {
      libraryStoragePersistent = await navigator.storage.persist();
    }
    if (toggle) toggle.checked = Boolean(enabled);
    if (enabled) {
      await createLibraryBackup();
      showNotification('Automatic library backups are on.', 'success');
    } else {
      await updateLibraryBackupStatus();
      showNotification('Automatic library backups are off.', 'info');
    }
  } catch (error) {
    if (toggle) toggle.checked = isLibraryAutoBackupEnabled();
    console.error('Could not update library backup setting:', error);
    showNotification(error.message || 'Could not update automatic backups.', 'error');
  }
}

async function backupLibraryAfterChange() {
  if (!isLibraryAutoBackupEnabled()) return;
  try {
    await createLibraryBackup();
  } catch (error) {
    console.error('Automatic library backup failed:', error);
    const status = document.getElementById('libraryBackupStatus');
    if (status) status.textContent = `Automatic backup failed: ${error.message || 'storage unavailable'}`;
    showNotification('Library saved, but its automatic backup failed. Download a backup file to protect your data.', 'warning');
  }
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function serializeLibraryBackup(backup) {
  let totalBytes = 0;
  const resources = await Promise.all(backup.resources.map(async record => {
    const serialized = { ...record };
    delete serialized.blob;
    if (record.blob instanceof Blob) {
      totalBytes += record.blob.size;
      if (totalBytes > MAX_BACKUP_ATTACHMENT_BYTES) {
        throw new Error('This library is too large for one backup file. Remove some files or create a local backup instead.');
      }
      serialized.blobBase64 = await blobToBase64(record.blob);
    }
    return serialized;
  }));
  const payload = {
    format: SUBJECT_LIBRARY_BACKUP_FORMAT,
    version: SUBJECT_LIBRARY_BACKUP_VERSION,
    createdAt: backup.createdAt,
    resources,
  };
  const json = JSON.stringify(payload);
  const blob = new Blob([json], { type: 'application/json' });
  if (blob.size > MAX_BACKUP_FILE_BYTES) {
    throw new Error('This backup file would exceed the 100 MB download limit.');
  }
  return blob;
}

async function downloadLibraryBackup() {
  try {
    const backup = await createLibraryBackup();
    const blob = await serializeLibraryBackup(backup);
    downloadBlob(blob, `acadhub-library-backup-${new Date().toISOString().slice(0, 10)}.json`);
    showNotification('Library backup downloaded.', 'success');
  } catch (error) {
    console.error('Library backup export failed:', error);
    showNotification(error.message || 'Could not create a library backup file.', 'error');
  }
}

function decodeLibraryBackup(payload) {
  if (payload?.format !== SUBJECT_LIBRARY_BACKUP_FORMAT
    || payload.version !== SUBJECT_LIBRARY_BACKUP_VERSION
    || !Array.isArray(payload.resources)
    || payload.resources.length > 10000) {
    throw new Error('This is not a supported AcadHub library backup.');
  }
  return payload.resources.map((record, index) => {
    if (!record || typeof record.id !== 'string'
      || typeof record.title !== 'string'
      || typeof record.subject !== 'string') {
      throw new Error(`Backup item ${index + 1} is missing required library data.`);
    }
    let blob = null;
    if (record.blobBase64) {
      let binary;
      try {
        binary = atob(record.blobBase64);
      } catch {
        throw new Error(`Backup item "${record.title}" has invalid file data.`);
      }
      const bytes = new Uint8Array(binary.length);
      for (let offset = 0; offset < binary.length; offset++) {
        bytes[offset] = binary.charCodeAt(offset);
      }
      blob = new Blob([bytes], { type: String(record.mimeType || '') });
    }
    const { blobBase64, ...metadata } = record;
    return {
      ...metadata,
      blob,
      text: String(record.text || ''),
      searchText: String(record.searchText || ''),
    };
  });
}

async function applyLibraryRestore(resources, mode) {
  if (!['merge', 'replace'].includes(mode)) throw new Error('Choose a valid restore mode.');
  const action = mode === 'replace' ? 'replace your current library' : 'merge into your current library';
  const warning = mode === 'replace'
    ? 'Your current library will be replaced. A safety snapshot will be created first.'
    : 'Existing items with matching IDs will be updated.';
  if (!window.confirm(`Restore ${resources.length} item${resources.length === 1 ? '' : 's'} and ${action}?\n\n${warning}`)) return false;

  await createLibraryBackup();
  const db = await openSubjectLibraryDb();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction(SUBJECT_LIBRARY_STORE, 'readwrite');
    const store = transaction.objectStore(SUBJECT_LIBRARY_STORE);
    if (mode === 'replace') store.clear();
    resources.forEach(record => store.put(record));
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('Could not restore the library.'));
    transaction.onabort = () => reject(transaction.error || new Error('Library restore was cancelled.'));
  });
  await backupLibraryAfterChange();
  await renderSubjectLibrary();
  return true;
}

async function restoreSelectedLibraryBackup() {
  const id = document.getElementById('libraryBackupSelect')?.value;
  if (!id) {
    showNotification('There is no local backup to restore.', 'warning');
    return;
  }
  try {
    const backup = await subjectLibraryBackupRequest('readonly', 'get', id);
    if (!backup || !Array.isArray(backup.resources)) throw new Error('The selected local backup is invalid.');
    const mode = document.getElementById('libraryRestoreMode').value;
    if (await applyLibraryRestore(backup.resources, mode)) {
      showNotification('Library restored from local backup.', 'success');
    }
  } catch (error) {
    console.error('Local library restore failed:', error);
    showNotification(error.message || 'Could not restore the selected backup.', 'error');
  }
}

async function restoreLibraryBackupFile(input) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    if (file.size > MAX_BACKUP_FILE_BYTES) throw new Error('Backup files must be 100 MB or smaller.');
    const payload = JSON.parse(await file.text());
    const resources = decodeLibraryBackup(payload);
    const mode = document.getElementById('libraryRestoreMode').value;
    if (await applyLibraryRestore(resources, mode)) {
      showNotification('Library restored from backup file.', 'success');
    }
  } catch (error) {
    console.error('Library backup import failed:', error);
    showNotification(error.message || 'Could not restore this backup file.', 'error');
  } finally {
    input.value = '';
  }
}

/**
 * Extracts searchable text from a file for inclusion in the subject library index.
 * Supports: plain text (.txt, .md), rich text (.rtf), HTML (.html, .htm),
 * Microsoft Word (.docx), PDF (.pdf), and images (.png, .jpg, .jpeg, .webp via OCR).
 * Returns the extracted text, or an empty string if the format is not supported
 * or text extraction fails.
 *
 * For images, Tesseract OCR (included via CDN) is used to extract text.
 * The extracted text is stored in the record's `searchText` field, which is
 * used by `librarySearchMatches()` and `libraryMatchSnippet()` for local search.
 */
async function extractLibrarySearchText(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  if (['txt', 'md', 'rtf', 'html', 'htm'].includes(extension)) {
    const raw = await file.text();
    if (extension === 'html' || extension === 'htm') {
      const document = new DOMParser().parseFromString(raw, 'text/html');
      document.querySelectorAll('script, style, noscript').forEach(element => element.remove());
      return document.body.textContent || '';
    }
    if (extension === 'rtf') {
      return raw.replace(/\\'[0-9a-f]{2}/gi, ' ')
        .replace(/\\[a-z]+-?\d* ?/gi, ' ')
        .replace(/[{}]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    return raw;
  }
  if (extension === 'docx') {
    if (!window.JSZip) throw new Error('DOCX text indexing is unavailable. Check your connection and try again.');
    return readDocxText(file, window.JSZip);
  }
  if (extension === 'pdf') {
    if (!window.pdfjsLib) throw new Error('PDF text indexing is unavailable. Check your connection and try again.');
    return readPdfText(file, window.pdfjsLib);
  }
  if (['png', 'jpg', 'jpeg', 'webp'].includes(extension)) {
    // Tesseract.js is included via <script src="https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js">
    if (!window.Tesseract) throw new Error('Tesseract OCR is unavailable. Check your connection and try again.');
    const uri = URL.createObjectURL(file);
    try {
      const { data: { text } } = await Tesseract.recognize(uri, 'eng', {
        tessjs_create_pdf: false,
        tessjs_create_hocr: false,
        tessjs_create_alto: false,
      });
      URL.revokeObjectURL(uri);
      return text || '';
    } catch (error) {
      URL.revokeObjectURL(uri);
      throw error;
    }
  }
  return '';
}

async function saveLibraryResource(event) {
  event.preventDefault();
  const subject = document.getElementById('librarySubjectInput').value.trim();
  const baseTitle = document.getElementById('libraryTitleInput').value.trim();
  const text = document.getElementById('libraryTextInput').value.trim();
  const fileInput = document.getElementById('libraryFileInput');
  const files = fileInput?.files ? Array.from(fileInput.files) : [];

  // Progress UI refs
  const progressBox      = document.getElementById('libraryUploadProgress');
  const progressFill     = document.getElementById('libraryUploadFill');
  const progressTrack    = document.getElementById('libraryUploadTrack');
  const progressPercent  = document.getElementById('libraryUploadPercent');
  const progressLabel    = document.getElementById('libraryUploadLabel');
  const progressFileList = document.getElementById('libraryUploadFileList');

  // Submit button for loading state
  const submitBtn = event.target.querySelector('button[type="submit"]');
  const originalBtnText = submitBtn?.innerHTML;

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

  if (!text && files.length === 0) {
    showNotification('Add some text or choose file(s) to save.', 'warning');
    return;
  }
  
  for (const f of files) {
    if (f.size > 25 * 1024 * 1024) {
      showNotification(`File "${f.name}" exceeds 25 MB.`, 'warning');
      return;
    }
  }

  try {
    if (files.length > 0) {
      // Show progress UI
      if (progressBox) progressBox.classList.remove('hidden');
      if (submitBtn) submitBtn.innerHTML = '<i class="fa-solid fa-spinner animate-spin mr-2"></i>Extracting…';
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

      // Save text note first if provided
      if (text) {
        const textRecord = {
          id: generateId(),
          subject,
          title: baseTitle || 'Notes & Excerpts',
          text,
          searchText: text,
          fileName: '',
          mimeType: '',
          type: 'text',
          blob: null,
          createdAt: Date.now(),
        };
        await subjectLibraryRequest('readwrite', 'put', textRecord);
      }

      // Save each uploaded file individually with extracted text
      const total = files.length;
      let succeeded = 0;
      let failed = 0;

      for (let index = 0; index < total; index++) {
        const file = files[index];
        const row  = rows[index];
        const iconEl = row ? row.querySelector('i') : null;
        const pctEl  = row ? row.querySelector('span:last-child') : null;

        setProgress((index / total) * 100, `Extracting ${index + 1} of ${total}…`);
        if (row) row.classList.remove('opacity-70');
        if (pctEl) pctEl.textContent = '…';

        let uploadedText = '';
        try {
          uploadedText = await extractLibrarySearchText(file);
          succeeded++;
          if (iconEl) iconEl.className = 'fa-solid fa-circle-check text-emerald-400 shrink-0';
          if (pctEl) pctEl.textContent = '100%';
        } catch (err) {
          console.warn(`Text extraction warning for ${file.name}:`, err);
          failed++;
          if (iconEl) iconEl.className = 'fa-solid fa-circle-exclamation text-rose-400 shrink-0';
          if (pctEl) pctEl.textContent = 'error';
        }

        const fileRecord = {
          id: generateId(),
          subject,
          title: total > 1 ? `${baseTitle || file.name} (${index + 1})` : (baseTitle || file.name),
          text: '',
          searchText: uploadedText,
          fileName: file.name,
          mimeType: file.type,
          type: file.type.startsWith('image/') ? 'image' : 'file',
          blob: file,
          createdAt: Date.now() + index,
        };
        await subjectLibraryRequest('readwrite', 'put', fileRecord);

        setProgress(((index + 1) / total) * 100, `Extracting ${index + 1} of ${total}…`);
      }

      setProgress(100, failed > 0
        ? `Saving… (${succeeded} ok, ${failed} failed)`
        : 'Saving to library…');

    } else {
      // Text-only submission
      if (submitBtn) submitBtn.innerHTML = '<i class="fa-solid fa-spinner animate-spin mr-2"></i>Saving…';
      if (progressBox) progressBox.classList.remove('hidden');
      setProgress(50, 'Saving…');
      if (text) {
        const textRecord = {
          id: generateId(),
          subject,
          title: baseTitle || 'Notes & Excerpts',
          text,
          searchText: text,
          fileName: '',
          mimeType: '',
          type: 'text',
          blob: null,
          createdAt: Date.now(),
        };
        await subjectLibraryRequest('readwrite', 'put', textRecord);
      }
    }

    await backupLibraryAfterChange();
    document.getElementById('libraryResourceForm').reset();
    await renderSubjectLibrary();
    showNotification(files.length > 1 ? `Successfully saved ${files.length} files & notes!` : 'Saved to your subject library.', 'success');

  } catch (error) {
    console.error('Subject library save failed:', error);
    showNotification(error.message || 'Could not save items to the subject library.', 'error');
  } finally {
    // Restore button
    if (submitBtn) {
      submitBtn.innerHTML = originalBtnText || 'Save';
    }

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

function makeLibraryButton(label, icon, className, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.innerHTML = `<i class="${icon} mr-1"></i>${label}`;
  button.addEventListener('click', onClick);
  return button;
}

function renderLibraryFolders(records) {
  const folders = document.getElementById('librarySubjectFolders');
  if (!folders) return;
  folders.replaceChildren();

  const counts = new Map();
  records.forEach(record => {
    const subject = String(record.subject || '').trim() || 'Uncategorized';
    counts.set(subject, (counts.get(subject) || 0) + 1);
  });
  const folderOptions = [
    { name: '', label: 'All subjects', count: records.length },
    ...Array.from(counts, ([name, count]) => ({ name, label: name, count }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  ];
  if (selectedLibrarySubject && !counts.has(selectedLibrarySubject)) {
    selectedLibrarySubject = '';
  }

  const datalist = document.getElementById('librarySubjectOptions');
  if (datalist) {
    datalist.replaceChildren();
    Array.from(counts.keys()).sort((a, b) => a.localeCompare(b)).forEach(name => {
      const option = document.createElement('option');
      option.value = name;
      datalist.appendChild(option);
    });
  }

  folderOptions.forEach(folder => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `rounded-full border px-3 py-1.5 text-xs transition ${
      selectedLibrarySubject === folder.name
        ? 'bg-indigo-600 border-indigo-500 text-white'
        : 'bg-white/5 border-white/10 hover:bg-white/10'
    }`;
    button.setAttribute('aria-pressed', String(selectedLibrarySubject === folder.name));
    button.textContent = `${folder.label} (${folder.count})`;
    button.addEventListener('click', () => {
      selectedLibrarySubject = folder.name;
      renderSubjectLibrary();
    });
    folders.appendChild(button);
  });
}

async function indexLegacyLibraryRecords(records) {
  let failedIndexCount = 0;
  for (const record of records) {
    if (!record.blob || Object.prototype.hasOwnProperty.call(record, 'searchText')) continue;
    if (legacyLibraryIndexAttempts.has(record.id)) continue;
    legacyLibraryIndexAttempts.add(record.id);
    try {
      const file = new File([record.blob], record.fileName || record.title, { type: record.mimeType || '' });
      record.searchText = await extractLibrarySearchText(file);
      await subjectLibraryRequest('readwrite', 'put', record);
    } catch (error) {
      failedIndexCount++;
      console.error(`Could not index existing library file "${record.fileName}":`, error);
    }
  }
  if (failedIndexCount) {
    showNotification(`${failedIndexCount} existing file${failedIndexCount === 1 ? '' : 's'} could not be indexed for content search.`, 'warning');
  }
}

function librarySearchMatches(record, queryTerms) {
  if (!queryTerms.length) return true;
  const searchableText = [
    record.subject,
    record.title,
    record.text,
    record.searchText,
    record.fileName,
  ].join(' ').toLocaleLowerCase();
  return queryTerms.every(term => searchableText.includes(term));
}

function libraryMatchSnippet(record, queryTerms) {
  const content = [record.searchText, record.text].filter(Boolean).join('\n\n').trim();
  if (!content || !queryTerms.length) return '';
  const normalized = content.toLocaleLowerCase();
  const matchAt = queryTerms
    .map(term => normalized.indexOf(term))
    .filter(index => index >= 0)
    .sort((a, b) => a - b)[0];
  if (matchAt === undefined) return '';

  const start = Math.max(0, matchAt - 90);
  const end = Math.min(content.length, matchAt + 220);
  return `${start > 0 ? '…' : ''}${content.slice(start, end).trim()}${end < content.length ? '…' : ''}`;
}

async function renderSubjectLibrary() {
  const list = document.getElementById('libraryResourceList');
  if (!list) return;
  const renderVersion = ++libraryRenderVersion;
  subjectLibraryImageUrls.forEach(url => URL.revokeObjectURL(url));
  subjectLibraryImageUrls = [];
  list.replaceChildren();

  try {
    const records = await subjectLibraryRequest('readonly', 'getAll');
    if (renderVersion !== libraryRenderVersion) return;
    await indexLegacyLibraryRecords(records);
    if (renderVersion !== libraryRenderVersion) return;
    await initializeLibraryBackups();
    renderLibraryFolders(records);
    const queryTerms = (document.getElementById('librarySearchInput')?.value || '')
      .toLocaleLowerCase()
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const filtered = records
      .filter(record => !selectedLibrarySubject
        || (String(record.subject || '').trim() || 'Uncategorized') === selectedLibrarySubject)
      .filter(record => librarySearchMatches(record, queryTerms))
      .sort((a, b) => b.createdAt - a.createdAt);

    if (!filtered.length) {
      const empty = document.createElement('p');
      empty.className = 'text-xs opacity-60 text-center py-6';
      empty.textContent = records.length
        ? 'No saved material in this subject matches all search terms.'
        : 'Your subject library is empty. Add notes or upload a file above.';
      list.appendChild(empty);
      return;
    }

    for (const record of filtered) {
      const card = document.createElement('article');
      card.className = 'rounded-xl border border-white/10 bg-white/5 p-3 space-y-2';

      const heading = document.createElement('div');
      heading.className = 'flex items-start justify-between gap-3';
      const titleWrap = document.createElement('div');
      titleWrap.className = 'min-w-0';
      const title = document.createElement('h3');
      title.className = 'text-sm font-semibold break-words';
      title.textContent = record.title;
      const subject = document.createElement('p');
      subject.className = 'text-[11px] text-indigo-300 mt-0.5';
      subject.textContent = String(record.subject || '').trim() || 'Uncategorized';
      titleWrap.append(title, subject);

      const type = document.createElement('span');
      type.className = 'text-[10px] uppercase tracking-wide opacity-60 shrink-0';
      type.textContent = record.type;
      heading.append(titleWrap, type);
      card.appendChild(heading);

      const matchSnippet = libraryMatchSnippet(record, queryTerms);
      if (matchSnippet) {
        const match = document.createElement('p');
        match.className = 'text-xs opacity-80 whitespace-pre-wrap break-words rounded-lg bg-indigo-500/10 p-2';
        match.textContent = matchSnippet;
        card.appendChild(match);
      }

      if (record.text) {
        const preview = document.createElement('p');
        preview.className = 'text-xs opacity-75 whitespace-pre-wrap break-words';
        preview.textContent = record.text.length > 500 ? `${record.text.slice(0, 500)}…` : record.text;
        card.appendChild(preview);
      }

      if (record.blob && record.type === 'image' && record.mimeType.startsWith('image/')) {
        const image = document.createElement('img');
        const imageUrl = URL.createObjectURL(record.blob);
        subjectLibraryImageUrls.push(imageUrl);
        image.src = imageUrl;
        image.alt = record.fileName || record.title;
        image.className = 'max-h-56 max-w-full rounded-lg object-contain';
        card.appendChild(image);
      } else if (record.fileName) {
        const fileLabel = document.createElement('p');
        fileLabel.className = 'text-[11px] opacity-60 truncate';
        fileLabel.textContent = record.fileName;
        card.appendChild(fileLabel);
      }

      const actions = document.createElement('div');
      actions.className = 'flex flex-wrap gap-2';
      if (record.blob) {
        actions.appendChild(makeLibraryButton('Download', 'fa-solid fa-download', 'text-xs px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15', () => downloadLibraryResource(record.id)));
      }
      actions.appendChild(makeLibraryButton('Delete', 'fa-solid fa-trash', 'text-xs px-3 py-1.5 rounded-lg bg-rose-500/10 text-rose-300 hover:bg-rose-500/20', () => deleteLibraryResource(record.id)));
      card.appendChild(actions);
      list.appendChild(card);
    }
  } catch (error) {
    console.error('Subject library load failed:', error);
    const message = document.createElement('p');
    message.className = 'text-xs text-rose-400 text-center py-4';
    message.textContent = error.message || 'Could not load the subject library.';
    list.appendChild(message);
  }
}

const LIBRARY_CHAT_STOP_WORDS = new Set([
  'about', 'after', 'again', 'also', 'and', 'are', 'can', 'could', 'did', 'does', 'for',
  'from', 'give', 'have', 'how', 'into', 'its', 'make', 'more', 'please', 'show', 'tell',
  'that', 'the', 'their', 'them', 'then', 'there', 'these', 'this', 'those', 'was', 'what',
  'when', 'where', 'which', 'who', 'why', 'with', 'would', 'you', 'your', 'can', 'me', 'my',
  'summarize', 'summarise', 'summary', 'explain', 'explanation', 'describe', 'discuss',
  'list', 'outline', 'review', 'quiz', 'create', 'generate', 'write', 'help', 'file',
  'files', 'saved', 'save', 'uploaded', 'upload', 'library', 'notes', 'note', 'based',
  'related', 'regarding', 'subject', 'title', 'topic', 'lesson', 'module', 'chapter',
  'unit', 'week', 'wk', 'part', 'session', 'lecture', 'of', 'on', 'in', 'to', 'it', 'is',
  'a', 'an', 'i', 'a', 'all', 'key', 'main', 'points', 'important',
]);

// Words that mean the student wants the whole document handled, not one fact.
const LIBRARY_CHAT_WHOLE_DOC_PATTERN = /\b(summar(?:y|ize|ise|ies)|overview|outline|recap|review|reviewer|key (?:points|takeaways|concepts)|main (?:points|ideas)|explain (?:this|the) (?:lesson|file|lecture|module|chapter|week)|quiz|flashcards?)\b/i;

// "week 3", "wk3", "w3", "week-03", "lesson 4", "module 2", "chapter 5", "unit 1" ...
const LIBRARY_CHAT_REF_PATTERN = /\b(week|wk|w|lesson|lec|lecture|module|mod|chapter|ch|unit|topic|session|part|quarter|q|midterm|prelim|finals?)[\s._#-]*0*(\d{1,3})\b/gi;

const LIBRARY_CHAT_REF_ALIASES = {
  wk: 'week', w: 'week',
  lec: 'lecture', lecture: 'lecture',
  mod: 'module', ch: 'chapter',
  q: 'quarter', finals: 'final',
};

function normalizeLibraryRefKind(kind) {
  const lower = String(kind || '').toLocaleLowerCase();
  return LIBRARY_CHAT_REF_ALIASES[lower] || lower;
}

function extractLibraryChatRefs(text) {
  const refs = [];
  const seen = new Set();
  const source = String(text || '');
  LIBRARY_CHAT_REF_PATTERN.lastIndex = 0;
  let match;
  while ((match = LIBRARY_CHAT_REF_PATTERN.exec(source))) {
    const ref = { kind: normalizeLibraryRefKind(match[1]), number: String(parseInt(match[2], 10)) };
    const key = `${ref.kind}:${ref.number}`;
    if (!seen.has(key)) { seen.add(key); refs.push(ref); }
  }
  return refs;
}

function libraryChatRefsMatch(haystackRefs, wanted) {
  return haystackRefs.some(ref => {
    if (ref.number !== wanted.number) return false;
    if (ref.kind === wanted.kind) return true;
    // Treat lesson / lecture / module / session / topic as interchangeable class-meeting labels.
    const meeting = new Set(['week', 'lesson', 'lecture', 'module', 'session', 'topic', 'unit']);
    return meeting.has(ref.kind) && meeting.has(wanted.kind);
  });
}

function libraryChatInitials(text) {
  return String(text || '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(word => word.length > 0 && !LIBRARY_CHAT_STOP_WORDS.has(word.toLocaleLowerCase()))
    .map(word => word[0])
    .join('')
    .toLocaleLowerCase();
}

function libraryChatWords(text) {
  return String(text || '').toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function libraryRecordBody(record) {
  const searchText = String(record.searchText || '').trim();
  const text = String(record.text || '').trim();
  if (searchText && text && (searchText === text || searchText.includes(text))) return searchText;
  if (text && searchText && text.includes(searchText)) return text;
  return [text, searchText].filter(Boolean).join('\n\n');
}

// Pick up to `budget` characters. When the document is longer than the budget,
// spread the sample across the whole thing so a summary covers beginning to end.
function pickLibraryExcerpt(body, budget, { wholeDoc, terms }) {
  if (body.length <= budget) return body.trim();
  if (wholeDoc) {
    const slices = 4;
    const size = Math.floor(budget / slices);
    const parts = [];
    for (let i = 0; i < slices; i++) {
      const from = Math.floor(((body.length - size) * i) / (slices - 1));
      parts.push(body.slice(from, from + size).trim());
    }
    return parts.join('\n[…]\n');
  }
  const lower = body.toLocaleLowerCase();
  const firstMatch = terms.map(term => lower.indexOf(term)).filter(index => index >= 0).sort((a, b) => a - b)[0] || 0;
  const from = Math.max(0, firstMatch - 400);
  return body.slice(from, from + budget).trim();
}

async function getSubjectLibraryContext(question) {
  const records = await subjectLibraryRequest('readonly', 'getAll');
  const questionLower = question.toLocaleLowerCase();
  const wantedRefs = extractLibraryChatRefs(question);
  const wholeDoc = LIBRARY_CHAT_WHOLE_DOC_PATTERN.test(question);

  // Keep short codes like "sp" or "ai", but drop filler words and the "week 3" tokens
  // (those are handled as references above so "3" never matches random text).
  const refWords = new Set(['week', 'wk', 'w', 'lesson', 'lec', 'lecture', 'module', 'mod', 'chapter', 'ch', 'unit', 'topic', 'session', 'part']);
  const questionWords = libraryChatWords(question);
  const terms = [...new Set(questionWords.filter(term => {
    if (LIBRARY_CHAT_STOP_WORDS.has(term) || refWords.has(term)) return false;
    if (/^\d+$/.test(term)) return false;
    return term.length >= 2;
  }))];
  if (!terms.length && !wantedRefs.length) return { sources: [], unreadable: [] };

  const scored = records.map(record => {
    const titleText = `${record.title || ''} ${record.fileName || ''}`;
    const titleLower = titleText.toLocaleLowerCase();
    const titleWords = libraryChatWords(titleText);
    const subjectText = String(record.subject || '');
    const subjectLower = subjectText.toLocaleLowerCase();
    const subjectWords = libraryChatWords(subjectText);
    const initials = new Set([libraryChatInitials(subjectText), libraryChatInitials(record.title)].filter(value => value.length >= 2));
    const body = libraryRecordBody(record);
    const bodyLower = body.toLocaleLowerCase();
    const titleRefs = extractLibraryChatRefs(`${titleText} ${subjectText}`);

    let score = 0;
    let strong = 0;      // matches in title / file name / subject (what the student actually named)
    let termStrong = 0;  // same, but from words/codes the student typed (not week numbers)
    let matchedTerms = 0;

    for (const term of terms) {
      let found = false;
      const strongBefore = strong;
      if (titleWords.includes(term)) { score += 6; strong++; found = true; }
      else if (term.length > 3 && titleLower.includes(term)) { score += 3; strong++; found = true; }
      if (subjectWords.includes(term)) { score += 5; strong++; found = true; }
      else if (term.length > 3 && subjectLower.includes(term)) { score += 2; strong++; found = true; }
      if (initials.has(term)) { score += 5; strong++; found = true; }
      if (term.length > 2 && bodyLower.includes(term)) { score += 1; found = true; }
      if (found) matchedTerms++;
      if (strong > strongBefore) termStrong++;
    }

    let refHit = false;
    if (wantedRefs.length) {
      const hits = wantedRefs.filter(ref => libraryChatRefsMatch(titleRefs, ref)).length;
      if (hits) { score += 12 * hits; strong += hits; refHit = true; }
      else if (titleRefs.length) return null; // names a different week/lesson number — wrong file
    }

    // "Summarize this file" style questions that quote the exact title.
    const cleanTitle = String(record.title || '').toLocaleLowerCase().trim();
    if (cleanTitle.length > 3 && questionLower.includes(cleanTitle)) { score += 15; strong += 2; }

    if (!matchedTerms && !refHit) return null;
    return { record, body, score, strong, termStrong, refHit, matchedTerms };
  }).filter(Boolean).sort((a, b) => b.score - a.score);

  const unreadable = [];
  const readable = [];
  for (const item of scored) {
    if (item.body.trim()) readable.push(item);
    else if (item.strong > 0 && (!wantedRefs.length || item.refHit) && unreadable.length < 2) {
      unreadable.push(`${item.record.title || item.record.fileName || 'Untitled'}${item.record.subject ? ` — ${item.record.subject}` : ''}`);
    }
  }
  if (!readable.length) return { sources: [], unreadable };

  // The student named a specific file (subject / title / week) → focus the answer on it.
  const top = readable[0];
  const second = readable[1];
  const targeted = top.strong > 0 && (top.refHit || !second || top.score >= second.score * 1.4 || top.strong > second.strong);

  const CONTEXT_BUDGET = 17500; // /api/chat accepts 20000 chars including labels
  const selected = [];
  let contextLength = 0;
  const label = item => `${item.record.title || item.record.fileName || 'Untitled'}${item.record.subject ? ` — ${item.record.subject}` : ''}`;

  if (targeted) {
    const primaryBudget = readable.length > 1 && !top.refHit ? 12000 : 15000;
    const content = pickLibraryExcerpt(top.body, primaryBudget, { wholeDoc, terms });
    selected.push({ label: label(top), content, primary: true });
    contextLength += content.length + label(top).length + 12;
    // Add a little supporting material from other strongly matching files.
    for (const item of readable.slice(1)) {
      if (selected.length >= 3) break;
      if (item.termStrong === 0 || (wantedRefs.length && !item.refHit)) continue;
      const room = CONTEXT_BUDGET - contextLength - 200;
      if (room < 1500) break;
      const content2 = pickLibraryExcerpt(item.body, Math.min(3500, room), { wholeDoc: false, terms });
      selected.push({ label: label(item), content: content2 });
      contextLength += content2.length + label(item).length + 12;
    }
    return { sources: selected, unreadable, targeted: true };
  }

  for (const item of readable) {
    const content = pickLibraryExcerpt(item.body, 3200, { wholeDoc: false, terms });
    const source = `[${label(item)}]\n${content}`;
    if (contextLength + source.length > CONTEXT_BUDGET) continue;
    selected.push({ label: label(item), content });
    contextLength += source.length;
    if (selected.length >= 6) break;
  }
  return { sources: selected, unreadable, targeted: false };
}

let libraryChatBusy = false;

function appendLibraryChatMessage(role, message, sources = []) {
  const container = document.getElementById('libraryChatMessages');
  if (!container) return;
  container.querySelector('.chat-welcome')?.remove();
  container.querySelector('.chat-suggestions')?.remove();
  const wrapper = document.createElement('article');
  wrapper.className = `chat-message chat-message-${role === 'user' ? 'user' : 'assistant'}`;
  const avatar = document.createElement('span');
  avatar.className = 'chat-message-avatar';
  avatar.innerHTML = role === 'user' ? '<i class="fa-solid fa-user"></i>' : '<i class="fa-solid fa-sparkles"></i>';
  avatar.setAttribute('aria-hidden', 'true');
  const body = document.createElement('div');
  body.className = 'chat-message-body';
  const meta = document.createElement('div');
  meta.className = 'chat-message-meta';
  const author = document.createElement('span');
  author.textContent = role === 'user' ? 'You' : 'AcadHub AI';
  meta.appendChild(author);
  const content = document.createElement(role === 'user' ? 'p' : 'div');
  content.className = role === 'user' ? 'chat-user-content' : 'chat-rich-content';
  if (role === 'user') content.textContent = message;
  else renderChatMarkdown(content, message);
  body.append(meta, content);
  if (sources.length) {
    const sourceList = document.createElement('p');
    sourceList.className = 'chat-source-list';
    sourceList.innerHTML = '<i class="fa-solid fa-book-open"></i> Based on: ';
    sourceList.appendChild(document.createTextNode(sources.map(source => source.label).join(' · ')));
    body.appendChild(sourceList);
  }
  if (role !== 'user') {
    const actions = document.createElement('div');
    actions.className = 'chat-message-actions';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'chat-copy-button';
    copy.innerHTML = '<i class="fa-regular fa-copy"></i> Copy';
    copy.setAttribute('aria-label', 'Copy AI response');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(message);
        copy.innerHTML = '<i class="fa-solid fa-check"></i> Copied';
        setTimeout(() => { copy.innerHTML = '<i class="fa-regular fa-copy"></i> Copy'; }, 1600);
      } catch (error) { showNotification('Clipboard access is unavailable.', 'error'); }
    });
    actions.appendChild(copy);
    body.appendChild(actions);
  }
  wrapper.append(avatar, body);
  container.appendChild(wrapper);
  while (container.querySelectorAll('.chat-message').length > 40) container.querySelector('.chat-message')?.remove();
  container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
  return wrapper;
}

function appendInlineChatMarkdown(parent, text) {
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|`([^`]+)`|\*([^*\n]+)\*|_([^_\n]+)_/g;
  let cursor = 0;
  let match;
  while ((match = pattern.exec(text))) {
    if (match.index > cursor) parent.appendChild(document.createTextNode(text.slice(cursor, match.index)));
    let element;
    if (match[1]) {
      try {
        const url = new URL(match[2]);
        if (url.protocol === 'https:' || url.protocol === 'http:') {
          element = document.createElement('a');
          element.href = url.href;
          element.target = '_blank';
          element.rel = 'noopener noreferrer';
          element.textContent = match[1];
        }
      } catch (error) {
        console.warn('Skipped an invalid link in an AI response:', error);
      }
    } else if (match[3] || match[4]) {
      element = document.createElement('strong');
      element.textContent = match[3] || match[4];
    } else if (match[5]) {
      element = document.createElement('del');
      element.textContent = match[5];
    } else if (match[6]) {
      element = document.createElement('code');
      element.textContent = match[6];
    } else {
      element = document.createElement('em');
      element.textContent = match[7] || match[8];
    }
    if (element) parent.appendChild(element);
    else parent.appendChild(document.createTextNode(match[0]));
    cursor = pattern.lastIndex;
  }
  if (cursor < text.length) parent.appendChild(document.createTextNode(text.slice(cursor)));
}

function splitChatTableRow(line) {
  let row = String(line || '').trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  const cells = [];
  let current = '';
  for (let i = 0; i < row.length; i++) {
    if (row[i] === '\\' && row[i + 1] === '|') { current += '|'; i++; }
    else if (row[i] === '|') { cells.push(current.trim()); current = ''; }
    else current += row[i];
  }
  cells.push(current.trim());
  return cells;
}

function isChatTableSeparator(line) {
  if (!line || !line.includes('-')) return false;
  const cells = splitChatTableRow(line);
  return cells.length > 0 && cells.every(cell => /^:?-{1,}:?$/.test(cell));
}

function isChatTableStart(lines, index) {
  const header = lines[index];
  return !!header && header.includes('|') && isChatTableSeparator(lines[index + 1]);
}

function buildChatTable(lines, startIndex) {
  const headers = splitChatTableRow(lines[startIndex]);
  const aligns = splitChatTableRow(lines[startIndex + 1]).map(cell => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    return left && right ? 'center' : right ? 'right' : left ? 'left' : '';
  });
  const table = document.createElement('table');
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  headers.forEach((text, col) => {
    const th = document.createElement('th');
    th.scope = 'col';
    if (aligns[col]) th.style.textAlign = aligns[col];
    appendInlineChatMarkdown(th, text);
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  let next = startIndex + 2;
  while (next < lines.length && lines[next].trim() && lines[next].includes('|')) {
    const cells = splitChatTableRow(lines[next]);
    const tr = document.createElement('tr');
    for (let col = 0; col < headers.length; col++) {
      const td = document.createElement('td');
      if (aligns[col]) td.style.textAlign = aligns[col];
      appendInlineChatMarkdown(td, (cells[col] || '').replace(/<br\s*\/?>/gi, ' '));
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
    next++;
  }
  table.appendChild(tbody);
  const wrap = document.createElement('div');
  wrap.className = 'chat-table-wrap';
  wrap.appendChild(table);
  return { element: wrap, nextIndex: next };
}

function renderChatMarkdown(container, markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  let paragraph = [];
  let list = null;
  let listType = '';

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const block = document.createElement('p');
    appendInlineChatMarkdown(block, paragraph.join(' '));
    container.appendChild(block);
    paragraph = [];
  };
  const closeList = () => {
    list = null;
    listType = '';
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const fence = line.match(/^\s*```/);
    if (fence) {
      flushParagraph();
      closeList();
      const codeLines = [];
      index++;
      while (index < lines.length && !/^\s*```/.test(lines[index])) {
        codeLines.push(lines[index]);
        index++;
      }
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = codeLines.join('\n');
      pre.appendChild(code);
      container.appendChild(pre);
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      closeList();
      continue;
    }

    if (isChatTableStart(lines, index)) {
      flushParagraph();
      closeList();
      const built = buildChatTable(lines, index);
      container.appendChild(built.element);
      index = built.nextIndex - 1;
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      closeList();
      const block = document.createElement(`h${Math.min(heading[1].length + 1, 5)}`);
      appendInlineChatMarkdown(block, heading[2]);
      container.appendChild(block);
      continue;
    }

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushParagraph();
      closeList();
      container.appendChild(document.createElement('hr'));
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      closeList();
      const quoteLines = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^\s*>\s?/, '').trim());
        index++;
      }
      index--;
      const quote = document.createElement('blockquote');
      appendInlineChatMarkdown(quote, quoteLines.join(' '));
      container.appendChild(quote);
      continue;
    }

    const unorderedItem = line.match(/^\s*[-*+]\s+(.+)$/);
    const orderedItem = line.match(/^\s*\d+[.)]\s+(.+)$/);
    const item = unorderedItem || orderedItem;
    if (item) {
      flushParagraph();
      const nextType = orderedItem ? 'ol' : 'ul';
      if (listType !== nextType) closeList();
      if (!list) {
        list = document.createElement(nextType);
        container.appendChild(list);
        listType = nextType;
      }
      const listItem = document.createElement('li');
      appendInlineChatMarkdown(listItem, item[1]);
      list.appendChild(listItem);
      continue;
    }

    closeList();
    paragraph.push(line.trim());
  }
  flushParagraph();
}

function clearLibraryChatHistory() {
  if (libraryChatBusy) return;
  const messages = document.getElementById('libraryChatMessages');
  if (!messages) return;
  messages.replaceChildren();
  const welcome = document.createElement('div');
  welcome.className = 'chat-welcome';
  const icon = document.createElement('span');
  icon.className = 'chat-welcome-icon';
  const sparkle = document.createElement('i');
  sparkle.className = 'fa-solid fa-sparkles';
  sparkle.setAttribute('aria-hidden', 'true');
  icon.appendChild(sparkle);
  const copy = document.createElement('div');
  const title = document.createElement('p');
  title.className = 'font-semibold';
  title.textContent = 'What would you like to learn?';
  const hint = document.createElement('p');
  hint.className = 'text-xs opacity-60 mt-1';
  hint.textContent = 'Ask about a topic in your saved library, such as “What is science?”';
  copy.append(title, hint);
  welcome.append(icon, copy);
  messages.appendChild(welcome);
  const suggestions = document.createElement('div');
  suggestions.className = 'chat-suggestions';
  [
    ['fa-list-check', 'Summarize my notes', 'Summarize my study notes'],
    ['fa-lightbulb', 'Explain key concepts', 'Explain the most important concepts in my library'],
    ['fa-circle-question', 'Make me a quiz', 'Create a short quiz based on my saved materials']
  ].forEach(([iconName, label, prompt]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.chatPrompt = prompt;
    const iconElement = document.createElement('i');
    iconElement.className = `fa-solid ${iconName}`;
    button.append(iconElement, document.createTextNode(` ${label}`));
    suggestions.appendChild(button);
  });
  messages.appendChild(suggestions);
  messages.scrollTop = 0;
  showNotification('Chat history cleared.', 'success');
}

async function runLibraryChat(question) {
  if (libraryChatBusy) return;
  const submitButton = document.getElementById('libraryChatSubmit');
  const clearButton = document.getElementById('libraryChatClearButton');
  const input = document.getElementById('libraryChatInput');
  const messages = document.getElementById('libraryChatMessages');
  libraryChatBusy = true;
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.classList.add('is-thinking');
    submitButton.setAttribute('aria-label', 'Assistant is thinking');
    submitButton.setAttribute('title', 'Assistant is thinking');
    // Keep the send control icon-only: the button has a fixed square width on
    // mobile, so rendering the word "Thinking..." inside it causes overflow.
    submitButton.innerHTML = '<span class="chat-button-spinner" aria-hidden="true"></span>';
  }
  if (clearButton) clearButton.disabled = true;
  appendLibraryChatMessage('user', question);
  const pending = document.createElement('div');
  pending.className = 'chat-thinking';
  pending.innerHTML = '<span class="chat-thinking-avatar"><i class="fa-solid fa-sparkles"></i></span><span class="chat-thinking-copy">Thinking<span class="chat-thinking-dots"><i></i><i></i><i></i></span></span>';
  messages?.appendChild(pending);
  if (messages) messages.scrollTop = messages.scrollHeight;

  try {
    const { sources, unreadable, targeted } = await getSubjectLibraryContext(question);
    const formData = new FormData();
    formData.append('question', question);
    const contextParts = sources.map((source, index) =>
      `[${index + 1}] ${source.label}${source.primary ? ' (PRIMARY: the file the student asked about)' : ''}\n${source.content}`
    );
    if (unreadable.length) {
      contextParts.push(`NOTE: These saved items match the student's request but have no readable text (image or unindexed file): ${unreadable.join('; ')}.`);
    }
    formData.append('context', contextParts.join('\n\n').slice(0, 19500));
    const result = await apiCall(API_ENDPOINTS.chat, { formData });
    pending.remove();
    appendLibraryChatMessage('assistant', result.answer, sources);
  } catch (error) {
    pending.remove();
    appendLibraryChatMessage('assistant', `I couldn't answer that right now. ${error.message || 'Please try again.'}`);
  } finally {
    libraryChatBusy = false;
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.classList.remove('is-thinking');
      submitButton.innerHTML = '<i class="fa-solid fa-arrow-up" aria-hidden="true"></i>';
      submitButton.setAttribute('aria-label', 'Send message');
      submitButton.setAttribute('title', 'Send message');
    }
    if (clearButton) clearButton.disabled = false;
    input?.focus();
  }
}

function submitLibraryChat(event) {
  event.preventDefault();
  const input = document.getElementById('libraryChatInput');
  const question = input?.value.trim();
  if (!question) return;
  requireAuth('Sign in to ask AI about your saved study information.', () => {
    input.value = '';
    input.style.height = '';
    runLibraryChat(question);
  });
}

async function downloadLibraryResource(id) {
  try {
    const record = await subjectLibraryRequest('readonly', 'get', id);
    if (!record?.blob) return;
    downloadBlob(record.blob, record.fileName || `${record.title}.bin`);
  } catch (error) {
    console.error('Subject library download failed:', error);
    showNotification(error.message || 'Could not download this library item.', 'error');
  }
}

async function deleteLibraryResource(id) {
  if (!window.confirm('Delete this item from your subject library?')) return;
  try {
    await subjectLibraryRequest('readwrite', 'delete', id);
    await backupLibraryAfterChange();
    await renderSubjectLibrary();
    showNotification('Library item deleted.', 'success');
  } catch (error) {
    console.error('Subject library delete failed:', error);
    showNotification(error.message || 'Could not delete this library item.', 'error');
  }
}

// ============================================================
// BROWSER FILE CONVERTER
// ============================================================
const CONVERTER_ACCEPT = {
  imagesToPdf: { accept: '.png,.jpg,.jpeg,.webp', multiple: true },
  docxToPdf: { accept: '.docx', multiple: false },
  pdfToImages: { accept: '.pdf', multiple: false },
  pdfToDocx: { accept: '.pdf', multiple: false },
};

function updateConverterAccept() {
  const mode = document.getElementById('converterMode')?.value || 'imagesToPdf';
  const input = document.getElementById('converterInput');
  if (!input) return;
  const options = CONVERTER_ACCEPT[mode] || CONVERTER_ACCEPT.imagesToPdf;
  input.accept = options.accept;
  input.multiple = options.multiple;
  input.value = '';
  const status = document.getElementById('converterStatus');
  if (status) status.textContent = '';
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function converterDependencies() {
  const jsPDF = window.jspdf?.jsPDF;
  const pdfjs = window.pdfjsLib;
  const JSZip = window.JSZip;
  if (!jsPDF || !pdfjs || !JSZip) {
    throw new Error('Converter libraries are unavailable. Check your connection and reload the page.');
  }
  pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  return { jsPDF, pdfjs, JSZip };
}

function imageToJpeg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      if (image.naturalWidth * image.naturalHeight > 32000000) {
        reject(new Error(`${file.name} is too large to convert safely.`));
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      if (!context) {
        reject(new Error('Could not prepare the selected image.'));
        return;
      }
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.92), width: canvas.width, height: canvas.height });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not read ${file.name} as an image.`));
    };
    image.src = url;
  });
}

async function convertImagesToPdf(files, jsPDF) {
  let pdf;
  for (const file of files) {
    const image = await imageToJpeg(file);
    const orientation = image.width > image.height ? 'landscape' : 'portrait';
    if (!pdf) {
      pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
    } else {
      pdf.addPage('a4', orientation);
    }
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 8;
    const scale = Math.min((pageWidth - margin * 2) / image.width, (pageHeight - margin * 2) / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    pdf.addImage(image.dataUrl, 'JPEG', (pageWidth - width) / 2, (pageHeight - height) / 2, width, height);
  }
  return pdf.output('blob');
}

async function readDocxText(file, JSZip) {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const documentXml = await zip.file('word/document.xml')?.async('text');
  if (!documentXml) throw new Error('This DOCX file does not contain a readable document body.');
  const xml = new DOMParser().parseFromString(documentXml, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('This DOCX file is malformed.');
  return Array.from(xml.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'p'))
    .map(paragraph => Array.from(paragraph.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 't'))
      .map(node => node.textContent || '').join(''))
    .join('\n')
    .trim();
}

async function pdfDocument(file, pdfjs) {
  return pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
}

async function readPdfText(file, pdfjs) {
  const document = await pdfDocument(file, pdfjs);
  const pages = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map(item => item.str || '').join(' ').trim());
  }
  return pages.join('\n\n').trim();
}

function xmlEscape(value) {
  return String(value).replace(/[<>&"']/g, character => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  })[character]);
}

async function textToDocx(text, JSZip) {
  const zip = new JSZip();
  const paragraphs = (text || 'No readable text was found.')
    .split(/\r?\n/)
    .map(line => `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r></w:p>`)
    .join('');
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.folder('_rels').file('.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.folder('word').file('document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

async function textToPdf(text, jsPDF) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 14;
  const lineHeight = 5;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  let y = margin;
  pdf.setFontSize(10);
  for (const paragraph of (text || 'No readable text was found.').split(/\r?\n/)) {
    const wrapped = paragraph ? pdf.splitTextToSize(paragraph, pageWidth - margin * 2) : [''];
    for (const line of wrapped) {
      if (y > pageHeight - margin) {
        pdf.addPage();
        y = margin;
      }
      if (line) pdf.text(line, margin, y);
      y += lineHeight;
    }
  }
  return pdf.output('blob');
}

async function convertPdfToImages(file, pdfjs, JSZip) {
  const pdfDocumentProxy = await pdfDocument(file, pdfjs);
  const zip = new JSZip();
  const baseName = file.name.replace(/\.pdf$/i, '') || 'document';
  for (let pageNumber = 1; pageNumber <= pdfDocumentProxy.numPages; pageNumber++) {
    const page = await pdfDocumentProxy.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not render a PDF page.');
    await page.render({ canvasContext: context, viewport }).promise;
    const imageBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not encode a PDF page image.')), 'image/png');
    });
    zip.file(`${baseName}-page-${String(pageNumber).padStart(3, '0')}.png`, imageBlob);
  }
  return zip.generateAsync({ type: 'blob' });
}

async function convertSelectedFiles() {
  const mode = document.getElementById('converterMode').value;
  const input = document.getElementById('converterInput');
  const button = document.getElementById('convertButton');
  const status = document.getElementById('converterStatus');
  const files = Array.from(input.files || []);
  if (!files.length) {
    showNotification('Choose a file to convert first.', 'warning');
    return;
  }
  if (files.some(file => file.size > 30 * 1024 * 1024)) {
    showNotification('Converter files must be 30 MB or smaller.', 'warning');
    return;
  }

  button.disabled = true;
  status.textContent = 'Converting in your browser…';
  try {
    const { jsPDF, pdfjs, JSZip } = converterDependencies();
    let result;
    let filename;
    if (mode === 'imagesToPdf') {
      if (files.some(file => !/\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('Choose PNG, JPG, or WEBP images.');
      result = await convertImagesToPdf(files, jsPDF);
      filename = 'images.pdf';
    } else if (mode === 'docxToPdf') {
      if (!/\.docx$/i.test(files[0].name)) throw new Error('Choose a DOCX document.');
      const text = await readDocxText(files[0], JSZip);
      if (!text) throw new Error('No readable text was found in the DOCX file.');
      result = await textToPdf(text, jsPDF);
      filename = files[0].name.replace(/\.docx$/i, '.pdf');
    } else if (mode === 'pdfToImages') {
      if (!/\.pdf$/i.test(files[0].name)) throw new Error('Choose a PDF document.');
      result = await convertPdfToImages(files[0], pdfjs, JSZip);
      filename = files[0].name.replace(/\.pdf$/i, '') + '-images.zip';
    } else if (mode === 'pdfToDocx') {
      if (!/\.pdf$/i.test(files[0].name)) throw new Error('Choose a PDF document.');
      const text = await readPdfText(files[0], pdfjs);
      if (!text) throw new Error('No selectable text was found in the PDF.');
      result = await textToDocx(text, JSZip);
      filename = files[0].name.replace(/\.pdf$/i, '.docx');
    } else {
      throw new Error('Choose a supported conversion type.');
    }
    downloadBlob(result, filename);
    status.textContent = `Downloaded ${filename}.`;
  } catch (error) {
    console.error('File conversion failed:', error);
    status.textContent = error.message || 'The file could not be converted.';
    showNotification(error.message || 'The file could not be converted.', 'error');
  } finally {
    button.disabled = false;
  }
}


// Polished chat composer interactions: autosize, Enter-to-send, and prompt chips.
(function initStudyChatUX() {
  const setup = () => {
    const input = document.getElementById('libraryChatInput');
    const messages = document.getElementById('libraryChatMessages');
    if (!input || input.dataset.uxReady) return;
    input.dataset.uxReady = 'true';
    const resize = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 160)}px`; };
    input.addEventListener('input', resize);
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        input.closest('form')?.requestSubmit();
      }
    });
    messages?.addEventListener('click', event => {
      const chip = event.target.closest('[data-chat-prompt]');
      if (!chip) return;
      input.value = chip.dataset.chatPrompt || '';
      resize();
      input.focus();
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup, { once: true });
  else setup();
})();
