import React from 'react';
import {BrandMark, Icon} from './icons.jsx';

const copy = {
  en: ['Your workspace needs to reload.', 'Your saved records are safe. Reload to continue.', 'Reload workspace'],
  uk: ['Потрібно перезавантажити робочий простір.', 'Збережені записи в безпеці. Перезавантажте сторінку, щоб продовжити.', 'Перезавантажити'],
  ru: ['Нужно перезагрузить рабочее пространство.', 'Сохранённые записи в безопасности. Перезагрузите страницу, чтобы продолжить.', 'Перезагрузить'],
  es: ['Es necesario recargar tu espacio de trabajo.', 'Tus datos guardados están a salvo. Recarga la página para continuar.', 'Recargar espacio de trabajo'],
};

export default class ErrorBoundary extends React.Component {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed: true}; }
  render() {
    if (!this.state.failed) return this.props.children;
    const [heading, message, action] = copy[document.documentElement.lang] || copy.en;
    return <main className="workspace-recovery" role="alert"><BrandMark/><h1>{heading}</h1><p>{message}</p><button className="btn btn-primary" onClick={() => location.reload()}><Icon name="refresh"/>{action}</button></main>;
  }
}
