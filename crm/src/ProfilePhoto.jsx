import {useEffect, useRef, useState} from 'react';
import Avatar from './Avatar.jsx';
import {api} from './api.js';
import {useI18n} from './i18n.jsx';
import {Icon} from './icons.jsx';

const readPhoto = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('This photo could not be opened. Choose another image.'));
  reader.readAsDataURL(file);
});
async function preparePhoto(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP photo.');
  if (!file.size || file.size > 5 * 1024 * 1024) throw new Error('Choose a photo up to 5 MB.');
  const image = new Image();
  image.src = await readPhoto(file);
  try { await image.decode(); } catch { throw new Error('This photo could not be opened. Choose another image.'); }
  if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 50000000) throw new Error('This photo is too large. Choose a smaller image.');
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 512;
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This photo could not be opened. Choose another image.');
  context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 512, 512);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .88));
  if (!blob || blob.size > 512 * 1024) throw new Error('This photo could not be prepared. Choose another image.');
  const preview = await readPhoto(blob);
  return {mime: blob.type, dataBase64: preview.slice(preview.indexOf(',') + 1), preview};
}

export default function ProfilePhoto({user, onSaved, notify}) {
  const {t} = useI18n();
  const input = useRef(null);
  const sequence = useRef(0);
  const alive = useRef(true);
  const busyRef = useRef(false);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; sequence.current++; }; }, []);
  const clear = () => { sequence.current++; setDraft(null); setError(''); if (input.current) input.current.value = ''; };
  async function choose(event) {
    const file = event.target.files?.[0];
    if (!file || busyRef.current) return;
    const current = ++sequence.current;
    busyRef.current = true; setBusy(true); setError(''); setDraft(null);
    try { const result = await preparePhoto(file); if (alive.current && current === sequence.current) setDraft(result); }
    catch (failure) { if (alive.current && current === sequence.current) { setError(failure.message); if (input.current) input.current.value = ''; } }
    finally { busyRef.current = false; if (alive.current) setBusy(false); }
  }
  async function save(remove = false) {
    if (busyRef.current || (!remove && !draft)) return;
    busyRef.current = true; setBusy(true); setError('');
    try {
      const body = {version: user.avatarVersion || null, ...(!remove ? {mime: draft.mime, dataBase64: draft.dataBase64} : {})};
      const result = await api('/profile/avatar', {method: remove ? 'DELETE' : 'PUT', body});
      if (alive.current) { onSaved(result.user); clear(); notify(t(remove ? 'Profile photo removed.' : 'Profile photo updated.')); }
    } catch (failure) { if (alive.current) { setError(failure.fields?.avatar || failure.message); if (failure.code === 'conflict') onSaved(); } }
    finally { busyRef.current = false; if (alive.current) setBusy(false); }
  }
  return <div className="profile-photo-editor" aria-busy={busy || undefined}>
    <div className="profile-photo-identity"><Avatar user={user} className="settings-avatar" preview={draft?.preview}/><div className="profile-photo-copy"><h3>{user.name}</h3><p>{user.email}</p><span className="settings-role"><span/>{t(user.role === 'team' ? 'Aureon team' : 'Partner account')}</span></div></div>
    <div className="profile-photo-actions"><input className="sr-only" id="profile-photo-file" ref={input} type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" disabled={busy} onChange={choose} aria-label={t('Choose profile photo')}/><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => input.current?.click()}><Icon name="camera" size={16}/>{t(user.avatarUrl ? 'Change photo' : 'Upload photo')}</button>{draft ? <><button type="button" className="btn btn-primary" disabled={busy} onClick={() => save()}>{t(busy ? 'Saving…' : 'Save photo')}</button><button type="button" className="text-link" disabled={busy} onClick={clear}>{t('Cancel')}</button></> : user.avatarUrl ? <button type="button" className="text-link photo-remove" disabled={busy} onClick={() => save(true)}>{t('Remove photo')}</button> : null}</div>
    <p className="settings-hint" role={busy ? 'status' : undefined}>{t(busy ? 'Preparing or saving your photo…' : draft ? 'Preview: your photo will be cropped to a square.' : 'JPG, PNG or WebP, up to 5 MB. Your photo appears across the platform.')}</p>
    {error ? <p className="form-error" role="alert">{t(error)}</p> : null}
  </div>;
}
