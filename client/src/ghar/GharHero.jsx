import React, { Suspense, lazy, useCallback, useRef } from 'react';
import { ArrowDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { gsap, reducedMotion, scrollToEl, SplitText, useGSAP } from './motion';

const TiffinScene = lazy(() => import('./TiffinScene'));

function useScene(root) {
  return useCallback(() => {
    gsap.to(root.current?.querySelector('.gk-canvas') || [], { autoAlpha: 1, duration: 1.2 });
  }, [root]);
}

/** Pinned story: scrolling opens the tiffin while the three steps pass by. */
export default function GharHero({ fee }) {
  const root = useRef(null);
  const progress = useRef({ value: 0 });
  const onReady = useScene(root);

  useGSAP(() => {
    if (reducedMotion()) {
      progress.current.value = 0.7;
      return undefined;
    }
    const panels = gsap.utils.toArray('.gk-panel');
    const split = SplitText.create('.gk-hero-title', { type: 'words,chars', aria: 'auto' });
    gsap.from(split.chars, { yPercent: 70, autoAlpha: 0, stagger: 0.025, duration: 0.9, delay: 0.15 });
    gsap.from('.gk-hero-in', { y: 24, autoAlpha: 0, stagger: 0.1, delay: 0.6 });

    gsap.set(panels.slice(1), { autoAlpha: 0, y: 60 });
    const tl = gsap.timeline({ scrollTrigger: { trigger: root.current, start: 'top top', end: 'bottom bottom', scrub: 0.6 }, defaults: { ease: 'none' } });
    tl.to(progress.current, { value: 1, duration: 4 }, 0);
    panels.forEach((panel, i) => {
      if (i) tl.to(panel, { autoAlpha: 1, y: 0, duration: 0.35, ease: 'power2.out' }, i - 0.05);
      if (i < panels.length - 1) tl.to(panel, { autoAlpha: 0, y: -60, duration: 0.3, ease: 'power2.in' }, i + 0.68);
    });
    return () => split.revert();
  }, { scope: root });

  return (
    <section className="gk-hero" ref={root}>
      <div className="gk-stage">
        <Suspense fallback={null}><TiffinScene progress={progress} onReady={onReady} /></Suspense>
        <div className="gk-shade" />
        <div className="container gk-panels">
          <div className="gk-panel">
            <h1 className="gk-hero-title">Ghar Ka Khana</h1>
            <p className="gk-hero-in">Small kitchens near your college cook something different every day. See what is on tonight and book your plate.</p>
            <div className="gk-hero-in gk-hero-actions">
              <button type="button" className="btn btn-primary" onClick={() => scrollToEl('#menus')}>See open menus <ArrowDown size={17} /></button>
              <Link className="btn gk-btn-glass" to="/campus-picks">What students like</Link>
            </div>
          </div>
          <div className="gk-panel">
            <h2>The kitchen snaps its menu board</h2>
            <p>We read the dishes and prices. The owner checks every line before you can order.</p>
          </div>
          <div className="gk-panel">
            <h2>You book a plate, on your own</h2>
            <p>No group, no minimum order. A ₹90 meal plus the ₹{fee} drop fee is ₹{90 + fee}, and that is what you pay.</p>
          </div>
          <div className="gk-panel">
            <h2>It arrives at your gate</h2>
            <p>One drop for everyone at your college. Give your 4-digit code and take your own bag.</p>
            <button type="button" className="btn btn-primary" onClick={() => scrollToEl('#menus')}>See open menus <ArrowDown size={17} /></button>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Shorter version for the home page. The tiffin opens by itself. */
export function HomeHero() {
  const root = useRef(null);
  const progress = useRef({ value: 0 });
  const reveal = useScene(root);
  const onReady = useCallback(() => {
    reveal();
    if (reducedMotion()) progress.current.value = 0.6;
    else gsap.to(progress.current, { value: 0.62, duration: 3.4, delay: 0.5, ease: 'power2.inOut' });
  }, [reveal]);

  useGSAP(() => {
    if (reducedMotion()) return undefined;
    const split = SplitText.create('h1', { type: 'words', aria: 'auto' });
    gsap.from(split.words, { yPercent: 60, autoAlpha: 0, stagger: 0.08, duration: 0.9 });
    gsap.from('.gk-hero-in', { y: 20, autoAlpha: 0, stagger: 0.1, delay: 0.4 });
    return () => split.revert();
  }, { scope: root });

  return (
    <section className="gk-home-hero" ref={root}>
      <Suspense fallback={null}><TiffinScene progress={progress} onReady={onReady} /></Suspense>
      <div className="gk-shade" />
      <div className="gk-home-copy">
        <h1>Aaj kya khaoge?</h1>
        <p className="gk-hero-in">Home-style meals from small kitchens near campus, dropped at your college gate.</p>
        <div className="gk-hero-in gk-hero-actions">
          <Link className="btn btn-primary" to="/ghar-ka-khana">See today&apos;s menus</Link>
          <Link className="btn gk-btn-glass" to="/campus-picks">Campus Picks</Link>
        </div>
      </div>
    </section>
  );
}
