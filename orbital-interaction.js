(() => {
  const component = document.querySelector('.hero-card-stack');
  if (!component) return;

  const copy = {
    en: {
      initialCaption: 'Activate orbit',
      coreLabel: 'Show the next partnership detail',
      selectionCleared: 'Partnership selection cleared.',
      accounts: {
        caption: '1000+ accounts'
      },
      review: {
        caption: 'Account review'
      },
      payment: {
        caption: 'USDT payments'
      },
      trust: {
        caption: 'Since 2022'
      }
    },
    ru: {
      initialCaption: 'Запустить орбиту',
      coreLabel: 'Показать следующий факт о сотрудничестве',
      selectionCleared: 'Выбор факта сброшен.',
      accounts: {
        caption: '1000+ аккаунтов'
      },
      review: {
        caption: 'Оценка аккаунта'
      },
      payment: {
        caption: 'Выплаты USDT'
      },
      trust: {
        caption: 'С 2022 года'
      }
    },
    uk: {
      initialCaption: 'Запустити орбіту',
      coreLabel: 'Показати наступний факт про співпрацю',
      selectionCleared: 'Вибір факту скасовано.',
      accounts: {
        caption: '1000+ акаунтів'
      },
      review: {
        caption: 'Оцінка акаунта'
      },
      payment: {
        caption: 'Виплати USDT'
      },
      trust: {
        caption: 'З 2022 року'
      }
    },
    pt: {
      initialCaption: 'Ativar órbita',
      coreLabel: 'Mostrar o próximo detalhe da parceria',
      selectionCleared: 'Seleção da parceria limpa.',
      accounts: {
        caption: '1000+ contas'
      },
      review: {
        caption: 'Análise da conta'
      },
      payment: {
        caption: 'Pagamentos USDT'
      },
      trust: {
        caption: 'Desde 2022'
      }
    },
    es: {
      initialCaption: 'Activar órbita',
      coreLabel: 'Mostrar el siguiente detalle de la colaboración',
      selectionCleared: 'Selección de la colaboración borrada.',
      accounts: { caption: 'Más de 1000 cuentas' },
      review: { caption: 'Revisión de la cuenta' },
      payment: { caption: 'Pagos en USDT' },
      trust: { caption: 'Desde 2022' }
    }
  };
  const order = ['accounts', 'review', 'payment', 'trust'];
  const cards = Array.from(component.querySelectorAll('[data-orbit-node]')).filter(card => order.includes(card.dataset.orbitNode));
  const core = component.querySelector('[data-orbit-core]');
  if (!cards.length && !core) return;
  const caption = component.querySelector('[data-orbit-caption]');
  const announcement = document.createElement('span');
  announcement.className = 'sr-only';
  announcement.setAttribute('role', 'status');
  announcement.setAttribute('aria-live', 'polite');
  announcement.setAttribute('aria-atomic', 'true');
  component.append(announcement);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const pulses = new Map();
  let selected = null;
  let language = Object.hasOwn(copy, document.documentElement.lang) ? document.documentElement.lang : 'en';

  function render() {
    const text = copy[language];
    const entry = selected ? text[selected] : null;
    component.dataset.orbitSelected = selected || 'none';
    cards.forEach(card => {
      const active = card.dataset.orbitNode === selected;
      card.classList.toggle('is-selected', active);
      card.setAttribute('aria-pressed', String(active));
    });
    if (caption) caption.textContent = entry?.caption || text.initialCaption;
    core?.setAttribute('aria-label', text.coreLabel);
  }
  function pulse(element, scale) {
    if (!element || reducedMotion.matches || typeof element.animate !== 'function') return;
    pulses.get(element)?.cancel();
    // Individual scale composes with the orbit and pointer-tilt transforms.
    const animation = element.animate([{ scale: 1 }, { scale }, { scale: 1 }], {
      duration: 460, easing: 'cubic-bezier(.22,.75,.3,1)'
    });
    pulses.set(element, animation);
    const forget = () => { if (pulses.get(element) === animation) pulses.delete(element); };
    animation.onfinish = forget;
    animation.oncancel = forget;
  }
  function activate(node, source, toggle = false) {
    selected = toggle && selected === node ? null : node;
    render();
    // Announce explicit choices only; decorative canvas pulses remain silent.
    announcement.textContent = selected ? copy[language][selected].caption : copy[language].selectionCleared;
    pulse(core, 1.055);
    if (source !== core) pulse(source, 1.018);
    component.dispatchEvent(new CustomEvent('aureon:orbitpulse', { bubbles: true, detail: { node } }));
  }
  cards.forEach(card => {
    card.setAttribute('type', 'button');
    // Native buttons provide Enter and Space activation without duplicate handlers.
    card.addEventListener('click', () => activate(card.dataset.orbitNode, card, true));
  });
  if (core) {
    core.setAttribute('type', 'button');
    core.addEventListener('click', () => {
      const available = order.filter(node => cards.some(card => card.dataset.orbitNode === node));
      if (!available.length) return;
      const next = available[(available.indexOf(selected) + 1) % available.length];
      activate(next, core);
    });
  }
  document.addEventListener('aureon:languagechange', event => {
    const next = event.detail?.language || document.documentElement.lang;
    language = Object.hasOwn(copy, next) ? next : 'en';
    render();
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      pulses.forEach(animation => animation.cancel());
      pulses.clear();
    }
  });
  window.addEventListener('pagehide', () => {
    pulses.forEach(animation => animation.cancel());
    pulses.clear();
  });
  render();
})();
