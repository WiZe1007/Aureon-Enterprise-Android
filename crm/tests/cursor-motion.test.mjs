import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { setMaxListeners } from 'node:events';

const source = await readFile(new URL('../../brand-cursor.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../../brand-cursor.css', import.meta.url), 'utf8');
const path = 'M3 2 24 15.8 14.5 17.1 19.8 26.3 16.4 28.3 11.1 19.1 4.6 25.4Z';
const branded = `url("data:image/svg+xml,${encodeURIComponent(`<svg><path d="${path}"/></svg>`)}") 3 2, default`;
const beam = 'url("data:image/svg+xml,branded-text-beam") 12 16, text';
const hiddenClass = 'aureon-cursor-native-hidden';
const selectionClass = 'aureon-cursor-selecting';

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
  get className() { return [...this.classes].join(' '); }
  set className(value) { this.classes = new Set(value.split(/\s+/).filter(Boolean)); }
  setAttribute(name, value) { if (name === 'class') this.className = value; else this.attributes.set(name, value); }
  getAttribute(name) { return name === 'class' ? this.className : this.attributes.get(name) ?? null; }
  appendChild(child) { child.parent = this; this.children.push(child); }
  contains(child) { return child === this || this.children.some(node => node.contains(child)); }
  remove() { this.parent.children = this.parent.children.filter(node => node !== this); }
  closest(selector) {
    if (selector === 'textarea') return this.tagName === 'TEXTAREA' ? this : null;
    if (selector.startsWith('select')) {
      let node = this;
      while (node) {
        if (node.nativeControl || (selector.includes('dialog[open]') && node.tagName === 'DIALOG' && node.open) || (selector.includes('[popover]') && node.getAttribute('popover') !== null)) return node;
        node = node.parent;
      }
      return null;
    }
    return this.unavailable ? this : null;
  }
  getBoundingClientRect() { return { left: 0, top: 0, right: 300, bottom: 150 }; }
}

function emit(target, name, values = {}, eventTarget = target) {
  const event = new Event(name);
  Object.assign(event, values);
  if (eventTarget !== target) Object.defineProperty(event, 'target', { value: eventTarget });
  target.dispatchEvent(event);
}

function setup({ allowed = true, validCss = true } = {}) {
  const preference = Object.assign(new EventTarget(), { matches: allowed });
  const root = new Node();
  const body = new Node();
  root.appendChild(body);
  const document = Object.assign(new EventTarget(), {
    body, documentElement: root, hidden: false,
    createElement: () => new Node(),
    createElementNS: () => new Node(),
    elementFromPoint: () => hit
  });
  const frames = new Map();
  const timers = new Map();
  let nextId = 0;
  let hit = body;
  let observer;
  let styleReads = 0;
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
      styleReads++;
      if (node.className.includes('aureon-cursor-motion')) return {
        position: validCss ? 'fixed' : 'static', pointerEvents: validCss ? 'none' : 'auto',
        display: node.hidden ? 'none' : 'block', visibility: 'visible'
      };
      return {
        cursor: node.classes.has(hiddenClass) ? 'none' : root.classes.has(selectionClass) ? beam : node.cursor,
        resize: node.resize || 'none', direction: node.direction || 'ltr',
        getPropertyValue: name => name === '--aureon-cursor-kind' ? node.kind : node.action
      };
    }
  });
  return {
    root, body, document, window, preference, frames,
    get overlay() { return body.children.find(node => node.className.includes('aureon-cursor-motion')); },
    get observer() { return observer; },
    get styleReads() { return styleReads; },
    hit(node = body) { hit = node; if (node !== body && !node.parent) body.appendChild(node); return node; },
    pointer(name = 'pointermove', values = {}) { emit(document, name, { pointerType: 'mouse', clientX: 100, clientY: 80, button: 0, buttons: 0, ...values }); },
    mutate(node, values = {}) { observer.callback([{ target: node, ...values }]); },
    flush() { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); },
    preferenceChange(matches) { preference.matches = matches; emit(preference, 'change'); },
    close() { preference.matches = false; emit(preference, 'change'); }
  };
}

test('animation opts in only with usable CSS and keeps an immediate, bounded hotspot', () => {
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
  assert.ok(Math.abs(parseFloat(app.overlay.style['--aureon-cursor-tilt'])) <= 5);
  assert.equal(app.frames.size, 0, 'Position must not wait for a follower animation frame');
  app.pointer('pointermove', { clientX: 1200 });
  assert.equal(app.overlay.hidden, true);
  assert.equal(app.body.classes.has(hiddenClass), false);
  app.close();
});

test('copy and fields use the native themed beam, which stays continuous across drag boundaries and scroll', () => {
  const app = setup();
  app.pointer();
  const copy = app.hit(Object.assign(new Node(), { cursor: beam, kind: 'text' }));
  app.pointer();
  assert.equal(app.overlay.hidden, true);
  assert.equal(copy.classes.has(hiddenClass), false);
  assert.equal(app.body.classes.has(hiddenClass), false);
  app.pointer('pointerdown', { buttons: 1 });
  assert.equal(app.root.classes.has(selectionClass), true);
  emit(app.document, 'gotpointercapture');
  app.hit();
  app.pointer('pointermove', { buttons: 1 });
  assert.equal(app.overlay.hidden, true, 'Selection crossing background must not resurrect an arrow');
  emit(app.window, 'scroll');
  app.flush();
  assert.equal(app.root.classes.has(selectionClass), true);
  assert.equal(app.overlay.hidden, true);
  app.pointer('pointerup');
  assert.equal(app.root.classes.has(selectionClass), false);
  assert.equal(app.overlay.hidden, false);
  app.hit(copy);
  app.pointer();
  emit(app.document, 'keydown');
  assert.equal(app.overlay.hidden, true);
  assert.equal(copy.cursor, beam, 'Keyboard input cannot fall back to a plain system I-beam');
  assert.equal(copy.classes.has(hiddenClass), false);
  app.close();
});

test('browser selectstart covers body copy and repeated double/triple click selection', () => {
  const app = setup();
  for (let click = 0; click < 3; click++) {
    app.pointer('pointerdown', { buttons: 1 });
    emit(app.document, 'selectstart');
    assert.equal(app.root.classes.has(selectionClass), true);
    assert.equal(app.overlay.hidden, true);
    app.pointer('pointerup');
    assert.equal(app.root.classes.has(selectionClass), false);
  }
  // Keyboard-only selection must not lock the cursor into a held mouse gesture.
  emit(app.document, 'selectstart');
  assert.equal(app.root.classes.has(selectionClass), false);
  app.close();
});

test('same-node cursor changes are read without the overlay masking resize or busy states', () => {
  const app = setup();
  const node = app.hit(new Node());
  app.pointer();
  assert.equal(node.classes.has(hiddenClass), true);
  node.cursor = 'wait';
  app.mutate(node, { attributeName: 'style' });
  app.pointer();
  assert.equal(node.classes.has(hiddenClass), false);
  assert.equal(app.overlay.hidden, true);
  node.cursor = beam;
  node.kind = 'text';
  app.mutate(node, { attributeName: 'style' });
  app.pointer();
  assert.equal(app.overlay.hidden, true);
  node.cursor = branded;
  node.kind = 'arrow';
  app.mutate(node, { attributeName: 'style' });
  app.pointer();
  assert.equal(app.overlay.hidden, false);
  app.close();
});

test('native controls, unavailable controls and unrelated cursor shapes are preserved', () => {
  const app = setup();
  app.pointer();
  for (const properties of [{ nativeControl: true }, { cursor: 'nwse-resize' }, { unavailable: true }, { cursor: 'crosshair' }, { cursor: 'none' }]) {
    const node = app.hit(Object.assign(new Node(), properties));
    app.pointer();
    assert.equal(app.overlay.hidden, true);
    assert.equal(node.classes.has(hiddenClass), false);
  }
  app.close();
});

test('textarea beams yield to native resizers and scrollbars without hiding editing text', () => {
  const app = setup();
  const field = app.hit(Object.assign(new Node(), { tagName: 'TEXTAREA', cursor: beam, kind: 'text', resize: 'vertical' }));
  app.pointer();
  assert.equal(app.overlay.hidden, true);
  assert.equal(field.classes.has(hiddenClass), false);
  app.pointer('pointermove', { clientX: 290, clientY: 145 });
  assert.equal(app.root.classes.has(selectionClass), false);
  app.pointer('pointerdown', { clientX: 290, clientY: 145, buttons: 1 });
  assert.equal(app.root.classes.has(selectionClass), false, 'Resize grips must not begin text selection');
  field.scrollHeight = 300;
  app.pointer('pointermove', { clientX: 295, clientY: 80, buttons: 0 });
  app.pointer('pointerdown', { clientX: 295, clientY: 80, buttons: 1 });
  assert.equal(app.root.classes.has(selectionClass), false, 'Native scrollbars must not be text-locked');
  app.pointer('pointerup');
  app.pointer('pointerdown', { buttons: 1 });
  assert.equal(app.root.classes.has(selectionClass), true);
  app.close();
});

test('scrolling beneath a stationary mouse resamples the target without hiding on every scroll', () => {
  const app = setup();
  app.pointer();
  const copy = app.hit(Object.assign(new Node(), { cursor: beam, kind: 'text' }));
  emit(app.window, 'scroll');
  assert.equal(app.overlay.hidden, false, 'The old arrow should not flash a fallback before the next sample');
  app.flush();
  assert.equal(app.overlay.hidden, true);
  assert.equal(app.body.classes.has(hiddenClass), false);
  assert.equal(copy.classes.has(hiddenClass), false);
  app.hit();
  emit(app.window, 'scroll');
  app.flush();
  assert.equal(app.overlay.hidden, false);
  assert.equal(app.overlay.style.transform, 'translate3d(97px, 78px, 0)');
  app.close();
});

test('action feedback, UI mutations and theme changes resample without observing their own classes', () => {
  const app = setup();
  const button = app.hit(Object.assign(new Node(), { cursor: branded.replace('default', 'pointer'), action: '1' }));
  app.pointer();
  assert.equal(app.overlay.classes.has('is-action'), true);
  app.pointer('pointerdown', { buttons: 1 });
  assert.equal(app.overlay.classes.has('is-pressed'), true);
  app.pointer('pointermove', { buttons: 0 });
  assert.equal(app.overlay.classes.has('is-pressed'), false);
  app.mutate(app.overlay);
  app.mutate(button, { attributeName: 'class', oldValue: '' });
  assert.equal(app.frames.size, 0, 'Managed cursor classes must not create a perpetual frame loop');
  button.unavailable = true;
  button.cursor = 'wait';
  app.mutate(button, { attributeName: 'aria-busy' });
  app.flush();
  assert.equal(app.overlay.hidden, true);
  assert.equal(button.classes.has(hiddenClass), false);
  button.unavailable = false;
  button.cursor = branded;
  emit(app.document, 'aureon:themechange');
  app.flush();
  assert.equal(app.overlay.hidden, false);
  app.close();
});

test('lost releases, cancellation, touch and native dragging cannot leave a selection or capture stuck', () => {
  const app = setup();
  app.pointer();
  emit(app.document, 'gotpointercapture');
  app.pointer('pointermove', { buttons: 1 });
  assert.equal(app.overlay.hidden, true);
  app.pointer('pointermove', { buttons: 0 });
  assert.equal(app.overlay.hidden, false, 'An outside release must recover even if lostpointercapture was missed');
  app.pointer('pointerdown', { buttons: 1 });
  emit(app.document, 'selectstart');
  app.pointer('pointermove', { buttons: 0 });
  assert.equal(app.root.classes.has(selectionClass), false);
  emit(app.document, 'dragstart');
  app.pointer('pointermove', { buttons: 1 });
  assert.equal(app.overlay.hidden, true);
  emit(app.document, 'dragend');
  app.pointer();
  assert.equal(app.overlay.hidden, false);
  app.pointer('pointerdown', { buttons: 1 });
  emit(app.document, 'selectstart');
  emit(app.document, 'pointercancel');
  assert.equal(app.root.classes.has(selectionClass), false);
  app.pointer('pointermove', { pointerType: 'touch' });
  assert.equal(app.overlay.hidden, true);
  app.pointer();
  app.pointer('pointerout', { relatedTarget: null });
  assert.equal(app.overlay.hidden, true);
  app.close();
});

test('focus, page lifecycle and preference changes restore fallback cursors and clean up state', () => {
  const app = setup();
  app.pointer();
  emit(app.window, 'blur');
  app.pointer();
  assert.equal(app.overlay.hidden, true, 'An unfocused page must not resurrect its overlay');
  emit(app.window, 'focus');
  app.pointer();
  assert.equal(app.overlay.hidden, false);
  emit(app.window, 'pagehide');
  app.pointer();
  assert.equal(app.overlay.hidden, true);
  emit(app.window, 'pageshow');
  app.pointer();
  assert.equal(app.overlay.hidden, false);
  for (const name of ['keydown', 'contextmenu']) {
    app.pointer('pointerdown', { buttons: 1 });
    emit(app.document, 'selectstart');
    emit(app.document, name);
    assert.equal(app.root.classes.has(selectionClass), false);
    assert.equal(app.overlay.hidden, true);
  }
  app.pointer();
  const old = app.overlay;
  app.preferenceChange(false);
  assert.equal(app.body.classes.has(hiddenClass), false);
  assert.equal(app.root.classes.has(selectionClass), false);
  assert.equal(app.overlay, undefined);
  assert.equal(app.observer.disconnected, true);
  app.pointer();
  assert.equal(old.hidden, true);
  assert.equal(app.frames.size, 0);
});


test('top-layer dialogs restore the themed native pointer before opening and recover on close', () => {
  const app = setup();
  app.pointer();
  assert.equal(app.body.classes.has(hiddenClass), true);
  const dialog = Object.assign(new Node(), { tagName: 'DIALOG', open: false });
  const closeButton = Object.assign(new Node(), { action: '1' });
  dialog.appendChild(closeButton);
  emit(app.document, 'beforetoggle', { newState: 'open' }, dialog);
  assert.equal(app.overlay.hidden, true, 'An opening modal must not leave the pointer hidden below its top layer');
  assert.equal(app.body.classes.has(hiddenClass), false);
  dialog.open = true;
  app.hit(closeButton);
  app.flush();
  app.pointer();
  assert.equal(app.overlay.hidden, true, 'Dialog children must keep their themed native pointer');
  assert.equal(closeButton.classes.has(hiddenClass), false);
  app.hit(dialog);
  app.pointer();
  assert.equal(app.overlay.hidden, true, 'The modal backdrop hit target must also yield to the native pointer');
  dialog.open = false;
  app.hit();
  emit(app.document, 'close', {}, dialog);
  app.flush();
  assert.equal(app.overlay.hidden, false, 'The page arrow should resume after the dialog closes');
  app.close();
});

test('open mutations and popover toggle events restore native cursors for a stationary mouse', () => {
  const app = setup();
  app.pointer();
  const dialog = Object.assign(new Node(), { tagName: 'DIALOG', open: true });
  app.hit(dialog);
  app.mutate(dialog, { attributeName: 'open' });
  assert.equal(app.overlay.hidden, true, 'showModal without beforetoggle must restore the pointer before the next frame');
  assert.equal(app.body.classes.has(hiddenClass), false);
  app.flush();
  assert.equal(app.overlay.hidden, true);
  app.hit();
  dialog.open = false;
  app.mutate(dialog, { attributeName: 'open' });
  app.flush();
  assert.equal(app.overlay.hidden, false);
  const popover = new Node();
  popover.setAttribute('popover', 'auto');
  const child = new Node();
  popover.appendChild(child);
  emit(app.document, 'beforetoggle', { newState: 'open' }, popover);
  assert.equal(app.overlay.hidden, true);
  app.hit(child);
  emit(app.document, 'toggle', { newState: 'open' }, popover);
  app.flush();
  app.pointer();
  assert.equal(app.overlay.hidden, true);
  assert.equal(child.classes.has(hiddenClass), false);
  app.hit();
  emit(app.document, 'toggle', { newState: 'closed' }, popover);
  app.flush();
  assert.equal(app.overlay.hidden, false);
  app.close();
});

test('same-target movement updates coordinates without repeated style reads or class churn', () => {
  const app = setup();
  app.pointer();
  const reads = app.styleReads;
  for (let x = 101; x < 301; x++) app.pointer('pointermove', { clientX: x });
  assert.equal(app.styleReads, reads, 'Moving over one unchanged node must not recalculate computed styles');
  assert.equal(app.overlay.style.transform, 'translate3d(297px, 78px, 0)');
  emit(app.document, 'aureon:themechange');
  app.flush();
  assert.ok(app.styleReads > reads, 'Theme changes must invalidate the cached style');
  app.close();
});

test('CSS provides static themed beams and caret contrast outside the animation-only media query', () => {
  const staticCss = css.slice(0, css.indexOf('/* A single decorative arrow'));
  const beamDeclarations = [...staticCss.matchAll(/--aureon-cursor-text: url\("data:image\/svg\+xml,([^\"]+)"\) 12 16;/g)];
  assert.equal(beamDeclarations.length, 2, 'Dark and light themes need their own native beam');
  for (const declaration of beamDeclarations) {
    const svg = decodeURIComponent(declaration[1]);
    assert.match(svg, /width="24" height="32"/);
    assert.match(svg, /M8 5H16M12 5V27M8 27H16/);
  }
  assert.match(staticCss, /caret-color: var\(--aureon-caret-color\)/);
  assert.match(staticCss, /--aureon-caret-color: #c7ff00/);
  assert.match(staticCss, /--aureon-caret-color: #476500/);
  assert.match(staticCss, /aureon-cursor-selecting \*\s*\{\s*cursor: var\(--aureon-cursor-text\), text !important/);
  assert.match(staticCss, /dialog::backdrop, :root \[popover\]::backdrop/);
  assert.match(staticCss, /:is\(dialog\[open\], \[popover\]\)::backdrop \{ cursor: var\(--aureon-cursor\), default/);
  assert.doesNotMatch(staticCss, /prefers-reduced-motion/);
  assert.doesNotMatch(source, /aureon-cursor-text-/,'Only native text cursors should be visible during selection');
});
