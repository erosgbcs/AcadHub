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
    window.publicMaterialSession = { cards, questions, cardIndex: 0, cardRevealed: false, questionIndex: 0, answers: {}, score: 0, finished: false };
    body.innerHTML = `<div class="community-material-tag">PUBLIC ${communityEsc(item.type === 'deck' ? 'DECK' : 'REVIEWER')}</div><h2 class="text-xl font-bold mb-1">${communityEsc(item.title || 'Untitled reviewer')}</h2><p class="text-xs opacity-60 mb-4">${communityEsc(item.subject || 'General')} · By ${communityEsc(item.authorName || 'AcadHub student')}</p><div class="community-study-toolbar"><span>${cards.length} flashcards · ${questions.length} questions</span><button class="community-study-btn" onclick="startPublicMaterialStudy()"><i class="fa-solid fa-graduation-cap mr-1"></i>Start studying</button></div><div id="publicMaterialStudy" class="community-study-area"><h3 class="community-section-title">Study material preview</h3><p class="text-sm opacity-70">Start studying to flip flashcards, answer questions, and track your score.</p><div class="community-material-preview">${cards.length ? `${cards.length} flashcards ready` : 'No flashcards'} · ${questions.length ? `${questions.length} practice questions ready` : 'No quiz questions'}</div></div>`;
  } catch (err) {
    console.error('Public material load failed:', err);
    body.innerHTML = '<div class="community-empty">Could not load this reviewer.</div>';
  }
}
function startPublicMaterialStudy() {
  const session = window.publicMaterialSession;
  if (!session) return;
  session.cardIndex = 0; session.cardRevealed = false; session.questionIndex = 0;
  session.answers = {}; session.score = 0; session.finished = false;
  renderPublicMaterialStudy();
}

function renderPublicMaterialStudy() {
  const session = window.publicMaterialSession;
  const host = document.getElementById('publicMaterialStudy');
  if (!session || !host) return;
  const cards = session.cards;
  const questions = session.questions;
  let html = '<div class="community-study-progress">';
  if (cards.length) {
    const card = cards[session.cardIndex];
    html += `<div class="community-study-heading"><h3>Flashcards</h3><span>${session.cardIndex + 1} / ${cards.length}</span></div><button class="community-study-flip" onclick="flipPublicMaterialCard()"><span class="community-study-kicker">${session.cardRevealed ? 'ANSWER' : 'QUESTION · TAP TO REVEAL'}</span><strong>${communityEsc(session.cardRevealed ? (card.back || card.answer || 'No answer provided') : (card.front || card.question || 'Question'))}</strong></button><div class="community-study-actions"><button class="community-study-btn secondary" onclick="movePublicMaterialCard(-1)" ${session.cardIndex === 0 ? 'disabled' : ''}>Previous</button><button class="community-study-btn" onclick="${session.cardRevealed ? 'movePublicMaterialCard(1)' : 'flipPublicMaterialCard()'}">${session.cardRevealed ? (session.cardIndex === cards.length - 1 ? 'Finish cards' : 'Next card') : 'Reveal answer'}</button></div>`;
  }
  if (questions.length) {
    if (session.questionIndex >= questions.length) {
      html += `<div class="community-study-result"><div class="community-study-kicker">QUIZ COMPLETE</div><strong>${session.score} / ${questions.length}</strong><p>You answered ${session.score} correctly out of ${questions.length}.</p><button class="community-study-btn" onclick="startPublicMaterialStudy()">Study again</button></div>`;
    } else {
      const i = session.questionIndex, q = questions[i], chosen = session.answers[i];
      html += `<div class="community-study-heading mt-5"><h3>Practice quiz</h3><span>${i + 1} / ${questions.length}</span></div><article class="public-flashcard"><p class="community-study-kicker">${communityEsc(q._type === 'multipleChoice' ? 'MULTIPLE CHOICE' : q._type === 'trueFalse' ? 'TRUE OR FALSE' : q._type.toUpperCase())}</p><p class="font-semibold mb-3">${communityEsc(q.question || q.prompt || q.text || 'Question')}</p>`;
      let options = q.options || (q._type === 'trueFalse' ? ['True', 'False'] : []);
      if (options.length) {
        options.forEach((option, oi) => {
          const correct = Number(q.correct) === oi || String(q.answer).toLowerCase() === String(option).toLowerCase();
          const selected = chosen !== undefined && Number(chosen) === oi;
          html += `<button class="community-study-option ${chosen !== undefined ? (correct ? 'correct' : selected ? 'incorrect' : '') : ''}" ${chosen !== undefined ? 'disabled' : ''} onclick="answerPublicMaterialQuestion(${oi})">${String.fromCharCode(65 + oi)}. ${communityEsc(option)}</button>`;
        });
      } else {
        html += `<p class="text-sm opacity-70">Answer: ${communityEsc(q.answer || 'Not provided')}</p><button class="community-study-btn mt-3" onclick="nextPublicMaterialQuestion()">${i === questions.length - 1 ? 'See results' : 'Next question'}</button>`;
      }
      if (chosen !== undefined) html += `<p class="community-study-feedback">${(Number(q.correct) === Number(chosen) || String(q.answer).toLowerCase() === String(options[Number(chosen)]).toLowerCase()) ? 'Correct!' : `Correct answer: ${communityEsc(options[Number(q.correct)] ?? q.answer ?? 'Not provided')}`}</p><button class="community-study-btn mt-3" onclick="nextPublicMaterialQuestion()">${i === questions.length - 1 ? 'See results' : 'Next question'}</button>`;
      html += '</article>';
    }
  }
  if (!cards.length && !questions.length) html += '<p class="text-sm opacity-70">This material has no interactive flashcards or supported quiz questions.</p>';
  host.innerHTML = html + '</div>';
}

function flipPublicMaterialCard() {
  const s = window.publicMaterialSession; if (!s || !s.cards.length) return;
  s.cardRevealed = !s.cardRevealed; renderPublicMaterialStudy();
}
function movePublicMaterialCard(direction) {
  const s = window.publicMaterialSession; if (!s) return;
  s.cardIndex = Math.max(0, Math.min(s.cards.length - 1, s.cardIndex + direction));
  s.cardRevealed = false; renderPublicMaterialStudy();
}
function answerPublicMaterialQuestion(optionIndex) {
  const s = window.publicMaterialSession; if (!s || s.answers[s.questionIndex] !== undefined) return;
  const q = s.questions[s.questionIndex];
  const options = q.options || (q._type === 'trueFalse' ? ['True', 'False'] : []);
  const isCorrect = Number(q.correct) === optionIndex || String(q.answer).toLowerCase() === String(options[optionIndex]).toLowerCase();
  s.answers[s.questionIndex] = optionIndex; if (isCorrect) s.score++;
  renderPublicMaterialStudy();
}
function nextPublicMaterialQuestion() {
  const s = window.publicMaterialSession; if (!s) return;
  s.questionIndex++; renderPublicMaterialStudy();
}

function closePublicMaterial() { document.getElementById('publicMaterialModal')?.classList.add('hidden'); if (!document.querySelector('.community-profile-modal:not(.hidden), #profileManagementModal:not(.hidden)')) document.body.classList.remove('modal-open'); }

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
