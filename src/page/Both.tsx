import { useEffect, useRef } from 'react';

import type { Recorder } from '../engine/recorder';
import { rowsFor, Strip } from '../panel/strip';
import type { Lab, Snapshot } from './lab';
import { clock, type Text } from './text';

interface Props {
  lab: Lab;
  shot: Snapshot;
  t: Text;
  mirrored: boolean;
  calm: boolean;
}

/** The visitor's own seconds, once with the breakers on from start to end and once without any. */
export function Both({ lab, shot, t, mirrored, calm }: Props) {
  const { ui } = t;
  const sum = ({ served, degraded, failed }: Recorder['totals']) => served + degraded + failed;
  return (
    <section className="both quiet" aria-labelledby="both">
      <div className="both-words">
        <h2 id="both">{ui.both}</h2>
        <p>{ui.bothNote(clock(shot.picture.now), !shot.picture.touched)}</p>
      </div>
      {(['guarded', 'bare'] as const).map((which) => (
        <figure key={which}>
          <figcaption>
            <strong>{which === 'guarded' ? ui.withBreakers : ui.withoutBreakers}</strong>
            <span>{ui.failedOf(shot[which].failed, sum(shot[which]))}</span>
          </figcaption>
          <Paper lab={lab} which={which} t={t} mirrored={mirrored} calm={calm} />
        </figure>
      ))}
    </section>
  );
}

const HEIGHT = 0.96;

function Paper({ lab, which, t, mirrored, calm }: { lab: Lab; which: 'guarded' | 'bare'; t: Text; mirrored: boolean; calm: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current!;
    const pen = element.getContext('2d')!;
    let paper: Strip | null = null;
    let seen = false;
    let turned = -1;
    const fit = () => {
      const ratio = Math.min(devicePixelRatio, 2);
      element.width = Math.round(element.clientWidth * ratio);
      element.height = Math.round(element.clientHeight * ratio);
      const length = element.clientWidth / (element.clientHeight / HEIGHT);
      paper = new Strip({ length, height: HEIGHT }, element.height / HEIGHT, { mark: t.mark, clock }, mirrored);
      turned = -1;
    };
    // A canvas does not wait for typefaces, so the paper is cut only when they are there.
    const size = new ResizeObserver(fit);
    let gone = false;
    const faces = [document.fonts.load('600 20px "Panel Silk"'), ...(mirrored ? [document.fonts.load('600 20px "Panel Arabic"', 'اب')] : [])];
    void Promise.allSettled(faces).then(() => gone || size.observe(element));
    const eye = new IntersectionObserver(([entry]) => (seen = !!entry?.isIntersecting));
    eye.observe(element);
    const stop = lab.onFrame(() => {
      if (!paper) return;
      const { now, rate, ...records } = lab.shadows();
      // Printed also while out of sight. A strip that misses the start of a new session keeps the ink of the old one.
      paper.rows = rowsFor(rate);
      paper.print(records[which], now);
      if (!seen) return;
      const turn = paper.turn(calm ? Math.floor(now / 500) * 500 : now);
      if (turn === turned) return;
      turned = turn;
      // The newest column leaves at the end edge. The loop is drawn twice, so that its seam never shows.
      const long = paper.canvas.width;
      const at = mirrored ? -(long - turn * long) : element.width - turn * long;
      for (const shift of [-long, 0, long]) pen.drawImage(paper.canvas, Math.round(at + shift), 0);
    });
    return () => {
      gone = true;
      size.disconnect();
      eye.disconnect();
      stop();
    };
  }, [lab, which, t, mirrored, calm]);

  return <canvas ref={canvas} className="paper" aria-hidden="true" />;
}
