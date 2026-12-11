import {useState} from 'react';
import {initials} from './utils.js';
import './avatar.css';

export default function Avatar({user, className = '', preview = ''}) {
  const [failed, setFailed] = useState('');
  const saved = /^\/api\/users\/[^/?]+\/avatar\?v=[^&]+$/.test(user?.avatarUrl || '') ? user.avatarUrl : '';
  const src = preview || saved;
  return <span className={`avatar ${className}`.trim()}>{src && failed !== src ? <img src={src} alt="" onError={() => setFailed(src)} /> : initials(user?.name)}</span>;
}
