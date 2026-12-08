import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setMaxListeners} from 'node:events';
import {runInNewContext} from 'node:vm';

const source = await readFile(new URL('../../hero-phone-video.js', import.meta.url), 'utf8');
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };

function element() {
  const node = new EventTarget();
  const attributes = new Map();
  const classes = new Set();
  Object.assign(node, {
    dataset: {}, hidden: false, textContent: '',
    setAttribute: (name, value) => attributes.set(name, String(value)),
    getAttribute: name => attributes.get(name) ?? null,
    removeAttribute: name => attributes.delete(name),
    classList: {
      contains: name => classes.has(name),
      toggle(name, force = !classes.has(name)) { if (force) classes.add(name); else classes.delete(name); },
      remove: (...names) => names.forEach(name => classes.delete(name))
    }
  });
  return node;
}

function emit(target, name, detail) {
  const event = new Event(name);
  if (detail !== undefined) event.detail = detail;
  target.dispatchEvent(event);
}

function hero({theme = 'light', reduced = false, saveData = false, deferredPlay = false} = {}) {
  const wrapper = element();
  const video = element();
  const toggle = element();
  const label = element();
  const preference = Object.assign(element(), {matches: reduced});
  const connection = Object.assign(element(), {saveData});
  const document = Object.assign(element(), {hidden: false, documentElement: {lang: 'en', dataset: {theme}}});
  const window = Object.assign(element(), {
    innerHeight: 800, innerWidth: 1200,
    matchMedia: query => query.includes('prefers-reduced-motion') ? preference : {matches: false}
  });
  const requests = [];
  const pending = [];
  let visible = true;
  let observer;
  wrapper.querySelector = selector => selector === '[data-hero-video]' ? video : toggle;
  wrapper.getBoundingClientRect = () => ({width: 500, height: 300, left: 0, right: 500, top: visible ? 0 : 1000, bottom: visible ? 300 : 1300});
  toggle.querySelector = () => label;
  video.dataset = {src: 'hero-desktop.mp4', mobileSrc: 'hero-mobile.mp4'};
  video.paused = true;
  video.ended = false;
  video.currentTime = 0;
  video.load = () => {
    video.currentTime = 0;
    if (video.getAttribute('src')) requests.push(video.getAttribute('src'));
  };
  video.pause = () => {
    if (!video.paused) { video.paused = true; emit(video, 'pause'); }
  };
  video.play = () => {
    video.paused = false;
    emit(video, 'play');
    return deferredPlay ? new Promise(resolve => pending.push(resolve)) : Promise.resolve();
  };
  document.querySelectorAll = () => [wrapper];
  class IntersectionObserver {
    constructor(callback) { this.callback = callback; observer = this; }
    observe() {}
    disconnect() { this.disconnected = true; }
  }
  window.IntersectionObserver = IntersectionObserver;
  // A single browser controller owns all event listeners in this component.
  class BrowserAbortController extends AbortController {
    constructor() { super(); setMaxListeners(0, this.signal); }
  }
  runInNewContext(source, {
    document, window, navigator: {connection}, IntersectionObserver, AbortController: BrowserAbortController
  });
  return {
    wrapper, video, toggle, label, requests, preference, connection,
    get filmVisible() { return wrapper.classList.contains('hero-video-ready'); },
    click: () => emit(toggle, 'click'),
    theme(next) {
      document.documentElement.dataset.theme = next;
      emit(document, 'aureon:themechange', {theme: next});
    },
    decoded() { emit(video, 'playing'); },
    resolvePlay() { pending.shift()?.(); },
    visible(next) {
      visible = next;
      if (!observer.disconnected) observer.callback([{isIntersecting: next, intersectionRatio: next ? 1 : 0}]);
    },
    hidden(next) { document.hidden = next; emit(document, 'visibilitychange'); },
    pagehide: () => emit(window, 'pagehide'),
    pageshow: () => emit(window, 'pageshow'),
    reduce(next) { preference.matches = next; emit(preference, 'change'); },
    saveData(next) { connection.saveData = next; emit(connection, 'change'); },
    destroy: () => emit(wrapper, 'aureon:herodestroy')
  };
}

test('both themes play the real film and keep the poster until a decoded frame is ready', async () => {
  for (const theme of ['light', 'dark']) {
    const app = hero({theme});
    assert.deepEqual(app.requests, ['hero-desktop.mp4']);
    assert.equal(app.video.paused, false);
    assert.equal(app.filmVisible, false);
    await settle();
    assert.equal(app.filmVisible, false, 'a fulfilled play promise is not a decoded frame');
    app.decoded();
    assert.equal(app.filmVisible, true);
    assert.equal(app.wrapper.dataset.heroState, 'playing');
    assert.equal(app.toggle.getAttribute('aria-label'), 'Pause animation');
    app.destroy();
  }
});

test('theme changes preserve the same film, playback position, readiness and user pause', async () => {
  const app = hero({deferredPlay: true});
  app.video.currentTime = 3.25;
  app.theme('dark');
  assert.equal(app.wrapper.dataset.heroState, 'loading');
  app.resolvePlay();
  await settle();
  app.decoded();
  app.theme('light');
  assert.equal(app.video.paused, false);
  assert.equal(app.video.currentTime, 3.25);
  assert.equal(app.filmVisible, true);

  app.click();
  app.theme('dark');
  app.theme('light');
  assert.equal(app.video.paused, true);
  assert.equal(app.video.currentTime, 3.25);
  assert.equal(app.filmVisible, true, 'a user-paused frame stays visible');
  assert.equal(app.toggle.getAttribute('aria-label'), 'Play animation');
  app.click();
  app.resolvePlay();
  await settle();
  assert.equal(app.video.paused, false);
  assert.deepEqual(app.requests, ['hero-desktop.mp4']);
  app.destroy();
});

test('late play and readiness cannot resume a film after it leaves the screen or is destroyed', async () => {
  for (const theme of ['light', 'dark']) {
    const app = hero({theme, deferredPlay: true});
    app.visible(false);
    app.video.paused = false;
    emit(app.video, 'play');
    app.decoded();
    app.resolvePlay();
    await settle();
    assert.equal(app.video.paused, true);
    assert.equal(app.filmVisible, false);

    app.visible(true);
    app.destroy();
    // Completion of an outstanding play attempt must not revive disposed media.
    app.video.paused = false;
    app.resolvePlay();
    await settle();
    assert.equal(app.video.paused, true);
    assert.equal(app.filmVisible, false);
    assert.equal(app.wrapper.dataset.heroState, undefined);
  }
});

test('reduced motion and data saving default to still artwork but allow explicit play', async () => {
  for (const theme of ['light', 'dark']) {
    for (const preference of [{reduced: true}, {saveData: true}]) {
      const app = hero({theme, ...preference});
      assert.equal(app.video.paused, true);
      assert.deepEqual(app.requests, []);
      assert.equal(app.toggle.getAttribute('aria-label'), 'Play animation');
      app.click();
      await settle();
      app.decoded();
      assert.equal(app.video.paused, false);
      assert.equal(app.filmVisible, true);
      assert.deepEqual(app.requests, ['hero-desktop.mp4']);
      assert.equal(app.toggle.getAttribute('aria-label'), 'Pause animation');
      app.click();
      assert.equal(app.video.paused, true);
      app.destroy();
    }
  }
});

test('enabling a motion preference stops playback and clears prior manual permission', async () => {
  const app = hero();
  await settle();
  app.decoded();
  app.reduce(true);
  assert.equal(app.video.paused, true);
  assert.equal(app.filmVisible, false);
  app.click();
  await settle();
  app.decoded();
  assert.equal(app.video.paused, false);
  assert.equal(app.filmVisible, true);
  app.saveData(true);
  assert.equal(app.video.paused, true);
  assert.equal(app.filmVisible, false);
  assert.equal(app.toggle.getAttribute('aria-label'), 'Play animation');
  app.destroy();
});

test('visibility and page lifecycle suspend motion while an explicit pause remains sticky', async () => {
  for (const theme of ['light', 'dark']) {
    const app = hero({theme});
    await settle();
    app.decoded();
    app.visible(false);
    assert.equal(app.video.paused, true);
    app.visible(true);
    await settle();
    assert.equal(app.video.paused, false);
    app.hidden(true);
    assert.equal(app.video.paused, true);
    app.hidden(false);
    app.pagehide();
    assert.equal(app.video.paused, true);
    app.pageshow();
    await settle();
    assert.equal(app.video.paused, false);
    app.click();
    app.visible(false);
    app.visible(true);
    app.pagehide();
    app.pageshow();
    await settle();
    assert.equal(app.video.paused, true);
    assert.equal(app.toggle.getAttribute('aria-label'), 'Play animation');
    app.destroy();
  }
});

test('destroy stops motion and disconnects controls and lifecycle listeners', () => {
  const app = hero();
  app.destroy();
  assert.equal(app.filmVisible, false);
  assert.equal(app.toggle.hidden, true);
  assert.equal(app.wrapper.dataset.heroState, undefined);
  app.theme('dark');
  app.click();
  app.visible(false);
  app.visible(true);
  app.reduce(true);
  app.reduce(false);
  app.pageshow();
  assert.equal(app.video.paused, true);
  assert.deepEqual(app.requests, ['hero-desktop.mp4']);
  assert.equal(app.wrapper.dataset.heroState, undefined);
});
