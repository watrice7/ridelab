import { useEffect, useRef, type RefObject } from 'react';
import type { Route } from '../world/route';
import { World, type Look, type Quality, type View, type WorldState } from '../world/world';

interface Props { route: Route; view: View; quality: Quality; state(now: number): WorldState; look?: Look; rear?: RefObject<HTMLElement | null> }

export function WorldView({ route, view, quality, state, look, rear }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<World | null>(null);
  const read = useRef(state);
  read.current = state;

  useEffect(() => {
    const el = canvas.current!;
    let w: World;
    try { w = new World(el, route, look); } catch (e) { console.error('3D is not available', e); return; }
    world.current = w;
    (window as unknown as Record<string, unknown>).ridelabWorld = w;
    const ro = new ResizeObserver(([e]) => w.resize(Math.round(e.contentRect.width), Math.round(e.contentRect.height)));
    ro.observe(el.parentElement!);
    let raf = 0;
    let last = performance.now();
    let drawn = last;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      // The page decides where the rear camera sits; the world draws into that spot.
      const box = rear?.current?.getBoundingClientRect();
      const at = box && el.getBoundingClientRect();
      w.rear = box && at ? { x: box.left - at.left, y: box.top - at.top, w: box.width, h: box.height } : null;
      w.update(read.current(now), dt);
      if (w.render(now - drawn)) drawn = now;
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); w.dispose(); world.current = null; };
  }, [route, look, rear]);
  useEffect(() => { if (world.current) { world.current.view = view; world.current.quality = quality; world.current.snap(); } }, [view, quality, route]);
  return <canvas ref={canvas} className="world" aria-hidden="true" />;
}
