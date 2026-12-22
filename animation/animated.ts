/**
 * HAYAHAY OKE — Smooth UI Animation Controller
 * Handles page transitions, floating orbs, equalizer bars,
 * karaoke lyric glow, and import pop-ups.
 */

export type PageId = 'Home' | 'My Songs' | 'Karaoke' | 'MIDI Studio' | 'Backgrounds' | 'Settings';

/** Trigger a smooth page transition when navigating */
export function animatePageEnter(container: HTMLElement | null) {
  if (!container) return;
  container.classList.remove('page-enter');
  // Force reflow so the animation re-runs
  void container.offsetWidth;
  container.classList.add('page-enter');
}

/** Animate the active nav pill */
export function animateNavPill(button: HTMLElement | null) {
  if (!button) return;
  button.classList.remove('nav-pulse');
  void button.offsetWidth;
  button.classList.add('nav-pulse');
}

/** Animated equalizer bars for the Home hero disc */
export function startEqualizer(bars: NodeListOf<HTMLElement> | null) {
  if (!bars || !bars.length) return () => {};
  let raf = 0;
  let t = 0;

  const tick = () => {
    t += 0.06;
    bars.forEach((bar, i) => {
      const wave = Math.abs(Math.sin(t + i * 0.45));
      const height = 16 + wave * 78;
      bar.style.height = `${height}%`;
    });
    raf = requestAnimationFrame(tick);
  };

  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

/** Pulsing glow for the currently playing karaoke lyric line */
export function animateActiveLyric(el: HTMLElement | null) {
  if (!el) return;
  el.classList.remove('lyric-pop');
  void el.offsetWidth;
  el.classList.add('lyric-pop');
}

/** Smoothly reveal the import popup progress bar */
export function animateProgressFill(el: HTMLElement | null, percent: number) {
  if (!el) return;
  el.style.width = '0%';
  requestAnimationFrame(() => {
    el.style.width = `${Math.min(100, Math.max(0, percent))}%`;
  });
}

/** Staggered entrance for song rows */
export function staggerSongRows(container: HTMLElement | null) {
  if (!container) return;
  const rows = container.querySelectorAll<HTMLElement>('.song-row');
  rows.forEach((row, i) => {
    row.style.opacity = '0';
    row.style.transform = 'translateY(8px)';
    row.style.animation = `rowFadeIn 0.35s ease-out forwards`;
    row.style.animationDelay = `${Math.min(i * 35, 280)}ms`;
  });
}