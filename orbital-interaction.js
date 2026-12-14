(() => {
  const component = document.querySelector('.orbital-experience');
  if (!component) return;

  const copy = {
    en: {
      rented: 'Accounts rented', acquired: 'Accounts acquired',
      previous: 'Previous partnership fact', next: 'Next partnership fact', payment: 'Instant payments'
    },
    uk: {
      rented: 'Орендованих акаунтів', acquired: 'Придбаних акаунтів',
      previous: 'Попередній факт про співпрацю', next: 'Наступний факт про співпрацю', payment: 'Миттєві виплати'
    },
    ru: {
      rented: 'Арендованных аккаунтов', acquired: 'Купленных аккаунтов',
      previous: 'Предыдущий факт о сотрудничестве', next: 'Следующий факт о сотрудничестве', payment: 'Мгновенные выплаты'
    },
    pt: {
      rented: 'Contas alugadas', acquired: 'Contas adquiridas',
      previous: 'Dado anterior sobre a parceria', next: 'Próximo dado sobre a parceria', payment: 'Pagamentos instantâneos'
    },
    es: {
      rented: 'Cuentas alquiladas', acquired: 'Cuentas adquiridas',
      previous: 'Dato anterior sobre la colaboración', next: 'Siguiente dato sobre la colaboración', payment: 'Pagos instantáneos'
    }
  };
  const dial = component.querySelector('.orbit-dial');
  const prev = component.querySelector('[data-orbit-prev]');
  const next = component.querySelector('[data-orbit-next]');
  const facts = [...component.querySelectorAll('.orbit-fact')];
  const track = component.querySelector('.orbit-track');
  const count = facts.length;
  let current = 0;
  let rotation = 0;

  const segments = facts.map((fact, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.addEventListener('click', () => select(index));
    track.append(button);
    return button;
  });

  function localize() {
    const labels = copy[document.documentElement.lang] || copy.en;
    dial.setAttribute('aria-label', 'Aureon · ' + labels.next);
    prev.setAttribute('aria-label', labels.previous);
    next.setAttribute('aria-label', labels.next);
    component.querySelector('[data-orbit-rented]').textContent = labels.rented;
    component.querySelector('[data-orbit-acquired]').textContent = labels.acquired;
    component.querySelector('[data-orbit-payment]').textContent = labels.payment;
    segments.forEach((button, i) => button.setAttribute('aria-label', facts[i].textContent.trim()));
  }

  function select(index) {
    // Take the short arc, including when moving between the last and first facts.
    const step = index - current;
    rotation += (step - Math.round(step / count) * count) * 360 / count;
    current = (index + count) % count;
    dial.style.setProperty('--orbit-turn', rotation + 'deg');
    facts.forEach((fact, i) => {
      if (i === current) fact.removeAttribute('aria-hidden');
      else fact.setAttribute('aria-hidden', 'true');
      segments[i].setAttribute('aria-pressed', String(i === current));
    });
  }

  localize();
  select(0);
  document.addEventListener('aureon:languagechange', localize);
  dial.addEventListener('click', () => select(current + 1));
  next.addEventListener('click', () => select(current + 1));
  prev.addEventListener('click', () => select(current - 1));
  component.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    select(current + (event.key === 'ArrowRight' ? 1 : -1));
    if (track.contains(event.target)) segments[current].focus({ preventScroll: true });
  });

  let start;
  component.addEventListener('touchstart', event => {
    start = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  component.addEventListener('touchcancel', () => { start = null; });
  component.addEventListener('touchend', event => {
    if (!start) return;
    const end = event.changedTouches[0];
    const dx = end.clientX - start.clientX;
    const dy = end.clientY - start.clientY;
    start = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (event.cancelable) event.preventDefault();
    select(current + (dx < 0 ? 1 : -1));
  }, { passive: false });
})();
