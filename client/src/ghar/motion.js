import { useEffect } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Flip } from 'gsap/Flip';
import { SplitText } from 'gsap/SplitText';
import { useGSAP } from '@gsap/react';
import Lenis from 'lenis';

gsap.registerPlugin(useGSAP, ScrollTrigger, Flip, SplitText);
gsap.defaults({ ease: 'power3.out', duration: 0.7 });

export { gsap, ScrollTrigger, Flip, SplitText, useGSAP };
export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let lenis = null;
export const pauseScroll = (paused) => lenis?.[paused ? 'stop' : 'start']();
export function scrollToEl(target) {
  if (lenis) lenis.scrollTo(target, { offset: -90, duration: 1.2 });
  else document.querySelector(target)?.scrollIntoView();
}

/** Smooth scrolling for the whole app, driven by GSAP's clock so ScrollTrigger stays in step. */
export function useSmoothScroll(pathname) {
  useEffect(() => {
    if (reducedMotion()) return undefined;
    lenis = new Lenis({ lerp: 0.12 });
    const tick = (t) => lenis.raf(t * 1000);
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
      lenis = null;
    };
  }, []);

  useEffect(() => {
    if (lenis) lenis.scrollTo(0, { immediate: true, force: true });
    else window.scrollTo(0, 0);
  }, [pathname]);
}

/** Rises [data-rise] elements into place the first time they are seen. Follows real visibility, so late layout shifts cannot leave one hidden. */
export function useRise(scope, deps) {
  useEffect(() => {
    if (reducedMotion()) return undefined;
    const waiting = gsap.utils.toArray('[data-rise]:not([data-risen])', scope.current);
    if (!waiting.length) return undefined;
    gsap.set(waiting, { y: 36, autoAlpha: 0 });
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).map((e) => e.target);
      if (!seen.length) return;
      seen.forEach((el) => { el.setAttribute('data-risen', ''); io.unobserve(el); });
      gsap.to(seen, { y: 0, autoAlpha: 1, stagger: 0.07, clearProps: 'transform,visibility,opacity' });
    });
    waiting.forEach((el) => io.observe(el));
    return () => io.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
