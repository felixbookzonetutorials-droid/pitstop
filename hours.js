/* Pit Stop opening-hours reader.
   Understands OpenStreetMap opening_hours ("Mo-Fr 08:00-18:00; Sa 09:00-17:00; Su off", "24/7")
   and the free-text styles councils use ("Mon-Fri 9am-6pm", "9am to 5pm (Mon to Sunday)", "MON-THURS 9 TO 7").
   When the text is vague ("varies", "dusk", "event days") it returns null rather than guess. */
(function (root) {
'use strict';
const DAY = '(mo(?:n(?:day)?)?|tu(?:e(?:s(?:day)?)?)?|we(?:d(?:nesday)?)?|th(?:u(?:r(?:s(?:day)?)?)?)?|fr(?:i(?:day)?)?|sa(?:t(?:urday)?)?|su(?:n(?:day)?)?)';
const DAYIDX = d => ({ mo: 0, tu: 1, we: 2, th: 3, fr: 4, sa: 5, su: 6 })[d.slice(0, 2)];
const TIME = '(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)?';
const TOKEN = new RegExp(
  '(?<range>\\b' + DAY + '\\b\\s*(?:-|to)\\s*\\b' + DAY + '\\b)' +
  '|(?<times>' + TIME + '\\s*(?:-|to)\\s*' + TIME + ')' +
  '|(?<day>\\b' + DAY + '\\b)' +
  '|(?<closed>\\b(?:closed|off)\\b)', 'g');

function toMin(h, m, ap, other) {
  h = +h; m = +(m || 0); if (h > 24 || m > 59) return null;
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  return h * 60 + m;
}
function parse(text) {
  if (!text) return null;
  let s = String(text).toLowerCase().replace(/[–—]/g, '-').replace(/\bnoon\b/g, '12pm').replace(/\bmidnight\b/g, '12am')
    .replace(/(\d)\.(\d\d)/g, '$1:$2').replace(/:to\b/g, ' to')
    .replace(/(\d{1,2}(?::\d\d)?)\s*midday/g, '$1pm').replace(/\bmidday\b/g, '12pm').replace(/(\d{1,2}(?::\d\d)?)\s*midnight/g, '$1am');
  if (/\b(temporarily|permanently) closed|closed for (improvement|refurb|repair|works|maintenance)|is closed until|currently closed/.test(s)) return { shut: true };
  if (/24\s*\/\s*7(?![\d\/])|24\s*hours|24\s*hrs?\b|\b24h\b|always open|open 24/.test(s)) return { all: true };
  if (/dusk|dawn|vary|varies|seasonal|event days|term time|by appointment|see website|park opening/.test(s)) return null;
  s = s.replace(/\bbank holidays?\b[^;,|]*/g, ' ').replace(/\bph\b[^;,|]*/g, ' ');
  const week = [[], [], [], [], [], [], []], seenDay = [0, 0, 0, 0, 0, 0, 0];
  let cur = null, pending = [], anyDay = false, firstTimesBeforeDays = null;
  const add = (days, span) => { for (const d of days) { week[d].push(span); seenDay[d] = 1 } };
  for (const m of s.matchAll(TOKEN)) {
    const g = m.groups;
    if (g.range) {
      const [a, b] = g.range.split(/\s*(?:-|to)\s*/).map(x => DAYIDX(x.trim()));
      const days = []; for (let i = a; ; i = (i + 1) % 7) { days.push(i); if (i === b || days.length > 7) break }
      cur = cur && cur.fresh ? cur.concat(days) : days; cur.fresh = true; anyDay = true;
    } else if (g.day) {
      const d = DAYIDX(g.day); cur = cur && cur.fresh ? cur.concat([d]) : [d]; cur.fresh = true; anyDay = true;
    } else if (g.times) {
      const t = g.times.match(new RegExp('^' + TIME + '\\s*(?:-|to)\\s*' + TIME + '$'));
      if (!t) continue;
      let [, h1, m1, a1, h2, m2, a2] = t;
      if (!a1 && a2 === 'pm' && +h1 < 12 && +h1 <= +h2) a1 = 'am';
      if (!a1 && a2 === 'am' && +h1 > +h2) a1 = 'pm';
      let st = toMin(h1, m1, a1), en = toMin(h2, m2, a2);
      if (st == null || en == null) continue;
      if (!a1 && !a2 && en <= st && en < 12 * 60 && st < 12 * 60) en += 12 * 60;      // "9 to 7" means 9am-7pm
      if (en <= st) en += 24 * 60;                                                       // overnight, e.g. 18:00-02:00
      if (en - st > 24 * 60) continue;
      const span = [st, en];
      if (cur) { add(cur, span); cur.fresh = false } else if (!anyDay) { pending.push(span); if (!firstTimesBeforeDays) firstTimesBeforeDays = span }
    } else if (g.closed) {
      if (cur) { for (const d of cur) seenDay[d] = 1; cur.fresh = false }
    }
  }
  // times written before any day ("9am-5pm (Mon to Sun)", "Hours: 9am-8pm Days open: Mon, Tue…"), or with no days at all (= every day)
  if (pending.length) {
    if (!anyDay) for (let d = 0; d < 7; d++) for (const p of pending) { week[d].push(p); seenDay[d] = 1 }
    else if (cur) for (const p of pending) add(cur, p);
  }
  if (!seenDay.some(Boolean)) return null;
  // days never mentioned are unknown, not closed
  return { week, known: seenDay };
}
function minsToTxt(m) { m = ((m % 1440) + 1440) % 1440; const h = Math.floor(m / 60), mm = m % 60; return String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0') }
// {open: bool, until?: 'HH:MM', opens?: 'HH:MM', day?: 'tomorrow'} or null when unknown
function state(sched, now) {
  if (!sched) return null; if (sched.all) return { open: true, all: true }; if (sched.shut) return { open: false, shut: true };
  now = now || new Date();
  const d = (now.getDay() + 6) % 7, t = now.getHours() * 60 + now.getMinutes(), y = (d + 6) % 7;
  for (const [a, b] of sched.week[d]) if (t >= a && t < b) return { open: true, until: b >= 1440 && b - 1440 === 0 ? null : minsToTxt(b) };
  for (const [a, b] of sched.week[y]) if (b > 1440 && t < b - 1440) return { open: true, until: minsToTxt(b) };
  if (!sched.known[d]) return null;
  const later = sched.week[d].filter(([a]) => a > t).sort((p, q) => p[0] - q[0])[0];
  if (later) return { open: false, opens: minsToTxt(later[0]) };
  for (let k = 1; k <= 6; k++) { const dd = (d + k) % 7; if (sched.week[dd].length) { const f = sched.week[dd].slice().sort((p, q) => p[0] - q[0])[0]; return { open: false, opens: minsToTxt(f[0]), day: k === 1 ? 'tomorrow' : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][dd] } } }
  return { open: false };
}
root.PSHours = { parse, state };
})(typeof window !== 'undefined' ? window : globalThis);
