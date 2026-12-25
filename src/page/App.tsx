import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import type { LinkId } from '../engine/graph';
import { storyOf } from '../engine/story';
import { layoutFor } from '../panel/layout';
import { Panel, type Knob } from '../panel/Panel';
import type { TagText } from '../panel/scene/scene';
import { Both } from './Both';
import { choices, type Lab } from './lab';
import { clock, spoken, texts, type Lang, type Text } from './text';
import { useMedia } from './useMedia';

const SOURCE = 'https://github.com/Mhy-1/meshpanel-demo';
/** A turned knob takes effect when it rests, so that the paper gets one mark and not twenty. */
const KNOB_RESTS = 280;
/** The second tag waits until the visitor has seen the first outage held. */
const SECOND_TAG = 5000;

const readLang = (): Lang => (new URLSearchParams(location.search).get('lang') === 'ar' ? 'ar' : 'en');

function useLang() {
  const [lang, setLang] = useState(readLang);
  useEffect(() => {
    const back = () => setLang(readLang());
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  // Before the first paint, so that no line of Arabic is ever set from the left.
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = texts[lang].dir;
    document.title = texts[lang].ui.title;
  }, [lang]);
  const change = (next: Lang) => {
    const url = new URL(location.href);
    if (next === 'ar') url.searchParams.set('lang', 'ar');
    else url.searchParams.delete('lang');
    history.pushState(null, '', url);
    setLang(next);
  };
  return [lang, change] as const;
}

/** `?film` leaves the panel alone on its field, for pictures and films of it. */
const FILM = new URLSearchParams(location.search).has('film');
if (FILM) document.documentElement.dataset.film = '';

export function App({ lab }: { lab: Lab }) {
  const [lang, setLang] = useLang();
  const t = texts[lang];
  const { ui } = t;
  const shot = useSyncExternalStore(lab.subscribe, lab.snapshot);
  const { picture, totals, guarded, bare } = shot;
  const narrow = useMedia('(max-width: 999px)');
  const calm = useMedia('(prefers-reduced-motion: reduce)');
  const layout = layoutFor(narrow ? 'upright' : 'wide', lang === 'ar');
  const [chosen, setChosen] = useState<LinkId>('checkout-payments');

  const story = storyOf(picture);
  const [first, second] = t.headline(story);
  const note = t.note(
    story,
    { finished: totals.served + totals.degraded + totals.failed, failed: totals.failed, failedWith: guarded.failed, failedWithout: bare.failed, settings: picture.settings },
    picture.breakers,
  );

  const [knob, setKnob] = useState<Knob>({ service: 'payments', by: 0 });
  const resting = useRef(0);
  const turnKnob = (next: Knob) => {
    clearTimeout(resting.current);
    setKnob(next);
    if (next.service === knob.service && next.by !== picture.slow[next.service]) {
      resting.current = window.setTimeout(() => lab.act({ do: 'slow', service: next.service, by: next.by }), KNOB_RESTS);
    }
  };

  // A torn strip puts everything back in place, the knob included.
  const began = picture.now < 200 && !picture.touched;
  const [wasNew, setWasNew] = useState(began);
  if (began !== wasNew) {
    setWasNew(began);
    if (began) setKnob({ service: knob.service, by: 0 });
  }

  const covered = story.is === 'covered' && picture.breakers;
  const [ripe, setRipe] = useState(false);
  useEffect(() => {
    if (!covered) return;
    const timer = setTimeout(() => setRipe(true), SECOND_TAG);
    return () => clearTimeout(timer);
  }, [covered]);
  const wanted = FILM ? null : shot.guided === 0 && !picture.touched ? 'cable' : shot.guided === 1 && ripe && covered ? 'switch' : null;
  const tag = useMemo<TagText | null>(() => wanted && { on: wanted, lines: wanted === 'cable' ? t.hand.pull : t.hand.off }, [wanted, t]);

  return (
    <div className="page" lang={lang} dir={t.dir}>
      <main>
        <section className="hero">
          <header className="top quiet">
            <a className="brand" href={lang === 'ar' ? '?lang=ar' : './'}>
              <Mark />
              MeshPanel
            </a>
            <nav>
              <button type="button" onClick={() => lab.pause(shot.running)}>
                {shot.running ? ui.pause : ui.run}
              </button>
              <a href={SOURCE}>{ui.source}</a>
              <a
                href={lang === 'ar' ? './' : '?lang=ar'}
                lang={lang === 'ar' ? 'en' : 'ar'}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                  event.preventDefault();
                  setLang(lang === 'ar' ? 'en' : 'ar');
                }}
              >
                {ui.otherLanguage}
              </a>
            </nav>
          </header>
          <div className="say quiet">
            <h1>
              <span>{first}</span> <span>{second}</span>
            </h1>
            {!narrow && <p className="note">{note}</p>}
            <Tally recent={shot.recent} t={t} />
          </div>
          <Announce words={spoken(`${first} ${second}`)} />
          <Panel
            // A canvas that has given up its graphics cannot get them back, so another panel gets another canvas.
            key={`${layout.kind} ${lang} ${calm}`}
            lab={lab}
            picture={picture}
            layout={layout}
            t={t}
            calm={calm}
            knob={knob}
            onKnob={turnKnob}
            tag={tag}
            chosen={narrow ? chosen : null}
            onChoose={narrow ? setChosen : null}
          />
        </section>

        <Both lab={lab} shot={shot} t={t} mirrored={lang === 'ar'} calm={calm} />

        <div className="below quiet">
          <section className="log" aria-labelledby="log">
            <h2 id="log">{ui.log}</h2>
            {shot.log.length === 0 ? (
              <p>{ui.logEmpty}</p>
            ) : (
              <ol>
                {shot.log.slice(0, 12).map((entry) => (
                  <li key={entry.id} data-is={entry.is}>
                    <time>{clock(entry.at, true)}</time>
                    <span>{t.log(entry)}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section className="rules" aria-labelledby="rules">
            <h2 id="rules">{ui.settings}</h2>
            <p>{ui.settingsNote}</p>
            <Choice name={ui.rate} of={choices.rate} is={picture.settings.rate} say={String} pick={(rate) => lab.act({ do: 'set', settings: { ...picture.settings, rate } })} />
            <Choice name={ui.timeout} of={choices.timeout} is={picture.settings.timeout} say={ui.seconds} pick={(timeout) => lab.act({ do: 'set', settings: { ...picture.settings, timeout } })} />
            <Choice name={ui.retry} of={choices.retry} is={picture.settings.retry} say={(on) => (on ? ui.once : ui.none)} pick={(retry) => lab.act({ do: 'set', settings: { ...picture.settings, retry } })} />
            <Choice name={ui.trips} of={choices.trips} is={picture.settings.trips} say={ui.ofTen} pick={(trips) => lab.act({ do: 'set', settings: { ...picture.settings, trips } })} />
            <Choice name={ui.cooldown} of={choices.cooldown} is={picture.settings.cooldown} say={ui.seconds} pick={(cooldown) => lab.act({ do: 'set', settings: { ...picture.settings, cooldown } })} />
            <Choice name={ui.speed} of={[0.25, 0.5, 1]} is={shot.speed} say={(speed) => `${speed}×`} pick={(speed) => lab.setSpeed(speed)} />
          </section>
        </div>
      </main>
      <footer className="quiet">
        <p>{ui.footer}</p>
        <a href={`${SOURCE}/blob/main/src/engine/simulation.ts`}>{ui.engine}</a>
        <a href={`${SOURCE}/blob/main/tests/simulation.test.ts`}>{ui.tests}</a>
      </footer>

      {narrow && (
        <div className="bar quiet">
          <p className="note">{note}</p>
          <button type="button" className="act" onClick={() => lab.act({ do: picture.plugged[chosen] ? 'pull' : 'plug', link: chosen })}>
            {picture.plugged[chosen] ? ui.pull(chosen) : ui.plug(chosen)}
          </button>
          <button type="button" className="switch" role="switch" aria-checked={picture.breakers} aria-label={ui.breakers} onClick={() => lab.act({ do: 'breakers', on: !picture.breakers })}>
            <span>{ui.breakers}</span>
            <i />
          </button>
        </div>
      )}
    </div>
  );
}

/** Says a change once, after it has settled. */
function Announce({ words }: { words: string }) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSaid(words), 900);
    return () => clearTimeout(timer);
  }, [words]);
  return (
    <p className="unseen" role="status">
      {said}
    </p>
  );
}

function Tally({ recent, t }: { recent: { served: number; degraded: number; failed: number }; t: Text }) {
  return (
    <div className="recent">
      <p>{t.lastSeconds}</p>
      <dl>
      {(['served', 'degraded', 'failed'] as const).map((outcome) => (
        <div key={outcome}>
          <dt>
            <Sign is={outcome} />
            {t.outcomes[outcome]}
          </dt>
          <dd>{recent[outcome]}</dd>
        </div>
      ))}
      </dl>
    </div>
  );
}

/** The sign that is printed on the plate and on the paper. */
export function Sign({ is }: { is: 'served' | 'degraded' | 'failed' }) {
  return (
    <svg className={`sign ${is}`} viewBox="0 0 12 12" aria-hidden="true">
      {is === 'failed' ? <path d="M0 0h12v12H0z" /> : <path fillRule="evenodd" d="M0 0h12v12H0zM2 2v8h8V2z" />}
      {is === 'degraded' && <path d="M0 12h12V0z" />}
    </svg>
  );
}

const Mark = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true">
    <path d="M7 11.5a4.5 4.5 0 1 1 0 .01M16 11.5v2.4c0 9.4 9 9.4 9 1.2V4" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
  </svg>
);

interface ChoiceProps<T extends number | boolean> {
  name: string;
  of: readonly T[];
  is: T;
  say: (value: T) => string;
  pick: (value: T) => void;
}

/** Not a fieldset: Safari puts a legend on the border and not into the line with the answers. */
function Choice<T extends number | boolean>({ name, of, is, say, pick }: ChoiceProps<T>) {
  const id = useId();
  return (
    <div className="choice" role="radiogroup" aria-labelledby={id}>
      <span id={id}>{name}</span>
      {of.map((value) => (
        <label key={String(value)}>
          <input type="radio" name={name} checked={value === is} onChange={() => pick(value)} />
          <span>{say(value)}</span>
        </label>
      ))}
    </div>
  );
}
