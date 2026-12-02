document.addEventListener('DOMContentLoaded', () => {
  const bubble = document.getElementById('askAiBubble');
  if (!bubble) return;

  // Restore saved position if available
  try {
    const savedX = localStorage.getItem('acadHub_aiBubble_x');
    const savedY = localStorage.getItem('acadHub_aiBubble_y');
    if (savedX !== null && savedY !== null) {
      bubble.style.right = 'auto';
      bubble.style.bottom = 'auto';
      bubble.style.left = `${savedX}px`;
      bubble.style.top = `${savedY}px`;
    }
  } catch (e) {}

  let isDragging = false;
  let startX, startY, initialX, initialY, hasMoved = false;

  const onStart = (clientX, clientY) => {
    isDragging = true;
    hasMoved = false;
    startX = clientX;
    startY = clientY;
    const rect = bubble.getBoundingClientRect();
    initialX = rect.left;
    initialY = rect.top;
    bubble.style.right = 'auto';
    bubble.style.bottom = 'auto';
    bubble.style.left = `${initialX}px`;
    bubble.style.top = `${initialY}px`;
  };

  const onMove = (clientX, clientY) => {
    if (!isDragging) return;
    const dx = clientX - startX;
    const dy = clientY - startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      hasMoved = true;
    }
    let newX = initialX + dx;
    let newY = initialY + dy;

    const maxX = window.innerWidth - bubble.offsetWidth;
    const maxY = window.innerHeight - bubble.offsetHeight;
    newX = Math.max(10, Math.min(newX, maxX - 10));
    newY = Math.max(10, Math.min(newY, maxY - 10));

    bubble.style.left = `${newX}px`;
    bubble.style.top = `${newY}px`;
  };

  const onEnd = () => {
    if (!isDragging) return;
    isDragging = false;
    if (hasMoved) {
      try {
        localStorage.setItem('acadHub_aiBubble_x', parseInt(bubble.style.left, 10));
        localStorage.setItem('acadHub_aiBubble_y', parseInt(bubble.style.top, 10));
      } catch (e) {}
    }
  };

  bubble.addEventListener('mousedown', (e) => {
    onStart(e.clientX, e.clientY);
  });
  window.addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY));
  window.addEventListener('mouseup', onEnd);

  bubble.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
      onStart(e.touches[e.touches.length - 1].clientX, e.touches[e.touches.length - 1].clientY);
    }
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (isDragging && e.touches.length === 1) {
      onMove(e.touches[0].clientX, e.touches[0].clientY);
    }
  }, { passive: true });
  window.addEventListener('touchend', onEnd);

  // Prevent click navigation if dragged
  bubble.addEventListener('click', (e) => {
    if (hasMoved) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
});

/**
 * Open a modal/sheet with an iOS-style entry animation.
 * @param {HTMLElement} el        - The overlay element (has .hidden, contains a .glass-card)
 * @param {string}      animation - Tailwind animation class for the inner card
 */
function iosOpen(el, animation = 'animate-ios-pop-in') {
  if (!el) return;

  // Clear any leftover exit-animation classes
  el.classList.remove(
    'hidden', 'is-closing',
    'animate-ios-fade-out', 'animate-ios-pop-out', 'animate-ios-sheet-down'
  );

  const card = el.querySelector('.glass-card');
  el.classList.add('animate-ios-fade-in');
  if (card) {
    // Reset any prior entry animation so it can re-trigger
    card.classList.remove(
      'animate-ios-pop-in', 'animate-ios-pop-out',
      'animate-ios-sheet-up', 'animate-ios-sheet-down'
    );
    void card.offsetWidth; // force reflow
    card.classList.add(animation);
  }

  el.setAttribute('aria-hidden', 'false');
}

/**
 * Close a modal/sheet with an iOS-style exit animation.
 * @param {HTMLElement} el        - The overlay element
 * @param {string}      animation - Tailwind animation class for the inner card
 * @param {number}      duration  - Must match your Tailwind animation duration
 */
function iosClose(el, animation = 'animate-ios-pop-out', duration = 250) {
  if (!el || el.classList.contains('hidden')) return;

  const card = el.querySelector('.glass-card');
  el.classList.add('is-closing', 'animate-ios-fade-out');
  if (card) {
    card.classList.remove(
      'animate-ios-pop-in', 'animate-ios-sheet-up'
    );
    card.classList.add(animation);
  }

  setTimeout(() => {
    el.classList.add('hidden');
    el.classList.remove('is-closing', 'animate-ios-fade-in', 'animate-ios-fade-out');
    if (card) {
      card.classList.remove(
        'animate-ios-pop-in', 'animate-ios-pop-out',
        'animate-ios-sheet-up', 'animate-ios-sheet-down'
      );
    }
    el.setAttribute('aria-hidden', 'true');
  }, duration);
}