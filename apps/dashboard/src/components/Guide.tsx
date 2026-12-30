import { useEffect, useState, useRef } from 'react';
import { Icon } from './Icon';

export function useFlight(trash: boolean, potential: boolean, held: boolean, expand: () => void) {
  const [off, setOff] = useState(() => localStorage.getItem('dsa-guide') === 'off');
  const [reduced, setReduced] = useState(
    () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [phase, setPhase] = useState(0);
  const [second, setSecond] = useState(false);
  const [blocked, block] = useState(false);
  const elapsed = useRef(0);
  const plane = useRef<HTMLSpanElement>(null);
  const latest = useRef(expand);
  useEffect(() => {
    latest.current = expand;
  });
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () =>
      block(
        document.hidden ||
          !!document.querySelector('dialog[open], [role=menu], [aria-expanded=true]:focus'),
      );
    const change = () => setReduced(media.matches);
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['open', 'aria-expanded'],
      childList: true,
      subtree: true,
    });
    document.addEventListener('visibilitychange', sync);
    media.addEventListener('change', change);
    change();
    sync();
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      media.removeEventListener('change', change);
    };
  }, []);
  useEffect(() => {
    elapsed.current = 0;
    setPhase(0);
    setSecond(false);
  }, [trash, potential, off, reduced]);
  const active = trash && (!second || !potential) ? 1 : potential ? 2 : 0;
  const paused = blocked || held || off || reduced || !active;
  useEffect(() => {
    if (paused) return;
    let last = performance.now(),
      frame = 0;
    const tick = (now: number) => {
      elapsed.current += Math.max(0, Math.min(100, now - last));
      last = now;
      const ms = elapsed.current;
      if (plane.current)
        plane.current.style.transform = 'rotate(' + Math.min(360, (ms * 360) / 6000) + 'deg)';
      if (ms >= 18000) {
        elapsed.current = 0;
        setPhase(0);
        setSecond((s) => !s);
      } else if (ms >= 6000 && phase < 2) {
        setPhase(2);
        if (active === 1) latest.current();
      } else if (ms >= 3000 && phase === 0) setPhase(1);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [paused, active, phase]);
  return {
    active,
    phase,
    plane,
    animated: !off && !reduced && phase < 2,
    paused,
    off,
    toggle: () => {
      localStorage.setItem('dsa-guide', off ? 'on' : 'off');
      setOff(!off);
    },
  };
}

export function Beacon({ step, flight }: { step: number; flight: ReturnType<typeof useFlight> }) {
  const flying = flight.active === step && flight.animated;
  return (
    <span
      className="relative grid h-16 w-16 shrink-0 place-items-center rounded-full border border-current"
      aria-hidden="true"
    >
      <Icon name={step === 1 ? 'trash' : 'sparkle'} size={23} />
      {flying && (
        <span className="absolute inset-0" ref={flight.plane}>
          <svg
            viewBox="0 0 64 32"
            width="52"
            height="26"
            className="absolute -top-3 left-1.5"
            fill="currentColor"
          >
            <circle cx="4" cy="16" r="3" opacity=".25" />
            <circle cx="12" cy="15" r="5" opacity=".45" />
            <path fill="#f39825" d="M11 16L28 10V22Z" />
            <path d="M23 9L18 2L28 3L37 8Q53 6 63 16Q53 26 37 24L28 29L18 30L23 23Z" />
            <circle cx="47" cy="16" r="5" fill="white" />
            <circle cx="47" cy="16" r="3" fill="#153766" />
          </svg>
        </span>
      )}
      <b className="absolute -bottom-1 end-0 rounded-full bg-blue-700 px-1.5 text-xs text-white">
        {step}
      </b>
    </span>
  );
}
