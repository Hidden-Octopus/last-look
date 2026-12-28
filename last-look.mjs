#!/usr/bin/env node
// Last Look: one last look at a finished website before you publish it.
// Reads files only. It changes nothing and never goes online.
import { readFileSync, readdirSync, statSync, existsSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep, posix } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HELP = `Last Look: one last look at a finished website before you publish it.

  last-look <folder>             check the folder you are about to publish
  last-look <folder> --rules f   use your own rules file (default: last-look.json here)
  last-look <folder> --json      the same answer for another program to read

Ends with OK TO PUBLISH (exit code 0) or DON'T PUBLISH YET (exit code 1).`;

// Things to fix stop you. Things to look at don't: only you know if they're right.
export const CHECKS = {
  keys: ['fix', 'Secret keys'],
  private: ['fix', 'Words you said are private'],
  photo: ['fix', 'Photos and videos that say where they were taken'],
  pay: ['fix', 'Practice payment links'],
  leftover: ['fix', 'Files that should stay home'],
  placeholder: ['fix', 'Words you meant to fill in'],
  must: ['fix', 'Words that must be there'],
  contact: ['look', 'Phone numbers and email addresses people will see'],
  notes: ['look', 'Notes left in the code'],
  promise: ['look', 'Big promises'],
  links: ['look', 'Links that may go nowhere'],
  maybe: ['look', 'Other things to be sure about'],
};

const KEYS = [
  ['an Anthropic key', /\bsk-ant-[\w-]{16,}/], ['an OpenAI key', /\bsk-(?:proj|svcacct|admin)-[\w-]{20,}|\bsk-[A-Za-z0-9]{40,}\b/],
  ['a Stripe secret key', /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/], ['a Stripe webhook secret', /\bwhsec_[A-Za-z0-9+/=]{20,}/],
  ['a Square key', /\bEAAA[\w-]{40,}|\bsq0csp-[\w-]{20,}/], ['a GitHub key', /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}/],
  ['an AWS key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/], ['a Slack key', /\bxox[abprs]-[A-Za-z0-9-]{12,}/],
  ['a SendGrid key', /\bSG\.[\w-]{16,}\.[\w-]{16,}/], ['a Resend key', /\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}/],
  ['a Google sign-in secret', /\bGOCSPX-[\w-]{20,}/], ['a Supabase secret key', /\bsb_secret_[\w-]{16,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a database password', /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:/@"'`]+:(?!\$|\{|<|password@|pass@)[^\s@"'`]{4,}@/i],
];
// the last pattern is the real one: code that knows both can switch, so it only needs a look
const PAY = [
  ['a Stripe practice payment link', /\b(?:buy|checkout|billing|donate)\.stripe\.com\/(?:p\/login\/|c\/pay\/)?(?:cs_)?test_/i], ['a Stripe practice key', /\bpk_test_[A-Za-z0-9]{12,}/, /\bpk_live_/],
  ['a Square practice address', /\bsquareupsandbox\.com|\bsandbox\.(?:web\.)?squarecdn\.com|\bsandbox\.square\.link/i, /\bconnect\.squareup\.com|(?<!sandbox\.)\bweb\.squarecdn\.com|(?<!sandbox\.)\bsquare\.link/i], ['a PayPal practice address', /\bsandbox\.paypal\.com/i, /(?<!sandbox\.)\b(?:www|api-m|api)\.paypal\.com/i],
];
const LEFTOVER = [
  [/(^|\/)\.env(\.|$)/i, 'settings file that often holds passwords'], [/(^|\/)\.git\//, 'the whole history of your project'],
  [/\.(bak|old|orig|rej|tmp|swp|swo)$|\.bak[-.]|~$/i, 'an old copy'], [/\.(sql|sqlite3?|db|dump)$/i, 'a database'], [/\.(psd|ai|sketch|fig|xcf)$/i, 'a design working file'],
  [/\.(pem|key|p12|pfx|keystore)$/i, 'a key file'], [/(^|\/)(id_rsa|id_ed25519|\.npmrc|\.netrc|\.htpasswd|credentials\.json|service-?account[^/]*\.json)$/i, 'a sign-in file'],
  [/(^|\/)(node_modules|__MACOSX)\//, 'not part of the site'], [/(^|\/)(\.DS_Store|Thumbs\.db|\._[^/]+|npm-debug\.log)$/i, 'computer clutter'], [/\.log$/i, 'a log'],
  [/(^|\/)(CLAUDE|AGENTS|GEMINI)\.md$|(^|\/)\.(claude|cursor)\/|(^|\/)\.cursorrules$/i, 'instructions for your AI'], [/(^|\/)last-look\.json$/, 'your private rules, so keep it outside this folder'],
];
const HOLD = [
  /\blorem ipsum\b/i, /\[(?:your|insert|add|enter|company|business|name|phone|email|address|city|date|price)\b[^\]\n]{0,40}\]/i,
  /\b(?:your|insert) (?:company|business|brand|store|headline|tagline|text|logo|title|name) (?:name )?here\b/i, /\b(?:TODO|FIXME|TBD|TO CONFIRM|XXX+)\b/, /\{\{\s*[\w.]+\s*\}\}/,
];
const PROMISE = [
  /\b(?:hipaa|gdpr|ada|pci|wcag|soc ?2)[- ]?(?:\w+ )?(?:compliant|certified)\b/i, /\bfully compliant\b/i, /\bbank[- ]level (?:security|encryption)\b/i,
  /\b100% (?:safe|secure|accurate|private|guaranteed)\b/i, /\bguaranteed (?:results|savings|income|returns|rankings?)\b/i, /\bnever (?:makes a mistake|goes down|fails)\b/i, /\brisk[- ]free\b/i,
];
// a note worth reading, not a plain label like "Header"
const TALK = /\b(?:TODO|FIXME|HACK|XXX|ask|tell|call|client|customer|boss|password|passwd|secret|token|login|remove|delete|don['’]?t|temporary|temp|for now|later|fake|placeholder|not sure|before (?:we )?launch|internal|private|confidential)\b|@|\$\d|\d{3}[ .-]\d{4}/i;
const NOT = /\b(?:not|never|no|nobody|isn['’]t|aren['’]t|don['’]t|can['’]t|won['’]t|without)\b[^.!?]{0,60}$/i;
const PHONE = /(?<![\w.\-/])(?:\+?1[ .-]?)?\(?[2-9]\d{2}\)?[ .-]\d{3}[ .-]\d{4}(?![\w\-])/g;
const MAIL = /[\w.%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// the host reads these itself and doesn't hand them to visitors (Cloudflare and Netlify work this way)
const HOST = /^(_worker\.js(\/.*)?|_headers|_redirects|_routes\.json)$/;
const TEXT = /\.(html?|m?js|cjs|css|json|txt|xml|svg|webmanifest|vtt|csv|md|map|ya?ml|toml)$|(^|\/)(_redirects|_headers|\.env[^/]*)$/i;

// ---- reading ------------------------------------------------------------------------------
export function readFolder(dir) {
  const files = new Map();
  const walk = d => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name), name = relative(dir, p).split(sep).join('/');
      if (e.isSymbolicLink()) continue; // never follow a shortcut out of the folder
      if (e.isDirectory()) {
        if (['.git', 'node_modules', '__MACOSX'].includes(e.name)) files.set(name + '/', Buffer.alloc(0)); // naming it is enough
        else walk(p);
      } else if (e.isFile()) files.set(name, readFileSync(p));
    }
  };
  walk(dir);
  return files;
}

// people can download a zip and open it, so look inside those too
export function insideZip(b) {
  const out = [];
  let end = b.length - 22;
  while (end >= 0 && b.length - end < 65600 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || b.readUInt32LE(end) !== 0x06054b50) return out;
  let at = b.readUInt32LE(end + 16);
  for (let n = b.readUInt16LE(end + 10); n > 0 && at + 46 <= b.length && b.readUInt32LE(at) === 0x02014b50; n--) {
    const how = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), nl = b.readUInt16LE(at + 28), start = b.readUInt32LE(at + 42);
    const name = b.toString('utf8', at + 46, at + 46 + nl);
    if (!name.endsWith('/') && start + 30 <= b.length) {
      const from = start + 30 + b.readUInt16LE(start + 26) + b.readUInt16LE(start + 28), raw = b.subarray(from, from + size);
      try { out.push([name, how === 8 ? inflateRawSync(raw, { maxOutputLength: 60e6 }) : raw]); } catch { out.push([name, Buffer.alloc(0)]); }
    }
    at += 46 + nl + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}

// ---- where was this photo taken -------------------------------------------------------------
function tiffHasPlace(b) {
  try {
    const le = b.toString('latin1', 0, 2) === 'II';
    if (!le && b.toString('latin1', 0, 2) !== 'MM') return false;
    const u16 = o => (le ? b.readUInt16LE(o) : b.readUInt16BE(o)), u32 = o => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
    const top = u32(4);
    for (let i = 0; i < u16(top); i++) {
      const o = top + 2 + i * 12;
      if (u16(o) !== 0x8825) continue; // the GPS block
      const gps = u32(o + 8);
      for (let j = 0; j < u16(gps); j++) if ([2, 4].includes(u16(gps + 2 + j * 12))) return true; // latitude, longitude
    }
  } catch { /* cut short, so nothing to read */ }
  return false;
}
export function hasPlace(name, b) {
  if (/\.(jpe?g|png|webp|heic|avif|tiff?)$/i.test(name)) {
    if (/\.tiff?$/i.test(name) && tiffHasPlace(b)) return true;
    for (const mark of ['Exif\0\0', 'eXIf', 'EXIF']) {
      const i = b.indexOf(mark, 0, 'latin1');
      if (i >= 0 && [4, 6, 8, 14].some(k => tiffHasPlace(b.subarray(i + k)))) return true;
    }
    return /exif:GPSL(?:at|ong)itude/.test(b.toString('latin1'));
  }
  if (/\.(mp4|mov|m4v)$/i.test(name)) return b.includes('com.apple.quicktime.location') || /\xa9xyz[\s\S]{4}[+-]\d/.test(b.toString('latin1'));
  return false;
}

// ---- reading a page the way a visitor does ----------------------------------------------------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—' };
const unescape = t => t.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => {
  const c = d ? +d : x ? parseInt(x, 16) : 0;
  return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ENT[n] ?? m;
});
const cut = (t, re) => t.replace(re, ' ');
export const visible = t => unescape(cut(cut(cut(t, /<!--[\s\S]*?-->/g), /<(script|style|template)\b[\s\S]*?<\/\1>/gi).replace(/<\/?(?:b|i|em|strong|span|a|mark|small|u)\b[^>]*>/gi, ''), /<[^>]+>/g)).replace(/\s+/g, ' ').trim();
const near = (t, a, b) => t.slice(Math.max(0, a - 35), b + 35).replace(/\s+/g, ' ').trim();
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wholeWord = w => new RegExp(`(?<![\\p{L}\\p{N}])${esc(w).replace(/['’]/g, "['’]").replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'giu');

// ---- the look -----------------------------------------------------------------------------
export function look(site, rules = {}) {
  const found = [], files = new Map(site), labels = [], contacts = new Map();
  const okay = rules.okay ?? [];
  const fine = (check, file, text) => okay.some(o => o.check === check && (!o.file || o.file === file) && (!o.text || text.toLowerCase().includes(o.text.toLowerCase())));
  const say = (check, file, what, text = what) => {
    if (fine(check, file, text)) return;
    if (!found.some(f => f.check === check && f.file === file && f.what === what)) found.push({ check, file, what });
  };
  // the same number on forty pages is one thing to check, not forty
  const contact = (file, value, key) => {
    if (fine('contact', file, value)) return;
    if (!contacts.has(key)) contacts.set(key, { value, on: new Set() });
    contacts.get(key).on.add(file);
  };
  const digits = v => v.replace(/\D/g, '').slice(-10);
  for (const [n, b] of site) if (/\.zip$/i.test(n)) for (const [m, c] of insideZip(b)) files.set(`${n} > ${m}`, c);

  for (const [name, b] of files) {
    const own = name.split(' > ').pop();
    if ((rules.skip ?? []).some(s => name.startsWith(s))) continue;
    for (const [re, why] of LEFTOVER) if (re.test(own)) { say('leftover', name, why); break; }
    if (/\.(map)$/i.test(own)) say('maybe', name, 'a map back to your original code. Fine if you meant to share it');
    if (hasPlace(own, b)) say('photo', name, 'holds the spot where it was taken');
    if (!TEXT.test(own) || b.length > 30e6) continue;

    const raw = b.toString('utf8'), page = /\.html?$/i.test(own);
    const flat = unescape(raw.replace(/\\u([\da-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\\//g, '/'));
    const read = page ? visible(raw) : '';

    // secret keys: say which kind and where, never the key itself
    for (const [kind, re] of KEYS) if (re.test(flat)) say('keys', name, `looks like ${kind} (not shown here). Turn it off where you got it, then make a new one`, kind);
    for (const [t] of flat.matchAll(/\beyJ[\w-]{10,}\.(eyJ[\w-]{10,})\.[\w-]{10,}/g)) {
      try {
        if (JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).role === 'service_role') say('keys', name, 'looks like a Supabase service key, which opens your whole database (not shown here)', 'a Supabase service key');
      } catch { /* not a token we can read */ }
    }
    if (/\bAIza[\w-]{35}/.test(flat)) say('maybe', name, 'a Google key. Maps and Firebase keys are meant to be seen, but limit it to your own address. A Gemini key must not be here');

    for (const w of rules.private ?? []) for (const m of flat.matchAll(wholeWord(w))) {
      const words = `"${near(flat, m.index, m.index + m[0].length)}"`;
      if (HOST.test(name)) say('maybe', name, `${words} has a word you said is private. Visitors don't normally see this file, but your web host does`);
      else say('private', name, words);
    }
    for (const [kind, re, real] of PAY) if (re.test(flat)) {
      if (real?.test(flat)) say('maybe', name, `${kind}, next to the real one. Make sure it's set to take real money`);
      else say('pay', name, `${kind}, so nobody can really pay you`);
    }

    for (const re of HOLD) {
      const t = page ? read : re.source.includes('lorem') ? flat : '', m = t.match(re);
      if (m) say('placeholder', name, `"${near(t, m.index, m.index + m[0].length)}"`);
    }
    if (!page) {
      if (/\.(m?js|css)$/i.test(own) && /(?:\/\/|\/\*|^\s*\*)[^\n]*\b(?:TODO|FIXME|HACK)\b/m.test(raw)) say('notes', name, 'a TODO or FIXME note that anyone can read');
      continue;
    }

    for (const m of raw.matchAll(/<!--([\s\S]*?)-->/g)) {
      const t = m[1].replace(/\s+/g, ' ').trim();
      if (t.length > 3 && !/^\[if|^\/?ko\b|^\/?wp:|^[$?/[\]]|^!/.test(t)) {
        if (TALK.test(t)) say('notes', name, `"${t.slice(0, 80)}${t.length > 80 ? '…' : ''}"`);
        else labels.push(t);
      }
    }
    for (const m of read.matchAll(PHONE)) contact(name, m[0].trim().replace(/^(\d{3}\))/, '($1'), digits(m[0]));
    for (const m of raw.matchAll(/href=["']tel:([^"']+)/gi)) contact(name, m[1].trim(), digits(m[1]));
    for (const m of flat.matchAll(MAIL)) {
      if (/\.(png|jpe?g|webp|svg|gif|m?js|css)$/i.test(m[0])) continue;
      if (/@(example|yourdomain|yourcompany|yourbusiness|domain)\.(com|org)$/i.test(m[0])) {
        // "you@example.com" as a hint inside a form box is right; as something people read or press, it isn't
        if (read.includes(m[0]) || flat.toLowerCase().includes(`mailto:${m[0].toLowerCase()}`)) say('placeholder', name, m[0]);
      } else contact(name, m[0], m[0].toLowerCase());
    }
    const said = `${read} ${[...raw.matchAll(/\bcontent="([^"]*)"/g)].map(m => unescape(m[1])).join(' ')}`;
    for (const re of PROMISE) for (const m of said.matchAll(new RegExp(re.source, 'gi'))) {
      if (!NOT.test(said.slice(Math.max(0, m.index - 70), m.index))) say('promise', name, `"${near(said, m.index, m.index + m[0].length)}". Can you prove it?`);
    }
    if (!name.includes(' > ')) checkLinks(name, raw, site, say);
  }

  for (const { value, on } of contacts.values()) {
    const [first, ...more] = on;
    found.push({ check: 'contact', file: first, what: value, ...(more.length ? { alsoOn: more } : {}) });
  }
  if (labels.length) say('notes', 'your pages', `${labels.length} plain ${labels.length === 1 ? 'label' : 'labels'} in the code, like "${labels[0].slice(0, 50)}". Usually fine`);

  for (const r of rules.mustSay ?? []) {
    const b = site.get(r.file);
    if (!b) say('must', r.file, 'is missing');
    else if (!visible(b.toString('utf8')).replace(/’/g, "'").toLowerCase().includes(r.text.replace(/’/g, "'").toLowerCase())) say('must', r.file, `doesn't say "${r.text}"`);
  }
  return found;
}

function checkLinks(name, raw, site, say) {
  const html = cut(raw, /<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi), sent = (site.get('_redirects') ?? '').toString().split('\n').map(l => l.trim().split(/\s+/)[0]).filter(Boolean);
  let empty = 0;
  for (const [, attr, , v] of html.matchAll(/\b(href|src)=(["'])(.*?)\2/gi)) {
    const u = unescape(v).trim();
    if (attr.toLowerCase() === 'href' && (u === '#' || u === '')) { empty++; continue; }
    if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)\b/i.test(u)) { say('placeholder', name, `${u} only works on your own computer`); continue; }
    if (/^https?:\/\/(www\.)?example\.(com|org)\b/i.test(u)) { say('placeholder', name, u); continue; }
    if (!u || /^(?:[a-z][a-z\d+.-]*:|\/\/|#|\{|\$)/i.test(u)) continue;
    let p;
    try { p = decodeURIComponent(u.split(/[?#]/)[0]); } catch { continue; }
    if (!p) continue;
    const to = posix.normalize(p.startsWith('/') ? p.slice(1) : posix.join(posix.dirname(name), p)).replace(/^\.$|\/$/, '');
    if ([to, `${to}.html`, to ? `${to}/index.html` : 'index.html'].some(f => site.has(f))) continue;
    if (sent.some(s => s === `/${to}` || (s.endsWith('*') && `/${to}`.startsWith(s.slice(0, -1))))) continue;
    say('links', name, `${u} isn't in this folder`);
  }
  if (empty) say('links', name, `${empty} ${empty === 1 ? 'link goes' : 'links go'} nowhere (#)`);
}

// ---- the answer ---------------------------------------------------------------------------
export function report(found, count) {
  const out = [`Last Look: ${count} ${count === 1 ? 'file' : 'files'}`];
  for (const kind of ['fix', 'look']) {
    const mine = found.filter(f => CHECKS[f.check][0] === kind);
    if (!mine.length) continue;
    out.push('', kind === 'fix' ? 'FIX THESE' : 'HAVE A LOOK (these don\'t stop you)');
    for (const [id, [k, title]] of Object.entries(CHECKS)) {
      const these = k === kind ? mine.filter(f => f.check === id) : [];
      if (!these.length) continue;
      out.push(`\n  ${title} (${these.length})`);
      for (const f of these.slice(0, 10)) out.push(f.check === 'contact' ? `    ${f.what}: ${f.file}${f.alsoOn ? ` and ${f.alsoOn.length} more` : ''}` : `    ${f.file}: ${f.what}`);
      if (these.length > 10) out.push(`    and ${these.length - 10} more`);
    }
  }
  const n = found.filter(f => CHECKS[f.check][0] === 'fix').length;
  out.push('', n ? `DON'T PUBLISH YET: ${n} to fix` : 'OK TO PUBLISH');
  return out.join('\n');
}

export function checkRules(r) {
  const list = (k, ok, how) => { if (r[k] !== undefined && !(Array.isArray(r[k]) && r[k].every(ok))) throw new Error(`"${k}" in your rules file should be ${how}`); };
  const word = x => typeof x === 'string' && x.trim() !== '';
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('your rules file should start with { and end with }');
  list('private', word, 'a list of words'); list('skip', word, 'a list of folders');
  list('mustSay', x => x && word(x.file) && word(x.text), 'a list with a "file" and a "text" each');
  list('okay', x => x && CHECKS[x.check] && word(x.why) && (word(x.file) || word(x.text)), `a list with a "check" (${Object.keys(CHECKS).join(', ')}), a "why", and a "file" or "text" each`);
  const odd = Object.keys(r).filter(k => !['private', 'skip', 'mustSay', 'okay'].includes(k));
  if (odd.length) throw new Error(`your rules file has "${odd[0]}", which isn't something I know`);
  return r;
}

function main(argv) {
  const take = f => { const i = argv.indexOf(f); return i < 0 ? undefined : argv.splice(i, 2)[1] ?? ''; };
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) { console.log(HELP); return argv.length ? 0 : 2; }
  const file = take('--rules'), json = argv.includes('--json'), [dir, ...more] = argv.filter(a => a !== '--json');
  try {
    if (more.length || !dir || dir.startsWith('-')) throw new Error(`I need one folder. Try: last-look --help`);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`I can't find a folder called ${dir}`);
    if (file !== undefined && !existsSync(file)) throw new Error(`I can't find the rules file ${file || '(no name given)'}`);
    const at = file ?? (existsSync('last-look.json') ? 'last-look.json' : null);
    let rules = {};
    if (at) { try { rules = JSON.parse(readFileSync(at, 'utf8')); } catch (e) { throw new Error(`I can't read ${at}: ${e.message}`); } checkRules(rules); }
    const files = readFolder(resolve(dir));
    if (![...files.keys()].some(n => /\.html?$/i.test(n))) throw new Error(`there are no web pages in ${dir}. Point me at the finished folder, often called dist, build, out or public`);
    const found = look(files, rules), stop = found.some(f => CHECKS[f.check][0] === 'fix');
    console.log(json ? JSON.stringify({ ok: !stop, files: files.size, found: found.map(f => ({ level: CHECKS[f.check][0], ...f })) }, null, 2) : report(found, files.size) + (at ? '' : '\n\nTip: add names or places that must stay private to last-look.json. See the README.'));
    return stop ? 1 : 0;
  } catch (e) { console.error(`Last Look stopped: ${e.message}`); return 2; }
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
