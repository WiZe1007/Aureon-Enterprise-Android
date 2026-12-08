import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { setMaxListeners } from 'node:events';

const source = await readFile(new URL('../../brand-cursor.js', import.meta.url), 'utf8');
const path = 'M3 2 24 15.8 14.5 17.1 19.8 26.3 16.4 28.3 11.1 19.1 4.6 25.4Z';
const branded = `url("data:image/svg+xml,${encodeURIComponent(`<svg><path d="${path}"/></svg>`)}") 3 2, default`;
const hiddenClass = 'aureon-cursor-native-hidden';

class Node extends EventTarget {
  constructor() {
    super();
    this.children = [];
    this.hidden = false;
    this.classes = new Set();
    this.attributes = new Map();
    this.cursor = branded;
    this.kind = 'arrow';
    this.action = '0';
    this.clientWidth = this.scrollWidth = 300;
    this.clientHeight = this.scrollHeight = 150;
    this.classList = {
      add: (...names) => names.forEach(name => this.classes.add(name)),
      remove: (...names) => names.forEach(name => this.classes.delete(name)),
      contains: name => this.classes.has(name),
      toggle: (name, value) => value ? this.classes.add(name) : this.classes.delete(name)
    };
    this.style = { setProperty(name, value) { this[name] = value; } };
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
  appendChild(child) { child.parent = this; this.children.push(child); }
  contains(child) { return child === this || this.children.some(node => node.contains(child)); }
  remove() { this.parent.children = this.parent.children.filter(node => node !== this); }
  closest(selector) {
    if (selector === 'textarea') return this.tagName === 'TEXTAREA' ? this : null;
    return selector.startsWith('select') ? this.nativeControl ? this : null : this.unavailable ? this : null;
  }
  getBoundingClientRect() { return { left: 0, top: 0, right: 300, bottom: 150 }; }
}

function emit(target, name, values = {}) {
  const event = new Event(name);
  Object.assign(event, values);
  target.dispatchEvent(event);
}

function setup({ allowed = true, validCss = true } = {}) {
  const preference = Object.assign(new EventTarget(), { matches: allowed });
  const body = new Node();
  const document = Object.assign(new EventTarget(), {
    body, hidden: false,
    createElement: () => new Node(),
    createElementNS: () => new Node(),
    elementFromPoint: () => hit
  });
  const frames = new Map();
  const timers = new Map();
  let nextId = 0;
  let hit = body;
  let observer;
  const window = Object.assign(new EventTarget(), {
    innerWidth: 1200, innerHeight: 800, matchMedia: () => preference,
    requestAnimationFrame(callback) { const id = ++nextId; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout(callback) { const id = ++nextId; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id)
  });
  class Controller extends AbortController {
    constructor() { super(); setMaxListeners(0, this.signal); }
  }
  class Observer {
    constructor(callback) { this.callback = callback; observer = this; }
    observe() {}
    disconnect() { this.disconnected = true; }
  }
  runInNewContext(source, {
    window, document, Element: Node, MutationObserver: Observer, AbortController: Controller,
    getComputedStyle(node) {
      if (node.className === 'aureon-cursor-motion') return {
        position: validCss ? 'fixed' : 'static', pointerEvents: validCss ? 'none' : 'auto',
        display: node.hidden ? 'none' : 'block', visibility: 'visible'
      };
      return {
        cursor: node.classes.has(hiddenClass) ? 'none' : node.cursor,
        resize: node.resize || 'none', direction: 'ltr',
        getPropertyValue: name => name === '--aureon-cursor-kind' ? node.kind : node.action
      };
    }
  });
  return {
    body, document, window, preference, frames,
    get overlay() { return body.children.find(node => node.className === 'aureon-cursor-motion'); },
    get observer() { return observer; },
    hit(node = body) { hit = node; return node; },
    pointer(name = 'pointermove', values = {}) { emit(document, name, { pointerType: 'mouse', clientX: 100, clientY: 80, button: 0, buttons: 0, ...values }); },
    mutate(node) { observer.callback([{ target: node }]); },
    flush() { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); },
    preferenceChange(matches) { preference.matches = matches; emit(preference, 'change'); },
    close() { preference.matches = false; emit(preference, 'change'); }
  };
}

test('animation opts in only with usable CSS and keeps the same immediate click hotspot', () => {
  for (const options of [{ allowed: false }, { validCss: false }]) {
    const app = setup(options);
    app.pointer();
    assert.equal(app.body.classes.has(hiddenClass), false);
    assert.ok(!app.overlay || app.overlay.hidden);
    app.close();
  }
  const app = setup();
  assert.equal(app.overlay.hidden, true);
  app.pointer();
  assert.equal(app.overlay.hidden, false);
  assert.equal(app.body.classes.has(hiddenClass), true);
  assert.equal(app.overlay.style.transform, 'translate3d(97px, 78px, 0)');
  app.pointer('pointermove', { clientX: 300, clientY: 200 });
  assert.equal(app.overlay.style.transform, 'translate3d(297px, 198px, 0)');
  assert.ok(Math.abs(parseFloat(app.overlay.style['--aureon-cursor-tilt'])) <= 7);
  assert.equal(app.frames.size, 0, 'Position must not wait for a follower animation frame');
  assert.equal(app.body.classes.has(hiddenClass), true, 'Our hidden native state must not invalidate the next sample');
  app.close();
});

test('arrow and text share one visible layer and retain the same hotspot during text selection', () => {
  const app = setup();
  app.pointer();
  const overlay = app.overlay;
  const text = app.hit(Object.assign(new Node(), { cursor: 'text', kind: 'text' }));
  app.pointer();
  assert.equal(app.overlay, overlay);
  assert.equal(overlay.hidden, false);
  assert.equal(overlay.classes.has('is-text'), true);
  assert.equal(overlay.style.transform, 'translate3d(97px, 78px, 0)');
  assert.equal(overlay.style['--aureon-cursor-tilt'], '0deg');
  assert.equal(text.classes.has(hiddenClass), true);
  assert.equal(app.body.classes.has(hiddenClass), false);
  app.pointer('pointerdown');
  assert.equal(overlay.classes.has('is-pressed'), false, 'Editing must not compress or tilt the I-beam');
  emit(app.document, 'gotpointercapture');
  assert.equal(overlay.hidden, false, 'Text selection capture must not introduce a native cursor handoff');
  app.hit();
  app.pointer('pointermove', { buttons: 1 });
  assert.equal(overlay.hidden, false);
  assert.equal(overlay.classes.has('is-text'), true, 'Keep I-beam while selection crosses background');
  emit(app.window, 'scroll');
  assert.equal(overlay.hidden, true);
  app.pointer('pointermove', { buttons: 1 });
  assert.equal(overlay.hidden, false);
  assert.equal(overlay.classes.has('is-text'), true, 'Selection auto-scroll must preserve beam mode until release');
  emit(app.document, 'lostpointercapture');
  app.pointer('pointerup');
  assert.equal(overlay.hidden, false);
  assert.equal(overlay.classes.has('is-text'), false);
  assert.equal(app.body.classes.has(hiddenClass), true);
  app.close();
});

test('resize, native dragging and unavailable controls keep their normal cursor', () => {
  const app = setup();
  app.pointer();
  const native = app.hit(Object.assign(new Node(), { nativeControl: true }));
  app.pointer();
  assert.equal(app.overlay.hidden, true);
  assert.equal(native.classes.has(hiddenClass), false);
  app.pointer('pointerdown');
  app.hit();
  app.pointer();
  assert.equal(app.overlay.hidden, false, 'A native popup may consume pointerup; an unpressed mouse must recover');
  app.hit(Object.assign(new Node(), { cursor: 'nwse-resize' }));
  app.pointer();
  assert.equal(app.overlay.hidden, true);
  app.hit(Object.assign(new Node(), { unavailable: true }));
  app.pointer();
  assert.equal(app.overlay.hidden, true);
  app.close();
});

test('textarea text stays continuous while native resize handles and scrollbars remain accessible', () => {
  const app = setup();
  const field = app.hit(Object.assign(new Node(), { tagName: 'TEXTAREA', cursor: 'text', kind: 'text', resize: 'vertical' }));
  app.pointer();
  assert.equal(app.overlay.hidden, false);
  assert.equal(app.overlay.classes.has('is-text'), true);
  app.pointer('pointermove', { clientX: 290, clientY: 145 });
  assert.equal(app.overlay.hidden, true);
  assert.equal(field.classes.has(hiddenClass), false);
  field.scrollHeight = 300;
  app.pointer('pointermove', { clientX: 295, clientY: 80 });
  assert.equal(app.overlay.hidden, true);
  app.pointer();
  assert.equal(app.overlay.hidden, false);
  assert.equal(app.overlay.classes.has('is-text'), true);
  app.close();
});

test('click feedback yields to a newly busy control and ignores its own visibility mutations', () => {
  const app = setup();
  const button = app.hit(Object.assign(new Node(), { cursor: branded.replace('default', 'pointer'), action: '1' }));
  app.pointer();
  assert.equal(app.overlay.classes.has('is-action'), true);
  app.pointer('pointerdown');
  assert.equal(app.overlay.classes.has('is-pressed'), true);
  app.pointer('pointermove', { buttons: 0 });
  assert.equal(app.overlay.classes.has('is-pressed'), false, 'An outside release must not leave the arrow compressed');
  app.pointer('pointerup');
  assert.equal(app.overlay.classes.has('is-pressed'), false);
  app.mutate(app.overlay);
  assert.equal(app.frames.size, 0);
  button.unavailable = true;
  button.cursor = 'wait';
  app.mutate(button);
  app.flush();
  assert.equal(app.overlay.hidden, true);
  assert.equal(button.classes.has(hiddenClass), false);
  button.unavailable = false;
  button.cursor = branded;
  emit(app.document, 'change');
  app.flush();
  assert.equal(app.overlay.hidden, false);
  app.close();
});

test('page lifecycle, native capture and preference changes always restore the visible native fallback', () => {
  const app = setup();
  for (const [target, event] of [[app.window, 'scroll'], [app.window, 'blur'], [app.document, 'keydown'], [app.document, 'contextmenu']]) {
    app.pointer();
    emit(target, event);
    assert.equal(app.overlay.hidden, true);
    assert.equal(app.body.classes.has(hiddenClass), false);
  }
  app.pointer();
  emit(app.document, 'gotpointercapture');
  app.pointer();
  assert.equal(app.overlay.hidden, true);
  emit(app.document, 'lostpointercapture');
  app.pointer();
  assert.equal(app.overlay.hidden, false);
  emit(app.window, 'pagehide');
  app.pointer();
  assert.equal(app.overlay.hidden, true);
  emit(app.window, 'pageshow');
  app.pointer();
  assert.equal(app.overlay.hidden, false);
  const old = app.overlay;
  app.preferenceChange(false);
  assert.equal(app.body.classes.has(hiddenClass), false);
  assert.equal(app.overlay, undefined);
  assert.equal(app.observer.disconnected, true);
  app.pointer();
  assert.equal(old.hidden, true);
  assert.equal(app.frames.size, 0);
});
