// Plants one mistake at a time in a made-up bakery's site and makes sure it is caught.
// The fake keys are put together here in pieces, so no real-looking key sits in this file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { deflateRawSync } from 'node:zlib';
import { look, hasPlace, insideZip, checkRules, CHECKS } from '../last-look.mjs';

const TOOL = fileURLToPath(new URL('../last-look.mjs', import.meta.url));
const PAGE = '<!doctype html><title>Bakery</title><h1>Fresh bread daily</h1><p>Call (423) 555-0142</p><a href="menu.html">Menu</a><img src="loaf.jpg" alt="A loaf">';
const site = (more = {}) => new Map(Object.entries({ 'index.html': PAGE, 'menu.html': '<h1>Menu</h1><a href="/">Home</a>', 'loaf.jpg': photo(false), ...more }).map(([k, v]) => [k, Buffer.from(v)]));
const x = n => 'aB3dE5gH7jK9'.repeat(9).slice(0, n);
const fixes = f => f.filter(i => CHECKS[i.check][0] === 'fix');
const only = (more, check, rules) => { const f = fixes(look(site(more), rules)); assert.ok(f.length, `nothing found for ${check}`); assert.deepEqual([...new Set(f.map(i => i.check))], [check]); return f; };

function photo(place) { // the smallest picture that carries a camera block, with or without a place
  const t = Buffer.alloc(80); t.write('II*\0', 0, 'latin1'); t.writeUInt32LE(8, 4); t.writeUInt16LE(1, 8);
  t.writeUInt16LE(place ? 0x8825 : 0x0112, 10); t.writeUInt16LE(4, 12); t.writeUInt32LE(1, 14); t.writeUInt32LE(30, 18);
  t.writeUInt16LE(2, 30); t.writeUInt16LE(1, 32); t.writeUInt16LE(2, 44);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 88]), Buffer.from('Exif\0\0', 'latin1'), t, Buffer.from([0xff, 0xd9])]);
}
function zip(name, body) {
  const d = deflateRawSync(body), n = Buffer.from(name), a = Buffer.alloc(30), c = Buffer.alloc(46), e = Buffer.alloc(22);
  a.writeUInt32LE(0x04034b50, 0); a.writeUInt16LE(8, 8); a.writeUInt32LE(d.length, 18); a.writeUInt32LE(body.length, 22); a.writeUInt16LE(n.length, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(body.length, 24); c.writeUInt16LE(n.length, 28);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(30 + n.length + d.length, 16);
  return Buffer.concat([a, n, d, c, n, e]);
}

test('a clean site passes, and still lists the phone number', () => {
  const f = look(site());
  assert.equal(fixes(f).length, 0);
  assert.deepEqual(f.map(i => i.what), ['(423) 555-0142']);
});

test('every kind of secret key is caught and never repeated', () => {
  const jwt = role => `eyJ${x(20)}.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.${x(30)}`;
  const keys = ['sk-' + 'ant-' + x(40), 'sk-' + 'proj-' + x(40), 'sk_' + 'live_' + x(24), 'rk_' + 'live_' + x(24), 'wh' + 'sec_' + x(32), 'EA' + 'AA' + x(60),
    'gh' + 'p_' + x(36), 'AK' + 'IA' + 'ABCDEFGH23456789', 'xo' + 'xb-' + x(20), 'S' + 'G.' + x(22) + '.' + x(43), 're' + '_' + x(8) + '_' + x(24), 'GOC' + 'SPX-' + x(28),
    'sb_' + 'secret_' + x(24), '-----BEGIN RSA ' + 'PRIVATE KEY-----', 'postgres' + '://admin:' + x(12) + '@db.host/shop', jwt('service_role')];
  for (const k of keys) {
    const f = only({ 'app.js': `const k="${k}"` }, 'keys');
    assert.ok(!JSON.stringify(f).includes(k.slice(8, 30)) || k.startsWith('-----'), 'the key was printed');
  }
  assert.equal(fixes(look(site({ 'app.js': `const k="${jwt('anon')}"` }))).length, 0, 'the public Supabase key is fine');
  assert.equal(look(site({ 'app.js': `const k="${'AI' + 'za' + x(35)}"` })).filter(i => i.check === 'maybe').length, 1);
});

test('private words are caught in pages, code notes, scripts and escaped text', () => {
  const rules = { private: ['Dana Reyes', "O'Neil"] };
  only({ 'about.html': '<p>Started by Dana Reyes</p>' }, 'private', rules);
  only({ 'app.js': '// ask dana reyes about this' }, 'private', rules);
  only({ 'app.js': 'let a="Dana\\u0020Reyes"' }, 'private', rules);
  only({ 'about.html': '<p>The O&rsquo;Neil family</p>' }, 'private', rules);
  assert.equal(fixes(look(site({ 'about.html': '<p>Dana Reyeson</p>' }), rules)).length, 0, 'only whole words');
});

test('photos that carry a place are caught', () => {
  only({ 'shop.jpg': photo(true) }, 'photo');
  assert.equal(hasPlace('loaf.jpg', photo(false)), false);
  assert.equal(hasPlace('cut.jpg', photo(true).subarray(0, 40)), false, 'a cut-short file does not crash it');
});

test('practice payments, leftovers and unfinished words are caught', () => {
  only({ 'pay.html': '<a href="https://buy.stripe.com/test_abc123">Pay</a>' }, 'pay');
  only({ 'pay.js': 'load("https://sandbox.web.squarecdn.com/v1/square.js")' }, 'pay');
  const both = 'const at = live ? "https://web.squarecdn.com/v1/square.js" : "https://sandbox.web.squarecdn.com/v1/square.js"';
  assert.deepEqual(look(site({ 'pay.js': both })).filter(i => i.check !== 'contact').map(i => i.check), ['maybe'], 'code that can switch is worth a look');
  for (const n of ['.env', 'index.html.bak', 'shop.sql', '.DS_Store', 'CLAUDE.md', 'last-look.json', 'site.log']) only({ [n]: 'x' }, 'leftover');
  for (const t of ['Lorem ipsum dolor', '[Your phone number]', 'Hours: TBD', 'Your tagline here', '{{ price }}']) only({ 'a.html': `<p>${t}</p>` }, 'placeholder');
  only({ 'a.html': '<a href="http://localhost:3000/x">x</a>' }, 'placeholder');
  assert.equal(fixes(look(site({ 'a.html': '<script>let t="{{ name }} TODO"</script>' }))).length, 0, 'code is not what people read');
});

test('a zip people can download is opened too', () => {
  const z = zip('notes.txt', Buffer.from('made by Dana Reyes'));
  assert.equal(insideZip(z)[0][1].toString(), 'made by Dana Reyes');
  const f = fixes(look(new Map([...site(), ['kit.zip', z]]), { private: ['Dana Reyes'] }));
  assert.equal(f[0].file, 'kit.zip > notes.txt');
  assert.deepEqual(insideZip(Buffer.from('not a zip at all, honest')), []);
});

test('things to look at do not stop you', () => {
  const f = look(site({ 'a.html': '<!-- ask Sam --><p>We are HIPAA compliant.</p><a href="#">x</a><a href="gone.html">y</a>' }));
  assert.equal(fixes(f).length, 0);
  assert.deepEqual([...new Set(f.map(i => i.check))].sort(), ['contact', 'links', 'notes', 'promise']);
  const notes = look(site({ 'a.html': '<!-- Header --><!-- Footer --><!-- password is on the fridge -->' })).filter(i => i.check === 'notes');
  assert.deepEqual(notes.map(i => i.file), ['a.html', 'your pages'], 'plain labels are counted once, real notes are shown');
  assert.equal(look(site({ 'a.html': '<p>We are not HIPAA compliant.</p>' })).filter(i => i.check === 'promise').length, 0);
});

test('links find clean addresses, folders and redirects', () => {
  const f = look(site({ 'blog/index.html': '<a href="../menu">m</a><a href="/blog/">b</a><a href="/old/x">o</a>', _redirects: '/old/* / 301' }));
  assert.equal(f.filter(i => i.check === 'links').length, 0);
});

test('your rules: okay, skip, words that must be there, and mistakes in the file', () => {
  const bad = { 'about.html': '<p>Dana Reyes</p>' };
  assert.equal(fixes(look(site(bad), { private: ['Dana Reyes'], okay: [{ check: 'private', file: 'about.html', text: 'dana', why: 'Dana said yes' }] })).length, 0);
  assert.equal(fixes(look(site(bad), { private: ['Dana Reyes'], skip: ['about'] })).length, 0);
  only({}, 'must', { mustSay: [{ file: 'index.html', text: 'Closed Mondays' }] });
  assert.throws(() => checkRules({ private: 'Dana' }), /list of words/);
  assert.throws(() => checkRules({ okay: [{ check: 'keys', file: 'a' }] }), /"why"/);
  assert.throws(() => checkRules({ privat: [] }), /isn't something I know/);
});

test('files only the web host reads: a private word is worth a look, a key still stops you', () => {
  const rules = { private: ['Dana Reyes'] }, f = look(site({ '_worker.js': '// let dana reyes in', _headers: '# Dana Reyes' }), rules);
  assert.equal(fixes(f).length, 0);
  assert.deepEqual(f.filter(i => i.check === 'maybe').map(i => i.file), ['_worker.js', '_headers']);
  only({ '_worker.js': `const k="${'sk_' + 'live_' + x(24)}"` }, 'keys', rules);
  only({ 'js/_worker.js': '// dana reyes' }, 'private', rules);
});

test('example.com is fine as a hint in a form, not as an address people use', () => {
  assert.equal(fixes(look(site({ 'a.html': '<input type="email" placeholder="you@example.com">' }))).length, 0);
  only({ 'a.html': '<p>Write to hello@example.com</p>' }, 'placeholder');
  only({ 'a.html': '<a href="mailto:hello@example.com">Write to us</a>' }, 'placeholder');
});

test('the same number or email on many pages is listed once', () => {
  const p = '<p>(423) 555-0142</p><a href="tel:+14235550142">Call</a><a href="mailto:Hi@bakery.test">hi@bakery.test</a>';
  const f = look(site({ 'a.html': p, 'b.html': p })).filter(i => i.check === 'contact');
  assert.deepEqual(f.map(i => [i.what, i.file, i.alsoOn]), [['(423) 555-0142', 'index.html', ['a.html', 'b.html']], ['Hi@bakery.test', 'a.html', ['b.html']]]);
  assert.equal(look(new Map([['a.html', Buffer.from('<p>Menu(423) 555-0142</p>')]]))[0].what, '(423) 555-0142');
  const okay = [{ check: 'contact', text: '555-0142', why: 'our own number' }];
  assert.equal(look(site(), { okay }).length, 0);
});

test('from the command line: the answers, the exit codes, and no following shortcuts', () => {
  const at = mkdtempSync(join(tmpdir(), 'last-look-')), put = (n, b) => { mkdirSync(dirname(join(at, n)), { recursive: true }); writeFileSync(join(at, n), b); };
  const run = (...a) => spawnSync(process.execPath, [TOOL, ...a], { cwd: at, encoding: 'utf8' });
  try {
    for (const [n, b] of site()) put(`dist/${n}`, b);
    put('secret/plan.html', '<p>[Your plan]</p>');
    try { symlinkSync(join(at, 'secret'), join(at, 'dist/more')); } catch { /* some Windows set-ups refuse */ }
    let r = run('dist'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /OK TO PUBLISH/);
    put('last-look.json', '{"private":["fresh bread"]}');
    r = run('dist'); assert.equal(r.status, 1); assert.match(r.stdout, /DON'T PUBLISH YET: 1 to fix/);
    assert.equal(JSON.parse(run('dist', '--json').stdout).ok, false);
    put('last-look.json', '{oops'); r = run('dist'); assert.equal(r.status, 2); assert.match(r.stderr, /can't read last-look.json/);
    rmSync(join(at, 'last-look.json')); mkdirSync(join(at, 'empty'));
    assert.match(run('empty').stderr, /no web pages/); assert.equal(run('nope').status, 2); assert.equal(run('--help').status, 0);
  } finally { rmSync(at, { recursive: true, force: true }); }
});
