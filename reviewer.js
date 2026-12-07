// ============================================================
// ACADHUB REVIEWER GENERATION MODULE
// Handles: file upload, text input, AI generation,
//          saving to library, and all UI animations/feedback
// ============================================================

// ============================================================
// STATE TRACKING
// ============================================================
let reviewInProgress = false;
let currentGeneratedData = null;
let xpAwardedThisSession = 0;

// ============================================================
// UI ELEMENT REFERENCES (populated on init)
// ============================================================
const el = {
  // Generate pane
  generatePane: null,
  backToGeneratorBtn: null,
  
  // Step 1: Input
  studyNotes: null,
  charCount: null,
  wordCount: null,
  inputTextMethod: null,
  inputFileMethod: null,
  fileListContainer: null,
  clearFilesBtn: null,
  fileInput: null,
  fileDropZone: null,
  fileNameDisplay: null,
  
  // Step 2: Configure
  flashcardSlider: null,
  numFlashcards: null,
  flashcardCountDisplay: null,
  useTrueFalse: null,
  useIdentification: null,
  useEnumeration: null,
  useMultipleChoice: null,
  numTrueFalse: null,
  numIdentification: null,
  numEnumeration: null,
  numMultipleChoice: null,
  accuracyInfo: null,
  submitBtn: null,
  quickSummarizeBtn: null,
  previewSummaryBox: null,
  previewSummaryList: null,
  
  // Action bar
  studyPlanCard: null,
  dueEmpty: null,
  dueContent: null,
  studyPlanSubline: null,
  dueCaughtUp: null,
  
  // Results
  resultsContainer: null,
  generationQuality: null,
  sectionSummary: null,
  sectionFlashcards: null,
  sectionQuiz: null,
  saveAsNoteBtn: null,
  shareReviewerBtn: null,
  saveToLibraryBtn: null,
  recallQuizBtn: null,
  resultsNav: null,
  
  // Overlays
  studyModeOverlay: null,
  studyCompleteOverlay: null,
  recallModeOverlay: null,
  recallCompleteOverlay: null,
  mcqStudyOverlay: null,
  mcqCompleteOverlay: null,
  
  // Notifications
  notificationContainer: null,
  
  // Loading states
  skeletonContainer: null,
  
  // Credits/usage
  usageHint: null,
  headerCredits: null,
  headerCreditsCount: null,
};

// ============================================================
// INITIALIZE - called when the reviewer view loads
// ============================================================
function initReviewerModule() {
  // Cache all important elements
  cacheElements();
  
  // Set up event listeners
  setupEventListeners();
  
  console.log('📝 Reviewer generation module initialized');
}

// ============================================================
// CACHE DOM ELEMENTS
// ============================================================
function cacheElements() {
  el.generatePane = document.getElementById('reviewerGeneratePane');
  el.backToGeneratorBtn = document.getElementById('backToGeneratorBtn');
  
  // Step 1
  el.studyNotes = document.getElementById('studyNotes');
  el.charCount = document.getElementById('charCount');
  el.wordCount = document.getElementById('wordCount');
  el.inputTextMethod = document.getElementById('inputTextMethod');
  el.inputFileMethod = document.getElementById('inputFileMethod');
  el.fileListContainer = document.getElementById('fileListContainer');
  el.clearFilesBtn = document.getElementById('clearFilesBtn');
  el.fileInput = document.getElementById('fileInput');
  el.fileDropZone = document.getElementById('fileDropZone');
  el.fileNameDisplay = document.getElementById('fileNameDisplay');
  
  // Step 2
  el.flashcardSlider = document.getElementById('flashcardSlider');
  el.numFlashcards = document.getElementById('numFlashcards');
  el.flashcardCountDisplay = document.getElementById('flashcardCountDisplay');
  el.useTrueFalse = document.getElementById('useTrueFalse');
  el.useIdentification = document.getElementById('useIdentification');
  el.useEnumeration = document.getElementById('useEnumeration');
  el.useMultipleChoice = document.getElementById('useMultipleChoice');
  el.numTrueFalse = document.getElementById('numTrueFalse');
  el.numIdentification = document.getElementById('numIdentification');
  el.numEnumeration = document.getElementById('numEnumeration');
  el.numMultipleChoice = document.getElementById('numMultipleChoice');
  el.accuracyInfo = document.getElementById('accuracyInfo');
  el.submitBtn = document.getElementById('submitBtn');
  el.quickSummarizeBtn = document.getElementById('quickSummarizeBtn');
  el.previewSummaryBox = document.getElementById('previewSummaryBox');
  el.previewSummaryList = document.getElementById('previewSummaryList');
  
  // Action bar
  el.studyPlanCard = document.getElementById('studyPlanCard');
  el.dueEmpty = document.getElementById('dueEmpty');
  el.dueContent = document.getElementById('dueContent');
  el.studyPlanSubline = document.getElementById('studyPlanSubline');
  el.dueCaughtUp = document.getElementById('dueCaughtUp');
  
  // Results
  el.resultsContainer = document.getElementById('resultsContainer');
  el.generationQuality = document.getElementById('generationQuality');
  el.sectionSummary = document.getElementById('sectionSummary');
  el.sectionFlashcards = document.getElementById('sectionFlashcards');
  el.sectionQuiz = document.getElementById('sectionQuiz');
  el.saveAsNoteBtn = document.getElementById('saveAsNoteBtn');
  el.shareReviewerBtn = document.getElementById('shareReviewerBtn');
  el.saveToLibraryBtn = document.getElementById('saveToLibraryBtn');
  el.recallQuizBtn = document.getElementById('recallQuizBtn');
  el.resultsNav = document.getElementById('resultsNav');
  
  // Overlays
  el.studyModeOverlay = document.getElementById('studyModeOverlay');
  el.studyCompleteOverlay = document.getElementById('studyCompleteOverlay');
  el.recallModeOverlay = document.getElementById('recallModeOverlay');
  el.recallCompleteOverlay = document.getElementById('recallCompleteOverlay');
  el.mcqStudyOverlay = document.getElementById('mcqStudyOverlay');
  el.mcqCompleteOverlay = document.getElementById('mcqCompleteOverlay');
  
  // Notification container
  el.notificationContainer = document.getElementById('libraryUploadProgress') 
    ? document.getElementById('libraryUploadProgress') 
    : document.createElement('div');
  
  // Loading states
  el.skeletonContainer = document.getElementById('skeletonContainer');
  
  // Usage hint
  el.usageHint = document.getElementById('usageHint');
  
  // Header credits
  el.headerCredits = document.getElementById('headerCredits');
  el.headerCreditsCount = document.getElementById('headerCreditsCount');
}

// ============================================================
// EVENT LISTENERS SETUP
// ============================================================
function setupEventListeners() {
  // Back to generator
  if (el.backToGeneratorBtn) {
    el.backToGeneratorBtn.addEventListener('click', exitSavedView);
  }
  
  // Step 1: Text input
  if (el.studyNotes) {
    el.studyNotes.addEventListener('input', updateCounter);
  }
  
  // Step 1: File upload
  if (el.fileInput) {
    el.fileInput.addEventListener('change', (e) => updateFileName(e, 'reviewer'));
  }
  
  if (el.fileDropZone) {
    el.fileDropZone.addEventListener('click', () => el.fileInput.click());
  }
  
  if (el.clearFilesBtn) {
    el.clearFilesBtn.addEventListener('click', () => clearSelectedFiles('reviewer'));
  }
  
  // Step 2: Flashcard slider
  if (el.flashcardSlider) {
    el.flashcardSlider.addEventListener('input', (e) => {
      updateFlashcardCount(e.target.value);
    });
  }
  
  // Step 2: Quiz pills
  document.querySelectorAll('.quiz-pill').forEach(pill => {
    pill.addEventListener('click', (e) => {
      if (e.target.closest('label')) return; // Don't toggle if clicking input
      pill.classList.toggle('active');
    });
  });
  
  // Action bar buttons
  if (el.submitBtn) {
    el.submitBtn.addEventListener('click', handleGenerate);
  }
  
  if (el.quickSummarizeBtn) {
    el.quickSummarizeBtn.addEventListener('click', quickSummarize);
  }
  
  // Save / Share buttons from results
  if (el.saveAsNoteBtn) {
    el.saveAsNoteBtn.addEventListener('click', openSaveAsNote);
  }
  if (el.shareReviewerBtn) {
    el.shareReviewerBtn.addEventListener('click', openShareModal);
  }
  if (el.saveToLibraryBtn) {
    el.saveToLibraryBtn.addEventListener('click', saveToLibrary);
  }
  if (el.recallQuizBtn) {
    el.recallQuizBtn.addEventListener('click', openRecallStudyMode);
  }
  
  // Overlay close buttons / escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!el.studyModeOverlay.classList.contains('hidden')) exitStudyMode();
      if (!el.studyCompleteOverlay.classList.contains('hidden')) exitStudyMode();
      if (!el.recallModeOverlay.classList.contains('hidden')) exitRecallStudyMode();
      if (!el.recallCompleteOverlay.classList.contains('hidden')) exitRecallStudyMode();
      if (!el.mcqStudyOverlay.classList.contains('hidden')) exitMcqStudyMode();
      if (!el.mcqCompleteOverlay.classList.contains('hidden')) exitMcqStudyMode();
    }
  });
}

// ============================================================
// STEP 1: INPUT HANDLERS
// ============================================================

// Update character/word counter
function updateCounter() {
  if (!el.studyNotes || !el.charCount || !el.wordCount) return;
  
  const text = el.studyNotes.value;
  const chars = text.length;
  const words = text.trim().split(/\s+/).filter(w => w.length > 0).length;
  
  el.charCount.textContent = `${chars} characters`;
  el.wordCount.textContent = `~${words} words`;
}

// Switch between text and file input methods
function switchInputMethod(method, triggeredBy = null) {
  const fromFile = method === 'file';
  
  // Toggle visibility
  if (el.inputTextMethod) el.inputTextMethod.classList.toggle('hidden', fromFile);
  if (el.inputFileMethod) el.inputFileMethod.classList.toggle('hidden', !fromFile);
  
  // Update tabs
  const textBtn = document.querySelector('.input-method-tabs button:first-child');
  const fileBtn = document.querySelector('.input-method-tabs button:last-child');
  
  if (textBtn && fileBtn) {
    textBtn.classList.toggle('active', !fromFile);
    textBtn.classList.toggle('inactive', fromFile);
    fileBtn.classList.toggle('active', fromFile);
    fileBtn.classList.toggle('inactive', !fromFile);
  }
  
  // File method: reset/clear
  if (fromFile) {
    if (el.fileListContainer) el.fileListContainer.classList.add('hidden');
    if (el.clearFilesBtn) el.clearFilesBtn.classList.add('hidden');
    if (el.fileNameDisplay) el.fileNameDisplay.textContent = 'Drop files or click to browse';
    if (el.fileInput) {
      el.fileInput.value = '';
      el.fileInput.disabled = false;
    }
  }
}

// Handle file selection
function updateFileName(fileInput, pane = 'reviewer') {
  const files = fileInput.files;
  const fileNameDisplay = document.getElementById('fileNameDisplay');
  const fileListContainer = document.getElementById('fileListContainer');
  const clearFilesBtn = document.getElementById('clearFilesBtn');
  
  if (!files || files.length === 0) return;
  
  // Show file list
  if (fileListContainer) {
    el.fileListContainer.classList.remove('hidden');
  }
  if (clearFilesBtn) {
    el.clearFilesBtn.classList.remove('hidden');
  }
  
  // Display selected file names
  if (fileNameDisplay) {
    if (files.length === 1) {
      el.fileNameDisplay.textContent = `Selected: ${files[0].name}`;
    } else {
      el.fileNameDisplay.textContent = `Selected: ${files.length} files`;
    }
  }
  
  // Show preview of extracted text (simplified)
  if (el.studyNotes) {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target.result;
      el.studyNotes.value += `\n\n--- Extracted from ${files[0].name} ---\n\n` + text;
      updateCounter();
    };
    reader.readAsText(files[0]);
  }
  
  // Hide file drop zone visual
  if (el.fileDropZone) {
    el.fileDropZone.classList.add('hidden');
  }
}

// Clear all selected files
function clearSelectedFiles(pane = 'reviewer') {
  const fileInput = document.getElementById('fileInput');
  const fileListContainer = document.getElementById('fileListContainer');
  const clearFilesBtn = document.getElementById('clearFilesBtn');
  const fileNameDisplay = document.getElementById('fileNameDisplay');
  const fileDropZone = document.getElementById('fileDropZone');
  
  if (fileInput) {
    fileInput.value = '';
    fileInput.disabled = false;
  }
  if (fileListContainer) fileListContainer.classList.add('hidden');
  if (clearFilesBtn) clearFilesBtn.classList.add('hidden');
  if (fileNameDisplay) fileNameDisplay.textContent = 'Drop files or click to browse';
  if (fileDropZone) fileDropZone.classList.remove('hidden');
}

// ============================================================
// STEP 2: CONFIGURE HANDLERS
// ============================================================

// Update flashcard count display
function updateFlashcardCount(value) {
  if (!el.flashcardCountDisplay || !el.numFlashcards) return;
  el.flashcardCountDisplay.textContent = value;
  el.numFlashcards.value = value;
}

// Toggle quiz pill active state
function toggleQuizPillClass(pillElement) {
  if (!pillElement) return;
  pillElement.classList.toggle('active');
}

// Update summary line when quiz type changes
function updateSummaryLine() {
  // Recalculate based on checked pills
  const checked = document.querySelectorAll('.quiz-pill.active input:checked');
  let totals = { tf: 0, id: 0, en: 0, mc: 0 };
  
  checked.forEach(input => {
    const label = input.closest('.quiz-pill')?.querySelector('.flex-1')?.textContent || '';
    if (label.includes('True / False') || label.includes('True/False')) totals.tf++;
    else if (label.includes('Identification')) totals.id++;
    else if (label.includes('Enumeration')) totals.en++;
    else if (label.includes('Multiple Choice')) totals.mc++;
  });
  
  // Update input values visibility
  [el.numTrueFalse, el.numIdentification, el.numEnumeration, el.numMultipleChoice].forEach(input => {
    if (input) input.style.display = input.value > 0 ? 'inline-block' : 'none';
  });
}

// ============================================================
// MAIN GENERATE HANDLER
// ============================================================
async function handleGenerate() {
  // Prevent double-generation
  if (reviewInProgress) {
    showNotification('Generation already in progress...', 'warning');
    return;
  }
  
  // Gather input content
  let content = '';
  if (el.studyNotes) {
    content = el.studyNotes.value.trim();
  }
  
  if (!content) {
    showNotification('Please add some notes first.', 'warning');
    if (el.studyNotes) el.studyNotes.focus();
    return;
  }
  
  // Gather configuration
  const config = {
    numFlashcards: parseInt(el.numFlashcards?.value || '10'),
    useTrueFalse: el.useTrueFalse?.checked,
    useIdentification: el.useIdentification?.checked,
    useEnumeration: el.useEnumeration?.checked,
    useMultipleChoice: el.useMultipleChoice?.checked,
    numTrueFalse: parseInt(el.numTrueFalse?.value || '3'),
    numIdentification: parseInt(el.numIdentification?.value || '3'),
    numEnumeration: parseInt(el.numEnumeration?.value || '2'),
    numMultipleChoice: parseInt(el.numMultipleChoice?.value || '3'),
  };
  
  // Show loading state
  reviewInProgress = true;
  
  // Update UI
  if (el.submitBtn) {
    el.submitBtn.disabled = true;
    el.submitBtn.innerHTML = '<i class="fa-solid fa-spinner animate-spin mr-2"></i>Generating...';
  }
  if (el.previewSummaryBox) el.previewSummaryBox.classList.add('hidden');
  
  try {
    // Build FormData matching the backend contract (notes / quiz_types / num_flashcards)
    const formData = new FormData();
    formData.append('notes', content);
    const quizTypes = {
      truefalse: config.useTrueFalse ? (config.numTrueFalse || 0) : 0,
      identification: config.useIdentification ? (config.numIdentification || 0) : 0,
      enumeration: config.useEnumeration ? (config.numEnumeration || 0) : 0,
      multiplechoice: config.useMultipleChoice ? (config.numMultipleChoice || 0) : 0,
    };
    formData.append('quiz_types', JSON.stringify(quizTypes));
    formData.append('num_flashcards', String(config.numFlashcards || 10));

    // Call the API to generate reviewer
    const result = await apiCall(API_ENDPOINTS.generateAI, { formData });

    
    currentGeneratedData = result;
    
    // Show preview animations
    showGenerationPreview(result);
    
    // Update results UI
    renderResults(result);
    
    // Award XP
    awardXpForGeneration(result);
    
  } catch (error) {
    console.error('Generation error:', error);
    // Show the specific error message from the API
    let errorMsg = 'Generation failed. Please try again.';
    if (error && error.message) {
      errorMsg = error.message;
    }
    showNotification(errorMsg, 'error');
  } finally {
    reviewInProgress = false;
    if (el.submitBtn) {
      el.submitBtn.disabled = false;
      el.submitBtn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i>Generate';
    }
  }
}

// ============================================================
// GENERATION PREVIEW WITH ANIMATIONS
// ============================================================
function showGenerationPreview(result) {
  if (!result) return;
  
  // Summary preview animation
  if (el.previewSummaryBox && el.previewSummaryList) {
    el.previewSummaryBox.classList.remove('hidden');
    
    const summaryItems = [];
    
    // Extract key concepts from result
    if (result.summary && result.summary.length > 0) {
      result.summary.slice(0, 5).forEach((concept, i) => {
        summaryItems.push(`<li class="opacity-80">${i + 1}. ${concept}</li>`);
      });
    }
    
    if (summaryItems.length === 0) {
      summaryItems.push('<li class="opacity-80">Key concepts will appear here</li>');
    }
    
    el.previewSummaryList.innerHTML = summaryItems.join('');
    
    // Animate the preview sliding in
    el.previewSummaryBox.style.opacity = '0';
    el.previewSummaryBox.style.transform = 'translateY(-10px)';
    
    setTimeout(() => {
      el.previewSummaryBox.style.transition = 'opacity .3s ease, transform .3s ease';
      el.previewSummaryBox.style.opacity = '1';
      el.previewSummaryBox.style.transform = 'translateY(0)';
    }, 100);
  }
  
  // Flashcard count animation
  if (el.sectionFlashcards) {
    // Add subtle pulse effect to flashcards section
    el.sectionFlashcards.style.transition = 'background-color .3s ease';
    el.sectionFlashcards.style.backgroundColor = 'var(--card)';
  }
  
  // Quiz section fade-in
  if (el.sectionQuiz) {
    el.sectionQuiz.style.opacity = '0';
    setTimeout(() => {
      el.sectionQuiz.style.transition = 'opacity .4s ease';
      el.sectionQuiz.style.opacity = '1';
    }, 200);
  }
  
  // XP bar animation in mockup style
  if (el.resultsContainer) {
    // Create XP bar animation
    const xpEarned = result.quality?.score || 0;
    const xpBar = document.createElement('div');
    xpBar.className = 'xp-bar';
    xpBar.innerHTML = `
      <i style="width:${xpEarned}%"></i>
      <div class="xp-labels">
        <span>0 XP</span>
        <span>Lv 2 · ${xpEarned} XP</span>
      </div>
    `;
    
    // Insert before results nav or at top
    const resultsNav = el.resultsContainer.querySelector('#resultsNav');
    if (resultsNav) {
      resultsNav.parentNode.insertBefore(xpBar, resultsNav);
    } else {
      el.resultsContainer.insertBefore(xpBar, el.resultsContainer.firstChild);
    }
  }
}

// ============================================================
// RENDER RESULTS SECTIONS
// ============================================================
function renderResults(result) {
  if (!result) return;
  
  // Render summary section
  if (el.sectionSummary && result.summary) {
    renderSummary(result.summary);
  }
  
  // Render flashcards section
  if (el.sectionFlashcards && result.flashcards) {
    renderFlashcards(result.flashcards);
  }
  
  // Render quiz section
  if (el.sectionQuiz && result.quiz) {
    renderQuiz(result.quiz);
  }
  
  // Update quality badge
  if (el.generationQuality && result.quality) {
    const score = result.quality.score || 0;
    el.generationQuality.textContent = `Generation quality: ${score}% (source and answer consistency)`;
    el.generationQuality.style.opacity = '1';
  }
}

// Render key concepts summary
function renderSummary(summaryItems) {
  if (!el.sectionSummary || !el.sectionSummary.querySelector('ul')) return;
  
  const list = el.sectionSummary.querySelector('ul');
  const items = summaryItems.slice(0, 8).map((item, i) => `<li>${i + 1}. ${item}</li>`).join('');
  list.innerHTML = items || '<li>No key concepts generated</li>';
}

// Render flashcards grid
function renderFlashcards(flashcards) {
  if (!el.flashcardGrid) return;
  
  const cardsPerRow = 2;
  const totalCards = Math.min(flashcards.length, 20); // Show max 20
  const rows = Math.ceil(totalCards / cardsPerRow);
  
  let html = '';
  for (let i = 0; i < totalCards; i++) {
    const fc = flashcards[i];
    html += `
      <div class="flashcard-item glass-card p-3 rounded-xl mb-2 hover:bg-white/5 transition">
        <p class="font-medium text-sm">${fc.front || `Card ${i + 1}`}</p>
        <p class="text-xs opacity-60 line-clamp-1">${fc.back || ''}</p>
      </div>
    `;
  }
  
  // Show "load more" if there are more cards
  if (flashcards.length > totalCards) {
    html += `
      <button class="w-full mt-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold transition btn-hover" onclick="loadMoreFlashcards()">
        <i class="fa-solid fa-chevron-down mr-1"></i> Show more flashcards
      </button>
    `;
  }
  
  el.flashcardGrid.innerHTML = html;
}

// Render practice quiz
function renderQuiz(quiz) {
  if (!el.quizContainer) return;
  
  const mcqSection = quiz.multipleChoice || [];
  if (mcqSection.length === 0) return;
  
  let html = '';
  mcqSection.slice(0, 3).forEach((q, i) => {
    const options = q.options || [];
    const correct = q.correct !== undefined ? q.correct : 0;
    
    html += `
      <div class="quiz-item glass-card p-4 mb-3">
        <p class="font-semibold text-sm mb-2">${i + 1}. ${q.question || 'Question'}</p>
        <div class="quiz-options">
          ${options.map((opt, j) => `
            <label class="quiz-option flex items-center gap-2 px-3 py-1 rounded border border-transparent hover:bg-indigo-100/20 transition">
              <input type="radio" name="mcq${i}" value="${j}" class="radio-invisible">
              <span>${String.fromCharCode(65 + j)}. ${opt}</span>
            </label>
          `).join('')}
        </div>
      </div>
    `;
  });
  
  el.quizContainer.innerHTML = html;
}

// ============================================================
// XP AWARD SYSTEM
// ============================================================
function awardXpForGeneration(result) {
  if (!result) return 0;
  
  const baseXp = 10; // Base XP for generating
  const qualityXp = Math.round((result.quality?.score || 0) * 0.5); // Bonus based on quality score
  const totalXp = baseXp + qualityXp;
  
  // Add XP silently (no notification for generation XP)
  addXp(totalXp, { silent: true });
  
  xpAwardedThisSession = totalXp;
  
  // Update home dashboard progress
  renderHomeDashboard();
  
  return totalXp;
}

// ============================================================
// QUICK SUMMARIZE
// ============================================================
function quickSummarize() {
  if (!el.studyNotes) return;
  
  const content = el.studyNotes.value.trim();
  if (!content) {
    showNotification('Please add notes first.', 'warning');
    return;
  }
  
  // Show loading state
  if (el.quickSummarizeBtn) {
    el.quickSummarizeBtn.disabled = true;
    el.quickSummarizeBtn.innerHTML = '<i class="fa-solid fa-spinner animate-spin mr-2"></i>Summarizing...';
  }
  
  // Save current notes state for later
  lastQuickSummary = content;
  
  // Call API for quick summary using existing /api/summary endpoint
  apiCall(API_ENDPOINTS.summary, {
    json: { content }
  }).then(result => {
    // Show preview
    showQuickSummaryPreview(result);
    
    // Save to library option
    if (el.saveToLibraryBtn) {
      el.saveToLibraryBtn.classList.remove('hidden');
    }
  }).catch(err => {
    console.error('Quick summarize error:', err);
    
    // Provide helpful error messages
    if (err.message && err.message.includes('offline')) {
      showNotification('You are offline. AI features need internet connection.', 'warning');
    } else if (err.message && err.message.includes('credits')) {
      showNotification('Out of credits. Please buy more to generate summaries.', 'warning');
    } else if (err.message && err.message.includes('402')) {
      showNotification('Out of AI credits. Please contact admin to top up.', 'warning');
    } else {
      showNotification('Failed to generate summary. Please try again.', 'error');
    }
  }).finally(() => {
    if (el.quickSummarizeBtn) {
      el.quickSummarizeBtn.disabled = false;
      el.quickSummarizeBtn.innerHTML = '<i class="fa-solid fa-bolt text-amber-400"></i>';
    }
  });
}

// Show quick summary preview
function showQuickSummaryPreview(result) {
  if (!result || !el.previewSummaryList) return;
  
  const bullets = result.summary || ['No summary generated'];
  const items = bullets.slice(0, 5).map((b, i) => `<li>${i + 1}. ${b}</li>`).join('');
  
  el.previewSummaryList.innerHTML = items || '<li>Summary generated</li>';
  el.previewSummaryBox.classList.remove('hidden');
  
  // Animate in
  el.previewSummaryBox.style.opacity = '0';
  el.previewSummaryBox.style.transform = 'translateY(-10px)';
  
  setTimeout(() => {
    el.previewSummaryBox.style.transition = 'opacity .3s ease, transform .3s ease';
    el.previewSummaryBox.style.opacity = '1';
    el.previewSummaryBox.style.transform = 'translateY(0)';
  }, 100);
}

// ============================================================
// SAVE TO LIBRARY
// ============================================================
function saveToLibrary() {
  if (!currentGeneratedData) return;
  
  // Show saving animation
  showNotification('Saving reviewer to library...', 'info');
  
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const newItem = {
    id: generateId(),
    title: `Reviewer ${new Date().toLocaleDateString()}`,
    subject: null,
    data: currentGeneratedData,
    date: new Date().toISOString()
  };
  
  saved.push(newItem);
  safeLocalStorageSet('acadhub_saved', saved);
  
  // Animate the save action
  if (el.saveToLibraryBtn) {
    el.saveToLibraryBtn.innerHTML = '<i class="fa-solid fa-bookmark mr-2"></i>Saved!';
    setTimeout(() => {
      el.saveToLibraryBtn.innerHTML = '<i class="fa-solid fa-bookmark mr-2"></i>Save to Library';
    }, 1500);
  }
  
  // Refresh UI
  renderSavedList();
  renderHomeDashboard();
  
  showNotification('Reviewer saved to library!', 'success');
}

// ============================================================
// UTILITY: SHOW NOTIFICATION (uses existing core.js showNotification)
// ============================================================
// This module uses the existing showNotification from core.js (line 451)
// to maintain consistency across the app. Just call window.showNotification(message, type)
// from anywhere in this module, or use the global function directly.

// ============================================================
// LOAD MORE FLASHCARDS
// ============================================================
function loadMoreFlashcards() {
  // This would typically fetch more from the results
  // For now, just show a message
  showNotification('More flashcards loading...', 'info');
}

// ============================================================
// EXPORT INITIALIZER
// ============================================================
// This should be called after the DOM is ready
if (typeof initializeApp === 'function') {
  // Initialize after app boots up
  setTimeout(initReviewerModule, 500);
} else {
  initReviewerModule();
}