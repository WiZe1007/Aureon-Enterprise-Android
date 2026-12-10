import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const key = 'aureon-theme-choice';
const earlyScripts = await Promise.all(['../../theme-init.js', '../public/theme-init.js'].map(async path =>
  [path, await readFile(new URL(path, import.meta.url), 'utf8')]));
const runtime = await readFile(new URL('../../theme.js', import.meta.url), 'utf8');

function browser(values = {}) {
  const saved = new Map(Object.entries(values));
  const reads = [];
  const writes = [];
  const root = {lang: 'en', dataset: {aureonTheme: 'light', theme: 'light'}, style: {colorScheme: 'light'}};
  const attributes = new Map();
  const toggle = Object.assign(new EventTarget(), {
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: name => attributes.delete(name)
  });
  const metadata = {setAttribute: (name, value) => attributes.set(`meta:${name}`, value)};
  const image = {
    dataset: {themeDarkSrc: 'dark.jpg', themeLightSrc: 'light.jpg'},
    getAttribute: () => attributes.get('image'),
    setAttribute: (_name, value) => attributes.set('image', value)
  };
  const document = Object.assign(new EventTarget(), {
    documentElement: root,
    querySelector: () => metadata,
    querySelectorAll: selector => selector === '[data-aureon-theme-toggle]' ? [toggle] : [image]
  });
  const window = Object.assign(new EventTarget(), {
    matchMedia() { throw new Error('The operating system must not choose the theme'); }
  });
  const localStorage = {
    getItem(name) { reads.push(name); throw new Error('Theme must not read storage'); },
    setItem(name, value) { writes.push([name, value]); throw new Error('Theme must not write storage'); }
  };
  const context = {document, window, localStorage,
    CustomEvent: class extends Event {constructor(type, options) {super(type); this.detail = options.detail;}}
  };
  return {root, saved, reads, writes, toggle, attributes, document, window, localStorage, context,
    emit(type, properties = {}) {window.dispatchEvent(Object.assign(new Event(type), properties));}
  };
}

test('website and CRM first paint is dark regardless of previous theme preferences', () => {
  for (const [path, source] of earlyScripts) {
    for (const values of [{}, {'aureon-site-theme': 'light', 'aureon.crm.theme': 'light'}, {[key]: 'light'}, {[key]: 'dark'}, {[key]: 'auto'}, {[key]: 'invalid'}]) {
      const app = browser(values);
      runInNewContext(source, app.context);
      assert.equal(app.root.dataset.aureonTheme, 'dark', path);
      assert.equal(app.root.style.colorScheme, 'dark', path);
      assert.equal(app.attributes.get('meta:content'), path.startsWith('../../') ? '#050505' : '#090b0a', path);
      assert.deepEqual(app.reads, [], 'Initial loading must not consult stored preferences');
      assert.deepEqual(app.writes, [], 'Initial loading must not persist a preference');
    }
  }
});

test('manual theme-button choices update visuals only in the current document', () => {
  const app = browser({'aureon-site-theme': 'light', [key]: 'light'});
  const changes = [];
  app.document.addEventListener('aureon:themechange', event => changes.push(event.detail.theme));
  runInNewContext(runtime, app.context);
  assert.equal(app.root.dataset.aureonTheme, 'dark');
  assert.equal(app.root.style.colorScheme, 'dark');
  assert.equal(app.attributes.get('image'), 'dark.jpg');
  assert.equal(app.attributes.get('aria-label'), 'Switch to light theme');
  app.toggle.dispatchEvent(new Event('click'));
  assert.equal(app.root.dataset.aureonTheme, 'light');
  assert.equal(app.root.style.colorScheme, 'light');
  assert.equal(app.attributes.get('meta:content'), '#f4f5ef');
  assert.equal(app.attributes.get('image'), 'light.jpg');
  assert.equal(app.attributes.get('aria-label'), 'Switch to dark theme');
  app.toggle.dispatchEvent(new Event('click'));
  assert.equal(app.root.dataset.aureonTheme, 'dark');
  assert.equal(app.attributes.get('image'), 'dark.jpg');
  assert.deepEqual(app.reads, []);
  assert.deepEqual(app.writes, []);
  assert.deepEqual(changes, ['dark', 'light', 'dark']);
});

test('storage events in other tabs never change the current document theme', () => {
  const app = browser();
  runInNewContext(runtime, app.context);
  app.emit('storage', {key, newValue: 'light', storageArea: app.localStorage});
  assert.equal(app.root.dataset.aureonTheme, 'dark');
  app.toggle.dispatchEvent(new Event('click'));
  app.emit('storage', {key: 'aureon-site-theme', newValue: 'dark'});
  app.emit('storage', {key, newValue: 'dark', storageArea: app.localStorage});
  app.emit('storage', {key: null, newValue: null, storageArea: app.localStorage});
  assert.equal(app.root.dataset.aureonTheme, 'light');
  assert.deepEqual(app.reads, []);
  assert.deepEqual(app.writes, []);
});

test('history restoration resets light mode to dark and leaves the button usable', () => {
  const app = browser({[key]: 'light'});
  runInNewContext(runtime, app.context);
  for (const persisted of [false, true]) {
    app.toggle.dispatchEvent(new Event('click'));
    assert.equal(app.root.dataset.aureonTheme, 'light');
    app.emit('pageshow', {persisted});
    assert.equal(app.root.dataset.aureonTheme, 'dark');
    assert.equal(app.root.style.colorScheme, 'dark');
    assert.equal(app.attributes.get('image'), 'dark.jpg');
    assert.equal(app.attributes.get('aria-label'), 'Switch to light theme');
  }
  assert.deepEqual(app.reads, []);
  assert.deepEqual(app.writes, []);
});

test('a fresh document starts dark after a previous document switched to light', () => {
  const previous = browser({[key]: 'light'});
  runInNewContext(runtime, previous.context);
  previous.toggle.dispatchEvent(new Event('click'));
  assert.equal(previous.root.dataset.aureonTheme, 'light');
  const reloaded = browser(Object.fromEntries(previous.saved));
  runInNewContext(earlyScripts[0][1], reloaded.context);
  runInNewContext(runtime, reloaded.context);
  assert.equal(reloaded.root.dataset.aureonTheme, 'dark');
  assert.equal(previous.root.dataset.aureonTheme, 'light', 'A new document does not change an existing document');
  assert.deepEqual(reloaded.reads, []);
  assert.deepEqual(reloaded.writes, []);
});

test('external generic data-theme writes cannot override Aureon theme choices', () => {
  const app = browser();
  // Reproduce the extension-controlled attribute present before either script.
  app.root.dataset.theme = 'light';
  runInNewContext(earlyScripts[0][1], app.context);
  runInNewContext(runtime, app.context);
  assert.equal(app.root.dataset.aureonTheme, 'dark');
  assert.equal(app.attributes.get('image'), 'dark.jpg');
  assert.equal(app.attributes.get('aria-label'), 'Switch to light theme');

  for (const externalTheme of ['dark', 'light', 'auto', undefined]) {
    app.root.dataset.theme = externalTheme;
    assert.equal(app.root.dataset.aureonTheme, 'dark', 'An unrelated attribute cannot select light mode');
    assert.equal(app.root.style.colorScheme, 'dark');
    assert.equal(app.attributes.get('image'), 'dark.jpg');
  }

  app.toggle.dispatchEvent(new Event('click'));
  assert.equal(app.root.dataset.aureonTheme, 'light');
  assert.equal(app.attributes.get('image'), 'light.jpg');
  assert.equal(app.attributes.get('aria-label'), 'Switch to dark theme');
  app.root.dataset.theme = 'dark';
  assert.equal(app.root.dataset.aureonTheme, 'light', 'Manual light mode survives unrelated dark-mode writers');
  assert.equal(app.root.style.colorScheme, 'light');

  app.root.dataset.theme = 'light';
  app.emit('pageshow', {persisted: true});
  assert.equal(app.root.dataset.aureonTheme, 'dark', 'History restoration starts Aureon in dark mode');
  assert.equal(app.attributes.get('image'), 'dark.jpg');
  assert.equal(app.attributes.get('aria-label'), 'Switch to light theme');
  app.toggle.dispatchEvent(new Event('click'));
  assert.equal(app.root.dataset.aureonTheme, 'light', 'The manual button remains usable after restoration');
});

test('website and CRM light palettes follow only the Aureon-owned theme attribute', async () => {
  const palettes = [
    '../../light-theme.css', '../../platform.css', '../../hero-phone-video.css',
    '../../brand-film.css', '../../offer-calculator.css',
    '../src/theme.css', '../src/auth.css', '../src/topbar.css'
  ];
  for (const path of palettes) {
    const stylesheet = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.match(stylesheet, /\[data-aureon-theme\s*=\s*['"]light['"]\]/, path);
    assert.doesNotMatch(stylesheet, /\[data-theme\s*=/, `${path} must ignore unrelated generic theme attributes`);
  }
});
