const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function submissionUrl(value, legacyId, { safeUrl, invalid }) {
  const result = safeUrl(value, 'consoleUrl', 'play.google.com', '/');
  if (!result) return '';
  const url = new URL(result);
  const path = url.pathname.replace(/\/+$/, '');
  const consoleAccount = /^\/console\/(?:u\/\d+\/)?developers\/[^/]+(?:\/|$)/.test(path);
  const storeAccount = /^\/store\/apps\/(?:developer|dev|details)$/.test(path) && Boolean(url.searchParams.get('id')?.trim());
  const legacyLanding = Boolean(legacyId) && /^\/console(?:\/u\/\d+)?$/.test(path);
  if (!consoleAccount && !storeAccount && !legacyLanding) invalid('consoleUrl', 'Use a Google Play developer, app or Console link.');
  return result;
}

export function submissionScreenshot(body, { attachmentData, ApiError, invalid }) {
  if (!Object.hasOwn(body, 'submissionScreenshot')) return null;
  const input = body.submissionScreenshot;
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('submissionScreenshot', 'Upload a valid PNG, JPEG or WebP screenshot up to 5 MiB.');
  if (!imageTypes.has(input.mime)) invalid('submissionScreenshot', 'Choose a PNG, JPEG or WebP screenshot.');
  try { return attachmentData(input); }
  catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const message = Object.values(error.fields || {})[0] || error.message;
    throw new ApiError(error.status, error.code, error.message, { submissionScreenshot: message });
  }
}

export function requireSubmissionEvidence(data, screenshot, existingImage, { ApiError }) {
  // Retain legacy IDs for saved records and older API clients. The client form
  // no longer exposes or requests a developer ID.
  if (data.googlePlayId || data.consoleUrl || screenshot || existingImage) return;
  const message = 'Add a Console screenshot or a Google Play link.';
  throw new ApiError(422, 'validation_error', 'Please check the form details.', {
    submissionScreenshot: message, consoleUrl: message
  });
}

export function consoleIdentityKeys(id, address) {
  const keys = new Set();
  if (id?.trim()) keys.add(`id:${id.trim().toLowerCase()}`);
  if (!address) return keys;
  const url = new URL(address);
  const path = url.pathname.replace(/\/u\/\d+(?=\/)/, '').replace(/\/+$/, '') || '/';
  const developer = path.match(/\/developers\/([^/]+)/)?.[1];
  if (developer) {
    let decoded;
    try { decoded = decodeURIComponent(developer); } catch { decoded = developer; }
    keys.add(`id:${decoded.toLowerCase()}`);
    keys.add(`url:${url.hostname.toLowerCase()}/console/developers/${developer.toLowerCase()}`);
  } else if (/^\/store\/apps\/(?:developer|dev|details)$/.test(path) && url.searchParams.get('id')?.trim()) {
    // Ignore locale, attribution and fragments while retaining the profile/app
    // identity. A public app URL is evidence for a manual review, not ownership.
    keys.add(`url:${url.hostname.toLowerCase()}${path}?id=${url.searchParams.get('id').trim().toLowerCase()}`);
  }
  return keys;
}

export function submissionContact(body, row, fallbackEmail, { text, email, invalid }) {
  const supplied = Object.hasOwn(body, 'contactMethod') || Object.hasOwn(body, 'contactValue');
  if (!supplied && row) return { contactMethod: row.contact_method || '', contactValue: row.contact_value || '' };
  if (!supplied && fallbackEmail) return { contactMethod: 'email', contactValue: email(fallbackEmail, 'contactValue') };
  const method = Object.hasOwn(body, 'contactMethod') ? body.contactMethod : row?.contact_method;
  if (!['email', 'telegram', 'whatsapp'].includes(method)) invalid('contactMethod', 'Choose WhatsApp, Telegram or email.');
  let value = text(Object.hasOwn(body, 'contactValue') ? body.contactValue : row?.contact_value, 'contactValue', 254, true);
  if (method === 'email') value = email(value, 'contactValue');
  if (method === 'whatsapp') {
    if (!/^\+[\d\s().-]+$/.test(value)) invalid('contactValue', 'Enter an international WhatsApp number, for example +380501234567.');
    value = value.replace(/[\s().-]/g, '');
    if (!/^\+[1-9]\d{6,14}$/.test(value)) invalid('contactValue', 'Enter an international WhatsApp number, for example +380501234567.');
  }
  if (method === 'telegram') {
    if (/^https:\/\/t\.me\//i.test(value)) {
      try {
        const url = new URL(value);
        if (url.hostname !== 't.me' || url.port || url.username || url.password || url.search || url.hash) throw new Error('Invalid Telegram profile');
        value = url.pathname.replace(/^\//, '').replace(/\/$/, '');
      } catch { invalid('contactValue', 'Enter a Telegram username or a t.me profile link.'); }
    }
    value = value.replace(/^@/, '');
    if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(value)) invalid('contactValue', 'Enter a Telegram username or a t.me profile link.');
    value = `@${value}`;
  }
  return { contactMethod: method, contactValue: value };
}
