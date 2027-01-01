import gsap from 'gsap';
import { Flip } from 'gsap/Flip';
import { CustomEase } from 'gsap/CustomEase';
import { Observer } from 'gsap/Observer';

// Register GSAP plugins once at module load
gsap.registerPlugin(Flip, CustomEase, Observer);

// Signature Postmortem curve: crisp, weighted, zero bounce
export const POSTMORTEM_EASE = CustomEase.create('postmortem', '0.22, 1, 0.36, 1');

export { gsap, Flip, Observer };

/**
 * Attaches a silky cursor-reactive optical spotlight & subtle CSS-variable
 * pointer coordinates (`--mx`, `--my`, `--px`, `--py`) on the root shell using
 * GSAP quickTo so Liquid Glass rims and monochrome surfaces glint as the cursor moves.
 */
export function attachCursorLight(root: HTMLElement): () => void {
  const xPct = gsap.quickTo(root, '--cursor-x', { duration: 0.45, ease: POSTMORTEM_EASE });
  const yPct = gsap.quickTo(root, '--cursor-y', { duration: 0.45, ease: POSTMORTEM_EASE });
  const xNorm = gsap.quickTo(root, '--cursor-nx', { duration: 0.55, ease: POSTMORTEM_EASE });
  const yNorm = gsap.quickTo(root, '--cursor-ny', { duration: 0.55, ease: POSTMORTEM_EASE });

  const onMove = (e: PointerEvent) => {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    xPct((e.clientX / w) * 100);
    yPct((e.clientY / h) * 100);
    xNorm((e.clientX / w) * 2 - 1);
    yNorm((e.clientY / h) * 2 - 1);
  };

  window.addEventListener('pointermove', onMove, { passive: true });
  return () => window.removeEventListener('pointermove', onMove);
}

/** Smoothly attaches localized specular highlight tracking to any card/panel element. */
export function attachSurfaceSpotlight(el: HTMLElement | null): (() => void) | void {
  if (!el) return;
  const rx = gsap.quickTo(el, '--spot-x', { duration: 0.28, ease: 'power2.out' });
  const ry = gsap.quickTo(el, '--spot-y', { duration: 0.28, ease: 'power2.out' });
  const op = gsap.quickTo(el, '--spot-op', { duration: 0.25, ease: 'power2.out' });

  const onMove = (e: PointerEvent) => {
    const rect = el.getBoundingClientRect();
    rx(e.clientX - rect.left);
    ry(e.clientY - rect.top);
    op(1);
  };
  const onLeave = () => op(0);

  el.addEventListener('pointermove', onMove, { passive: true });
  el.addEventListener('pointerleave', onLeave, { passive: true });
  return () => {
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerleave', onLeave);
  };
}

/** Tweens a displayed number smoothly with GSAP on value changes (accuracy, game rating). */
export function tweenNumber(
  el: HTMLElement | null,
  target: number,
  decimals = 0,
  duration = 0.55
): gsap.core.Tween | null {
  if (!el) return null;
  const current = parseFloat(el.textContent || '0');
  const start = Number.isFinite(current) ? current : 0;
  const obj = { v: start };
  return gsap.to(obj, {
    v: target,
    duration,
    ease: POSTMORTEM_EASE,
    onUpdate: () => {
      el.textContent = decimals > 0 ? obj.v.toFixed(decimals) : String(Math.round(obj.v));
    },
  });
}

/** Entrance stagger for primary workspace blocks (single calm reveal on load). */
export function animateEntrance(targets: gsap.TweenTarget): gsap.core.Tween {
  return gsap.fromTo(
    targets,
    { opacity: 0, y: 12 },
    { opacity: 1, y: 0, duration: 0.48, stagger: 0.05, ease: POSTMORTEM_EASE, clearProps: 'transform' }
  );
}
