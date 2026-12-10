import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const key = 'aureon-theme-choice';
const earlyScripts = await Promise.all(['../../theme-init.js', '../public/theme-init.js'].map(async path =>
  [path, await readFile(new URL(path, import.meta.url), 'utf8')]));
const runtime = await readFile(new URL('../../theme.js', import.meta.url), 'utf8');

function browser(values = {}, {blocked = false, writeBlocked = false} = {}) {
  const saved = new Map(Object.entries(values));
  const writes = [];
  const root = {lang: 'en', dataset: {theme: 'light'}, style: {colorScheme: 'light'}};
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
    querySelectorAll: selector => selector === '[data-theme-toggle]' ? [toggle] : [image]
  });
  const window = Object.assign(new EventTarget(), {
    matchMedia() { throw new Error('The operating system must not choose the theme'); }
  });
  const localStorage = {
    getItem(name) { if (blocked) throw new Error('Storage blocked'); return saved.get(name) ?? null; },
    setItem(name, value) { if (blocked || writeBlocked) throw new Error('Storage blocked'); saved.set(name, value); writes.push([name, value]); }
  };
  const context = {document, window, localStorage,
    CustomEvent: class extends Event {constructor(type, options) {super(type); this.detail = options.detail;}}
  };
  return {root, saved, writes, toggle, attributes, document, window, localStorage, context,
    emit(type, properties = {}) {window.dispatchEvent(Object.assign(new Event(type), properties));}
  };
}

test('website and CRM start dark without a new manual choice, including legacy light preferences', () => {
  for (const [path, source] of earlyScripts) {
    for (const values of [{}, {'aureon-site-theme': 'light', 'aureon.crm.theme': 'light'}, {[key]: 'auto'}, {[key]: 'invalid'}]) {
      const app = browser(values);
      runInNewContext(source, app.context);
      assert.equal(app.root.dataset.theme, 'dark', path);
      assert.equal(app.root.style.colorScheme, 'dark', path);
      assert.equal(app.writes.length, 0, 'Initial loading must not persist a preference');
    }
    const blocked = browser({}, {blocked: true});
    runInNewContext(source, blocked.context);
    assert.equal(blocked.root.dataset.theme, 'dark');
  }
});

test('both early scripts restore an explicit manual choice with matching first-paint colors', () => {
  for (const [, source] of earlyScripts) for (const theme of ['dark', 'light']) {
    const app = browser({[key]: theme});
    runInNewContext(source, app.context);
    assert.equal(app.root.dataset.theme, theme);
    assert.equal(app.root.style.colorScheme, theme);
    assert.equal(app.writes.length, 0);
  }
});

test('runtime ignores stale light DOM and saves only explicit theme-button choices', () => {
  const app = browser({'aureon-site-theme': 'light'});
  const changes = [];
  app.document.addEventListener('aureon:themechange', event => changes.push(event.detail.theme));
  runInNewContext(runtime, app.context);
  assert.equal(app.root.dataset.theme, 'dark');
  assert.equal(app.writes.length, 0);
  app.toggle.dispatchEvent(new Event('click'));
  assert.equal(app.root.dataset.theme, 'light');
  assert.equal(app.attributes.get('image'), 'light.jpg');
  assert.deepEqual(app.writes, [[key, 'light']]);
  app.emit('pageshow');
  assert.equal(app.root.dataset.theme, 'light');
  app.toggle.dispatchEvent(new Event('click'));
  assert.equal(app.root.dataset.theme, 'dark');
  assert.deepEqual(app.writes, [[key, 'light'], [key, 'dark']]);
  assert.deepEqual(changes, ['dark', 'light', 'dark']);
});

test('shared choice synchronizes tabs, ignores unrelated storage and clears back to dark', () => {
  const app = browser();
  runInNewContext(runtime, app.context);
  app.emit('storage', {key: 'aureon-site-theme', newValue: 'light'});
  app.emit('storage', {key, newValue: 'light', storageArea: {}});
  assert.equal(app.root.dataset.theme, 'dark');
  app.saved.set(key, 'light');
  app.emit('storage', {key, newValue: 'light', storageArea: app.localStorage});
  assert.equal(app.root.dataset.theme, 'light');
  app.saved.set(key, 'dark');
  app.emit('pageshow');
  assert.equal(app.root.dataset.theme, 'dark');
  app.emit('storage', {key, newValue: 'light', storageArea: app.localStorage});
  app.saved.clear();
  app.emit('storage', {key: null, newValue: null, storageArea: app.localStorage});
  assert.equal(app.root.dataset.theme, 'dark');
  assert.equal(app.writes.length, 0, 'Storage events and history restoration never create manual choices');
});

test('manual theme choice stays usable within the page when preference writes fail', () => {
  for (const options of [{blocked: true}, {writeBlocked: true}]) {
    const app = browser({}, options);
    runInNewContext(runtime, app.context);
    app.toggle.dispatchEvent(new Event('click'));
    app.emit('pageshow');
    assert.equal(app.root.dataset.theme, 'light');
    assert.equal(app.writes.length, 0);
  }
});
