// ============================================================
// ACADHUB COMMUNITY: public profiles, follows, public materials
// Requires Firebase compat SDK and core.js/study.js/app.js.
// ============================================================
let communityMode = 'people';
let communityCache = { people: [], materials: [] };
let communityProfileCache = null;
let communityFollowingSet = new Set();
let communityLoaded = { people: false, materials: false };

function communityUser() {
  return (firebaseAvailable && auth && auth.currentUser) ? auth.currentUser : null;
}
function communityName(profile = {}) {
  return [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() || profile.displayName || 'AcadHub student';
}
function communityEsc(value) {
  return (typeof escapeHtml === 'function') ? escapeHtml(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

async function syncPublicProfile(user) {
  if (!user || !db) return;
  try {
    const userSnap = await db.collection('users').doc(user.uid).get();
    const data = userSnap.exists ? userSnap.data() : {};
    const profile = {
      uid: user.uid,
      firstName: data.firstName || (user.displayName || '').split(' ')[0] || '',
      lastName: data.lastName || (user.displayName || '').split(' ').slice(1).join(' ') || '',
      displayName: user.displayName || '',
      institution: data.institution || '',
      course: data.course || data.program || '',
      photoURL: user.photoURL || '',
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    await db.collection('public_profiles').doc(user.uid).set(profile, { merge: true });
    communityProfileCache = profile;
  } catch (err) {
    console.warn('Could not sync public profile:', err);
  }
}

function openCommunity() {
  switchTab('community');
}
function setCommunityMode(mode) {
  communityMode = mode === 'materials' ? 'materials' : 'people';
  document.getElementById('communityPeopleBtn')?.classList.toggle('active', communityMode === 'people');
  document.getElementById('communityMaterialsBtn')?.classList.toggle('active', communityMode === 'materials');
  const search = document.getElementById('communitySearch');
  if (search) search.placeholder = communityMode === 'people' ? 'Search students, schools, or courses…' : 'Search public reviewers and decks…';
  renderCommunity();
}

async function renderCommunity(forceReload = false) {
  const list = document.getElementById('communityResults');
  const status = document.getElementById('communityStatus');
  if (!list) return;
  if (!firebaseAvailable || !db) {
    list.innerHTML = '<div class="community-empty">Community needs an internet connection to load public content.</div>';
    return;
  }
  list.innerHTML = '<div class="community-empty"><i class="fa-solid fa-spinner fa-spin"></i> Loading community…</div>';
  const term = (document.getElementById('communitySearch')?.value || '').trim().toLowerCase();
  try {
    if (communityMode === 'people') {
      const currentUser = communityUser();
      if (forceReload || !communityLoaded.people) {
        const snap = await db.collection('public_profiles').limit(100).get();
        communityCache.people = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(p => p.uid !== currentUser?.uid);
        communityLoaded.people = true;
      }
      if (currentUser) {
        const followingSnap = await db.collection('follows').where('followerUid', '==', currentUser.uid).get();
        communityFollowingSet = new Set(followingSnap.docs.map(d => d.data().followingUid));
      } else { communityFollowingSet = new Set(); }
      const matches = communityCache.people.filter(p => [communityName(p), p.institution, p.course].join(' ').toLowerCase().includes(term));
      if (status) status.textContent = `${matches.length} public profile${matches.length === 1 ? '' : 's'}`;
      list.innerHTML = matches.length ? matches.map(p => communityPersonCard(p)).join('') : '<div class="community-empty">No students found. Try another search.</div>';
    } else {
      if (forceReload || !communityLoaded.materials) {
        const snap = await db.collection('public_materials').orderBy('updatedAt', 'desc').limit(100).get().catch(() => db.collection('public_materials').limit(100).get());
        communityCache.materials = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        communityLoaded.materials = true;
      }
      const matches = communityCache.materials.filter(m => [m.title, m.subject, m.authorName, m.type].join(' ').toLowerCase().includes(term));
      if (status) status.textContent = `${matches.length} public reviewer${matches.length === 1 ? '' : 's'} and decks`;
      list.innerHTML = matches.length ? matches.map(m => communityMaterialCard(m)).join('') : '<div class="community-empty">No public study materials yet.</div>';
    }
  } catch (err) {
    console.error('Community load failed:', err);
    list.innerHTML = '<div class="community-empty">Could not load community. Check your connection and Firestore rules.</div>';
  }
}

function communityPersonCard(p) {
  const name = communityName(p);
  const initials = name.split(/\s+/).slice(0, 2).map(s => s[0] || '').join('').toUpperCase();
  return `<article class="community-card">
    <div class="community-person-top"><div class="community-avatar">${p.photoURL ? `<img src="${communityEsc(p.photoURL)}" alt="">` : communityEsc(initials || 'A')}</div><div class="min-w-0"><h3>${communityEsc(name)}</h3><p>${communityEsc(p.institution || 'AcadHub member')}</p></div></div>
    <p class="community-course">${communityEsc(p.course || 'Student')}</p>
    <div class="community-card-actions"><button class="community-secondary-btn" onclick="openCommunityProfile('${communityEsc(p.uid)}')">View profile</button>${communityFollowButton(p.uid)}</div>
  </article>`;
}
function communityMaterialCard(m) {
  const type = m.type === 'deck' ? 'Deck' : 'Reviewer';
  const count = m.flashcardCount || (m.data?.flashcards?.length || 0);
  return `<article class="community-card">
    <div class="community-material-icon"><i class="fa-solid fa-${m.type === 'deck' ? 'layer-group' : 'book-open'}"></i></div>
    <div class="community-material-tag">PUBLIC ${communityEsc(type)}</div>
    <h3 class="community-material-title">${communityEsc(m.title || 'Untitled reviewer')}</h3>
    <p class="community-course">${communityEsc(m.subject || 'General')} · ${count} flashcards</p>
    <p class="community-author">By ${communityEsc(m.authorName || 'AcadHub student')}</p>
    <div class="community-card-actions"><button class="community-secondary-btn" onclick="openPublicMaterial('${communityEsc(m.id)}')">View material</button><button class="community-secondary-btn" onclick="openCommunityProfile('${communityEsc(m.ownerUid)}')">Creator profile</button></div>
  </article>`;
}
function communityFollowButton(targetUid) {
  const user = communityUser();
  if (!user) return `<button class="community-follow-btn" onclick="requireCommunityLogin()">Follow</button>`;
  if (user.uid === targetUid) return '';
  const following = communityFollowingSet.has(targetUid);
  return `<button class="community-follow-btn ${following ? 'following' : ''}" data-follow-uid="${communityEsc(targetUid)}" onclick="toggleFollow('${communityEsc(targetUid)}', this)">${following ? 'Following' : 'Follow'}</button>`;
}
function requireCommunityLogin() {
  if (typeof openAuthModal === 'function') openAuthModal();
  if (typeof showNotification === 'function') showNotification('Sign in to follow students.', 'info');
}

async function toggleFollow(targetUid, button) {
  const user = communityUser();
  if (!user) return requireCommunityLogin();
  if (!targetUid || targetUid === user.uid) return;
  const ref = db.collection('follows').doc(`${user.uid}_${targetUid}`);
  button.disabled = true;
  try {
    const snap = await ref.get();
    if (snap.exists) {
      await ref.delete();
      button.textContent = 'Follow';
      button.classList.remove('following');
      showNotification('Unfollowed student.', 'success');
    } else {
      await ref.set({ followerUid: user.uid, followingUid: targetUid, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
      button.textContent = 'Following';
      button.classList.add('following');
      showNotification('Now following student!', 'success');
    }
    await renderCommunity(true);
  } catch (err) {
    console.error('Follow action failed:', err);
    showNotification('Could not update follow. Check Firestore rules.', 'error');
  } finally { button.disabled = false; }
}

async function openCommunityProfile(uid) {
  if (!db || !uid) return;
  const modal = document.getElementById('communityProfileModal');
  const body = document.getElementById('communityProfileBody');
  if (!modal || !body) return;
  body.innerHTML = '<div class="community-empty"><i class="fa-solid fa-spinner fa-spin"></i> Loading profile…</div>';
  modal.classList.remove('hidden');
  document.body.classList.add('modal-open');
  try {
    const [profileSnap, followerSnap, followingSnap, materialSnap] = await Promise.all([
      db.collection('public_profiles').doc(uid).get(),
      db.collection('follows').where('followingUid', '==', uid).get(),
      db.collection('follows').where('followerUid', '==', uid).get(),
      db.collection('public_materials').where('ownerUid', '==', uid).limit(50).get()
    ]);
    if (!profileSnap.exists) { body.innerHTML = '<div class="community-empty">This profile is not available.</div>'; return; }
    const p = profileSnap.data();
    const name = communityName(p);
    const materials = materialSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    body.innerHTML = `<div class="community-profile-head"><div class="community-avatar community-avatar-lg">${p.photoURL ? `<img src="${communityEsc(p.photoURL)}" alt="">` : communityEsc(name.split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase())}</div><h2>${communityEsc(name)}</h2><p>${communityEsc(p.institution || 'AcadHub member')} · ${communityEsc(p.course || 'Student')}</p><div class="community-profile-stats"><span><b>${followerSnap.size}</b> Followers</span><span><b>${followingSnap.size}</b> Following</span><span><b>${materials.length}</b> Public materials</span></div>${communityFollowButton(uid)}</div><h3 class="community-section-title">Public study materials</h3><div class="community-grid">${materials.length ? materials.map(communityMaterialCard).join('') : '<p class="community-empty">No public materials yet.</p>'}</div>`;
    const current = communityUser();
    if (current && current.uid !== uid) {
      const btn = body.querySelector('[data-follow-uid]');
      if (btn) {
        const existing = await db.collection('follows').doc(`${current.uid}_${uid}`).get();
        if (existing.exists) { btn.textContent = 'Following'; btn.classList.add('following'); }
      }
    }
  } catch (err) {
    console.error('Profile load failed:', err);
    body.innerHTML = '<div class="community-empty">Could not load this profile.</div>';
  }
}
function closeCommunityProfile() { document.getElementById('communityProfileModal')?.classList.add('hidden'); if (!document.querySelector('#profileManagementModal:not(.hidden), #publicMaterialModal:not(.hidden)')) document.body.classList.remove('modal-open'); }

async function openPublicMaterial(materialId) {
  if (!db || !materialId) return;
  const modal = document.getElementById('publicMaterialModal');
  const body = document.getElementById('publicMaterialBody');
  if (!modal || !body) return;
  body.innerHTML = '<div class="community-empty"><i class="fa-solid fa-spinner fa-spin"></i> Loading reviewer…</div>';
  modal.classList.remove('hidden');
  try {
    const snap = await db.collection('public_materials').doc(materialId).get();
    if (!snap.exists) { body.innerHTML = '<div class="community-empty">This material is no longer public.</div>'; return; }
    const item = snap.data();
    const cards = Array.isArray(item.data?.flashcards) ? item.data.flashcards : [];
    const quiz = item.data?.quiz || {};
    const questions = ['multipleChoice', 'trueFalse', 'identification', 'enumeration'].flatMap(type =>
      (Array.isArray(quiz[type]) ? quiz[type] : []).map(q => ({ ...q, _type: type }))
    );
    window.publicMaterialSession = { cards, allCards: cards, questions, allQuestions: questions, cardIndex: 0, cardRevealed: false, questionIndex: 0, answers: {}, score: 0, finished: false };
    const typeCounts = questions.reduce((counts, q) => { counts[q._type] = (counts[q._type] || 0) + 1; return counts; }, {});
    const modeOptions = [
      ...(cards.length ? [`<option value="flashcards">Flashcards (${cards.length})</option>`] : []),
      ...[['multipleChoice','Multiple choice'],['trueFalse','True or false'],['identification','Identification'],['enumeration','Enumeration']]
        .filter(([type]) => typeCounts[type]).map(([type,label]) => `<option value="${type}">${label} (${typeCounts[type]})</option>`),
      ...(questions.length ? [`<option value="all-questions">All questions (${questions.length})</option>`] : []),
      ...(cards.length && questions.length ? [`<option value="all">Everything (${cards.length + questions.length})</option>`] : [])
    ].join('');
    body.innerHTML = `<div class="community-material-tag">PUBLIC ${communityEsc(item.type === 'deck' ? 'DECK' : 'REVIEWER')}</div><h2 class="text-xl font-bold mb-1">${communityEsc(item.title || 'Untitled reviewer')}</h2><p class="text-xs opacity-60 mb-4">${communityEsc(item.subject || 'General')} · By ${communityEsc(item.authorName || 'AcadHub student')}</p><div class="community-study-toolbar"><span>${cards.length} flashcards · ${questions.length} questions</span></div><div class="public-study-picker"><label for="publicStudyMode">Choose what you want to study</label><select id="publicStudyMode" ${!modeOptions ? 'disabled' : ''}>${modeOptions || '<option>No study material available</option>'}</select><button class="community-study-btn" onclick="startPublicMaterialStudy()" ${!modeOptions ? 'disabled' : ''}><i class="fa-solid fa-graduation-cap mr-1"></i>Start studying</button></div><div id="publicMaterialStudy" class="community-study-area"><h3 class="community-section-title">Study material preview</h3><p class="text-sm opacity-70">Choose flashcards, a question type, or all available material to begin.</p><div class="community-material-preview">${cards.length ? `${cards.length} flashcards ready` : 'No flashcards'} · ${questions.length ? `${questions.length} practice questions ready` : 'No quiz questions'}</div></div>`;
  } catch (err) {
    console.error('Public material load failed:', err);
    body.innerHTML = '<div class="community-empty">Could not load this reviewer.</div>';
  }
}
function ensurePublicStudyOverlay() {
  let overlay = document.getElementById('publicStudyFullscreen');
  if (overlay) return overlay;
  overlay = document.createElement('div');
  overlay.id = 'publicStudyFullscreen';
  overlay.className = 'public-study-fullscreen hidden';
  overlay.innerHTML = `
    <div class="public-study-shell">
      <header class="public-study-topbar">
        <button type="button" class="public-study-exit" onclick="exitPublicMaterialStudy()"><i class="fa-solid fa-xmark"></i><span>Exit</span></button>
        <div class="public-study-top-title"><strong id="publicStudyTitle">Study session</strong><span id="publicStudyCounter">Card 1 / 1</span></div>
        <button type="button" class="public-study-icon-btn" onclick="togglePublicStudyShuffle()" title="Shuffle cards"><i class="fa-solid fa-shuffle"></i></button>
      </header>
      <div class="public-study-progress"><div id="publicStudyProgressFill"></div></div>
      <main id="publicStudyStage" class="public-study-stage"></main>
      <footer id="publicStudyActions" class="public-study-actions"></footer>
    </div>`;
  document.body.appendChild(overlay);
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !overlay.classList.contains('hidden')) exitPublicMaterialStudy(); });
  overlay.addEventListener('click', (event) => { if (event.target === overlay) exitPublicMaterialStudy(); });
  return overlay;
}

function startPublicMaterialStudy(mode) {
  const session = window.publicMaterialSession;
  if (!session) return;
  mode = mode || document.getElementById('publicStudyMode')?.value || 'all';
  const allQuestions = session.allQuestions || session.questions;
  session.studyMode = mode;
  session.cards = mode === 'flashcards' || mode === 'all' ? session.allCards : [];
  session.questions = mode === 'all' || mode === 'all-questions' ? allQuestions
    : ['multipleChoice','trueFalse','identification','enumeration'].includes(mode) ? allQuestions.filter(q => q._type === mode) : [];
  session.cardIndex = 0; session.cardRevealed = false; session.questionIndex = 0;
  session.answers = {}; session.score = 0; session.finished = false;
  session.phase = session.cards.length ? 'cards' : 'quiz';
  session.ratings = { easy: 0, hard: 0, forgot: 0 };
  session.shuffled = false;
  const overlay = ensurePublicStudyOverlay();
  overlay.classList.remove('hidden');
  document.body.classList.add('public-study-open');
  document.getElementById('publicMaterialModal')?.classList.add('hidden');
  renderPublicMaterialStudy();
}

function renderPublicMaterialStudy() {
  const s = window.publicMaterialSession;
  if (!s) return;
  const stage = document.getElementById('publicStudyStage');
  const actions = document.getElementById('publicStudyActions');
  const title = document.getElementById('publicStudyTitle');
  const counter = document.getElementById('publicStudyCounter');
  const progress = document.getElementById('publicStudyProgressFill');
  if (!stage || !actions) return;

  if (s.phase === 'cards') {
    const card = s.cards[s.cardIndex];
    title.textContent = 'Flashcard study';
    counter.textContent = `Card ${s.cardIndex + 1} / ${s.cards.length}`;
    progress.style.width = `${Math.round((s.cardIndex / Math.max(s.cards.length, 1)) * 100)}%`;
    const front = card.front || card.question || card.term || 'Question';
    const back = card.back || card.answer || card.definition || 'No answer provided';
    stage.innerHTML = `<div class="public-study-content"><div class="public-study-label">${s.cardRevealed ? 'ANSWER' : 'FLASHCARD'}</div><button type="button" class="public-study-card ${s.cardRevealed ? 'is-revealed' : ''}" onclick="flipPublicMaterialCard()"><span>${communityEsc(s.cardRevealed ? back : front)}</span><small>${s.cardRevealed ? 'Answer revealed' : 'Tap the card or Flip to reveal'}</small></button></div>`;
    if (!s.cardRevealed) {
      actions.innerHTML = `<button class="public-study-btn muted" onclick="movePublicMaterialCard(-1)" ${s.cardIndex === 0 ? 'disabled' : ''}><i class="fa-solid fa-chevron-left"></i> Previous</button><button class="public-study-btn primary" onclick="flipPublicMaterialCard()"><i class="fa-solid fa-rotate"></i> Flip card</button><button class="public-study-btn muted" onclick="movePublicMaterialCard(1)">${s.cardIndex === s.cards.length - 1 ? 'Finish' : 'Next'} <i class="fa-solid fa-chevron-right"></i></button>`;
    } else {
      actions.innerHTML = `<div class="public-study-rating"><button class="rating-forgot" onclick="ratePublicMaterialCard('forgot')"><b>😕</b><span>Forgot</span></button><button class="rating-hard" onclick="ratePublicMaterialCard('hard')"><b>🤔</b><span>Hard</span></button><button class="rating-easy" onclick="ratePublicMaterialCard('easy')"><b>😊</b><span>Easy</span></button><button class="rating-skip" onclick="movePublicMaterialCard(1)"><b>↷</b><span>Skip</span></button></div>`;
    }
    return;
  }

  if (s.phase === 'quiz' && s.questionIndex < s.questions.length) {
    const i = s.questionIndex, q = s.questions[i], chosen = s.answers[i];
    const typeLabel = q._type === 'multipleChoice' ? 'MULTIPLE CHOICE' : q._type === 'trueFalse' ? 'TRUE OR FALSE' : q._type.toUpperCase();
    const prompt = q.question || q.prompt || q.text || 'Question';
    const options = q.options || (q._type === 'trueFalse' ? ['True', 'False'] : []);
    title.textContent = 'Practice quiz';
    counter.textContent = `Question ${i + 1} / ${s.questions.length}`;
    progress.style.width = `${Math.round((i / Math.max(s.questions.length, 1)) * 100)}%`;
    let optionHtml = '';
    if (options.length) {
      optionHtml = `<div class="public-study-quiz-options" role="group" aria-label="Answer choices">${options.map((option, oi) => {
        const correct = publicQuestionIsCorrect(q, oi, options);
        // Each saved answer is an object containing the selected option and correctness.
        const selected = chosen !== undefined && Number(chosen.option) === oi;
        const stateClass = chosen === undefined ? '' : correct ? 'correct' : selected ? 'incorrect' : '';
        const stateIcon = chosen === undefined ? '' : correct
          ? '<i class="fa-solid fa-circle-check" aria-hidden="true"></i>'
          : selected ? '<i class="fa-solid fa-circle-xmark" aria-hidden="true"></i>' : '';
        return `<button type="button" class="public-study-quiz-option ${stateClass}" ${chosen !== undefined ? 'disabled aria-disabled="true"' : ''} ${selected ? 'aria-pressed="true"' : 'aria-pressed="false"'} onclick="answerPublicMaterialQuestion(${oi})"><span class="public-study-option-copy"><b>${String.fromCharCode(65 + oi)}.</b> ${communityEsc(option)}</span>${stateIcon}</button>`;
      }).join('')}</div>`;
    } else {
      const userAnswer = s.answers[i]?.text || '';
      optionHtml = `<form class="public-study-answer-form" onsubmit="submitPublicMaterialTextAnswer(event)"><input id="publicStudyTextAnswer" type="text" placeholder="Type your answer" value="${communityEsc(userAnswer)}" ${chosen !== undefined ? 'disabled' : ''} autocomplete="off"><button class="public-study-btn primary" type="submit" ${chosen !== undefined ? 'disabled' : ''}>Check answer</button></form>`;
    }
    const feedback = chosen !== undefined
      ? `<div class="public-study-quiz-feedback ${s.answers[i]?.correct ? 'is-correct' : 'is-wrong'}" role="status" aria-live="polite"><span class="public-study-feedback-icon"><i class="fa-solid ${s.answers[i]?.correct ? 'fa-circle-check' : 'fa-circle-xmark'}" aria-hidden="true"></i></span><span><strong>${s.answers[i]?.correct ? 'Correct!' : 'Not quite — try the next one.'}</strong>${s.answers[i]?.correct ? '<small>Great job. You got it right.</small>' : `<small>Correct answer: ${communityEsc(publicCorrectAnswer(q, options))}</small>`}</span></div>`
      : '';
    stage.innerHTML = `<div class="public-study-content public-study-quiz-content"><div class="public-study-label">${typeLabel}</div><h2 class="public-study-question">${communityEsc(prompt)}</h2>${optionHtml}${feedback}</div>`;
    actions.innerHTML = chosen !== undefined ? `<button class="public-study-btn primary full" onclick="nextPublicMaterialQuestion()">${i === s.questions.length - 1 ? 'See results' : 'Next question'} <i class="fa-solid fa-arrow-right"></i></button>` : `<span class="public-study-action-hint">Choose the best answer to continue</span>`;
    return;
  }

  if (s.phase === 'quiz' || s.phase === 'complete') {
    s.phase = 'complete';
    const total = s.questions.length;
    const pct = total ? Math.round((s.score / total) * 100) : 0;
    title.textContent = 'Study complete';
    counter.textContent = 'Completed';
    progress.style.width = '100%';
    stage.innerHTML = `<div class="public-study-content public-study-completion"><div class="public-study-completion-icon"><i class="fa-solid fa-trophy"></i></div><div class="public-study-label">SESSION COMPLETE</div><h2>Great work!</h2><strong class="public-study-score">${s.score} / ${total}</strong><p>${total ? `${pct}% correct · ${s.score} correct and ${total - s.score} missed` : 'You finished reviewing the flashcards.'}</p><div class="public-study-stats"><span>😊 Easy <b>${s.ratings.easy}</b></span><span>🤔 Hard <b>${s.ratings.hard}</b></span><span>😕 Forgot <b>${s.ratings.forgot}</b></span></div></div>`;
    actions.innerHTML = `<button class="public-study-btn muted" onclick="exitPublicMaterialStudy()">Exit study</button><button class="public-study-btn primary" onclick="startPublicMaterialStudy()"><i class="fa-solid fa-rotate-right"></i> Study again</button>`;
  }
}

function publicQuestionCorrectIndex(q, options = []) {
  const raw = q.correct ?? q.correctAnswer ?? q.answer;
  if (typeof raw === 'number' || (typeof raw === 'string' && /^\\d+$/.test(raw.trim()))) {
    const index = Number(raw);
    if (Number.isInteger(index) && index >= 0 && index < options.length) return index;
  }
  if (typeof raw === 'string') {
    const letter = raw.trim().match(/^([A-Z])(?:[.)])?$/i);
    if (letter) {
      const index = letter[1].toUpperCase().charCodeAt(0) - 65;
      if (index >= 0 && index < options.length) return index;
    }
    const textIndex = options.findIndex(option => String(option).trim().toLowerCase() === raw.trim().toLowerCase());
    if (textIndex >= 0) return textIndex;
  }
  return -1;
}
function publicQuestionIsCorrect(q, optionIndex, options) {
  const correctIndex = publicQuestionCorrectIndex(q, options);
  if (correctIndex >= 0) return correctIndex === optionIndex;
  const expected = String(q.answer ?? q.correctAnswer ?? q.correct ?? '').trim().toLowerCase();
  return !!expected && expected === String(options[optionIndex] ?? '').trim().toLowerCase();
}
function publicCorrectAnswer(q, options = []) {
  const index = publicQuestionCorrectIndex(q, options);
  if (index >= 0) return `${String.fromCharCode(65 + index)}. ${options[index]}`;
  return q.answer ?? q.correctAnswer ?? 'Not provided';
}
function flipPublicMaterialCard() {
  const s = window.publicMaterialSession; if (!s || s.phase !== 'cards') return;
  s.cardRevealed = !s.cardRevealed; renderPublicMaterialStudy();
}
function movePublicMaterialCard(direction) {
  const s = window.publicMaterialSession; if (!s || s.phase !== 'cards') return;
  if (s.cardIndex + direction >= s.cards.length) {
    s.phase = s.questions.length ? 'quiz' : 'complete';
    s.questionIndex = 0;
  } else {
    s.cardIndex = Math.max(0, s.cardIndex + direction);
    s.cardRevealed = false;
  }
  renderPublicMaterialStudy();
}
function ratePublicMaterialCard(rating) {
  const s = window.publicMaterialSession; if (!s || !s.ratings) return;
  s.ratings[rating] = (s.ratings[rating] || 0) + 1;
  movePublicMaterialCard(1);
}
function togglePublicStudyShuffle() {
  const s = window.publicMaterialSession; if (!s || s.phase !== 'cards' || s.cards.length < 2) return;
  const current = s.cards[s.cardIndex];
  s.cards = [...s.cards].sort(() => Math.random() - .5);
  s.cardIndex = Math.max(0, s.cards.indexOf(current));
  s.shuffled = !s.shuffled;
  renderPublicMaterialStudy();
}
function answerPublicMaterialQuestion(optionIndex) {
  const s = window.publicMaterialSession; if (!s || s.answers[s.questionIndex] !== undefined) return;
  const q = s.questions[s.questionIndex], options = q.options || (q._type === 'trueFalse' ? ['True', 'False'] : []);
  const correct = publicQuestionIsCorrect(q, optionIndex, options);
  s.answers[s.questionIndex] = { option: optionIndex, correct };
  if (correct) s.score++;
  renderPublicMaterialStudy();
}
function submitPublicMaterialTextAnswer(event) {
  event.preventDefault();
  const s = window.publicMaterialSession; if (!s || s.answers[s.questionIndex] !== undefined) return;
  const q = s.questions[s.questionIndex];
  const value = document.getElementById('publicStudyTextAnswer')?.value.trim() || '';
  if (!value) return;
  const expected = String(q.answer || q.correctAnswer || '').trim().toLowerCase();
  const correct = !!expected && value.toLowerCase() === expected;
  s.answers[s.questionIndex] = { text: value, correct };
  if (correct) s.score++;
  renderPublicMaterialStudy();
}
function nextPublicMaterialQuestion() {
  const s = window.publicMaterialSession; if (!s) return;
  s.questionIndex++;
  if (s.questionIndex >= s.questions.length) s.phase = 'complete';
  renderPublicMaterialStudy();
}
function exitPublicMaterialStudy() {
  document.getElementById('publicStudyFullscreen')?.classList.add('hidden');
  document.body.classList.remove('public-study-open');
  const modal = document.getElementById('publicMaterialModal');
  if (modal) modal.classList.remove('hidden');
}

function closePublicMaterial() {
  document.getElementById('publicStudyFullscreen')?.classList.add('hidden');
  document.body.classList.remove('public-study-open');
  document.getElementById('publicMaterialModal')?.classList.add('hidden');
  if (!document.querySelector('.community-profile-modal:not(.hidden), #profileManagementModal:not(.hidden)')) document.body.classList.remove('modal-open');
}

async function setSavedVisibility(index, visibility) {
  const user = communityUser();
  if (!user) { requireCommunityLogin(); return; }
  const saved = safeLocalStorageGet('acadhub_saved', []);
  const item = saved[index];
  if (!item) return;
  const next = visibility === 'public' ? 'public' : 'private';
  const previous = item.visibility || 'private';
  const docRef = db.collection('users').doc(user.uid).collection('library').doc(item.id);
  const publicRef = db.collection('public_materials').doc(`${user.uid}_${item.id}`);
  try {
    if (next === 'public') {
      await docRef.set({ ...item, visibility: 'public' }, { merge: true });
      const userDoc = await db.collection('users').doc(user.uid).get();
      const profile = userDoc.exists ? userDoc.data() : {};
      await publicRef.set({
        id: publicRef.id, ownerUid: user.uid, sourceItemId: item.id,
        title: item.title || 'Untitled reviewer', subject: item.subject?.name || item.subject || '',
        type: 'reviewer', authorName: communityName(profile), data: item.data || {},
        flashcardCount: item.data?.flashcards?.length || 0,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    } else {
      // Remove the public copy first so a failed later write cannot expose private content.
      await publicRef.delete().catch(err => { if (err.code !== 'not-found') throw err; });
      await docRef.set({ visibility: 'private' }, { merge: true });
    }
    item.visibility = next;
    safeLocalStorageSet('acadhub_saved', saved);
    communityLoaded.materials = false;
    showNotification(next === 'public' ? 'This reviewer is now public to everyone.' : 'This reviewer is now private.', 'success');
    renderSavedList();
  } catch (err) {
    console.error('Visibility update failed:', err);
    if (next === 'private') {
      // Fail closed locally if the public copy was already removed.
      item.visibility = 'private';
      safeLocalStorageSet('acadhub_saved', saved);
    } else {
      item.visibility = previous;
    }
    showNotification('Could not fully update visibility. Check Firestore rules and try again.', 'error');
    renderSavedList();
  }
}

if (firebaseAvailable && auth) {
  auth.onAuthStateChanged(user => {
    if (user) syncPublicProfile(user);
  });
}


// ============================================================
// PROFILE MANAGEMENT
// ============================================================
async function openAccountProfile() {
  const user = communityUser();
  if (!user) { if (typeof openAuthModal === 'function') openAuthModal(); return; }
  const modal = document.getElementById('profileManagementModal');
  if (!modal || !db) return;
  const accountEmail = document.getElementById('profileAccountEmail');
  if (accountEmail) accountEmail.textContent = user.email || 'Signed-in account';
  try {
    const snap = await db.collection('users').doc(user.uid).get();
    const data = snap.exists ? snap.data() : {};
    const parts = (user.displayName || '').trim().split(/\s+/);
    document.getElementById('profileFirstName').value = data.firstName || parts[0] || '';
    document.getElementById('profileLastName').value = data.lastName || parts.slice(1).join(' ') || '';
    document.getElementById('profileInstitution').value = data.institution || '';
    document.getElementById('profileCourse').value = data.course || data.program || '';
    modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
  } catch (err) {
    console.error('Could not load editable profile:', err);
    showNotification('Could not load your profile. Please try again.', 'error');
  }
}

function closeProfileManagement() {
  document.getElementById('profileManagementModal')?.classList.add('hidden');
  if (!document.querySelector('.community-profile-modal:not(.hidden), #publicMaterialModal:not(.hidden)')) document.body.classList.remove('modal-open');
}

async function saveManagedProfile(event) {
  event?.preventDefault();
  const user = communityUser();
  if (!user || !db) { requireCommunityLogin(); return; }
  const profile = {
    firstName: document.getElementById('profileFirstName').value.trim(),
    lastName: document.getElementById('profileLastName').value.trim(),
    institution: document.getElementById('profileInstitution').value.trim(),
    course: document.getElementById('profileCourse').value.trim(),
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  };
  if (!profile.firstName) { showNotification('Please enter your first name.', 'warning'); return; }
  const button = document.querySelector('#profileManagementForm button[type="submit"]');
  if (button) button.disabled = true;
  try {
    await db.collection('users').doc(user.uid).set(profile, { merge: true });
    await db.collection('public_profiles').doc(user.uid).set({
      uid: user.uid, ...profile, displayName: [profile.firstName, profile.lastName].filter(Boolean).join(' '),
      photoURL: user.photoURL || ''
    }, { merge: true });
    communityProfileCache = { uid: user.uid, ...profile, photoURL: user.photoURL || '' };
    if (user.updateProfile) await user.updateProfile({ displayName: [profile.firstName, profile.lastName].filter(Boolean).join(' ') });
    closeProfileManagement();
    communityLoaded.people = false;
    showNotification('Profile updated successfully.', 'success');
  } catch (err) {
    console.error('Profile update failed:', err);
    showNotification('Could not save your profile. Please try again.', 'error');
  } finally { if (button) button.disabled = false; }
}

// Keep profile dialogs dismissible on mobile keyboards and hardware Escape.
if (!window.__acadhubProfileEscapeBound) {
  window.__acadhubProfileEscapeBound = true;
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    closeCommunityProfile();
    closeProfileManagement();
    closePublicMaterial();
  });
}
