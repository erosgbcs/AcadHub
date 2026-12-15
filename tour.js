// ============================================================
// ACADHUB — FIRST-TIME ONBOARDING TOUR
// ============================================================
(function () {
  'use strict';

  const LS_DONE = 'acadhub_tour_done';

  // A step with no `selector` is a centered card (welcome / finish).
  // A step with a `tab` switches to that tab first, so its target can be found.
  const STEPS = [
    {
      title: 'Welcome to AcadHub 👋',
      body: 'A quick 30-second tour of how to turn your notes into flashcards and quizzes.',
      nextLabel: 'Start tour',
    },
    {
      selector: '#tabContainer',
      title: 'Your navigation bar',
      body: 'Switch between Home, Notes, Reviewer, Community and Calendar from here.',
      placement: 'top',
    },
    {
      selector: '#studyPlanCard',
      tab: 'home',
      title: "Today's study plan",
      body: 'AcadHub uses spaced repetition to show what to review today. Tap Start Review Session to begin.',
      placement: 'bottom',
    },
    {
      selector: '#tabNotes',
      title: 'Notes',
      body: 'Write and organize notes by subject. They are the raw material for your reviewers.',
      placement: 'top',
    },
    {
      selector: '#studyNotes',
      tab: 'reviewer',
      title: 'Add your material',
      body: 'In Reviewer, paste notes or upload PDF, DOCX, PPTX or image files. Then pick what to generate.',
      placement: 'bottom',
    },
    {
      selector: '#configToggle',
      tab: 'reviewer',
      title: 'Choose what to generate',
      body: 'Tap Edit to set how many flashcards and questions you want (up to 50 each). Everything starts at 0, and your choices are remembered after you generate.',
      placement: 'bottom',
    },
    {
      selector: '#submitBtn',
      tab: 'reviewer',
      title: 'Generate',
      body: 'Press Generate and AI builds key concepts, flashcards and a practice quiz from your material.',
      placement: 'top',
    },
    {
      selector: '#tabCommunity',
      title: 'Community',
      body: 'Browse reviewers shared by other students and save them to your own library.',
      placement: 'top',
    },
    {
      selector: '#tabCalendar',
      tab: 'calendar',
      title: 'Calendar',
      body: 'Track deadlines for exams, quizzes and projects so nothing sneaks up on you.',
      placement: 'top',
    },
    {
      selector: '#tabMore',
      title: 'More tools',
      body: 'Test My Limits (timed quizzes), Settings, the file converter and your subject library live here.',
      placement: 'top',
    },
    {
      selector: '#askAiBubble',
      title: 'Ask AI',
      body: 'Tap this button anytime to chat with a study assistant grounded in your saved library. You can drag it out of the way.',
      placement: 'left',
    },
    {
      selector: '#profileButton',
      tab: 'home',
      title: 'Your account',
      body: 'Sign in to sync notes, reviewers and progress across devices.',
      placement: 'bottom',
    },
    {
      title: "You're all set 🎉",
      body: 'You can replay this tour anytime from Settings → Replay tutorial.',
      nextLabel: 'Get started',
    },
  ];

  let currentStep = 0;
  let direction = 1;
  let isOpen = false;
  let startTab = null;
  let navToken = 0;

  let root, overlay, spotlight, tooltip, titleEl, bodyEl, prevBtn, nextBtn, skipBtn, countEl, barEl;

  // ---------- storage (never throw) ----------
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }

  // ---------- DOM ----------
  function buildDOM() {
    if (document.getElementById('tourRoot')) return;

    root = document.createElement('div');
    root.id = 'tourRoot';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="tour-overlay" id="tourOverlay"></div>
      <div class="tour-spotlight" id="tourSpotlight"></div>
      <div class="tour-tooltip" id="tourTooltip" role="dialog" aria-modal="true" aria-labelledby="tourTitle" aria-describedby="tourBody">
        <div class="tour-progress">
          <span class="tour-count" id="tourCount" aria-live="polite"></span>
          <div class="tour-bar"><div id="tourBar"></div></div>
        </div>
        <h3 class="tour-title" id="tourTitle"></h3>
        <p class="tour-body" id="tourBody"></p>
        <div class="tour-actions">
          <button type="button" class="tour-btn tour-btn-skip" id="tourSkip">Skip tour</button>
          <div class="tour-btn-group">
            <button type="button" class="tour-btn tour-btn-prev" id="tourPrev">Back</button>
            <button type="button" class="tour-btn tour-btn-next" id="tourNext">Next</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(root);

    overlay   = document.getElementById('tourOverlay');
    spotlight = document.getElementById('tourSpotlight');
    tooltip   = document.getElementById('tourTooltip');
    titleEl   = document.getElementById('tourTitle');
    bodyEl    = document.getElementById('tourBody');
    prevBtn   = document.getElementById('tourPrev');
    nextBtn   = document.getElementById('tourNext');
    skipBtn   = document.getElementById('tourSkip');
    countEl   = document.getElementById('tourCount');
    barEl     = document.getElementById('tourBar');

    prevBtn.addEventListener('click', prev);
    nextBtn.addEventListener('click', next);
    skipBtn.addEventListener('click', finish);

    // Tapping the dimmed area must not end the tour by accident — just nudge the card.
    overlay.addEventListener('click', () => {
      tooltip.classList.remove('tour-nudge');
      void tooltip.offsetWidth;
      tooltip.classList.add('tour-nudge');
    });
  }

  function bindGlobal() {
    document.addEventListener('keydown', onKeydown);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
  }
  function unbindGlobal() {
    document.removeEventListener('keydown', onKeydown);
    window.removeEventListener('resize', reposition);
    window.removeEventListener('scroll', reposition, true);
  }

  function onKeydown(e) {
    if (!isOpen) return;
    if (e.key === 'Escape') { e.preventDefault(); finish(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); next(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); return; }
    if (e.key === 'Tab') {            // keep keyboard focus inside the card
      const f = [skipBtn, prevBtn, nextBtn].filter(b => b && !b.disabled);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  }

  // ---------- Steps ----------
  function isVisible(el) {
    return !!el && (el.offsetParent !== null || el.getClientRects().length > 0) &&
           el.getBoundingClientRect().width > 0;
  }

  function resolveTarget(step) {
    if (!step.selector) return null;
    const el = document.querySelector(step.selector);
    return isVisible(el) ? el : null;
  }

  // Steps whose target is on another tab can't be checked up front, so they count as available.
  function stepMayExist(step) {
    return !step.selector || !!step.tab || !!resolveTarget(step);
  }

  function totalSteps() { return STEPS.filter(stepMayExist).length; }
  function stepNumber(index) { return STEPS.slice(0, index + 1).filter(stepMayExist).length; }

  function goToStep(index, dir) {
    direction = dir || direction;
    if (index < 0) index = 0;
    if (index >= STEPS.length) { finish(); return; }

    currentStep = index;
    const step = STEPS[index];
    const token = ++navToken;

    if (step.tab && typeof window.switchTab === 'function') {
      try { window.switchTab(step.tab); } catch (e) { /* ignore */ }
    }

    // Give the tab switch / layout a couple of frames, then retry briefly if needed
    let tries = 0;
    const attempt = () => {
      if (token !== navToken || !isOpen) return;
      if (!step.selector) { show(step, null); return; }
      const el = resolveTarget(step);
      if (el) { show(step, el); return; }
      if (++tries < 6) { setTimeout(attempt, 60); return; }
      // Target missing: skip in whichever direction the user was travelling
      const nextIndex = index + direction;
      if (nextIndex < 0) goToStep(index + 1, 1);
      else goToStep(nextIndex, direction);
    };
    requestAnimationFrame(() => requestAnimationFrame(attempt));
  }

  function show(step, el) {
    renderContent(step);                       // fill text first so the card is measured correctly
    if (el) {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      requestAnimationFrame(() => place(step, el));
    } else {
      place(step, null);
    }
    nextBtn.focus({ preventScroll: true });
  }

  function place(step, el) {
    positionSpotlight(el, step.padding || 8);
    positionTooltip(el, step);
    tooltip.classList.remove('tour-enter');
    void tooltip.offsetWidth;
    tooltip.classList.add('tour-enter');
  }

  function positionSpotlight(el, pad) {
    if (!el) {
      // Centered step: zero-size hole in the middle (the shadow dims everything), no ring
      spotlight.classList.add('tour-spot-none');
      spotlight.style.top = window.innerHeight / 2 + 'px';
      spotlight.style.left = window.innerWidth / 2 + 'px';
      spotlight.style.width = '0px';
      spotlight.style.height = '0px';
      return;
    }
    spotlight.classList.remove('tour-spot-none');
    const r = el.getBoundingClientRect();
    spotlight.style.top = (r.top - pad) + 'px';
    spotlight.style.left = (r.left - pad) + 'px';
    spotlight.style.width = (r.width + pad * 2) + 'px';
    spotlight.style.height = (r.height + pad * 2) + 'px';
    const radius = parseFloat(getComputedStyle(el).borderRadius);
    spotlight.style.borderRadius = (Number.isFinite(radius) ? radius + pad : 14) + 'px';
  }

  function positionTooltip(el, step) {
    const margin = 14;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    tooltip.classList.remove('tour-arrow-top', 'tour-arrow-bottom', 'tour-arrow-none');
    tooltip.style.display = 'block';
    const t = tooltip.getBoundingClientRect();

    if (!el) {                                  // centered card
      tooltip.classList.add('tour-arrow-none');
      tooltip.style.left = Math.max(8, (vw - t.width) / 2) + 'px';
      tooltip.style.top = Math.max(8, (vh - t.height) / 2) + 'px';
      return;
    }

    const r = el.getBoundingClientRect();
    let top, left;
    const placement = step.placement || 'bottom';
    const spaceAbove = r.top - margin - 8;
    const spaceBelow = vh - r.bottom - margin - 8;

    if (placement === 'left' || placement === 'right') {
      left = placement === 'left' ? r.left - t.width - margin : r.right + margin;
      top = r.top + (r.height - t.height) / 2;
      if (left < 8 || left + t.width > vw - 8) {   // no room at the side → fall back to above/below
        top = spaceAbove >= t.height || spaceAbove > spaceBelow ? r.top - t.height - margin : r.bottom + margin;
        left = r.left + (r.width - t.width) / 2;
        tooltip.classList.add(top < r.top ? 'tour-arrow-bottom' : 'tour-arrow-top');
      } else {
        tooltip.classList.add('tour-arrow-none');
      }
    } else {
      // Prefer the requested side, flip if the card would not fit
      const wantTop = placement === 'top';
      const fitsTop = spaceAbove >= t.height;
      const fitsBottom = spaceBelow >= t.height;
      const useTop = wantTop ? (fitsTop || !fitsBottom) : (!fitsBottom && fitsTop);
      top = useTop ? r.top - t.height - margin : r.bottom + margin;
      left = r.left + (r.width - t.width) / 2;
      tooltip.classList.add(useTop ? 'tour-arrow-bottom' : 'tour-arrow-top');
    }

    left = Math.max(8, Math.min(left, vw - t.width - 8));
    top  = Math.max(8, Math.min(top,  vh - t.height - 8));
    tooltip.style.top = top + 'px';
    tooltip.style.left = left + 'px';

    const arrowX = (r.left + r.width / 2) - left;
    tooltip.style.setProperty('--tour-arrow-x', Math.max(20, Math.min(arrowX, t.width - 20)) + 'px');
  }

  function reposition() {
    if (!isOpen) return;
    const step = STEPS[currentStep];
    if (!step) return;
    const el = resolveTarget(step);
    if (step.selector && !el) return;
    positionSpotlight(el, step.padding || 8);
    positionTooltip(el, step);
  }

  function renderContent(step) {
    titleEl.textContent = step.title || '';
    bodyEl.textContent  = step.body  || '';
    const total = totalSteps();
    const n = Math.min(stepNumber(currentStep), total);
    countEl.textContent = `Step ${n} of ${total}`;
    barEl.style.width = Math.round((n / total) * 100) + '%';
    prevBtn.disabled = n <= 1;
    const last = currentStep === STEPS.length - 1;
    nextBtn.textContent = step.nextLabel || (last ? 'Finish' : 'Next');
    skipBtn.classList.toggle('tour-hidden', last);
  }

  // ---------- Public API ----------
  function next() { goToStep(currentStep + 1, 1); }
  function prev() { goToStep(currentStep - 1, -1); }

  function finish() {
    if (!isOpen && lsGet(LS_DONE) === 'true') return;
    isOpen = false;
    navToken++;
    lsSet(LS_DONE, 'true');
    if (root) root.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('tour-active');
    if (tooltip)   tooltip.style.display   = 'none';
    if (spotlight) spotlight.style.display = 'none';
    if (overlay)   overlay.style.display   = 'none';
    unbindGlobal();
    // Leave the user where they started, not on whatever tab the tour ended on
    if (startTab && typeof window.switchTab === 'function') {
      try { window.switchTab(startTab); } catch (e) { /* ignore */ }
    }
    startTab = null;
  }

  function anotherModalOpen() {
    return !!document.querySelector('[data-modal]:not(.hidden)');
  }

  function start(force) {
    if (isOpen) return;
    if (lsGet(LS_DONE) === 'true' && !force) return;
    if (!force && anotherModalOpen()) return;

    buildDOM();

    startTab = (typeof window.currentTab === 'string' && window.currentTab) ||
               (typeof currentTab === 'string' ? currentTab : 'home');
    currentStep = 0;
    direction = 1;
    isOpen = true;

    root.setAttribute('aria-hidden', 'false');
    document.body.classList.add('tour-active');
    overlay.style.display = 'block';
    spotlight.style.display = 'block';
    tooltip.style.display = 'block';
    bindGlobal();

    goToStep(0, 1);
  }

  function restart() {
    // Settings sheet is a modal — close it so it doesn't cover the tour
    try { if (typeof toggleSettingsModal === 'function' &&
              !document.getElementById('settingsModal')?.classList.contains('hidden')) toggleSettingsModal(); } catch (e) { /* ignore */ }
    try { localStorage.removeItem(LS_DONE); } catch (e) { /* ignore */ }
    isOpen = false;
    start(true);
  }

  function isFinished() { return lsGet(LS_DONE) === 'true'; }

  // ---------- Auto-start ----------
  function autoStart() {
    const tryStart = (attempts = 0) => {
      if (attempts > 40) return;                 // give up after ~10s
      const splash = document.getElementById('splashScreen');
      const splashGone = !splash || splash.classList.contains('splash-hide');
      if (!splashGone) { setTimeout(() => tryStart(attempts + 1), 250); return; }
      setTimeout(function waitForModals(n = 0) {
        // Don't open on top of a sign-in / settings sheet — wait until it is closed
        if (isFinished() || isOpen) return;
        if (anotherModalOpen() && n < 30) { setTimeout(() => waitForModals(n + 1), 1000); return; }
        start(false);
      }, 600);
    };
    tryStart();
  }

  window.Tour = { start, restart, finish, isFinished };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoStart);
  else autoStart();
})();
