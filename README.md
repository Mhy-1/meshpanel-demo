# MeshPanel

What happens to the rest of the system when one service goes quiet? Engineers argue about timeouts, retries and circuit breakers with diagrams. I built a patch panel where you pull a cable out and watch. Seven services of a small fictional shop run on it, each request is a pulse of light in a cable, and every finished request is one printed sign on the paper strip.

[Open MeshPanel](https://panel.lab.mdajam.com) · [بالعربية](https://panel.lab.mdajam.com/?lang=ar) · [Read the engine](src/engine/simulation.ts) · [Inspect the tests](tests)

![The blue cable is pulled out of Payments. The breaker lever drops, and Checkout keeps taking orders. Then the breakers are switched off: the worker meters fill up, and Catalogue and Search start to fail in red on the paper. The breakers go on again, the plug goes back in, and the waiting charges go through.](demo.webp)

## Try the interesting path

1. Pull the blue plug out of **Payments**, by hand or with <kbd>Enter</kbd>. Calls to it time out. After five failures in the last ten calls the lever drops, and Checkout takes its fallback: accept the order, write the charge down for later.
2. Switch the **Breakers** off. Now every order waits for an answer that never comes, and holds a worker while it waits. A few seconds later Catalogue and Search fail, although neither of them ever calls Payments.
3. Scroll down. Two more copies of the panel have followed along with the same traffic and the same pulled cables, one with its breakers on from the start and one without any. The difference between the two strips is the breakers.
4. Switch the breakers on and plug Payments back in. One probe goes through, the lever resets, and the charges that were written down are sent. Nobody restarts anything.
5. Turn the **Delay** knob to about 700 ms. Slow is worse than gone: every call is answered in the end, so the breaker on Payments sees nothing wrong, and the gateway still runs out of workers. Turn it past the timeout, or shorten the timeout, and the others recover.

## What the engine promises

The simulation is a pure TypeScript core without React or a clock of its own. [Its tests](tests/simulation.test.ts) state these promises:

- The same seed and the same actions at the same times give the same trace, event for event, however the time is cut into frames.
- Every request that arrived is served, degraded, failed or still in flight, exactly once.
- A breaker moves only from closed to open to half-open to closed or open, also when a hand is on the lever, and lets one probe through at a time.
- With breakers on, pulling Payments changes no outcome for Catalogue or Search, compared request by request. With breakers off, more than 40% of their requests fail once the first seconds have passed. Both hold for each of 200 seeds.
- After the cable is back, the system returns to its steady state by itself, with or without breakers.

## Engineering decisions

| Design question | Implementation |
| --- | --- |
| How can two runs be compared fairly? | Arrivals and service times are [hashed from the seed](src/engine/random.ts) and the request number, not drawn from a shared stream. What happens to one request cannot change the traffic after it, so the [session](src/engine/session.ts) can run the same requests with and without breakers. |
| When should a breaker open? | After 5 failures in the last 10 calls. A window of ten seconds would still hold some sixty good calls when a service disappears, and would open [far too late](src/engine/breaker.ts). |
| What is safe to retry? | Calls behind Checkout get one retry within a budget of a fifth of the traffic. The gateway never repeats an order, because it cannot know whether the first one was placed. [The graph](src/engine/graph.ts) says so per cable. |
| Can the hardware claim more than the engine did? | Levers, lamps, meters and the headline are read from [one picture of the engine](src/engine/session.ts). [The headline](src/engine/story.ts) is a tested function of it. |
| How do real controls sit on a 3D object? | One [layout table](src/panel/layout.ts) places every part. The scene, the lettering and the buttons read it, and [a small camera model](src/panel/view.ts) puts each button over its part. A test compares it with the Three.js camera. |
| What if there is no graphics chip? | [A drawn panel](src/panel/drawing/drawing.ts) paints the same state and the same cables over a still picture. It is also the first thing everyone sees while Three.js loads. |
| How do cables hang, and stop hanging? | [A small rope simulation](src/panel/rope.ts) that falls asleep. Nothing is drawn while the panel is paused, and shadows are drawn again only when something moved. |

## Limits

- The numbers are chosen to make the effect visible, not measured. Four workers in Checkout and twelve at the gateway fail within seconds. A real system has other numbers and the same mechanism.
- Seven services, one instance each, no network latency, no load balancer, and no shedding by priority. Those would soften the collapse without breakers.
- The promise about Catalogue holds for pulling Payments with the usual rules. Other rules can break it, and a slow service does break it. That is the point of the knob.
- The strip shows about half a minute on the wide panel, and about nine seconds on the upright one. The counts cover everything since the strip began.

## Run locally

Use Node.js 22 or newer and npm.

```sh
npm ci
npm run dev
```

Open [the panel](http://localhost:5173/) or [the Arabic view](http://localhost:5173/?lang=ar). `npm run still` renders the two still pictures again from the 3D scene, after a change to the hardware.

## Verify

```sh
npm run check
npx playwright install chromium
npm run test:e2e
```

The check command runs ESLint, TypeScript, the unit tests and a production build. The Playwright suite drives the built app: the main path with a mouse, the keyboard alone, fingers, Arabic on a phone, forced colors, damaged storage, no WebGL, and no sideways scroll from 320 to 1440 pixels in both languages. It runs under the headers in [vercel.json](vercel.json), content policy included. [GitHub Actions](.github/workflows/ci.yml) runs both on pull requests and on `main`.

Built with React, TypeScript, Three.js and Vite. The typefaces are Hubot Sans, Changa and Playpen Sans, cut down to the letters in use. The zero of Hubot Sans has lost its bar here, so the font files carry another name, as its license asks. The licenses are in [public/fonts-license](public/fonts-license) and are published with the page.

## License

MIT
