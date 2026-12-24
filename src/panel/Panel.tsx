import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { links, services, type LinkId, type ServiceId } from '../engine/graph';
import type { Picture } from '../engine/session';
import type { Lab } from '../page/lab';
import { clock, type Text } from '../page/text';
import upright from './drawing/upright.webp';
import wide from './drawing/wide.webp';
import { PanelDriver } from './driver';
import type { Area, PanelLayout } from './layout';
import { KNOB } from './lettering';
import type { TagText } from './scene/scene';
import { plateToWorld, project } from './view';

export const LATEST = 2000;
const NOTCH = 100;
/** A press that travels less than this is a click. */
const STEADY = 6;

export interface Knob {
  service: ServiceId;
  by: number;
}

interface Props {
  lab: Lab;
  picture: Picture;
  layout: PanelLayout;
  t: Text;
  calm: boolean;
  knob: Knob;
  onKnob: (knob: Knob) => void;
  tag: TagText | null;
  /** On a phone a tap chooses a cable and leaves the pulling to the bar under the thumb. */
  chosen: LinkId | null;
  onChoose: ((link: LinkId) => void) | null;
}

/** The place of a part on the stage, in shares of the stage, so that no script runs when the page is resized. */
function placed(layout: PanelLayout, { x, y, w, h }: Area, out = 0) {
  const a = project(layout, plateToWorld(layout, x, y, out), 1);
  const b = project(layout, plateToWorld(layout, x + w, y + h, out), 1);
  const share = (value: number) => `${(value * 100).toFixed(3)}%`;
  return { left: share(Math.min(a.x, b.x)), top: share(a.y * layout.aspect), width: share(Math.abs(b.x - a.x)), height: share((b.y - a.y) * layout.aspect) };
}

const around = (x: number, y: number, w: number, h: number): Area => ({ x: x - w / 2, y: y - h / 2, w, h });

export function Panel({ lab, picture, layout, t, calm, knob, onKnob, tag, chosen, onChoose }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<HTMLDivElement>(null);
  const [driver, setDriver] = useState<PanelDriver | null>(null);
  const [view, setView] = useState<'none' | 'live' | 'drawn'>('none');
  const [held, setHeld] = useState<LinkId | null>(null);
  const { ui } = t;

  useEffect(() => {
    const room = stage.current!.closest<HTMLElement>('.hero')!;
    const made = new PanelDriver(
      { room, stage: stage.current!, canvas: canvas.current!, drawn: drawn.current! },
      layout,
      t.plate,
      { mark: t.mark, clock },
      calm,
      links.map(({ id }) => id).filter((id) => !lab.snapshot().picture.plugged[id]),
      {
        shown: setView,
        seated: (link) => {
          if (!lab.snapshot().picture.plugged[link]) lab.act({ do: 'plug', link });
        },
      },
    );
    const stops = [lab.onFrame((dt, session) => made.frame(dt, session)), lab.onEvent((event) => made.hear(event))];
    setDriver(made);
    return () => {
      stops.forEach((stop) => stop());
      made.dispose();
      setDriver(null);
      setView('none');
    };
  }, [lab, layout, t, calm]);

  useEffect(() => {
    const { levers, lamps, busy, breakers } = picture;
    driver?.set({ levers, lamps, busy, breakers, knob: { service: knob.service, turn: knob.by / LATEST, name: t.service(knob.service), value: ui.lateShort(knob.by) } });
  }, [driver, picture, knob, t, ui]);
  useEffect(() => driver?.setRate(picture.settings.rate), [driver, picture.settings.rate]);
  useEffect(() => driver?.hang(tag), [driver, tag]);

  const places = useMemo(() => {
    const knobSize = layout.knob.r * 2 + 0.3;
    return {
      levers: links.map(({ id }) => placed(layout, around(layout.cords[id].lever.x, layout.cords[id].lever.y, layout.kind === 'wide' ? 0.5 : 0.42, 0.66))),
      jacks: Object.fromEntries(links.map(({ id }) => [id, placed(layout, around(layout.cords[id].in.x, layout.cords[id].in.y, 0.66, 0.66))])) as Record<LinkId, ReturnType<typeof placed>>,
      modules: services.map(({ id }) => {
        const { name, lamps, meter } = layout.cells[id];
        const top = name.y - layout.type.name - 0.03;
        const foot = Math.max(lamps.y, meter.y) + 0.12;
        const start = layout.mirrored ? Math.min(meter.x, lamps.x - 0.75) : Math.min(name.x, meter.x) - 0.04;
        const end = layout.mirrored ? Math.max(name.x, meter.x + meter.w) + 0.04 : Math.max(meter.x + meter.w, lamps.x + 0.75);
        return placed(layout, { x: start, y: top, w: end - start, h: foot - top });
      }),
      knob: placed(layout, around(layout.knob.x, layout.knob.y, knobSize, knobSize), 0.2),
      master: placed(layout, around(layout.master.x + layout.master.w / 2, layout.master.y + layout.master.h / 2, layout.master.w + 0.18, layout.master.h + 0.18), 0.05),
      head: placed(layout, layout.head, 0.28),
    };
  }, [layout]);

  const toggle = (link: LinkId) => {
    if (picture.plugged[link]) lab.act({ do: 'pull', link });
    else driver?.cords.plug(link);
  };

  return (
    <>
      <canvas ref={canvas} className="room" data-view={view} aria-hidden="true" />
      <div className="stage" data-view={view} data-kind={layout.kind} ref={stage} style={{ aspectRatio: layout.aspect }}>
        <div ref={drawn} className="drawn" aria-hidden="true">
          <img src={layout.kind === 'wide' ? wide : upright} alt="" draggable={false} />
        </div>
        <div className="controls" role="group" aria-label={ui.panel}>
          <button
            type="button"
            role="switch"
            aria-checked={picture.breakers}
            aria-label={ui.breakers}
            className="control master"
            style={places.master}
            onClick={() => lab.act({ do: 'breakers', on: !picture.breakers })}
          />
          <div role="group" aria-label={ui.cables}>
            {links.map(({ id }) => (
              <Plug
                key={id}
                id={id}
                label={picture.plugged[id] ? ui.pull(id) : ui.plug(id)}
                driver={driver}
                plugged={picture.plugged[id]}
                pressed={onChoose ? chosen === id : undefined}
                onPull={() => lab.act({ do: 'pull', link: id })}
                onToggle={() => toggle(id)}
                onTap={onChoose ? () => onChoose(id) : null}
                onHeld={(link) => {
                  setHeld(link);
                  if (!link) driver?.cords.agree(id, lab.snapshot().picture.plugged[id]);
                }}
              />
            ))}
          </div>
          {held && !picture.plugged[held] && <span className="target" style={places.jacks[held]} />}
          <div role="group" aria-label={ui.levers}>
            {links.map(({ id }, i) => (
              <button
                key={id}
                type="button"
                className="control lever"
                style={places.levers[i]}
                aria-label={ui.lever(id, picture.levers[id], picture.breakers)}
                aria-disabled={!picture.breakers}
                onClick={() => {
                  if (!picture.breakers) return;
                  if (picture.levers[id] === 'closed') lab.act({ do: 'trip', link: id });
                  else if (picture.levers[id] === 'open') lab.act({ do: 'try', link: id });
                }}
              />
            ))}
          </div>
          <div role="group" aria-label={ui.services}>
            {services.map(({ id, workers }, i) => (
              <button
                key={id}
                type="button"
                className="control module"
                style={places.modules[i]}
                aria-pressed={knob.service === id}
                aria-label={ui.module(id, ui.lamp[picture.lamps[id]], picture.busy[id], workers)}
                onClick={() => onKnob({ service: id, by: picture.slow[id] })}
              />
            ))}
          </div>
          <Dial label={ui.knob(knob.service)} text={ui.late(knob.by)} knob={knob} onKnob={onKnob} style={places.knob} />
          <button
            type="button"
            className="control head"
            style={places.head}
            aria-label={ui.tear}
            onClick={() => {
              driver?.tear();
              lab.tear();
            }}
          />
        </div>
      </div>
    </>
  );
}

interface PlugProps {
  id: LinkId;
  label: string;
  driver: PanelDriver | null;
  plugged: boolean;
  pressed: boolean | undefined;
  onPull: () => void;
  onToggle: () => void;
  onTap: (() => void) | null;
  onHeld: (link: LinkId | null) => void;
}

/** A plug can be dragged with a pointer or worked with a key. Its button stays over it wherever it lies. */
function Plug({ id, label, driver, plugged, pressed, onPull, onToggle, onTap, onHeld }: PlugProps) {
  const button = useRef<HTMLButtonElement>(null);
  const grip = useRef<{ x: number; y: number; moving: boolean; out: boolean } | null>(null);
  /** A mouse sends a click after a drag, which must not work the plug a second time. A finger sends none. */
  const dragged = useRef(false);

  useEffect(() => {
    driver?.grip(id, button.current);
    return () => driver?.grip(id, null);
  }, [driver, id]);

  const letGo = () => {
    const held = grip.current;
    grip.current = null;
    if (!held?.moving || !driver) return false;
    if (held.out) driver.release(id);
    else driver.cords.settleIn(id);
    onHeld(null);
    return true;
  };

  return (
    <button
      ref={button}
      type="button"
      className="control plug"
      data-link={id}
      aria-label={label}
      aria-pressed={pressed}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragged.current = false;
        grip.current = { x: event.clientX, y: event.clientY, moving: false, out: !plugged };
      }}
      onPointerEnter={(event) => event.pointerType === 'mouse' && plugged && driver?.hover(id, true)}
      onPointerLeave={() => plugged && driver?.hover(id, false)}
      onPointerMove={(event) => {
        const held = grip.current;
        if (!held || !driver) return;
        if (!held.moving) {
          if (Math.hypot(event.clientX - held.x, event.clientY - held.y) < STEADY) return;
          held.moving = true;
          driver.grab(id);
          onHeld(id);
          onTap?.();
        }
        const contact = driver.drag(id, event);
        if (!contact && !held.out) {
          held.out = true;
          onPull();
        }
      }}
      onPointerUp={() => {
        dragged.current = letGo();
      }}
      onPointerCancel={letGo}
      onClick={(event) => {
        // A key press has no pointer behind it, and always works the plug itself.
        const byKey = event.detail === 0;
        if (dragged.current && !byKey) {
          dragged.current = false;
          return;
        }
        if (onTap && !byKey) onTap();
        else onToggle();
      }}
    />
  );
}

interface DialProps {
  label: string;
  text: string;
  knob: Knob;
  onKnob: (knob: Knob) => void;
  style: ReturnType<typeof placed>;
}

function Dial({ label, text, knob, onKnob, style }: DialProps) {
  const turning = useRef<{ angle: number; by: number } | null>(null);
  const to = (by: number) => onKnob({ service: knob.service, by: Math.max(0, Math.min(LATEST, Math.round(by / NOTCH) * NOTCH)) });
  const angleOf = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.atan2(event.clientX - box.left - box.width / 2, box.top + box.height / 2 - event.clientY);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowUp: NOTCH, ArrowRight: NOTCH, ArrowDown: -NOTCH, ArrowLeft: -NOTCH, PageUp: NOTCH * 5, PageDown: -NOTCH * 5, Home: -LATEST, End: LATEST };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    to(knob.by + step);
  };
  return (
    <div
      className="control knob"
      style={style}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={LATEST}
      aria-valuenow={knob.by}
      aria-valuetext={text}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        turning.current = { angle: angleOf(event), by: knob.by };
      }}
      onPointerMove={(event) => {
        const held = turning.current;
        if (!held) return;
        const angle = angleOf(event);
        // The short way round, so that passing the bottom does not throw the knob back to the start.
        const turned = Math.atan2(Math.sin(angle - held.angle), Math.cos(angle - held.angle));
        held.angle = angle;
        held.by = Math.max(0, Math.min(LATEST, held.by + (turned / (KNOB.to - KNOB.from)) * LATEST));
        to(held.by);
      }}
      onPointerUp={() => (turning.current = null)}
      onPointerCancel={() => (turning.current = null)}
    />
  );
}
