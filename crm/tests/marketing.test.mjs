import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const siteSource = await readFile(new URL('../../app.js', import.meta.url), 'utf8');
const privacySource = await readFile(new URL('../../privacy-i18n.js', import.meta.url), 'utf8');
const privacyPage = await readFile(new URL('../../privacy-policy.html', import.meta.url), 'utf8');

function node(textContent = '') {
  const attributes = new Map();
  return {
    textContent, hidden: false, className: '', dataset: {},
    classList: {toggle() {}},
    setAttribute(name, value) { attributes.set(name, value); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    focus() {}
  };
}

function enquiryHarness({delivery = true} = {}) {
  const fields = Object.fromEntries(['name', 'contact', 'service', 'message', 'consent', 'website'].map(name => [name, {
    ...node(), name, type: name === 'consent' ? 'checkbox' : 'text', value: '', checked: false, disabled: false
  }]));
  const events = new Map();
  const windowEvents = new Map();
  const button = {...node(), querySelector: () => null};
  const feedback = node();
  const serviceButton = node();
  const elements = Object.assign(Object.values(fields), {namedItem: name => fields[name]});
  const form = {
    ...node(), elements,
    querySelector(selector) {
      if (selector === '[type="submit"]') return button;
      if (selector === '[data-form-feedback], .form-feedback') return feedback;
      if (selector === '.custom-select-btn') return serviceButton;
      return null;
    },
    querySelectorAll: () => [],
    addEventListener(name, handler) {
      if (!events.has(name)) events.set(name, []);
      events.get(name).push(handler);
    },
    reset() {
      for (const handler of events.get('reset') || []) handler({});
      Object.values(fields).forEach(field => { field.value = ''; field.checked = false; });
    }
  };
  const window = {
    addEventListener(name, handler) {
      if (!windowEvents.has(name)) windowEvents.set(name, new Set());
      windowEvents.get(name).add(handler);
    },
    removeEventListener(name, handler) { windowEvents.get(name)?.delete(handler); },
    setTimeout, clearTimeout
  };
  const start = siteSource.indexOf('function setupContactForm() {');
  const end = siteSource.indexOf('\nfunction prefersReducedMotion()', start);
  assert.ok(start >= 0 && end > start);
  let sent = 0;
  runInNewContext(`${siteSource.slice(start, end)}\nsetupContactForm();`, {
    $: () => form, lang: 'en', tr: () => 'Send Message', window,
    document: {addEventListener() {}}, navigator: {onLine: true},
    customSelectStates: new WeakMap(), queueMicrotask, AbortController,
    FormData: class { constructor(target) { this.fields = target.elements; } get(name) { return this.fields.namedItem(name)?.value; } },
    fetch: async () => {
      sent++;
      if (!delivery) throw new TypeError('Unavailable');
      return {ok: true, text: async () => '{"success":true}'};
    }
  });
  return {
    fields, form, windowEvents,
    get sent() { return sent; },
    get guarded() { return Boolean(windowEvents.get('beforeunload')?.size); },
    async emit(name, field = 'name') {
      for (const handler of events.get(name) || []) await handler({target: fields[field], preventDefault() {}});
    },
    fill() {
      Object.assign(fields.name, {value: 'QA Partner'});
      Object.assign(fields.contact, {value: 'qa@example.test'});
      Object.assign(fields.service, {value: 'rent'});
      Object.assign(fields.message, {value: 'A composed enquiry'});
      fields.consent.checked = true;
    }
  };
}

test('enquiry navigation protection is conditional and is removed for an emptied or reset draft', async () => {
  const app = enquiryHarness();
  assert.equal(app.guarded, false);
  app.fields.message.value = 'Unsent enquiry';
  await app.emit('input', 'message');
  assert.equal(app.guarded, true);
  const event = {prevented: false, preventDefault() { this.prevented = true; }};
  for (const handler of app.windowEvents.get('beforeunload')) handler(event);
  assert.equal(event.prevented, true);
  app.fields.message.value = '';
  await app.emit('input', 'message');
  assert.equal(app.guarded, false);
  app.fields.consent.checked = true;
  await app.emit('change', 'consent');
  assert.equal(app.guarded, true);
  app.form.reset();
  await Promise.resolve();
  assert.equal(app.guarded, false);
});

test('successful enquiry delivery removes the draft guard; unconfirmed delivery preserves the enquiry', async () => {
  for (const delivery of [true, false]) {
    const app = enquiryHarness({delivery});
    app.fill();
    await app.emit('input');
    assert.equal(app.guarded, true);
    await app.emit('submit');
    await Promise.resolve();
    assert.equal(app.sent, 1);
    assert.equal(app.guarded, !delivery);
    assert.equal(app.fields.message.value, delivery ? '' : 'A composed enquiry');
    assert.ok(Object.values(app.fields).every(field => !field.disabled));
  }
});

test('privacy policy covers all paragraphs and labels in every website language', () => {
  const end = privacySource.indexOf('  const textNodes =');
  const translations = runInNewContext(`${privacySource.slice(0, end)}\nreturn translations;\n})();`, {}, {timeout: 1000});
  const keys = [...privacyPage.matchAll(/data-privacy-(?:i18n|aria)="([^"]+)"/g)].map(match => match[1]);
  assert.ok(keys.length > 50);
  for (const language of ['ru', 'uk', 'pt', 'es']) {
    for (const key of [...keys, 'meta_title', 'meta_description', 'meta_social_description']) {
      assert.ok(translations[language][key]?.trim(), `${language}: missing ${key}`);
    }
  }
});

test('privacy locale follows storage changes and returns to the original English content', () => {
  const title = node('Privacy'); title.dataset.privacyI18n = 'title_first';
  const overview = node('Original English overview.'); overview.dataset.privacyI18n = 'overview_text';
  const back = node(); back.dataset.privacyAria = 'back'; back.setAttribute('aria-label', 'Back to website');
  const metadata = new Map(['meta[name="description"]', 'meta[property="og:title"]', 'meta[property="og:description"]'].map(selector => {
    const value = node(); value.setAttribute('content', 'English metadata'); return [selector, value];
  }));
  const listeners = new Map();
  const announcements = [];
  let saved = 'uk';
  const document = {
    documentElement: {lang: 'en'}, title: 'Privacy Policy | Aureon Enterprise',
    querySelectorAll: selector => selector === '[data-privacy-i18n]' ? [title, overview] : [back],
    querySelector: selector => metadata.get(selector),
    dispatchEvent: event => announcements.push(event.detail.language)
  };
  runInNewContext(privacySource, {
    document, localStorage: {getItem: () => saved},
    window: {addEventListener: (name, handler) => listeners.set(name, handler)},
    CustomEvent: class {constructor(type, options) {this.type = type; this.detail = options.detail;}}
  });
  const expected = {
    uk: ['Політика', 'Повернутися на сайт'], ru: ['Политика', 'Вернуться на сайт'],
    pt: ['Política de', 'Voltar ao website'], es: ['Política de', 'Volver al sitio web']
  };
  for (const language of ['uk', 'ru', 'pt', 'es']) {
    saved = language;
    listeners.get('storage')({key: 'aureon_lang'});
    assert.equal(document.documentElement.lang, language);
    assert.equal(title.textContent, expected[language][0]);
    assert.equal(back.getAttribute('aria-label'), expected[language][1]);
    assert.notEqual(overview.textContent, 'Original English overview.');
    assert.notEqual(metadata.get('meta[name="description"]').getAttribute('content'), 'English metadata');
  }
  saved = 'en';
  listeners.get('storage')({key: 'aureon_lang'});
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(title.textContent, 'Privacy');
  assert.equal(overview.textContent, 'Original English overview.');
  assert.equal(back.getAttribute('aria-label'), 'Back to website');
  assert.equal(metadata.get('meta[name="description"]').getAttribute('content'), 'English metadata');
  assert.deepEqual(announcements, ['uk', 'ru', 'pt', 'es', 'en']);
});
