import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {translations} from '../src/translations.js';
import {detailTranslations} from '../src/detail-translations.js';
import {workspaceTranslations} from '../src/workspace-translations.js';
import {settingsTranslations} from '../src/settings-translations.js';
import {serverTranslations} from '../src/server-translations.js';
import {datePickerTranslations} from '../src/date-picker-translations.js';
import {clientAccessTranslations} from '../src/client-access-translations.js';
import {submissionTranslations} from '../src/submission-translations.js';
import {formatDate, money} from '../src/utils.js';

const placeholders = text => [...text.matchAll(/\{[a-zA-Z][\w]*\}/g)].map(match => match[0]).sort();
function checkCopy(source, spanish, path) {
  if (typeof source === 'string') {
    assert.equal(typeof spanish, 'string', `${path} has no Spanish translation`);
    assert.ok(spanish.trim(), `${path} is empty`);
    assert.deepEqual(placeholders(spanish), placeholders(source), `${path} loses interpolation fields`);
  } else if (Array.isArray(source)) {
    assert.equal(spanish?.length, source.length, `${path} loses entries`);
    source.forEach((entry, index) => checkCopy(entry, spanish[index], `${path}[${index}]`));
  } else if (source && typeof source === 'object') {
    for (const key of Object.keys(source)) checkCopy(source[key], spanish?.[key], `${path}.${key}`);
  }
}

// Extract only a local, static dictionary declaration; do not execute browser
// code, fetch requests or component effects in these completeness checks.
function staticDictionary(source, name) {
  const match = new RegExp(`(?:^|\\n)([ \\t]*)const ${name}\\s*=\\s*\\{`, 'm').exec(source);
  assert.ok(match, `Dictionary ${name} was not found`);
  const start = source.indexOf('const ', match.index);
  const end = source.indexOf(`\n${match[1]}};`, start);
  assert.ok(end > start, `Dictionary ${name} has no closing declaration`);
  return runInNewContext(`${source.slice(start, end + match[1].length + 3)}\n${name}`, {}, {timeout: 1000});
}

test('every CRM dictionary has complete Spanish copy and preserves interpolation fields', () => {
  for (const [name, dictionary] of Object.entries({translations, detailTranslations, workspaceTranslations, settingsTranslations, serverTranslations, datePickerTranslations, clientAccessTranslations, submissionTranslations})) {
    assert.ok(dictionary.es, `${name} has no Spanish dictionary`);
    for (const source of Object.keys(dictionary.uk)) checkCopy(source, dictionary.es[source], `${name}.${source}`);
  }
  for (const status of ['Account Review', 'Account approved', 'Account rejected', 'App preparing', 'App moderation', 'App live', 'App rejected', 'App banned']) {
    for (const language of ['uk', 'ru', 'es']) {
      assert.ok(translations[language][status], `Missing ${language} workflow status: ${status}`);
    }
  }
});

test('screenshot-or-link submission guidance and validation are localized in every CRM language', () => {
  const messages = [
    'A screenshot or a link is enough. You can add both.',
    'Add a Console screenshot or a Google Play link.',
    'Use a Google Play developer, app or Console link.',
    'Choose a PNG, JPEG or WebP screenshot.',
    'Upload a valid PNG, JPEG or WebP screenshot up to 5 MiB.',
    'Paste a public developer page, an app link or a specific Console link. Optional if you add a screenshot.'
  ];
  for (const language of ['uk', 'ru', 'es']) for (const message of messages) {
    assert.ok(submissionTranslations[language][message]?.trim(), `${language}: ${message}`);
    assert.notEqual(submissionTranslations[language][message], message);
  }
});

test('gateway, storage and console-identifier errors are localized in every CRM language', () => {
  const messages = [
    'Attachment storage is temporarily unavailable.',
    'This attachment is temporarily unavailable.',
    'This field cannot be changed here.',
    'Storage is not configured. Please contact the Aureon team.',
    'The request was cancelled.',
    'The CRM service is temporarily unavailable. Please try again.',
    'The CRM service took too long to respond. Please try again.',
    'Could not reach the CRM service. Please try again.',
    'Enter a Google Play developer ID or a console URL for a specific developer account.'
  ];
  for (const language of ['uk', 'ru', 'es']) for (const message of messages) {
    assert.ok(serverTranslations[language][message]?.trim(), `${language}: ${message}`);
    assert.notEqual(serverTranslations[language][message], message);
  }
});

test('Spanish covers first-team setup, theme controls and recovery messages', async () => {
  const cases = [['TeamSetup.jsx', 'translations'], ['Theme.jsx', 'labels'], ['ErrorBoundary.jsx', 'copy']];
  for (const [file, name] of cases) {
    const copy = staticDictionary(await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8'), name);
    checkCopy(copy.en, copy.es, file);
  }
});

test('Spanish website dictionaries cover page copy, FAQ, forms, calculator, orbit and themes', async () => {
  const site = await readFile(new URL('../../app.js', import.meta.url), 'utf8');
  for (const name of ['translations', 'interactionTranslations', 'siteLabelTranslations', 'copy']) {
    const dictionary = staticDictionary(site, name);
    checkCopy(dictionary.en, dictionary.es, `app.${name}`);
  }
  for (const [file, name] of [['enhancements.js', 'copy'], ['offer-calculator.js', 'copy'], ['orbital-interaction.js', 'copy'], ['theme.js', 'labels']]) {
    const dictionary = staticDictionary(await readFile(new URL(`../../${file}`, import.meta.url), 'utf8'), name);
    checkCopy(dictionary.en, dictionary.es, file);
  }
  const page = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  const copy = Object.assign({}, ...['translations', 'interactionTranslations', 'siteLabelTranslations'].map(name => staticDictionary(site, name).es));
  for (const match of page.matchAll(/data-i18n="([^"]+)"/g)) assert.ok(copy[match[1]], `Untranslated website block: ${match[1]}`);
});

test('Spanish dates and amounts use Spanish locale formatting without changing stored values', () => {
  const previous = globalThis.document;
  globalThis.document = {documentElement: {lang: 'es'}};
  try {
    assert.match(formatDate('2026-12-03'), /dic/i);
    assert.equal(formatDate('invalid-date'), '—');
    assert.equal(money(1250.5, 'USD'), new Intl.NumberFormat('es', {style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2}).format(1250.5));
    assert.equal(money(0.123456, 'USDT'), '0,123456 USDT');
  } finally {globalThis.document = previous;}
});

test('Spanish privacy copy covers every translated legal paragraph and accessible label', async () => {
  const source = await readFile(new URL('../../privacy-i18n.js', import.meta.url), 'utf8');
  const copy = staticDictionary(source, 'spanish');
  const page = await readFile(new URL('../../privacy-policy.html', import.meta.url), 'utf8');
  const keys = [...page.matchAll(/data-privacy-(?:i18n|aria)="([^"]+)"/g)].map(match => match[1]);
  assert.ok(keys.length > 50, 'The full legal page must be covered, including its body');
  for (const key of keys) assert.ok(typeof copy[key] === 'string' && copy[key].trim(), `Missing Spanish privacy content: ${key}`);
});
