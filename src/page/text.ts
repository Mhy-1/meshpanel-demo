import { linkOf, type LinkId, type ServiceId } from '../engine/graph';
import type { LogEntry } from '../engine/recorder';
import type { Action, Settings } from '../engine/simulation';
import type { Story } from '../engine/story';
import type { PlateWords } from '../panel/lettering';

export type Lang = 'en' | 'ar';

/** What the note under the headline may count with. All numbers come from the visitor's own strip. */
export interface Tally {
  finished: number;
  failed: number;
  /** The same requests in the two shadow runs. */
  failedWith: number;
  failedWithout: number;
  settings: Settings;
}

export interface Text {
  dir: 'ltr' | 'rtl';
  plate: PlateWords;
  hand: { pull: [string, string]; off: [string, string] };
  headline(story: Story): [string, string];
  note(story: Story, tally: Tally, breakers: boolean): string;
  outcomes: Record<'served' | 'degraded' | 'failed', string>;
  lastSeconds: string;
  mark(action: Action): string;
  log(entry: LogEntry): string;
  service(id: ServiceId): string;
  ui: {
    source: string;
    otherLanguage: string;
    pause: string;
    run: string;
    tear: string;
    pull(link: LinkId): string;
    plug(link: LinkId): string;
    breakers: string;
    cables: string;
    levers: string;
    services: string;
    lever(link: LinkId, state: 'closed' | 'open' | 'half-open', breakers: boolean): string;
    module(id: ServiceId, lamp: string, busy: number, workers: number): string;
    lamp: Record<'served' | 'degraded' | 'failed' | 'idle', string>;
    knob(id: ServiceId): string;
    late(ms: number): string;
    lateShort(ms: number): string;
    both: string;
    bothNote(seconds: string, untouched: boolean): string;
    withBreakers: string;
    withoutBreakers: string;
    failedOf(failed: number, all: number): string;
    log: string;
    logEmpty: string;
    settings: string;
    settingsNote: string;
    rate: string;
    timeout: string;
    retry: string;
    trips: string;
    cooldown: string;
    speed: string;
    none: string;
    once: string;
    ofTen(n: number): string;
    seconds(ms: number): string;
    footer: string;
    engine: string;
    tests: string;
    panel: string;
    title: string;
  };
}

const count = (n: number) => n.toLocaleString('en-US');
const seconds = (ms: number) => String(ms / 1000);

const list = (names: string[], and: string) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')}${and}${names.at(-1)}`);

const EN: Record<ServiceId, string> = {
  gateway: 'Gateway',
  checkout: 'Checkout',
  catalogue: 'Catalogue',
  search: 'Search',
  stock: 'Stock',
  payments: 'Payments',
  cache: 'Cache',
};

const enCovered: Record<LinkId, string> = {
  'gateway-checkout': 'Nobody can buy, everyone can browse.',
  'gateway-catalogue': 'Visitors get a saved page instead.',
  'gateway-search': 'Visitors get popular items instead.',
  'checkout-stock': 'Checkout confirms stock later.',
  'checkout-payments': 'Checkout keeps taking orders.',
  'catalogue-cache': 'Pages come from disk, a bit slower.',
  'search-cache': 'Results come from disk, a bit slower.',
};
const enOwed = (service: ServiceId, n: number) => `${count(n)} ${service === 'payments' ? 'charge' : 'stock check'}${n === 1 ? '' : 's'}`;
const enGone = (link: LinkId) => (linkOf[link].to === 'cache' ? `${EN[linkOf[link].from]} lost its cache.` : `${EN[linkOf[link].to]} is gone.`);
const enFail = (ids: ServiceId[], too = '') => `${list(ids.map((id) => EN[id]), ' and ')} ${ids.length > 1 ? 'fail' : 'fails'}${too}.`;

const en: Text = {
  dir: 'ltr',
  plate: {
    services: EN,
    breakers: 'Breakers',
    on: 'On',
    off: 'Off',
    delay: 'Delay',
    without: { stock: ['Without it:', 'confirm later'], payments: ['Without it:', 'charge later'], cache: ['Without it:', 'read from disk'] },
  },
  hand: { pull: ['pull', 'me'], off: ['now turn', 'these off'] },
  headline(story) {
    switch (story.is) {
      case 'start':
        return ['One service goes quiet.', 'What happens to the rest?'];
      case 'steady':
        return story.breakers ? ['Everything answers again.', 'Nobody restarted anything.'] : ['The breakers are off.', 'Nothing is wrong yet.'];
      case 'back':
        return [`${EN[story.service]} is back.`, `${enOwed(story.service, story.owed)} ${story.owed === 1 ? 'is' : 'are'} going through.`];
      case 'waiting':
        return [enGone(story.link), story.breakers ? `${EN[linkOf[story.link].from]} is still waiting for it.` : `Nothing tells ${EN[linkOf[story.link].from]} to stop asking.`];
      case 'covered':
        return [story.byHand ? `You cut the line to ${EN[linkOf[story.link].to]}.` : enGone(story.link), enCovered[story.link]];
      case 'soon':
        return [`${EN[linkOf[story.link].to]} is plugged in.`, 'Its breaker will try one call.'];
      case 'spread':
        return story.how === 'gone' ? [`Only ${EN[story.service]} is gone.`, enFail(story.failing, ' too')] : [`${EN[story.service]} is slow, not gone.`, enFail(story.failing, ' anyway')];
      case 'strained':
        return [`${EN[story.service]} is ${story.how === 'gone' ? 'gone' : 'slow, not gone'}.`, `${EN[story.failing[0]!]} is running out of workers.`];
      case 'slow':
        return [`${EN[story.service]} is slow, not gone.`, 'Its breaker sees nothing wrong.'];
      case 'front':
        return ['Gateway is slow.', story.leaving ? 'Visitors give up before it answers.' : 'It has no breaker, so everyone waits.'];
      case 'timed-out':
        return [`${EN[story.service]} is too slow to wait for.`, 'The breaker treats it as gone.'];
      case 'several':
        return [`${story.out} things are wrong at once.`, story.failing.length ? enFail(story.failing) : 'Everyone still gets an answer.'];
    }
  },
  note(story, { finished, failed, failedWith, failedWithout, settings }, breakers) {
    if (story.is === 'start') return 'A small fictional shop, running live. Pull the blue cable out of Payments and watch the paper.';
    if (story.is === 'waiting' && breakers) return `A call gives up after ${seconds(settings.timeout)} s. When ${settings.trips} of the last 10 have failed, the lever drops.`;
    if (story.is === 'spread' && story.how === 'slow' && breakers) return 'A breaker counts errors, and a slow answer is not an error. Shorten the call timeout below, or turn the knob further.';
    if (story.is === 'front') return 'Breakers guard the calls behind the gateway. Nothing stands in front of it, so here only less traffic helps.';
    if (story.is === 'slow') return 'Every call is answered in the end, so nothing trips. Watch the worker meters fill up.';
    if (story.is === 'timed-out') return `Past ${seconds(settings.timeout)} s a late answer counts as none, and the fallback is quicker than waiting. Gone is easier than slow.`;
    if (breakers && failedWithout > failed + 5) return `${count(failed)} of these ${count(finished)} requests failed. With the breakers off, it would have been ${count(failedWithout)}.`;
    if (!breakers && failed > failedWith + 5) return `${count(failed)} of these ${count(finished)} requests failed. With the breakers on, it would have been ${count(failedWith)}.`;
    if (story.is === 'steady' && !breakers) return 'Pull a cable now, and see how far one missing service reaches.';
    if (story.is === 'steady') return 'Next, turn the knob. Slow is a different kind of broken.';
    if (story.is === 'covered') return 'The lever dropped, so nobody waits for an answer that will not come.';
    return 'Every request waits for its answer, and holds a worker while it does.';
  },
  outcomes: { served: 'Served', degraded: 'Degraded', failed: 'Failed' },
  lastSeconds: 'Last 10 seconds',
  mark(action) {
    if (action.do === 'pull') return `${EN[linkOf[action.link].to]} pulled`;
    if (action.do === 'plug') return `${EN[linkOf[action.link].to]} back in`;
    if (action.do === 'slow') return action.by ? `${EN[action.service]} +${count(action.by)} ms` : `${EN[action.service]} on time`;
    if (action.do === 'breakers') return action.on ? 'Breakers on' : 'Breakers off';
    if (action.do === 'trip') return `${EN[linkOf[action.link].to]} cut by hand`;
    if (action.do === 'try') return `${EN[linkOf[action.link].to]} tried by hand`;
    return 'New settings';
  },
  log(entry) {
    if (entry.is === 'action') {
      const { action } = entry;
      if (action.do === 'pull') return `You pulled the cable from ${EN[linkOf[action.link].from]} to ${EN[linkOf[action.link].to]}`;
      if (action.do === 'plug') return `You plugged ${EN[linkOf[action.link].to]} back in`;
      if (action.do === 'slow') return action.by ? `You made ${EN[action.service]} answer ${count(action.by)} ms late` : `You let ${EN[action.service]} answer on time again`;
      if (action.do === 'breakers') return action.on ? 'You switched the breakers on' : 'You switched the breakers off';
      if (action.do === 'trip') return `You cut ${EN[linkOf[action.link].from]} off from ${EN[linkOf[action.link].to]}`;
      if (action.do === 'try') return `You let one call through to ${EN[linkOf[action.link].to]}`;
      return 'You changed the settings';
    }
    if (entry.is === 'open') return `The breaker from ${EN[linkOf[entry.link].from]} to ${EN[linkOf[entry.link].to]} opened`;
    if (entry.is === 'closed') return `${EN[linkOf[entry.link].to]} answered, and the breaker closed`;
    if (entry.is === 'probe') return `One call goes out to try ${EN[linkOf[entry.link].to]}`;
    if (entry.is === 'silent') return entry.times > 1 ? `${entry.times} single calls to ${EN[linkOf[entry.link].to]}, no answer` : `One call tried ${EN[linkOf[entry.link].to]}, no answer`;
    if (entry.is === 'failing') return `${EN[entry.service]} started to fail`;
    if (entry.is === 'settled') return `Everything written down has gone through: ${enOwed(linkOf[entry.link].to, entry.count)}`;
    return 'Everything answers again';
  },
  service: (id) => EN[id],
  ui: {
    source: 'Source',
    otherLanguage: 'العربية',
    pause: 'Pause',
    run: 'Resume',
    tear: 'Tear off the strip and start again',
    pull: (link) => (linkOf[link].to === 'cache' ? `Pull the ${EN[linkOf[link].from]} cache` : `Pull ${EN[linkOf[link].to]}`),
    plug: (link) => (linkOf[link].to === 'cache' ? `Plug the ${EN[linkOf[link].from]} cache in` : `Plug ${EN[linkOf[link].to]} in`),
    breakers: 'Breakers',
    cables: 'Cables',
    levers: 'Breaker levers',
    services: 'Services',
    lever: (link, state, breakers) => {
      const name = `Breaker from ${EN[linkOf[link].from]} to ${EN[linkOf[link].to]}`;
      if (!breakers) return `${name}: out of the circuit`;
      return `${name}: ${state === 'closed' ? 'closed, calls go through. Press to cut the line' : state === 'open' ? 'open, no calls go through. Press to try one call' : 'trying one call'}`;
    },
    module: (id, lamp, busy, workers) => `${EN[id]}: ${lamp}, ${busy} of ${workers} workers busy. Press to put the delay knob on it`,
    lamp: { served: 'answers', degraded: 'answers late or in part', failed: 'fails', idle: 'nobody asks' },
    knob: (id) => `Delay of ${EN[id]}`,
    late: (ms) => (ms ? `${count(ms)} milliseconds late` : 'on time'),
    lateShort: (ms) => (ms ? `+${count(ms)} ms` : 'on time'),
    both: 'The same requests, both ways',
    bothNote: (time, untouched) =>
      untouched ? 'Two copies follow along with the same traffic and the same cables. One keeps its breakers on, the other has none.' : `${time} on the clock, the same traffic and the same pulled cables. Only the breakers differ.`,
    withBreakers: 'Breakers on all along',
    withoutBreakers: 'No breakers at all',
    failedOf: (failed, all) => `${count(failed)} of ${count(all)} failed`,
    log: 'What happened',
    logEmpty: 'Nothing yet. Every request is being served.',
    settings: 'The rules it runs on',
    settingsNote: 'A change counts from the next request.',
    rate: 'Requests a second',
    timeout: 'A call gives up after',
    retry: 'Tries again',
    trips: 'A breaker opens after',
    cooldown: 'Then one call may try after',
    speed: 'Speed of the clock',
    none: 'Never',
    once: 'Once',
    ofTen: (n) => `${n} of 10`,
    seconds: (ms) => `${seconds(ms)} s`,
    footer: 'The shop and its traffic are made up. Everything runs in your browser.',
    engine: 'Read the engine',
    tests: 'Read its promises',
    panel: 'Patch panel',
    title: 'MeshPanel: pull a cable, watch the rest',
  },
};

const AR: Record<ServiceId, string> = {
  gateway: 'البوابة',
  checkout: 'الشراء',
  catalogue: 'المنتجات',
  search: 'البحث',
  stock: 'المخزون',
  payments: 'الدفع',
  cache: 'الذاكرة',
};
/** Names of feminine or plural form take another verb. */
const she = new Set<ServiceId>(['gateway', 'catalogue', 'cache']);
const v = (id: ServiceId, he: string, her: string) => (she.has(id) ? her : he);

const arCovered: Record<LinkId, string> = {
  'gateway-checkout': 'لا أحد يشتري، والكل يتصفح.',
  'gateway-catalogue': 'والزائر يرى صفحة محفوظة.',
  'gateway-search': 'والزائر يرى الأكثر طلبًا.',
  'checkout-stock': 'والشراء يؤكد الكمية لاحقًا.',
  'checkout-payments': 'والشراء ما زال يستقبل الطلبات.',
  'catalogue-cache': 'الصفحات من القرص، أبطأ قليلًا.',
  'search-cache': 'النتائج من القرص، أبطأ قليلًا.',
};
const arGone = (link: LinkId) => {
  const { from, to } = linkOf[link];
  return to === 'cache' ? `${AR[from]} بلا ذاكرة.` : `${v(to, 'انقطع', 'انقطعت')} ${AR[to]}.`;
};
/** The verb comes first and follows the first of the names. */
const arFail = (ids: ServiceId[], why = '') => `${v(ids[0]!, 'يتعطل', 'تتعطل')} ${why}${ids.map((id) => AR[id]).join(' و')}.`;
const arOwed = (service: ServiceId, n: number) => {
  const [one, two, few, many] = service === 'payments' ? ['عملية دفع', 'عمليتا دفع', 'عمليات دفع', 'عملية دفع'] : ['تأكيد كمية', 'تأكيدا كمية', 'تأكيدات كمية', 'تأكيد كمية'];
  const tail = n % 100;
  if (n === 1) return one;
  if (n === 2) return two;
  return `${count(n)} ${tail >= 3 && tail <= 10 ? few : many}`;
};

const ar: Text = {
  dir: 'rtl',
  plate: {
    services: AR,
    breakers: 'القواطع',
    on: 'تعمل',
    off: 'مطفأة',
    delay: 'التأخير',
    without: { stock: ['بدونه:', 'التأكيد لاحقًا'], payments: ['بدونه:', 'التحصيل لاحقًا'], cache: ['بدونها:', 'من القرص'] },
  },
  hand: { pull: ['اسحبني', ''], off: ['والآن', 'أطفئ هذه'] },
  headline(story) {
    switch (story.is) {
      case 'start':
        return ['خدمة واحدة تسكت.', 'ماذا يحدث للبقية؟'];
      case 'steady':
        return story.breakers ? ['كل شيء يجيب من جديد.', 'ولم يُعِد أحد تشغيل شيء.'] : ['القواطع مطفأة.', 'ولا مشكلة حتى الآن.'];
      case 'back':
        return [`${v(story.service, 'عاد', 'عادت')} ${AR[story.service]}.`, `${arOwed(story.service, story.owed)} في الطريق.`];
      case 'waiting': {
        const { from } = linkOf[story.link];
        return [arGone(story.link), story.breakers ? `${AR[from]} ${v(from, 'ما زال ينتظر', 'ما زالت تنتظر')}.` : `لا شيء يوقف ${AR[from]} عن السؤال.`];
      }
      case 'covered':
        return [story.byHand ? `قطعتَ الخط إلى ${AR[linkOf[story.link].to]}.` : arGone(story.link), arCovered[story.link]];
      case 'soon': {
        const { to } = linkOf[story.link];
        return [`كابل ${AR[to]} في مكانه.`, 'والقاطع سيجرّب اتصالًا واحدًا.'];
      }
      case 'spread':
        return story.how === 'gone'
          ? [`${v(story.service, 'انقطع', 'انقطعت')} ${AR[story.service]} ${v(story.service, 'وحده', 'وحدها')}.`, `و${arFail(story.failing, v(story.service, 'معه ', 'معها '))}`]
          : [`${AR[story.service]} ${v(story.service, 'بطيء ولم ينقطع', 'بطيئة ولم تنقطع')}.`, `ف${arFail(story.failing)}`];
      case 'strained': {
        const first = story.failing[0]!;
        return [
          story.how === 'gone' ? `${v(story.service, 'انقطع', 'انقطعت')} ${AR[story.service]}.` : `${AR[story.service]} ${v(story.service, 'بطيء ولم ينقطع', 'بطيئة ولم تنقطع')}.`,
          `${AR[first]} ${v(first, 'لم يبق لديه', 'لم يبق لديها')} عمّال.`,
        ];
      }
      case 'slow':
        return [`${AR[story.service]} ${v(story.service, 'بطيء ولم ينقطع', 'بطيئة ولم تنقطع')}.`, 'والقاطع لا يرى أي مشكلة.'];
      case 'front':
        return ['البوابة بطيئة.', story.leaving ? 'والزوار يغادرون قبل أن تجيب.' : 'ولا قاطع أمامها، فالكل ينتظر.'];
      case 'timed-out':
        return [`${AR[story.service]} أبطأ من أن ${v(story.service, 'يُنتظر', 'تُنتظر')}.`, v(story.service, 'فيعامله القاطع كأنه انقطع.', 'فيعاملها القاطع كأنها انقطعت.')];
      case 'several':
        return [story.out === 2 ? 'عُطلان في وقت واحد.' : `${story.out} أعطال في وقت واحد.`, story.failing.length ? arFail(story.failing) : 'وما زال الكل يحصل على رد.'];
    }
  },
  note(story, { finished, failed, failedWith, failedWithout, settings }, breakers) {
    if (story.is === 'start') return 'متجر صغير من الخيال يعمل أمامك. اسحب الكابل الأزرق من «الدفع» وراقب الورقة.';
    if (story.is === 'waiting' && breakers) return `كل اتصال يستسلم بعد ${seconds(settings.timeout)} ث. وحين يفشل ${settings.trips} من آخر 10 ينزل الذراع.`;
    if (story.is === 'spread' && story.how === 'slow' && breakers) return 'القاطع يعدّ الأخطاء، والرد البطيء ليس خطأ. قصّر مهلة الاتصال في الأسفل، أو أدر المقبض أكثر.';
    if (story.is === 'front') return 'القواطع تحرس الاتصالات خلف البوابة، ولا شيء يقف أمامها. هنا لا ينفع إلا تخفيف الطلبات.';
    if (story.is === 'slow') return 'كل اتصال يصله رد في النهاية، فلا ينزل أي ذراع. راقب عدّادات العمّال وهي تمتلئ.';
    if (story.is === 'timed-out') return `بعد ${seconds(settings.timeout)} ث يُحسب الرد المتأخر كأنه لم يأتِ، والبديل أسرع من الانتظار. الانقطاع أهون من البطء.`;
    if (breakers && failedWithout > failed + 5) return `فشل ${count(failed)} من هذه الطلبات (${count(finished)}). ولو كانت القواطع مطفأة لفشل ${count(failedWithout)}.`;
    if (!breakers && failed > failedWith + 5) return `فشل ${count(failed)} من هذه الطلبات (${count(finished)}). ولو كانت القواطع تعمل لفشل ${count(failedWith)}.`;
    if (story.is === 'steady' && !breakers) return 'اسحب كابلًا الآن، وشاهد إلى أين يصل غياب خدمة واحدة.';
    if (story.is === 'steady') return 'جرّب المقبض بعدها. البطء عطل من نوع آخر.';
    if (story.is === 'covered') return 'نزل الذراع، فلم يعد أحد ينتظر ردًا لن يأتي.';
    return 'كل طلب ينتظر رده، ويحجز عاملًا طول انتظاره.';
  },
  outcomes: { served: 'مكتملة', degraded: 'ناقصة', failed: 'فاشلة' },
  lastSeconds: 'آخر 10 ثوانٍ',
  mark(action) {
    if (action.do === 'pull') return `سُحب ${AR[linkOf[action.link].to]}`;
    if (action.do === 'plug') return `عاد ${AR[linkOf[action.link].to]}`;
    if (action.do === 'slow') return action.by ? `${AR[action.service]} +${count(action.by)} م.ث` : `${AR[action.service]} في الوقت`;
    if (action.do === 'breakers') return action.on ? 'القواطع تعمل' : 'القواطع مطفأة';
    if (action.do === 'trip') return `قُطع ${AR[linkOf[action.link].to]} يدويًا`;
    if (action.do === 'try') return `تجربة ${AR[linkOf[action.link].to]} يدويًا`;
    return 'قواعد جديدة';
  },
  log(entry) {
    if (entry.is === 'action') {
      const { action } = entry;
      if (action.do === 'pull') return `سحبتَ الكابل بين ${AR[linkOf[action.link].from]} و${AR[linkOf[action.link].to]}`;
      if (action.do === 'plug') return `أعدتَ كابل ${AR[linkOf[action.link].to]} إلى مكانه`;
      if (action.do === 'slow') return action.by ? `أخّرتَ ردود ${AR[action.service]} بمقدار ${count(action.by)} م.ث` : `أعدتَ ${AR[action.service]} إلى ${v(action.service, 'سرعته', 'سرعتها')} المعتادة`;
      if (action.do === 'breakers') return action.on ? 'شغّلتَ القواطع' : 'أطفأتَ القواطع';
      if (action.do === 'trip') return `فصلتَ ${AR[linkOf[action.link].from]} عن ${AR[linkOf[action.link].to]}`;
      if (action.do === 'try') return `سمحتَ باتصال واحد إلى ${AR[linkOf[action.link].to]}`;
      return 'غيّرتَ القواعد';
    }
    if (entry.is === 'open') return `فُتح القاطع بين ${AR[linkOf[entry.link].from]} و${AR[linkOf[entry.link].to]}`;
    if (entry.is === 'closed') return `وصل رد من ${AR[linkOf[entry.link].to]} فأُغلق القاطع`;
    if (entry.is === 'probe') return `اتصال واحد خرج ليجرّب ${AR[linkOf[entry.link].to]}`;
    if (entry.is === 'silent') return entry.times > 1 ? `عدد محاولات الاتصال ب${AR[linkOf[entry.link].to]} دون رد: ${entry.times}` : `محاولة اتصال واحدة ب${AR[linkOf[entry.link].to]} دون رد`;
    if (entry.is === 'failing') return `${AR[entry.service]} ${v(entry.service, 'بدأ يفشل', 'بدأت تفشل')}`;
    if (entry.is === 'settled') return `تم إرسال كل ما كان مؤجلًا إلى ${AR[linkOf[entry.link].to]}، وعدده ${count(entry.count)}`;
    return 'كل شيء يجيب من جديد';
  },
  service: (id) => AR[id],
  ui: {
    source: 'الكود',
    otherLanguage: 'English',
    pause: 'إيقاف',
    run: 'متابعة',
    tear: 'اقطع الورقة وابدأ من جديد',
    pull: (link) => (linkOf[link].to === 'cache' ? `اسحب الذاكرة من ${AR[linkOf[link].from]}` : `اسحب ${AR[linkOf[link].to]}`),
    plug: (link) => (linkOf[link].to === 'cache' ? `أعد الذاكرة إلى ${AR[linkOf[link].from]}` : `أعد ${AR[linkOf[link].to]} إلى مكانه`),
    breakers: 'القواطع',
    cables: 'الكابلات',
    levers: 'أذرع القواطع',
    services: 'الخدمات',
    lever: (link, state, breakers) => {
      const name = `القاطع بين ${AR[linkOf[link].from]} و${AR[linkOf[link].to]}`;
      if (!breakers) return `${name}: خارج الدائرة`;
      return `${name}: ${state === 'closed' ? 'مغلق والاتصالات تمر. اضغط لقطع الخط' : state === 'open' ? 'مفتوح ولا يمر أي اتصال. اضغط لتجربة اتصال واحد' : 'يجرّب اتصالًا واحدًا'}`;
    },
    module: (id, lamp, busy, workers) => `${AR[id]}: ${lamp}، العمّال المشغولون ${busy} من ${workers}. اضغط لوضع مقبض التأخير على هذه الخدمة`,
    lamp: { served: 'الردود تصل', degraded: 'ردود متأخرة أو ناقصة', failed: 'لا رد', idle: 'لا أحد يسأل' },
    knob: (id) => `تأخير ${AR[id]}`,
    late: (ms) => (ms ? `متأخر ${count(ms)} ملّي ثانية` : 'في الوقت'),
    lateShort: (ms) => (ms ? `+${count(ms)} م.ث` : 'في الوقت'),
    both: 'الطلبات نفسها، بالطريقتين',
    bothNote: (time, untouched) =>
      untouched ? 'نسختان من اللوحة تتابعان معك، بالطلبات نفسها والكابلات نفسها. واحدة قواطعها تعمل دائمًا، والأخرى بلا قواطع.' : `الوقت ${time}، والطلبات نفسها والكابلات المسحوبة نفسها. الفرق في القواطع فقط.`,
    withBreakers: 'القواطع تعمل طول الوقت',
    withoutBreakers: 'بلا أي قواطع',
    failedOf: (failed, all) => `فشل ${count(failed)} من ${count(all)}`,
    log: 'ماذا حدث',
    logEmpty: 'لا شيء بعد. كل الطلبات مكتملة.',
    settings: 'القواعد التي تعمل بها',
    settingsNote: 'أي تغيير يسري من الطلب التالي.',
    rate: 'الطلبات في الثانية',
    timeout: 'يستسلم الاتصال بعد',
    retry: 'يعيد المحاولة',
    trips: 'يُفتح القاطع بعد فشل',
    cooldown: 'ثم يجرّب اتصالًا بعد',
    speed: 'سرعة الساعة',
    none: 'أبدًا',
    once: 'مرة',
    ofTen: (n) => `${n} من 10`,
    seconds: (ms) => `${seconds(ms)} ث`,
    footer: 'المتجر وطلباته من الخيال، وكل شيء يعمل داخل متصفحك.',
    engine: 'اقرأ المحرك',
    tests: 'اقرأ وعوده',
    panel: 'لوحة التوصيل',
    title: 'MeshPanel: اسحب كابلًا وراقب البقية',
  },
};

export const texts: Record<Lang, Text> = { en, ar };

/** The words for a screen reader. Without the counts, or a running number would never let the sentence settle. */
export const spoken = (words: string) => words.replace(/\d[\d,]* /g, '');

/** 0:07.5 */
export function clock(ms: number, tenths = false): string {
  const whole = Math.floor(ms / 1000);
  const tail = tenths ? `.${Math.floor((ms % 1000) / 100)}` : '';
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}${tail}`;
}
