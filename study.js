// ============================================================
// ACADHUB SUITE - PART 2 of 3: STUDY ENGINE
// (flashcard/recall render, quiz, save-to-library helpers,
//  Test My Limits, Calendar)
// LOAD ORDER: load after acadhub-core.js, before acadhub-app.js
// ============================================================

// ============================================================
// FLASHCARD STUDY MODE
// ============================================================
let studyQueue = [];
let studyOriginalQueue = [];
let studyIndex = 0;
let studyRevealed = false;
let studyRatings = {};
let studySessionStats = { easy: 0, hard: 0, forgot: 0 };
let studyShuffled = false;
let studyTouchStartX = 0;
let studyTouchStartY = 0;
let studyKbBound = false;

function flashcardKey(card) {
  // New cards (with _answerFirst) → term lives in `back`
  // Legacy cards (no marker) → term lives in `front`
  // Either way we return the term, so ratings stay keyed by the same string.
  const rawTerm = card._answerFirst ?
    (card.back || card.term || '') :
    (card.front || card.term || '');
  return String(rawTerm).trim().toLowerCase();
}


function getFlashcardRatings() {
  return safeLocalStorageGet('acadhub_flashcard_ratings', {});
}
function setFlashcardRatings(map) {
  safeLocalStorageSet('acadhub_flashcard_ratings', map);
}

function openStudyMode() {
  const flashcards = (currentResults && currentResults.flashcards) || [];
  if (!flashcards.length) {
    showNotification('No flashcards to study.', 'warning');
    return;
  }

  studyQueue = flashcards.map((c, i) => ({
    index: i,
    front: c.front,
    back: c.back,
    key: flashcardKey(c)
  }));
  studyOriginalQueue = [...studyQueue];

  const opts = getStudyOptions();
  if (opts.shuffle) studyQueue = shuffleArray(studyQueue);

  studyIndex = 0;
  studyRevealed = false;
  studySessionStats = { easy: 0, hard: 0, forgot: 0 };
  studyShuffled = !!opts.shuffle;

  const shuffleBtn = document.getElementById('studyShuffleBtn');
  if (shuffleBtn) shuffleBtn.classList.toggle('active', studyShuffled);

  syncStudyOptionsUI();

  document.getElementById('studyModeOverlay').classList.remove('hidden');
  document.getElementById('studyCompleteOverlay').classList.add('hidden');
  document.body.style.overflow = 'hidden';

  bindStudyKeyboard();
  bindStudySwipe();
  renderStudyCard();
}

function exitStudyMode() {
  // NEW: restore previous reviewer state if we were in a Due Queue session
  if (dueReviewMode) {
    dueReviewMode = false;
    dueReviewSubjectMap = {};
    if (__preDueResults !== undefined) {
      currentResults = __preDueResults;
      __preDueResults = undefined;
    } else {
      currentResults = null;
    }
    setTimeout(renderHomeDashboard, 50);
  }
  
  document.getElementById('studyModeOverlay').classList.add('hidden');
  document.getElementById('studyCompleteOverlay').classList.add('hidden');
  document.getElementById('studyOptionsPanel').classList.add('hidden');
  document.body.style.overflow = '';

  const flashcards = (currentResults && currentResults.flashcards) || [];
  if (flashcards.length) renderFlashcards(flashcards);
}

function renderStudyCard() {
  if (!studyQueue.length || studyIndex >= studyQueue.length) {
    showStudyComplete();
    return;
  }

  const card = studyQueue[studyIndex];
  document.getElementById('studyTerm').textContent = card.front;
  document.getElementById('studyDefinition').textContent = card.back;
  document.getElementById('studyCurrent').textContent = studyIndex + 1;
  document.getElementById('studyTotal').textContent = studyQueue.length;

  const divider = document.getElementById('studyDivider');
  const hint = document.getElementById('studyHint');
  const unrevealed = document.getElementById('studyUnrevealedActions');
  const revealed = document.getElementById('studyRevealedActions');

  if (studyRevealed) {
    divider.classList.remove('hidden');
    hint.textContent = 'Rate how you did';
    unrevealed.classList.add('hidden');
    revealed.classList.remove('hidden');
  } else {
    divider.classList.add('hidden');
    hint.textContent = 'Tap to reveal';
    unrevealed.classList.remove('hidden');
    revealed.classList.add('hidden');
  }

  const progressPct = Math.round((studyIndex / studyQueue.length) * 100);
  document.getElementById('studyProgressFill').style.width = progressPct + '%';
}

function flipStudyCard() {
  SoundEngine.play('flip');
  studyRevealed = !studyRevealed;
  renderStudyCard();
}

function studyNext() {
  if (studyIndex < studyQueue.length - 1) {
    studyIndex++;
    studyRevealed = false;
    renderStudyCard();
  } else {
    showStudyComplete();
  }
}

function studyPrev() {
  if (studyIndex > 0) {
    studyIndex--;
    studyRevealed = false;
    renderStudyCard();
  }
}

function rateStudyCard(rating) {
  const card = studyQueue[studyIndex];
  if (!card) return;

  // ✅ Always advance the SRS — the mastery bar and the Home due-queue
  //    both depend on this. Subject is taken from the current due-session
  //    map if available, otherwise from the currently open deck.
  if (card.key) {
    const subj = dueReviewMode
      ? (dueReviewSubjectMap[card.key] || null)
      : ((currentResults && currentResults.subject) || null);
    scheduleNext(card.key, rating, subj);
  }
  
  studyRatings = getFlashcardRatings();
  studyRatings[card.key] = rating;
  setFlashcardRatings(studyRatings);
  
studySessionStats[rating]++;

// XP: +2 per rated card (silent — session XP fires on completion)
addXp(XP_REWARDS.flashcard, { silent: true });

// Play rating sound
const ratingSound = {
  easy: 'rateEasy',
  hard: 'rateHard',
  forgot: 'rateForgot'
}[rating];
if (ratingSound) SoundEngine.play(ratingSound);


  
  const cardEl = document.getElementById('studyCard');
  cardEl.classList.add('swipe-left');
  setTimeout(() => {
    cardEl.classList.remove('swipe-left');

    const opts = getStudyOptions();

    studyQueue.splice(studyIndex, 1);

    if (rating === 'forgot' && opts.repeat) {
      const pos = Math.min(studyIndex + 3, studyQueue.length);
      studyQueue.splice(pos, 0, card);
    } else if (rating === 'hard' && opts.repeat) {
      const pos = Math.min(studyIndex + 6, studyQueue.length);
      studyQueue.splice(pos, 0, card);
    }

    if (studyIndex >= studyQueue.length) studyIndex = Math.max(0, studyQueue.length - 1);

    studyRevealed = false;

    if (!studyQueue.length) {
      showStudyComplete();
    } else {
      renderStudyCard();
    }
  }, 220);
}

function skipStudyCard() {
  const card = studyQueue.splice(studyIndex, 1)[0];
  studyQueue.push(card);
  if (studyIndex >= studyQueue.length) studyIndex = 0;
  studyRevealed = false;
  renderStudyCard();
}

function showStudyComplete() {
  const easy = studySessionStats.easy;
  const hard = studySessionStats.hard;
  const forgot = studySessionStats.forgot;

  document.getElementById('studySummaryEasy').textContent = easy;
  document.getElementById('studySummaryHard').textContent = hard;
  document.getElementById('studySummaryForgot').textContent = forgot;
  document.getElementById('studyMissedCount').textContent = hard + forgot;

  const missedBtn = document.getElementById('studyReviewMissedBtn');
missedBtn.style.display = (hard + forgot > 0) ? 'block' : 'none';

// XP: +10 session bonus (only if at least one card was rated)
if (easy + hard + forgot > 0) {
  addXp(XP_REWARDS.session);
  SoundEngine.play('complete');
}

document.getElementById('studyCompleteOverlay').classList.remove('hidden');
}

function studyReviewMissed() {
  const missedKeys = Object.keys(studyRatings).filter(k =>
    studyRatings[k] === 'forgot' || studyRatings[k] === 'hard'
  );

  const flashcards = (currentResults && currentResults.flashcards) || [];
  studyQueue = flashcards
    .map((c, i) => ({ index: i, front: c.front, back: c.back, key: flashcardKey(c) }))
    .filter(c => missedKeys.includes(c.key));

  if (!studyQueue.length) {
    showNotification('No missed cards to review.', 'info');
    return;
  }

  studyIndex = 0;
  studyRevealed = false;
  studySessionStats = { easy: 0, hard: 0, forgot: 0 };
  document.getElementById('studyCompleteOverlay').classList.add('hidden');
  renderStudyCard();
}

function restartStudySession() {
  const flashcards = (currentResults && currentResults.flashcards) || [];
  studyQueue = flashcards.map((c, i) => ({ index: i, front: c.front, back: c.back, key: flashcardKey(c) }));
  if (studyShuffled) studyQueue = shuffleArray(studyQueue);
  studyIndex = 0;
  studyRevealed = false;
  studySessionStats = { easy: 0, hard: 0, forgot: 0 };
  document.getElementById('studyCompleteOverlay').classList.add('hidden');
  renderStudyCard();
}

function resetStudySession() {
  studyQueue = [...studyOriginalQueue];
  if (studyShuffled) studyQueue = shuffleArray(studyQueue);
  studyIndex = 0;
  studyRevealed = false;
  studySessionStats = { easy: 0, hard: 0, forgot: 0 };
  document.getElementById('studyOptionsPanel').classList.add('hidden');
  document.getElementById('studyCompleteOverlay').classList.add('hidden');
  renderStudyCard();
  showNotification('Session reset.', 'info');
}

function toggleStudyShuffle() {
  studyShuffled = !studyShuffled;
  const btn = document.getElementById('studyShuffleBtn');
  btn.classList.toggle('active', studyShuffled);

  const optShuffle = document.getElementById('optShuffle');
  if (optShuffle) optShuffle.checked = studyShuffled;

  const opts = getStudyOptions();
  opts.shuffle = studyShuffled;
  setStudyOptions(opts);

  if (studyShuffled) {
    studyQueue = shuffleArray(studyQueue);
    studyIndex = 0;
    studyRevealed = false;
    renderStudyCard();
  }
}

function toggleStudyOptions() {
  const panel = document.getElementById('studyOptionsPanel');
  panel.classList.toggle('hidden');
}

function getStudyOptions() {
  return safeLocalStorageGet('acadhub_study_options', {
    shuffle: false,
    repeat: true,
    hideTerm: false,
    kbHints: true
  });
}

function setStudyOptions(opts) {
  safeLocalStorageSet('acadhub_study_options', opts);
}

function syncStudyOptionsUI() {
  const opts = getStudyOptions();
  const s = document.getElementById('optShuffle');
  const r = document.getElementById('optRepeat');
  const h = document.getElementById('optHideTerm');
  const k = document.getElementById('optKbHints');
  if (s) s.checked = !!opts.shuffle;
  if (r) r.checked = opts.repeat !== false;
  if (h) h.checked = !!opts.hideTerm;
  if (k) k.checked = opts.kbHints !== false;
}

function applyStudyOptions() {
  const opts = {
    shuffle: document.getElementById('optShuffle').checked,
    repeat: document.getElementById('optRepeat').checked,
    hideTerm: document.getElementById('optHideTerm').checked,
    kbHints: document.getElementById('optKbHints').checked,
  };
  setStudyOptions(opts);

  if (opts.shuffle !== studyShuffled) {
    studyShuffled = opts.shuffle;
    document.getElementById('studyShuffleBtn').classList.toggle('active', studyShuffled);
    studyQueue = shuffleArray(studyQueue);
    studyIndex = 0;
    renderStudyCard();
  }
}

function bindStudyKeyboard() {
  if (studyKbBound) return;
  studyKbBound = true;
  document.addEventListener('keydown', (e) => {
    const overlay = document.getElementById('studyModeOverlay');
    if (!overlay || overlay.classList.contains('hidden')) return;

    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      flipStudyCard();
    } else if (e.key === 'ArrowLeft') {
      studyPrev();
    } else if (e.key === 'ArrowRight') {
      studyNext();
    } else if (e.key === 'Escape') {
      exitStudyMode();
    } else if (studyRevealed && e.key === '1') {
      rateStudyCard('forgot');
    } else if (studyRevealed && e.key === '2') {
      rateStudyCard('hard');
    } else if (studyRevealed && e.key === '3') {
      rateStudyCard('easy');
    }
  });
}

function bindStudySwipe() {
  const area = document.getElementById('studyCardArea');
  if (!area || area.dataset.swipeBound) return;
  area.dataset.swipeBound = 'true';

  area.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    studyTouchStartX = t.screenX;
    studyTouchStartY = t.screenY;
  }, { passive: true });

  area.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    const dx = t.screenX - studyTouchStartX;
    const dy = t.screenY - studyTouchStartY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (absX < 60 || absX < absY) return;

    if (dx > 0) {
      studyPrev();
    } else {
      if (studyRevealed) skipStudyCard();
      else studyNext();
    }
  }, { passive: true });
}
  
// TRANSFORM BACKEND RESPONSE
function transformBackendResponse(backendData) {
  const summary = backendData.summary || [];
  
  const flashcards = (backendData.flashcards || []).map(card => ({
  front: card.definition || card.back || 'Description',
  back: card.term || card.front || 'Answer',
  _answerFirst: true // marker: this card uses the new order
}));

  const quiz = {
    trueFalse: [],
    identification: [],
    multipleChoice: [],
    fillBlank: [],
    enumeration: []
  };

  (backendData.quiz || []).forEach(question => {
    const questionText = String(question.question || 'Question').replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/?p\s*>/gi, '').trim();
    switch (question.type) {
      case 'truefalse':
        quiz.trueFalse.push({
          question: questionText.replace(/^True or False: ["']?|["']?$/g, ''),
          answer: question.answer === true || String(question.answer).toLowerCase() === 'true'
        });
        break;
      case 'identification':
        quiz.identification.push({
          question: questionText,
          answer: String(question.answer || 'Unknown')
        });
        break;
      case 'multiplechoice':
      case 'multiple-choice':
      case 'mcq':
      case 'what':
      case 'who':
      case 'where':
      case 'when':
        quiz.multipleChoice.push({
          question: questionText,
          options: Array.isArray(question.options) ? question.options : [],
          correct: (question.options || []).findIndex(option => String(option).trim().toLowerCase() === String(question.answer || '').trim().toLowerCase())
        });
        break;
      case 'enumeration':
        quiz.enumeration.push({
          question: questionText,
          answer: String(question.answer || 'Unknown')
        });
        break;
    }
  });

  return {
    summary,
    flashcards,
    quiz,
    quality: backendData.quality || null,
    provider: backendData._provider || null,
  };
}

// RENDER FUNCTIONS
function renderSummary(summary) {
  const list = document.getElementById('summaryList');
  list.innerHTML = '';

  if (!summary || summary.length === 0) {
    list.innerHTML = '<li class="text-sm opacity-50">No summary available.</li>';
    return;
  }

  summary.forEach((point, index) => {
    const li = document.createElement('li');
    li.className = 'rq-concept reveal-item';
    li.style.animationDelay = (index * 0.06) + 's';
    li.innerHTML = `<span class="rq-concept-num">${index + 1}</span><p>${point}</p>`;
    list.appendChild(li);
  });
}

// ============================================================
// PAGINATED RENDERING (Smooth scrolling for large sets)
// ============================================================
const ITEMS_PER_PAGE = 10;

let allFlashcards = [];
let flashcardOffset = 0;
let allQuizItems = [];
let quizOffset = 0;

// ---- Flashcards ----
function renderFlashcards(flashcards) {
  allFlashcards = flashcards || [];
  flashcardOffset = 0;
  const grid = document.getElementById('flashcardGrid');
  grid.innerHTML = '';

  const studyBtn = document.getElementById('studyModeBtn');
  if (studyBtn) {
    studyBtn.classList.toggle('hidden', !allFlashcards || allFlashcards.length === 0);
  }

  if (!allFlashcards || allFlashcards.length === 0) {
    grid.innerHTML = '<p class="text-sm opacity-50 text-center col-span-full">No flashcards generated.</p>';
    const btn = document.getElementById('loadMoreFlashcardsBtn');
    if (btn) btn.classList.add('hidden');
    return;
  }

  renderFlashcardBatch();
}

function renderFlashcardBatch() {
  const grid = document.getElementById('flashcardGrid');
  const batch = allFlashcards.slice(flashcardOffset, flashcardOffset + ITEMS_PER_PAGE);
  const ratings = getFlashcardRatings();

  batch.forEach((card, index) => {
    const div = document.createElement('div');
    div.className = 'flashcard reveal-item';
    div.style.animationDelay = (index * 0.05) + 's';
    div.onclick = function() { this.classList.toggle('flipped'); };

    div.innerHTML = `
      <div class="flashcard-inner">
        <div class="flashcard-front">
          <p class="text-sm font-semibold text-center">${card.front}</p>
          <p class="text-xs text-center opacity-50 mt-2"><i class="fa-solid fa-rotate mr-1"></i>Tap to flip</p>
        </div>
        <div class="flashcard-back">
          <p class="text-sm text-center">${card.back}</p>
        </div>
      </div>
    `;

    const key = flashcardKey(card);
    const rating = ratings[key];
    if (rating) {
      const badge = document.createElement('span');
      badge.className = 'study-badge ' + rating;
      badge.textContent = rating === 'easy' ? '✓' : rating === 'hard' ? '~' : '!';
      div.appendChild(badge);
    }

    grid.appendChild(div);
  });

  flashcardOffset += batch.length;

  const btn = document.getElementById('loadMoreFlashcardsBtn');
  if (btn) {
    if (flashcardOffset >= allFlashcards.length) {
      btn.classList.add('hidden');
    } else {
      btn.classList.remove('hidden');
      btn.innerHTML = `<i class="fa-solid fa-chevron-down mr-1"></i> Show more (${allFlashcards.length - flashcardOffset} remaining)`;
    }
  }
}

function loadMoreFlashcards() {
  renderFlashcardBatch();
}
// ---- Quiz ----
const QUIZ_TYPE_META = {
  tf:   { label: 'True / False',    cls: 'rq-tag-tf' },
  id:   { label: 'Identification',  cls: 'rq-tag-id' },
  mcq:  { label: 'Multiple choice', cls: 'rq-tag-mcq' },
  enum: { label: 'Enumeration',     cls: 'rq-tag-enum' }
};
let quizFilter = 'all';
let quizStats = { total: 0, answered: 0, correct: 0 };

function getFilteredQuizItems() {
  return quizFilter === 'all' ? allQuizItems : allQuizItems.filter(i => i.type === quizFilter);
}

function renderQuiz(quiz) {
  allQuizItems = [];
  let questionNumber = 0;

  // Flatten the quiz object into a single array for pagination
  (quiz.trueFalse || []).forEach(q => allQuizItems.push({ type: 'tf', data: q, num: ++questionNumber }));
  (quiz.identification || []).forEach(q => allQuizItems.push({ type: 'id', data: q, num: ++questionNumber }));
  (quiz.multipleChoice || []).forEach(q => allQuizItems.push({ type: 'mcq', data: q, num: ++questionNumber }));
  (quiz.enumeration || []).forEach(q => allQuizItems.push({ type: 'enum', data: q, num: ++questionNumber }));

  // Auto-shuffle: fresh random order every time the quiz is shown, then renumber
  allQuizItems = shuffleArray(allQuizItems);
  allQuizItems.forEach((item, i) => { item.num = i + 1; });

  quizOffset = 0;
  quizFilter = 'all';
  quizStats = { total: allQuizItems.filter(i => i.type === 'tf' || i.type === 'mcq').length, answered: 0, correct: 0 };
  const container = document.getElementById('quizContainer');
  container.innerHTML = '';
  renderQuizFilters();
  renderQuizScore();

  if (allQuizItems.length === 0) {
    container.innerHTML = '<p class="text-sm opacity-50 text-center">No quiz questions generated.</p>';
    const btn = document.getElementById('loadMoreQuizBtn');
    if (btn) btn.classList.add('hidden');
    return;
  }

  renderQuizBatch();
}

function renderQuizFilters() {
  const wrap = document.getElementById('quizFilters');
  if (!wrap) return;
  const counts = {};
  allQuizItems.forEach(i => { counts[i.type] = (counts[i.type] || 0) + 1; });
  const types = Object.keys(QUIZ_TYPE_META).filter(t => counts[t]);
  if (types.length < 2) { wrap.innerHTML = ''; return; }
  const chip = (key, label, n) =>
    `<button type="button" class="rq-chip${quizFilter === key ? ' active' : ''}" onclick="setQuizFilter('${key}')">${label}<span>${n}</span></button>`;
  wrap.innerHTML = chip('all', 'All', allQuizItems.length) +
    types.map(t => chip(t, QUIZ_TYPE_META[t].label, counts[t])).join('');
}

function setQuizFilter(type) {
  quizFilter = type;
  quizOffset = 0;
  document.getElementById('quizContainer').innerHTML = '';
  renderQuizFilters();
  renderQuizBatch();
}

function renderQuizScore() {
  const box = document.getElementById('quizScore');
  if (!box) return;
  if (!quizStats.total) { box.classList.add('hidden'); return; }
  const pct = Math.round((quizStats.answered / quizStats.total) * 100);
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="rq-score-top">
      <span>Answered <strong>${quizStats.answered}</strong>/${quizStats.total}</span>
      <span class="rq-score-correct"><i class="fa-solid fa-check"></i> ${quizStats.correct} correct</span>
    </div>
    <div class="rq-score-bar"><div style="width:${pct}%"></div></div>`;
}

function renderQuizBatch() {
  const container = document.getElementById('quizContainer');
  const list = getFilteredQuizItems();
  const batch = list.slice(quizOffset, quizOffset + ITEMS_PER_PAGE);

  batch.forEach((item, index) => {
    const q = item.data;
    const meta = QUIZ_TYPE_META[item.type];
    const div = document.createElement('div');
    div.className = 'rq-q reveal-item';
    div.style.animationDelay = (index * 0.04) + 's';

    let body = '';
    if (item.type === 'tf') {
      body = `
        <div class="rq-tf">
          <button class="rq-opt" onclick="checkAnswer(this, ${q.answer}, true)"><i class="fa-solid fa-check"></i>True</button>
          <button class="rq-opt" onclick="checkAnswer(this, ${q.answer}, false)"><i class="fa-solid fa-xmark"></i>False</button>
        </div>`;
    } else if (item.type === 'id' || item.type === 'enum') {
      body = `
        <button class="rq-reveal" onclick="revealAnswer(this)"><i class="fa-solid fa-eye"></i>Show answer</button>
        <div class="rq-answer hidden"><span>Answer</span>${q.answer}</div>`;
    } else if (item.type === 'mcq') {
      body = '<div class="rq-options">' + (q.options || []).map((option, optIndex) => `
        <button class="rq-opt" onclick="checkMCQAnswer(this, ${q.correct}, ${optIndex})">
          <b>${String.fromCharCode(65 + optIndex)}</b><span>${option}</span>
        </button>`).join('') + '</div>';
    }

    div.innerHTML = `
      <div class="rq-q-head">
        <span class="rq-q-num">${item.num}</span>
        <span class="rq-tag ${meta.cls}">${meta.label}</span>
      </div>
      <p class="rq-q-text">${q.question}</p>
      ${body}`;

    // Delete button (tap twice to confirm)
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'rq-q-del';
    delBtn.title = 'Delete question';
    delBtn.setAttribute('aria-label', 'Delete question');
    delBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
    delBtn.onclick = () => confirmDeleteQuizQuestion(delBtn, item);
    const head = div.querySelector('.rq-q-head');
    if (head) head.appendChild(delBtn);
    item.el = div;

    container.appendChild(div);
  });

  quizOffset += batch.length;
  updateQuizLoadMoreBtn();
}

function updateQuizLoadMoreBtn() {
  const list = getFilteredQuizItems();
  const btn = document.getElementById('loadMoreQuizBtn');
  if (!btn) return;
  if (quizOffset >= list.length) {
    btn.classList.add('hidden');
  } else {
    btn.classList.remove('hidden');
    btn.innerHTML = `<i class="fa-solid fa-chevron-down"></i> Show more (${list.length - quizOffset} remaining)`;
  }
}

function loadMoreQuiz() {
  renderQuizBatch();
}

// ---- Delete quiz questions ----
const QUIZ_TYPE_KEY = { tf: 'trueFalse', id: 'identification', mcq: 'multipleChoice', enum: 'enumeration' };
// Set when the results on screen came from a saved library item, so deletions can be saved back.
let savedViewItemId = null;
let savedViewResults = null;

function registerSavedView(itemId) {
  savedViewItemId = itemId || null;
  savedViewResults = itemId ? currentResults : null;
}

function confirmDeleteQuizQuestion(btn, item) {
  // First tap arms the button, second tap (within 3s) deletes
  if (btn.dataset.armed === '1') {
    clearTimeout(btn._armTimer);
    deleteQuizQuestion(item);
    return;
  }
  btn.dataset.armed = '1';
  btn.classList.add('armed');
  btn.innerHTML = '<i class="fa-solid fa-trash-can"></i><span>Tap again to delete</span>';
  btn._armTimer = setTimeout(() => {
    btn.dataset.armed = '0';
    btn.classList.remove('armed');
    btn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
  }, 3000);
}

function deleteQuizQuestion(item) {
  const idx = allQuizItems.indexOf(item);
  if (idx === -1) return;
  const el = item.el || null;

  // Keep the score honest: remove this question from the totals
  if (el && (item.type === 'tf' || item.type === 'mcq')) {
    quizStats.total = Math.max(0, quizStats.total - 1);
    if (el.querySelector('.rq-opt:disabled')) {
      quizStats.answered = Math.max(0, quizStats.answered - 1);
      if (!el.querySelector('.rq-opt.wrong')) quizStats.correct = Math.max(0, quizStats.correct - 1);
    }
  }

  // Remove from the working list and from the data that gets saved/shared
  allQuizItems.splice(idx, 1);
  const bucket = currentResults && currentResults.quiz && currentResults.quiz[QUIZ_TYPE_KEY[item.type]];
  if (Array.isArray(bucket)) {
    let at = bucket.indexOf(item.data);
    if (at === -1) at = bucket.findIndex(q => q && q.question === item.data.question);
    if (at !== -1) bucket.splice(at, 1);
  }

  // Drop it from the MCQ miss bank so it can't resurface in study mode
  if (item.type === 'mcq') {
    try {
      if (typeof getMcqBank === 'function' && typeof setMcqBank === 'function' && typeof mcqKeyFor === 'function') {
        const bank = getMcqBank();
        const key = mcqKeyFor(item.data.question);
        if (bank && key in bank) { delete bank[key]; setMcqBank(bank); }
      }
    } catch (e) { /* non-critical */ }
  }

  // Remove from the screen
  if (el) {
    quizOffset = Math.max(0, quizOffset - 1);
    el.style.transition = 'opacity .18s ease, transform .18s ease';
    el.style.opacity = '0';
    el.style.transform = 'scale(.97)';
    setTimeout(() => el.remove(), 180);
  }

  // Renumber everything that is still showing
  allQuizItems.forEach((it, i) => {
    it.num = i + 1;
    const numEl = it.el && it.el.querySelector('.rq-q-num');
    if (numEl) numEl.textContent = it.num;
  });

  // If the active filter just ran out of questions, fall back to "All"
  const container = document.getElementById('quizContainer');
  if (quizFilter !== 'all' && !allQuizItems.some(i => i.type === quizFilter)) {
    quizFilter = 'all';
    quizOffset = 0;
    if (container) container.innerHTML = '';
    renderQuizFilters();
    renderQuizScore();
    if (allQuizItems.length) renderQuizBatch();
  } else {
    renderQuizFilters();
    renderQuizScore();
    updateQuizLoadMoreBtn();
  }

  if (allQuizItems.length === 0 && container) {
    setTimeout(() => {
      container.innerHTML = '<p class="text-sm opacity-50 text-center">No quiz questions left.</p>';
    }, 190);
    const more = document.getElementById('loadMoreQuizBtn');
    if (more) more.classList.add('hidden');
  }

  if (typeof updateResultsNavCounts === 'function') updateResultsNavCounts();
  persistSavedQuizChanges();
  showNotification('Question deleted.', 'success');
}

// If this reviewer was opened from the library, save the deletion back to it (local + cloud)
function persistSavedQuizChanges() {
  if (!savedViewItemId || !currentResults || currentResults !== savedViewResults) return;
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const entry = Array.isArray(saved) ? saved.find(it => it && it.id === savedViewItemId) : null;
  if (!entry || !entry.data) return;
  entry.data.quiz = currentResults.quiz;
  safeLocalStorageSet('acadhub_saved', saved);

  if (typeof firebaseAvailable !== 'undefined' && firebaseAvailable && auth && auth.currentUser && db) {
    db.collection('users').doc(auth.currentUser.uid)
      .collection('library').doc(entry.id)
      .set(entry, { merge: true })
      .catch(err => {
        console.warn('Could not sync deleted question to cloud:', err);
        showNotification('Deleted locally, but cloud sync failed.', 'warning');
      });
  }
  if (typeof renderSavedList === 'function') renderSavedList();
}

// QUIZ INTERACTION
function recordQuizAnswer(isCorrect) {
  quizStats.answered++;
  if (isCorrect) quizStats.correct++;
  renderQuizScore();
}

function checkAnswer(btn, correctAnswer, userAnswer) {
  const buttons = btn.parentElement.querySelectorAll('.rq-opt');
  buttons.forEach(b => { b.disabled = true; });
  const isCorrect = userAnswer === correctAnswer;
  btn.classList.add(isCorrect ? 'correct' : 'wrong');
  if (!isCorrect) {
    const right = buttons[correctAnswer ? 0 : 1];
    if (right) right.classList.add('correct');
  }
  recordQuizAnswer(isCorrect);
}

function checkMCQAnswer(btn, correctIndex, userIndex) {
  const buttons = btn.parentElement.querySelectorAll('.rq-opt');
  buttons.forEach((b, index) => {
    b.disabled = true;
    if (index === correctIndex) b.classList.add('correct');
    else if (index === userIndex) b.classList.add('wrong');
  });
  const isCorrect = userIndex === correctIndex;
  // Feed the long-term miss bank so wrong answers resurface in MCQ study
  try {
    const qEl = btn.closest('.rq-q') && btn.closest('.rq-q').querySelector('.rq-q-text');
    if (qEl && typeof recordMcqBankResult === 'function') {
      recordMcqBankResult(mcqKeyFor(qEl.textContent), isCorrect);
      if (typeof updateMcqCta === 'function') updateMcqCta();
    }
  } catch (e) { /* non-critical */ }
  recordQuizAnswer(isCorrect);
}

function revealAnswer(btn) {
  const answerEl = btn.nextElementSibling;
  if (answerEl) answerEl.classList.remove('hidden');
  btn.classList.add('hidden');
}

// ============================================================
// SAVE TO LIBRARY
// ============================================================
// ============================================================
// SAVE TO LIBRARY (shared helper)
// ============================================================
async function persistLibraryItem(title, data) {
  const saveItem = {
    id: generateId(),
    title,
    date: new Date().toISOString(),
    visibility: 'private',
    data
  };

  const saved = safeLocalStorageGet('acadhub_saved', []);
  saved.unshift(saveItem);
  const savedOk = safeLocalStorageSet('acadhub_saved', saved);

  if (!savedOk) {
  showNotification('Could not save — local storage is full. Try deleting old reviewers.', 'error');
  return false;
}

// XP: +5 for saving a reviewer
addXp(XP_REWARDS.saveReviewer);

if (firebaseAvailable && auth && auth.currentUser) {
    try {
      await db.collection('users').doc(auth.currentUser.uid).collection('library').doc(saveItem.id).set(saveItem);
    } catch (err) {
      console.error('Error saving to Firebase:', err);
      showNotification('Saved locally, but cloud sync failed.', 'warning');
      renderSavedList();
      return true;
    }
  }

  showNotification('Saved to library!', 'success');
  renderSavedList();
  return true;
}


async function persistLibraryItemWithMeta(title, data, meta = {}) {
  const saveItem = {
    id: generateId(),
    title,
    date: new Date().toISOString(),
    author: meta.author || null,
    subject: meta.subject || null,
    visibility: 'private',
    data,
  };
  
  const saved = safeLocalStorageGet('acadhub_saved', []);
  saved.unshift(saveItem);
const ok = safeLocalStorageSet('acadhub_saved', saved);
if (!ok) {
  showNotification('Could not save — local storage is full.', 'error');
  return false;
}

// XP: +5 for saving a reviewer
addXp(XP_REWARDS.saveReviewer);

if (firebaseAvailable && auth && auth.currentUser) {
    try {
      await db.collection('users').doc(auth.currentUser.uid)
        .collection('library').doc(saveItem.id).set(saveItem);
    } catch (err) {
      console.error('Cloud save failed:', err);
      showNotification('Saved locally, but cloud sync failed.', 'warning');
      renderSavedList();
      return true;
    }
  }
  
  showNotification('Saved to library!', 'success');
  renderSavedList();
  return true;
}

async function saveToLibrary() {
  if (!currentResults) {
    showNotification('No results to save.', 'warning');
    return;
  }
  
  const subject = currentResults.subject || null;
  
  const titleParts = [];
  if (currentResults.term) titleParts.push(currentResults.term);
  if (currentResults.semester) titleParts.push(currentResults.semester);
  if (currentResults.schoolYear) titleParts.push(currentResults.schoolYear);
  
  const autoTitle = titleParts.length ?
    `${subject ? subject.name + ' — ' : ''}${titleParts.join(' · ')}` :
    'Reviewer ' + new Date().toLocaleDateString();
  
  const ok = await persistLibraryItemWithMeta(autoTitle, currentResults, { subject });
  if (ok) renderSavedList();
}


// TEST MY LIMITS
function setDifficulty(difficulty) {
  testDifficulty = difficulty;

  ['easy', 'medium', 'hard'].forEach(d => {
    const btn = document.getElementById('diff' + d.charAt(0).toUpperCase() + d.slice(1));
    if (btn) {
      btn.classList.remove('bg-indigo-600');
      btn.classList.add('bg-white/10');
    }
  });

  const selectedBtn = document.getElementById('diff' + difficulty.charAt(0).toUpperCase() + difficulty.slice(1));
  if (selectedBtn) {
    selectedBtn.classList.remove('bg-white/10');
    selectedBtn.classList.add('bg-indigo-600');
  }
}

async function startTest() {
  const notes = document.getElementById('testNotes').value.trim();
  const selectedFiles = fileStore.test;
  const hasFile = selectedFiles.length > 0;

  
  if (!notes && !hasFile) {
    showNotification('Please paste notes or upload a document.', 'warning');
    return;
  }

  // Gate AI test generation behind sign-in
  requireAuth('Sign in to generate your test.', () => {
    runStartTest();
  });
}

async function runStartTest() {
  const notes = document.getElementById('testNotes').value.trim();
  const selectedFiles = fileStore.test;
  const hasFile = selectedFiles.length > 0;

  if (!notes && !hasFile) {
    showNotification('Please paste notes or upload a document.', 'warning');
    return;
  }

  testDifficulty = getAdaptiveDifficulty();
  const formData = new FormData();
if (notes) formData.append('notes', notes);
if (hasFile) {
  selectedFiles.forEach(f => formData.append('file', f, f.name));
}
  formData.append('difficulty', testDifficulty);
  formData.append('use_internet', document.getElementById('useTestInternet').checked);
  formData.append('question_count', Math.max(1, Math.min(30, Number(document.getElementById('testQuestionCount').value) || 8)));
  formData.append('topic', document.getElementById('testTopic').value.trim());
  formData.append('question_types', JSON.stringify(
    [...document.querySelectorAll('input[name="testType"]:checked')].map(input => input.value)
  ));

  const startBtn = document.getElementById('startTestBtn');
  const originalText = startBtn.innerHTML;
  startBtn.disabled = true;
  startBtn.innerHTML = '<i class="fa-solid fa-spinner animate-spin mr-2"></i>Generating...';

  try {
    const result = await apiCall(API_ENDPOINTS.generateTest, { formData });
    updateUsageHintFromResponse(result);

    testQuestions = (result.questions || []).map(q => {
      const options = q.options || [];
      let correctIndex = options.indexOf(q.answer);
      const type = String(q.type || 'multiplechoice').toLowerCase();
      
      if (type === 'truefalse') {
        return {
          question: String(q.question || '').replace(/^True or False: ["']?|["']?$/g, ''),
          options: ['True', 'False'],
          correct: String(q.answer).toLowerCase() === 'true' ? 0 : 1,
          correctAnswer: String(q.answer),
          userAnswer: null,
          isCorrect: false,
          type,
          explanation: q.explanation || '',
          topic: q.topic || document.getElementById('testTopic').value.trim()
        };
      }
      
      return {
        question: String(q.question || 'Question'),
        options: options,
        correct: correctIndex,
        correctAnswer: q.answer,
        acceptableAnswers: q.acceptable_answers || [],
        pairs: q.pairs || [],
        userAnswer: null,
        isCorrect: false,
        type,
        explanation: q.explanation || '',
        topic: q.topic || document.getElementById('testTopic').value.trim()
      };
    });

    if (testQuestions.length === 0) {
      throw new Error('Could not generate questions. Please add more notes.');
    }

    currentQuestionIndex = 0;
    testScore = 0;
    testMode = 'standard';
    testPaused = false;
    testElapsedSeconds = 0;
    testQuestionTimes = [];
    loadTestHistory();
    clearSavedTestAttempt();

    document.getElementById('startTestBtn').classList.add('hidden');
    document.getElementById('testQuizContainer').classList.remove('hidden');
    document.getElementById('testResultsContainer').classList.add('hidden');
    document.getElementById('reviewContainer').classList.add('hidden');

    showTestQuestion();

  } catch (err) {
    console.error('Error starting test:', err);
    showNotification(err.message || 'Error generating test questions.', 'error');
  } finally {
    startBtn.disabled = false;
    startBtn.innerHTML = originalText;
  }
}

function showTestQuestion() {
  const question = testQuestions[currentQuestionIndex];
  const questionText = document.getElementById('testQuestionText');
  const optionsContainer = document.getElementById('testOptionsContainer');
  const counter = document.getElementById('questionCounter');

  counter.textContent = 'Question ' + (currentQuestionIndex + 1) + ' / ' + testQuestions.length;
  questionText.textContent = question.question;
  optionsContainer.innerHTML = '';
  testQuestionStartedAt = Date.now();
  startTestTimer();

  if (question.options && question.options.length > 0) {
    question.options.forEach((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'quiz-option w-full text-left px-4 py-3 bg-white/10 rounded-lg text-sm mt-2';
      button.textContent = String.fromCharCode(65 + index) + '. ' + option;
      button.setAttribute('aria-label', `Answer ${String.fromCharCode(65 + index)}: ${option}`);
      button.onclick = () => answerTestQuestion(index);
      optionsContainer.appendChild(button);
    });
  } else if (question.type === 'matching' && Array.isArray(question.pairs)) {
    question.pairs.forEach((pair, index) => {
      const row = document.createElement('label');
      row.className = 'flex items-center gap-2 text-sm';
      row.textContent = `${pair.left}:`;
      const select = document.createElement('select');
      select.className = 'flex-1 px-3 py-3 bg-white/10 rounded-lg';
      select.dataset.matchIndex = index;
      select.setAttribute('aria-label', `Match for ${pair.left}`);
      select.innerHTML = '<option value="">Choose a match</option>' +
        question.pairs.map(item => `<option value="${escapeHtml(item.right)}">${escapeHtml(item.right)}</option>`).join('');
      row.appendChild(select);
      optionsContainer.appendChild(row);
    });
    const submitBtn = document.createElement('button');
    submitBtn.className = 'quiz-option w-full text-left px-4 py-3 bg-indigo-600 rounded-lg text-sm mt-2';
    submitBtn.textContent = 'Submit Answer';
    submitBtn.onclick = () => answerTestQuestion(
      [...optionsContainer.querySelectorAll('select')].map(select => select.value)
    );
    optionsContainer.appendChild(submitBtn);
  } else {
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Type your answer...';
    input.className = 'w-full px-4 py-3 bg-white/10 border border-white/10 rounded-lg text-sm mt-2';
    input.id = 'testAnswerInput';
    input.setAttribute('aria-label', 'Type your answer');
    optionsContainer.appendChild(input);
    
    const submitBtn = document.createElement('button');
    submitBtn.className = 'quiz-option w-full text-left px-4 py-3 bg-indigo-600 rounded-lg text-sm mt-2';
    submitBtn.textContent = 'Submit Answer';
    submitBtn.onclick = () => {
      const userAnswer = document.getElementById('testAnswerInput').value;
      answerTestQuestion(userAnswer);
    };
    optionsContainer.appendChild(submitBtn);

    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') submitBtn.click();
    });
  }

  document.getElementById('nextTestBtn').classList.add('hidden');
  const submitBtn = document.getElementById('submitTestBtn');
  if (submitBtn) submitBtn.classList.remove('hidden');
  bindTestKeyboard();
}

function bindTestKeyboard() {
  if (testKeyboardBound) return;
  testKeyboardBound = true;
  document.addEventListener('keydown', event => {
    const quiz = document.getElementById('testQuizContainer');
    if (!quiz || quiz.classList.contains('hidden') || testPaused) return;
    if (event.target.matches('input, textarea, select')) return;
    const question = testQuestions[currentQuestionIndex];
    if (!question) return;
    if (!question.userAnswer && question.options?.length && /^[1-9]$/.test(event.key)) {
      const index = Number(event.key) - 1;
      if (index < question.options.length) answerTestQuestion(index);
    } else if (event.key === 'Enter' && question.userAnswer !== null) {
      event.preventDefault();
      nextTestQuestion();
    } else if (event.key === 'Escape') {
      toggleTestPause();
    }
  });
}

function startTestTimer() {
  clearInterval(testTimer);
  const limit = TEST_TIME_LIMITS[testDifficulty] || 0;
  const display = document.getElementById('timerDisplay');
  const pauseBtn = document.getElementById('pauseTestBtn');
  if (!limit) {
    display.classList.add('hidden');
    pauseBtn.classList.add('hidden');
    return;
  }
  testSecondsRemaining = limit;
  testPaused = false;
  display.classList.remove('hidden');
  pauseBtn.classList.remove('hidden');
  updateTestTimerUI();
  testTimer = setInterval(() => {
    if (testPaused) return;
    testSecondsRemaining--;
    testElapsedSeconds++;
    updateTestTimerUI();
    if (testSecondsRemaining <= 0) {
      clearInterval(testTimer);
      answerTestQuestion(null);
    }
  }, 1000);
}

function updateTestTimerUI() {
  const display = document.getElementById('timerDisplay');
  const pauseBtn = document.getElementById('pauseTestBtn');
  if (display) display.textContent = `${testPaused ? 'Paused · ' : ''}${testSecondsRemaining}s`;
  if (pauseBtn) {
    pauseBtn.textContent = testPaused ? 'Resume' : 'Pause';
    pauseBtn.setAttribute('aria-label', testPaused ? 'Resume test' : 'Pause test');
  }
}

function toggleTestPause() {
  testPaused = !testPaused;
  updateTestTimerUI();
  const card = document.getElementById('testQuestionCard');
  if (card) card.classList.toggle('test-paused', testPaused);
}

function submitTestEarly() {
  const question = testQuestions[currentQuestionIndex];
  if (!question || question.userAnswer !== null) return;
  if (question.options?.length) {
    showNotification('Choose an answer first.', 'warning');
    return;
  }
  const input = document.getElementById('testAnswerInput');
  if (input) answerTestQuestion(input.value);
}

function answerTestQuestion(userAnswer) {
  const question = testQuestions[currentQuestionIndex];

  if (question.userAnswer !== null) return;
  const timedOut = userAnswer === null;
  if (timedOut) userAnswer = question.options?.length ? -1 : '';
  clearInterval(testTimer);
  testQuestionTimes[currentQuestionIndex] = Math.max(0, Math.round((Date.now() - testQuestionStartedAt) / 1000));
  
  if (question.options && question.options.length > 0) {
    question.userAnswer = userAnswer;
    question.isCorrect = userAnswer === question.correct;
    if (question.isCorrect) testScore++;
    
    const buttons = document.querySelectorAll('#testOptionsContainer .quiz-option');
    buttons.forEach((btn, index) => {
      btn.disabled = true;
      btn.classList.remove('bg-white/10');
      
      if (index === question.correct) {
        btn.classList.add('bg-emerald-500/20', 'text-emerald-400');
      } else if (index === userAnswer && userAnswer !== question.correct) {
        btn.classList.add('bg-rose-500/20', 'text-rose-400');
      }
    });
  } else if (question.type === 'matching') {
    question.userAnswer = Array.isArray(userAnswer) ? userAnswer : [];
    question.isCorrect = question.pairs.every((pair, index) => normalizeTestAnswer(question.userAnswer[index]) === normalizeTestAnswer(pair.right));
    if (question.isCorrect) testScore++;
    document.querySelectorAll('#testOptionsContainer select, #testOptionsContainer .quiz-option').forEach(control => {
      control.disabled = true;
    });
  } else {
    question.userAnswer = userAnswer;
    const expected = normalizeTestAnswer(question.correctAnswer);
    const accepted = [question.correctAnswer, ...(question.acceptableAnswers || [])]
      .map(normalizeTestAnswer).filter(Boolean);
    question.isCorrect = Boolean(expected) && accepted.includes(normalizeTestAnswer(userAnswer));
    if (question.isCorrect) testScore++;

    const input = document.getElementById('testAnswerInput');
    const submitBtn = document.querySelector('#testOptionsContainer .quiz-option');
    if (input) input.disabled = true;
    if (submitBtn) submitBtn.disabled = true;
  }

  const nextBtn = document.getElementById('nextTestBtn');
  nextBtn.classList.remove('hidden');
  nextBtn.textContent = (currentQuestionIndex === testQuestions.length - 1) ? 'Finish' : 'Next';
  document.getElementById('submitTestBtn')?.classList.add('hidden');
  saveTestAttempt();
}

function normalizeTestAnswer(answer) {
  return String(answer || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function saveTestAttempt() {
  if (!testQuestions.length || testMode === 'retry') return;
  safeLocalStorageSet(TEST_ATTEMPT_LS, {
    questions: testQuestions,
    currentQuestionIndex,
    testScore,
    testDifficulty,
    testElapsedSeconds,
    testQuestionTimes,
    testMode,
    savedAt: new Date().toISOString()
  });
}

function clearSavedTestAttempt() {
  try { localStorage.removeItem(TEST_ATTEMPT_LS); } catch (err) { console.warn('Could not clear test attempt:', err); }
  document.getElementById('resumeTestBtn')?.classList.add('hidden');
}

function restoreTestAttemptPrompt() {
  const attempt = safeLocalStorageGet(TEST_ATTEMPT_LS, null);
  const resumeBtn = document.getElementById('resumeTestBtn');
  if (resumeBtn) resumeBtn.classList.toggle('hidden', !attempt?.questions?.length);
}

function resumeTestAttempt() {
  const attempt = safeLocalStorageGet(TEST_ATTEMPT_LS, null);
  if (!attempt?.questions?.length) return;
  testQuestions = attempt.questions;
  currentQuestionIndex = attempt.currentQuestionIndex || 0;
  testScore = attempt.testScore || 0;
  testDifficulty = attempt.testDifficulty || 'easy';
  testElapsedSeconds = attempt.testElapsedSeconds || 0;
  testQuestionTimes = attempt.testQuestionTimes || [];
  testMode = attempt.testMode || 'standard';
  document.getElementById('startTestBtn').classList.add('hidden');
  document.getElementById('resumeTestBtn').classList.add('hidden');
  document.getElementById('testQuizContainer').classList.remove('hidden');
  document.getElementById('testResultsContainer').classList.add('hidden');
  showTestQuestion();
}

function loadTestHistory() {
  testHistory = safeLocalStorageGet(TEST_HISTORY_LS, []);
}

function saveCompletedTest({ percentage }) {
  loadTestHistory();
  const topic = document.getElementById('testTopic')?.value.trim() || 'General';
  const typeStats = {};
  testQuestions.forEach(question => {
    const key = question.type || 'multiplechoice';
    if (!typeStats[key]) typeStats[key] = { correct: 0, total: 0 };
    typeStats[key].total++;
    if (question.isCorrect) typeStats[key].correct++;
  });
  testHistory.unshift({
    date: new Date().toISOString(),
    score: testScore,
    total: testQuestions.length,
    percentage,
    difficulty: testDifficulty,
    topic,
    durationSeconds: testElapsedSeconds + testQuestionTimes.reduce((sum, time) => sum + time, 0),
    typeStats,
    weakTopics: testQuestions.filter(question => !question.isCorrect).map(question => question.topic || topic)
  });
  safeLocalStorageSet(TEST_HISTORY_LS, testHistory.slice(0, 20));
  clearSavedTestAttempt();
}

function getAdaptiveDifficulty() {
  loadTestHistory();
  const recent = testHistory.slice(0, 3);
  if (!recent.length) return testDifficulty;
  const average = recent.reduce((sum, item) => sum + item.percentage, 0) / recent.length;
  if (average >= 85 && testDifficulty !== 'hard') return testDifficulty === 'easy' ? 'medium' : 'hard';
  if (average < 55 && testDifficulty !== 'easy') return testDifficulty === 'hard' ? 'medium' : 'easy';
  return testDifficulty;
}

function retryMissedQuestions() {
  const missed = testQuestions.filter(question => !question.isCorrect);
  if (!missed.length) return;
  testQuestions = missed.map(question => ({ ...question, userAnswer: null, isCorrect: false }));
  currentQuestionIndex = 0;
  testScore = 0;
  testMode = 'retry';
  testQuestionTimes = [];
  document.getElementById('testResultsContainer').classList.add('hidden');
  document.getElementById('reviewContainer').classList.add('hidden');
  document.getElementById('testQuizContainer').classList.remove('hidden');
  showTestQuestion();
}

function toggleTestHistory() {
  const container = document.getElementById('testHistoryContainer');
  if (!container) return;
  container.classList.toggle('hidden');
  if (container.classList.contains('hidden')) return;
  loadTestHistory();
  const attempts = testHistory.length;
  const average = attempts ? Math.round(testHistory.reduce((sum, item) => sum + item.percentage, 0) / attempts) : 0;
  const weakTopics = {};
  testHistory.forEach(item => (item.weakTopics || []).forEach(topic => { weakTopics[topic] = (weakTopics[topic] || 0) + 1; }));
  const weakest = Object.entries(weakTopics).sort((a, b) => b[1] - a[1]).slice(0, 3);
  container.innerHTML = `<div class="test-history-panel">
    <p class="text-sm font-semibold">${attempts} attempt${attempts === 1 ? '' : 's'} · ${average}% average accuracy</p>
    <p class="text-xs opacity-70 mt-1">Weak topics: ${weakest.length ? weakest.map(([topic, count]) => `${escapeHtml(topic)} (${count})`).join(', ') : 'Not enough data yet'}</p>
    <div class="mt-3 space-y-2">${testHistory.slice(0, 5).map(item => `<div class="test-history-row">
      <span>${new Date(item.date).toLocaleDateString()}</span><strong>${item.percentage}%</strong><span>${escapeHtml(item.difficulty)} · ${item.durationSeconds}s</span>
    </div>`).join('')}</div>
  </div>`;
}

function nextTestQuestion() {
  if (testQuestions[currentQuestionIndex]?.userAnswer === null) return;
  currentQuestionIndex++;

  if (currentQuestionIndex < testQuestions.length) {
    showTestQuestion();
  } else {
    showTestResults();
  }
}

function showTestResults() {
  clearInterval(testTimer);
  document.getElementById('testQuizContainer').classList.add('hidden');
  document.getElementById('testResultsContainer').classList.remove('hidden');

  document.getElementById('testCorrectCount').textContent = testScore;
  document.getElementById('testTotalCount').textContent = testQuestions.length;

const percentage = Math.round((testScore / testQuestions.length) * 100);
document.getElementById('testPercentage').textContent = percentage + '% ' + getGradeMessage(percentage);

saveCompletedTest({ percentage });

// XP: +20 for completing a test
if (testQuestions.length > 0) {
  addXp(XP_REWARDS.test);
}

document.getElementById('reviewBtn').classList.remove('hidden');
document.getElementById('retryMissedBtn').classList.toggle('hidden', testQuestions.every(question => question.isCorrect));
  document.getElementById('practiceTestBtn').classList.remove('hidden');
}

function getGradeMessage(percentage) {
  if (percentage >= 90) return 'Excellent! 🎉';
  if (percentage >= 80) return 'Great job! 👏';
  if (percentage >= 70) return 'Good work! 💪';
  if (percentage >= 60) return 'Keep practicing! 📚';
  return 'Needs improvement. Don\'t give up! 🌟';
}
	
function practiceTest() {
  testQuestions = testQuestions.map(question => ({ ...question, userAnswer: null, isCorrect: false }));
  currentQuestionIndex = 0;
  testScore = 0;
  testMode = 'practice';
  testQuestionTimes = [];
  document.getElementById('testResultsContainer').classList.add('hidden');
  document.getElementById('reviewContainer').classList.add('hidden');
  document.getElementById('testQuizContainer').classList.remove('hidden');
  showTestQuestion();
}

function resetTest() {
  clearInterval(testTimer);
  clearSavedTestAttempt();
  document.getElementById('testResultsContainer').classList.add('hidden');
  document.getElementById('reviewContainer').classList.add('hidden');
  document.getElementById('startTestBtn').classList.remove('hidden');
  document.getElementById('testQuizContainer').classList.add('hidden');
  document.getElementById('testNotes').value = '';
document.getElementById('testFileInput').value = '';
clearSelectedFiles('test');

  testScore = 0;
  currentQuestionIndex = 0;
  testQuestions = [];
  testMode = 'standard';
  testQuestionTimes = [];
}

function showReview() {
  const container = document.getElementById('reviewContainer');
  container.classList.remove('hidden');
  container.innerHTML = '';

  testQuestions.forEach((question, index) => {
    const div = document.createElement('div');
    const isCorrect = question.isCorrect;
    div.className = 'review-item ' + (isCorrect ? 'correct' : 'incorrect');

    const correctAnswer = question.options
      ? question.options[question.correct]
      : question.type === 'matching'
        ? question.pairs.map(pair => pair.right).join(', ')
      : question.correctAnswer || 'N/A';
    const userAnswer = question.options
      ? question.options[question.userAnswer] || 'No answer'
      : question.userAnswer || 'No answer';

    div.innerHTML = `
      <p class="text-sm font-semibold">${index + 1}. ${question.question}</p>
      <p class="text-xs mt-1">
        <span class="text-emerald-400">Correct: ${correctAnswer}</span>
        ${!isCorrect ? `<br><span class="text-rose-400">Your answer: ${userAnswer}</span>` : ''}
        ${question.explanation ? `<br><span class="opacity-70">Why: ${escapeHtml(question.explanation)}</span>` : ''}
      </p>
    `;

    container.appendChild(div);
  });
}

// ============================================================
// CALENDAR — TYPES, VIEW MODE, FILTERS
// ============================================================
const DEADLINE_TYPES = {
  exam:       { label: 'Exam',       icon: 'fa-file-pen',        color: '#ef4444' },
  quiz:       { label: 'Quiz',       icon: 'fa-circle-question', color: '#f59e0b' },
  assignment: { label: 'Assignment', icon: 'fa-clipboard-check', color: '#3b82f6' },
  project:    { label: 'Project',    icon: 'fa-diagram-project', color: '#8b5cf6' },
  reading:    { label: 'Reading',    icon: 'fa-book',            color: '#06b6d4' },
  personal:   { label: 'Personal',   icon: 'fa-user',            color: '#64748b' },
};

let currentCalendarView = 'month';   // 'month' | 'agenda'
let currentTypeFilter = 'all';       // 'all' | type key
let calendarPressTimer = null;
let calendarLongPressed = false;

function getDeadlineTypeInfo(typeKey) {
  if (!typeKey) return DEADLINE_TYPES.personal;
  return DEADLINE_TYPES[typeKey] || DEADLINE_TYPES.personal;
}

// Returns items that pass the current type filter
function filterDeadlinesByType(list) {
  if (currentTypeFilter === 'all') return list;
  return list.filter(d => (d.type || 'personal') === currentTypeFilter);
}

// ---- View toggle ----
function setCalendarView(view) {
  currentCalendarView = view;
  const monthBtn = document.getElementById('calendarViewMonth');
  const agendaBtn = document.getElementById('calendarViewAgenda');
  if (monthBtn) monthBtn.classList.toggle('active', view === 'month');
  if (agendaBtn) agendaBtn.classList.toggle('active', view === 'agenda');

  const monthView = document.getElementById('calendarMonthView');
  const agendaView = document.getElementById('calendarAgendaView');
  const selPanel = document.getElementById('selectedDayTasks');
  if (monthView) monthView.classList.toggle('hidden', view !== 'month');
  if (agendaView) agendaView.classList.toggle('hidden', view !== 'agenda');
  if (selPanel) selPanel.classList.toggle('hidden', view !== 'month');

  safeLocalStorageSet('acadhub_calendar_view', view);
  renderCalendar();
}

// ---- Type filter ----
function setTypeFilter(type) {
  currentTypeFilter = type;
  safeLocalStorageSet('acadhub_calendar_type_filter', type);
  renderCalendar();
}

function renderCalendarTypeFilters() {
  const container = document.getElementById('calendarTypeFilters');
  if (!container) return;

  const chips = [];
  chips.push(`
    <button class="calendar-type-filter ${currentTypeFilter === 'all' ? 'active' : ''}"
            style="--type-color: var(--accent);"
            onclick="setTypeFilter('all')">
      <i class="fa-solid fa-layer-group" style="font-size:0.65rem;"></i>All
    </button>
  `);

  Object.entries(DEADLINE_TYPES).forEach(([key, info]) => {
    chips.push(`
      <button class="calendar-type-filter ${currentTypeFilter === key ? 'active' : ''}"
              style="--type-color: ${info.color};"
              onclick="setTypeFilter('${key}')">
        <span class="calendar-type-filter-dot" style="background:${info.color};"></span>${info.label}
      </button>
    `);
  });

  container.innerHTML = chips.join('');
}

// ---- Completion toggle ----
async function toggleDeadlineComplete(id) {
  const all = getDeadlines();
  const d = all.find(x => x.id === id);
  if (!d) return;
  d.completed = !d.completed;
  d.completedAt = d.completed ? new Date().toISOString() : null;
  d.updatedAt = new Date().toISOString();
  setDeadlines(all);

  if (firebaseAvailable && auth && auth.currentUser) {
    try {
      await db.collection('users').doc(auth.currentUser.uid)
        .collection('deadlines').doc(id)
        .set({ completed: d.completed, completedAt: d.completedAt, updatedAt: d.updatedAt }, { merge: true });
    } catch (err) { console.warn('Completion sync failed:', err); }
  }

  if (navigator.vibrate) navigator.vibrate(10);
  renderCalendar();
  renderUpcomingDeadlines();
}

// ---- Quick-add: long press a day cell ----
function calendarPressStart(event, dateStr) {
  calendarLongPressed = false;
  clearTimeout(calendarPressTimer);
  calendarPressTimer = setTimeout(() => {
    calendarLongPressed = true;
    if (navigator.vibrate) navigator.vibrate(18);
    openDeadlineSheet(dateStr);
  }, 500);
}

function calendarPressEnd() {
  clearTimeout(calendarPressTimer);
}

// ---- Deadline type chips (in sheet) ----
function renderDeadlineTypeChips() {
  const container = document.getElementById('deadlineTypeChips');
  if (!container) return;

  const current = editingDeadlineType || 'personal';
  container.innerHTML = Object.entries(DEADLINE_TYPES).map(([key, info]) => `
    <button type="button"
            class="deadline-type-chip ${current === key ? 'active' : ''}"
            style="--type-color: ${info.color};"
            data-type="${key}"
            onclick="pickDeadlineType('${key}')">
      <i class="fa-solid ${info.icon}"></i>${info.label}
    </button>
  `).join('');
}

function pickDeadlineType(key) {
  editingDeadlineType = key;
  // Auto-set the color to the type's default (user can still change it after)
  const info = DEADLINE_TYPES[key];
  if (info) editingDeadlineColor = info.color;
  renderDeadlineTypeChips();
  renderDeadlineColorSwatches();
}

// ============================================================
// CALENDAR FUNCTIONS
// ============================================================
// rAF batch: multiple rapid renderCalendar() calls collapse into one paint
let _calendarRenderHandle = null;
function renderCalendar() {
  if (_calendarRenderHandle) return;
  _calendarRenderHandle = requestAnimationFrame(() => {
    _calendarRenderHandle = null;
    _renderCalendarNow();
  });
}

function _renderCalendarNow() {
  const grid = document.getElementById('calendarGrid');
  const label = document.getElementById('calendarMonthLabel');
  if (!grid || !label) return;

  renderCalendarTypeFilters();

  // Agenda view bypasses month grid
  if (currentCalendarView === 'agenda') {
    renderAgendaView();
    renderCalendarStats();
    renderCalendarUpcoming();
    return;
  }

  label.textContent = new Date(calendarYear, calendarMonth).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const firstDay = new Date(calendarYear, calendarMonth, 1).getDay();
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();

  let cells = '';
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  dayNames.forEach(d => {
    cells += `<div class="calendar-day-header">${d}</div>`;
  });

  for (let i = 0; i < firstDay; i++) {
    cells += '<div class="calendar-day empty"></div>';
  }

  const today = new Date();
  const todayStrVal = todayStr();
  const allDeadlines = filterDeadlinesByType(getDeadlines());

  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(calendarYear, calendarMonth, day);
    const dateStr = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isToday = date.toDateString() === today.toDateString();
    const isSelected = selectedCalendarDate === dateStr;

    const dayDeadlines = allDeadlines.filter(d => d.date === dateStr);
    const incomplete = dayDeadlines.filter(d => !d.completed);
    const isOverdue = dateStr < todayStrVal && incomplete.length > 0;
    const isHeavy = incomplete.length >= 3;

    // Build up to 3 color dots — completed items get muted gray
    let dotsHTML = '';
    if (dayDeadlines.length > 0) {
      const visible = dayDeadlines.slice(0, 3);
      const extra = dayDeadlines.length - visible.length;
      const dots = visible.map(d => {
        if (d.completed) return `<span class="task-dot is-done"></span>`;
        const t = getDeadlineTypeInfo(d.type);
        return `<span class="task-dot" style="background:${t.color};"></span>`;
      }).join('');
      const extraLabel = extra > 0 ? `<span class="task-count">+${extra}</span>` : '';
      dotsHTML = `<div class="task-dots">${dots}${extraLabel}</div>`;
    }

    cells += `
      <div class="calendar-day ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''} ${isOverdue ? 'overdue-day' : ''} ${isHeavy ? 'heavy-load' : ''}"
           data-date="${dateStr}"
           onclick="selectCalendarDate('${dateStr}')"
           onmousedown="calendarPressStart(event, '${dateStr}')"
           onmouseup="calendarPressEnd()"
           onmouseleave="calendarPressEnd()"
           ontouchstart="calendarPressStart(event, '${dateStr}')"
           ontouchend="calendarPressEnd()"
           ontouchmove="calendarPressEnd()">
        <span>${day}</span>
        ${dotsHTML}
      </div>
    `;
  }

  grid.innerHTML = cells;

  renderCalendarStats();
  renderCalendarUpcoming();

  if (selectedCalendarDate) {
    renderSelectedDayDeadlines(selectedCalendarDate);
  } else {
    const selectedTasks = document.getElementById('selectedDayTasks');
    if (selectedTasks) selectedTasks.innerHTML = '<p class="text-sm opacity-50">Select a date to see deadlines.</p>';
  }

  bindCalendarSwipe();
}

// ---- Agenda view: next 21 days grouped by day ----
function renderAgendaView() {
  const container = document.getElementById('calendarAgendaList');
  if (!container) return;

  const now = todayStr();
  const all = filterDeadlinesByType(getDeadlines()).filter(d => d.date);
  const horizonEnd = new Date();
  horizonEnd.setDate(horizonEnd.getDate() + 21);
  const horizonStr = localDateStr(horizonEnd);

  const upcoming = all
    .filter(d => d.date >= now && d.date <= horizonStr)
    .sort((a, b) => a.date.localeCompare(b.date));

  // Group by date
  const groups = {};
  upcoming.forEach(d => {
    if (!groups[d.date]) groups[d.date] = [];
    groups[d.date].push(d);
  });

  const sortedDates = Object.keys(groups).sort();

  if (sortedDates.length === 0) {
    container.innerHTML = `
      <div class="agenda-empty">
        <i class="fa-regular fa-circle-check text-3xl opacity-30"></i>
        <p class="text-sm opacity-60 mt-3">Nothing scheduled for the next 3 weeks</p>
        <p class="text-xs opacity-40 mt-1">Long-press any day in Month view to add a deadline</p>
      </div>
    `;
    return;
  }

  container.innerHTML = sortedDates.map(dateStr => {
    const list = groups[dateStr];
    const dateObj = new Date(dateStr + 'T00:00:00');
    const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
    const dayNum = dateObj.getDate();
    const monthName = dateObj.toLocaleDateString('en-US', { month: 'short' });
    const diff = daysBetween(now, dateStr);
    const isToday = diff === 0;
    const isTomorrow = diff === 1;
    const incompleteCount = list.filter(d => !d.completed).length;

    const dateLabel = isToday ? 'Today'
                     : isTomorrow ? 'Tomorrow'
                     : `${dayName} · ${monthName} ${dayNum}`;

    return `
      <div class="agenda-day">
        <div class="agenda-day-header">
          <span class="agenda-day-label" ${isToday ? 'style="color:var(--accent);"' : ''}>${escapeHtml(dateLabel)}</span>
          <span class="agenda-day-badge">${incompleteCount} pending</span>
        </div>
        <div class="space-y-2">
          ${list.map(d => {
            const t = getDeadlineTypeInfo(d.type);
            const countdown = formatDeadlineCountdown(d.date);
            const cardCls = d.completed ? 'deadline-card is-done' : 'deadline-card';
            return `
              <div class="${cardCls}" onclick="openDeadlineSheet(null, '${d.id}')">
                <span class="deadline-type-icon" style="background:${t.color};">
                  <i class="fa-solid ${t.icon}"></i>
                </span>
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-medium truncate">${escapeHtml(d.title || 'Deadline')}</p>
                  <div class="flex items-center gap-2 mt-0.5 flex-wrap">
                    <span class="text-[10px] font-semibold" style="color:${t.color};">${t.label}</span>
                    ${d.subject ? `<span class="text-[10px] opacity-50 truncate">· ${escapeHtml(d.subject)}</span>` : ''}
                    <span class="text-[10px] opacity-50">· ${escapeHtml(countdown)}</span>
                  </div>
                </div>
                <button class="deadline-check ${d.completed ? 'is-done' : ''}"
                        onclick="event.stopPropagation(); toggleDeadlineComplete('${d.id}')"
                        title="${d.completed ? 'Mark as not done' : 'Mark as done'}">
                  <i class="fa-solid fa-check"></i>
                </button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');
}

function selectCalendarDate(dateStr) {
  // Suppress the click event that follows a long-press
  if (calendarLongPressed) {
    calendarLongPressed = false;
    return;
  }
  selectedCalendarDate = dateStr;
  renderCalendar();
}

function changeMonth(delta) {
  calendarMonth += delta;
  if (calendarMonth < 0) { calendarMonth = 11; calendarYear--; }
  else if (calendarMonth > 11) { calendarMonth = 0; calendarYear++; }
  renderCalendar();
}

function toggleReminders() {
  const enabled = document.getElementById('reminderToggle').checked;
  if (enabled) showNotification('Reminders enabled!', 'success');
  else showNotification('Reminders disabled.', 'info');
}

// ---- Jump to today's month ----
function goToToday() {
  const now = new Date();
  calendarYear = now.getFullYear();
  calendarMonth = now.getMonth();
  selectedCalendarDate = todayStr();
  if (currentCalendarView !== 'month') {
    setCalendarView('month');
  } else {
    renderCalendar();
  }
  showNotification('Jumped to today', 'info');
}

// ---- Month stats chips ----
function renderCalendarStats() {
  const container = document.getElementById('calendarStats');
  if (!container) return;

  // Always use the real current month for stats, regardless of what the
  // grid is showing. Prevents confusion when in agenda view.
  const realToday = new Date();
  const monthPrefix = `${realToday.getFullYear()}-${String(realToday.getMonth() + 1).padStart(2, '0')}`;
  const all = filterDeadlinesByType(getDeadlines());
  const thisMonth = all.filter(d => d.date && d.date.startsWith(monthPrefix));
  const now = todayStr();

  let overdue = 0;
  let upcoming = 0;
  let completed = 0;
  thisMonth.forEach(d => {
    if (d.completed) { completed++; return; }
    if (d.date < now) overdue++;
    else if (daysBetween(now, d.date) <= 7) upcoming++;
  });

  const chips = [];
  if (thisMonth.length > 0) {
    chips.push(`<span class="calendar-stat-chip"><i class="fa-solid fa-calendar-check"></i>${thisMonth.length} this month</span>`);
  }
  if (upcoming > 0) {
    chips.push(`<span class="calendar-stat-chip upcoming"><i class="fa-solid fa-clock"></i>${upcoming} in next 7 days</span>`);
  }
  if (overdue > 0) {
    chips.push(`<span class="calendar-stat-chip overdue"><i class="fa-solid fa-triangle-exclamation"></i>${overdue} overdue</span>`);
  }
  if (completed > 0) {
    chips.push(`<span class="calendar-stat-chip done"><i class="fa-solid fa-circle-check"></i>${completed} done</span>`);
  }

  if (chips.length === 0) {
    container.innerHTML = `<span class="calendar-stat-chip muted"><i class="fa-regular fa-circle-check"></i>Nothing scheduled</span>`;
  } else {
    container.innerHTML = chips.join('');
  }
}

// ---- Upcoming strip (next 7 days, incomplete only) ----
function renderCalendarUpcoming() {
  const card = document.getElementById('calendarUpcomingCard');
  const list = document.getElementById('calendarUpcomingList');
  const countEl = document.getElementById('calendarUpcomingCount');
  if (!card || !list) return;

  const now = todayStr();
  const upcoming = filterDeadlinesByType(getDeadlines())
    .filter(d => d.date && !d.completed)
    .filter(d => {
      const diff = daysBetween(now, d.date);
      return diff >= 0 && diff <= 7;
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  if (upcoming.length === 0) {
    card.classList.add('hidden');
    return;
  }

  card.classList.remove('hidden');
  if (countEl) countEl.textContent = `${upcoming.length} item${upcoming.length === 1 ? '' : 's'}`;

  list.innerHTML = upcoming.map(d => {
    const t = getDeadlineTypeInfo(d.type);
    const countdown = formatDeadlineCountdown(d.date);
    const diff = daysBetween(now, d.date);
    const isToday = diff === 0;

    return `
      <div class="upcoming-item" onclick="openDeadlineSheet(null, '${d.id}')">
        <span class="deadline-type-icon" style="background:${t.color};">
          <i class="fa-solid ${t.icon}"></i>
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium truncate">
            ${escapeHtml(d.title || 'Deadline')}
            ${isToday ? '<span class="upcoming-today-tag">TODAY</span>' : ''}
          </p>
          <p class="text-[11px] opacity-55 truncate">
            ${t.label}${d.subject ? ' · ' + escapeHtml(d.subject) : ''} · ${escapeHtml(countdown)}
          </p>
        </div>
        <i class="fa-solid fa-chevron-right text-xs opacity-40 shrink-0"></i>
      </div>
    `;
  }).join('');
}

// ---- Swipe to change month ----
let calendarSwipeBound = false;
let calendarTouchStartX = 0;
let calendarTouchStartY = 0;

function bindCalendarSwipe() {
  if (calendarSwipeBound) return;
  const grid = document.getElementById('calendarGrid');
  if (!grid) return;
  calendarSwipeBound = true;

  grid.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    calendarTouchStartX = t.screenX;
    calendarTouchStartY = t.screenY;
  }, { passive: true });

  grid.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    const dx = t.screenX - calendarTouchStartX;
    const dy = t.screenY - calendarTouchStartY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    // Require horizontal swipe > 60px and more horizontal than vertical
    if (absX < 60 || absX < absY) return;

    if (dx > 0) changeMonth(-1);
    else changeMonth(1);
  }, { passive: true });
}
// ============================================================
// LIBRARY FUNCTIONS
// ============================================================
function renderSavedList() {
  const container = document.getElementById('savedList');
  const emptyMsg = document.getElementById('emptyLibrary');
  const filterEmpty = document.getElementById('emptySavedFilter');
  if (!container) return;

  updateSavedCount();
  renderSavedTypeFilters();
  renderSavedSubjectFilters();

  const sortSel = document.getElementById('savedSortSelect');
  if (sortSel) sortSel.value = savedSortMode;

  const allSaved = safeLocalStorageGet('acadhub_saved', []);
  const reviewersCount = allSaved.filter(it => getSavedItemType(it) === 'reviewer').length;
  const summariesCount = allSaved.length - reviewersCount;
  const flashcardsCount = allSaved.reduce((sum, it) => sum + (it.data?.flashcards?.length || 0), 0);
  const stat = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value; };
  stat('savedLibraryTotal', `${allSaved.length} saved`);
  stat('savedReviewerStat', reviewersCount);
  stat('savedSummaryStat', summariesCount);
  stat('savedCardsStat', flashcardsCount);
  const searchTerm = (document.getElementById('savedSearchInput')?.value || '').trim().toLowerCase();
  let filtered = [...allSaved];
  if (searchTerm) filtered = filtered.filter(it => [it.title, it.subject?.name, it.description].filter(Boolean).join(' ').toLowerCase().includes(searchTerm));

  // --- Type filter ---
  if (savedTypeFilter !== 'all') {
    filtered = filtered.filter(it => getSavedItemType(it) === savedTypeFilter);
  }

  // --- Subject filter ---
  if (savedSubjectFilter === 'uncategorized') {
    filtered = filtered.filter(it => !it.subject || !it.subject.name);
  } else if (savedSubjectFilter !== 'all') {
    filtered = filtered.filter(it => it.subject && it.subject.name === savedSubjectFilter);
  }

  // --- Sort ---
  filtered.sort((a, b) => {
    switch (savedSortMode) {
      case 'oldest':
        return (a.date || '').localeCompare(b.date || '');
      case 'alpha':
        return (a.title || '').localeCompare(b.title || '');
      case 'cards':
        return ((b.data?.flashcards?.length) || 0) - ((a.data?.flashcards?.length) || 0);
      case 'mastered': {
        const am = getDeckMastery(a)?.mastered || 0;
        const bm = getDeckMastery(b)?.mastered || 0;
        return bm - am;
      }
      case 'newest':
      default:
        return (b.date || '').localeCompare(a.date || '');
    }
  });

  container.innerHTML = '';

  if (allSaved.length === 0) {
    if (emptyMsg) emptyMsg.style.display = 'flex';
    if (filterEmpty) filterEmpty.classList.add('hidden');
    return;
  }
  if (emptyMsg) emptyMsg.style.display = 'none';

  if (filtered.length === 0) {
    if (filterEmpty) filterEmpty.classList.remove('hidden');
    return;
  }
  if (filterEmpty) filterEmpty.classList.add('hidden');

  filtered.forEach((item) => {
    const index = allSaved.indexOf(item);
    const div = document.createElement('div');
    div.className = 'saved-card bg-white/5 border border-white/10 rounded-lg p-3';

    const type = getSavedItemType(item);
    const typeTag = type === 'reviewer'
      ? '<span class="saved-type-tag reviewer"><i class="fa-solid fa-wand-magic-sparkles"></i>Reviewer</span>'
      : '<span class="saved-type-tag summary"><i class="fa-solid fa-bolt"></i>Summary</span>';

    const subjectPill = (item.subject && item.subject.name)
      ? `<span class="subject-pill" style="background:${item.subject.color}22; color:${item.subject.color}; border:1px solid ${item.subject.color}55;">
           <i class="fa-solid fa-tag" style="font-size:0.6rem;"></i>${escapeHtml(item.subject.name)}
         </span>`
      : '';

    const cardCount = item.data?.flashcards?.length || 0;
    const mastery = getDeckMastery(item);

    const masteryHTML = mastery ? `
      <div class="saved-mastery">
        <div class="saved-mastery-track">
          <div class="saved-mastery-fill" style="width:${mastery.total ? (mastery.mastered / mastery.total) * 100 : 0}%;"></div>
        </div>
        <span class="saved-mastery-label">${mastery.mastered}/${mastery.total} mastered</span>
      </div>` : '';

    div.innerHTML = `
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap mb-1">
            ${typeTag}
            ${cardCount > 0 ? `<span class="saved-meta-chip">${cardCount} cards</span>` : ''}
          </div>
          <p class="text-sm font-medium truncate">${escapeHtml(item.title || 'Untitled Reviewer')}</p>
          <p class="text-xs opacity-50">${item.date ? new Date(item.date).toLocaleDateString() : 'No date'}</p>
          ${subjectPill}
          ${masteryHTML}
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button class="saved-visibility-btn ${item.visibility === 'public' ? 'is-public' : ''}" onclick="event.stopPropagation(); setSavedVisibility(${index}, '${item.visibility === 'public' ? 'private' : 'public'}')" title="${item.visibility === 'public' ? 'Make private' : 'Make public'}">
            <i class="fa-solid ${item.visibility === 'public' ? 'fa-globe' : 'fa-lock'}"></i>${item.visibility === 'public' ? 'Public' : 'Private'}
          </button>
          ${type === 'reviewer' ? `
            <button class="saved-extend-btn"
                    onclick="event.stopPropagation(); extendDeck(${index})"
                    title="Add more cards to this deck">
              <i class="fa-solid fa-plus"></i> Extend
            </button>` : ''}
          <button class="card-menu-btn btn-hover"
                  onclick="event.stopPropagation(); openItemActionSheet(${index})"
                  title="More options">
            <i class="fa-solid fa-ellipsis-vertical text-xs"></i>
          </button>
        </div>
      </div>
    `;

    let pressTimer = null;
    let moved = false;
    div.addEventListener('touchstart', () => {
      moved = false;
      pressTimer = setTimeout(() => {
        if (!moved) {
          if (navigator.vibrate) navigator.vibrate(15);
          openItemActionSheet(index);
        }
      }, 500);
    }, { passive: true });
    div.addEventListener('touchmove', () => { moved = true; clearTimeout(pressTimer); }, { passive: true });
    div.addEventListener('touchend', () => clearTimeout(pressTimer));

    container.appendChild(div);
  });
}

function renderSavedTypeFilters() {
  const c = document.getElementById('savedTypeFilters');
  if (!c) return;
  const chips = [
    { k: 'all',      label: 'All',       icon: 'fa-layer-group' },
    { k: 'reviewer', label: 'Reviewers', icon: 'fa-wand-magic-sparkles' },
    { k: 'summary',  label: 'Summaries', icon: 'fa-bolt' },
  ];
  c.innerHTML = chips.map(ch => `
    <button class="subject-filter-pill ${savedTypeFilter === ch.k ? 'active' : ''}"
            onclick="setSavedTypeFilter('${ch.k}')">
      <i class="fa-solid ${ch.icon}"></i>${ch.label}
    </button>
  `).join('');
}

function renderSavedSubjectFilters() {
  const c = document.getElementById('savedSubjectFilters');
  if (!c) return;
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const map = new Map();
  let uncategorized = 0;
  saved.forEach(it => {
    const s = it.subject;
    if (s && s.name) {
      const key = s.name;
      if (!map.has(key)) map.set(key, { name: s.name, color: s.color || '#94a3b8', count: 0 });
      map.get(key).count++;
    } else {
      uncategorized++;
    }
  });
  const pills = [];
  pills.push(`<button class="subject-filter-pill ${savedSubjectFilter === 'all' ? 'active' : ''}" onclick="setSavedSubjectFilter('all')"><i class="fa-solid fa-tag"></i>All subjects</button>`);
  map.forEach(s => {
    const safe = escapeHtml(s.name).replace(/'/g, "\\'");
    pills.push(`<button class="subject-filter-pill ${savedSubjectFilter === s.name ? 'active' : ''}" onclick="setSavedSubjectFilter('${safe}')"><span class="note-subject-dot" style="background:${s.color};"></span>${escapeHtml(s.name)} <span class="opacity-60">${s.count}</span></button>`);
  });
  if (uncategorized > 0) {
    pills.push(`<button class="subject-filter-pill ${savedSubjectFilter === 'uncategorized' ? 'active' : ''}" onclick="setSavedSubjectFilter('uncategorized')"><span class="note-subject-dot" style="background:#94a3b8;"></span>Uncategorized <span class="opacity-60">${uncategorized}</span></button>`);
  }
  c.innerHTML = pills.join('');
}

// ============================================================
// OPEN SAVED REVIEWER IN A NEW WINDOW
// ============================================================
function openItemInNewWindow(index) {
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[index];
  if (!item || !item.data) {
    showNotification('Item not found.', 'error');
    return;
  }

  const base = window.location.origin + window.location.pathname;
  const url = `${base}?view=${encodeURIComponent(item.id)}`;

  const win = window.open(url, '_blank', 'noopener');
  if (!win) {
    showNotification('Pop-up blocked. Please allow pop-ups for this site.', 'warning');
  }
}



function loadSavedItem(index) {
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[index];

  if (!item || !item.data) return;

  switchTab('reviewer');   
  switchReviewerPane('generate');

  // ✅ NEW: enter saved-view mode — hide generator, show back button
  const viewReviewer = document.getElementById('viewReviewer');
  if (viewReviewer) viewReviewer.classList.add('saved-view-mode');
  const backBtn = document.getElementById('backToGeneratorBtn');
  if (backBtn) backBtn.classList.remove('hidden');

  document.getElementById('resultsContainer').classList.remove('hidden');
  renderSummary(item.data.summary);
  renderFlashcards(item.data.flashcards);
  renderQuiz(item.data.quiz);

  currentResults = {
    ...item.data,
    title: item.title,
    author: item.author || null,
    subject: item.subject || null,
  };
  registerSavedView(item.id);

  document.getElementById('saveToLibraryBtn').classList.add('hidden');
  document.getElementById('shareReviewerBtn').classList.remove('hidden');
  document.getElementById('saveAsNoteBtn').classList.remove('hidden');

  updateResultsNavCounts();
  initResultsNav();
}
function exitSavedView() {
  if (generationAbortController) {
    generationAbortController.abort();
    generationAbortController = null;
    
    const submitBtn = document.getElementById('submitBtn');
    const btnContent = document.getElementById('btnContent');
    if (submitBtn) submitBtn.disabled = false;
    if (btnContent) btnContent.innerHTML = 'Generate';
    const genPrev = document.getElementById('genPreview');
    if (genPrev) genPrev.classList.remove('hidden');
  }
  
  const viewReviewer = document.getElementById('viewReviewer');
  if (viewReviewer) viewReviewer.classList.remove('saved-view-mode');
  
  const backBtn = document.getElementById('backToGeneratorBtn');
  if (backBtn) backBtn.classList.add('hidden');
  
  const resultsContainer = document.getElementById('resultsContainer');
  if (resultsContainer) resultsContainer.classList.add('hidden');
  
  hideSkeleton();
  currentResults = null;
  registerSavedView(null);
  
  const qualityEl = document.getElementById('generationQuality');
  if (qualityEl) qualityEl.textContent = '';
}
