(() => {
  const mount = document.querySelector('[data-partnership-calculator]');
  if (!mount) return;

  const copy = {
    en: {
      eyebrow: 'Plan your partnership', title: 'See how the numbers add up.',
      intro: 'Explore the published rental milestones for your first month.',
      accounts: 'Number of accounts', decrease: 'Remove one account', increase: 'Add one account',
      weeks: 'Weekly milestones', weekValue: '{weeks} of 4 weeks',
      bonus: 'Include the monthly bonus', bonusNote: 'Available after all four weekly milestones.',
      review: 'Review milestone', live: 'App goes live', weekly: 'Weekly milestones', monthly: 'Monthly bonus',
      estimate: 'Illustrative first-month total', upto: 'Up to',
      note: 'Assumes the review and live milestones are completed for each account. Weekly payments and the optional bonus depend on the agreed milestones. This is an illustration, not a guaranteed payout; final terms are confirmed individually.',
      cta: 'Get an individual offer',
      summary: 'Rental enquiry: {accounts} account(s), {weeks} weekly milestones, monthly bonus {bonus}. The calculator illustrates up to {total} USDT for the first month. Please confirm eligibility and individual terms.',
      yes: 'included', no: 'not included', announcement: 'Illustrative total: up to {total} USDT.'
    },
    ru: {
      eyebrow: 'Спланируйте сотрудничество', title: 'Посмотрите, как складываются выплаты.',
      intro: 'Рассчитайте выплаты за первый месяц по опубликованным этапам аренды.',
      accounts: 'Количество аккаунтов', decrease: 'Уменьшить число аккаунтов', increase: 'Добавить аккаунт',
      weeks: 'Еженедельные этапы', weekValue: '{weeks} из 4 недель',
      bonus: 'Учитывать ежемесячный бонус', bonusNote: 'Доступен после всех четырёх еженедельных этапов.',
      review: 'Этап проверки', live: 'Публикация приложения', weekly: 'Еженедельные этапы', monthly: 'Ежемесячный бонус',
      estimate: 'Примерная сумма за первый месяц', upto: 'До',
      note: 'Расчёт предполагает завершение проверки и публикации для каждого аккаунта. Еженедельные выплаты и бонус зависят от согласованных этапов. Это пример, а не гарантия дохода; окончательные условия обсуждаются индивидуально.',
      cta: 'Получить предложение',
      summary: 'Интересует аренда: аккаунтов — {accounts}, еженедельных этапов — {weeks}, ежемесячный бонус — {bonus}. Калькулятор показывает до {total} USDT за первый месяц. Подтвердите, пожалуйста, доступность и индивидуальные условия.',
      yes: 'учтён', no: 'не учтён', announcement: 'Примерная сумма: до {total} USDT.'
    },
    uk: {
      eyebrow: 'Сплануйте співпрацю', title: 'Подивіться, як складаються виплати.',
      intro: 'Розрахуйте виплати за перший місяць за опублікованими етапами оренди.',
      accounts: 'Кількість акаунтів', decrease: 'Зменшити кількість акаунтів', increase: 'Додати акаунт',
      weeks: 'Щотижневі етапи', weekValue: '{weeks} з 4 тижнів',
      bonus: 'Врахувати щомісячний бонус', bonusNote: 'Доступний після всіх чотирьох щотижневих етапів.',
      review: 'Етап перевірки', live: 'Публікація застосунку', weekly: 'Щотижневі етапи', monthly: 'Щомісячний бонус',
      estimate: 'Орієнтовна сума за перший місяць', upto: 'До',
      note: 'Розрахунок передбачає завершення перевірки та публікації для кожного акаунта. Щотижневі виплати й бонус залежать від узгоджених етапів. Це приклад, а не гарантія доходу; остаточні умови узгоджуються індивідуально.',
      cta: 'Отримати пропозицію',
      summary: 'Цікавить оренда: акаунтів — {accounts}, щотижневих етапів — {weeks}, щомісячний бонус — {bonus}. Калькулятор показує до {total} USDT за перший місяць. Підтвердьте, будь ласка, доступність та індивідуальні умови.',
      yes: 'враховано', no: 'не враховано', announcement: 'Орієнтовна сума: до {total} USDT.'
    },
    pt: {
      eyebrow: 'Planeie a sua parceria', title: 'Veja como se calculam os pagamentos.',
      intro: 'Explore as etapas de aluguer publicadas para o primeiro mês.',
      accounts: 'Número de contas', decrease: 'Remover uma conta', increase: 'Adicionar uma conta',
      weeks: 'Etapas semanais', weekValue: '{weeks} de 4 semanas',
      bonus: 'Incluir o bónus mensal', bonusNote: 'Disponível após as quatro etapas semanais.',
      review: 'Etapa de revisão', live: 'Publicação da aplicação', weekly: 'Etapas semanais', monthly: 'Bónus mensal',
      estimate: 'Total ilustrativo do primeiro mês', upto: 'Até',
      note: 'Pressupõe a conclusão da revisão e da publicação para cada conta. Os pagamentos semanais e o bónus dependem das etapas acordadas. É uma ilustração, não um pagamento garantido; os termos finais são confirmados individualmente.',
      cta: 'Pedir uma proposta individual',
      summary: 'Pedido de aluguer: {accounts} conta(s), {weeks} etapas semanais, bónus mensal {bonus}. O calculador ilustra até {total} USDT no primeiro mês. Confirmem a elegibilidade e os termos individuais, por favor.',
      yes: 'incluído', no: 'não incluído', announcement: 'Total ilustrativo: até {total} USDT.'
    },
    es: {
      eyebrow: 'Planifica tu colaboración', title: 'Descubre cómo se suman los pagos.',
      intro: 'Calcula los pagos del primer mes según las etapas de alquiler publicadas.',
      accounts: 'Número de cuentas', decrease: 'Quitar una cuenta', increase: 'Añadir una cuenta',
      weeks: 'Etapas semanales', weekValue: '{weeks} de 4 semanas',
      bonus: 'Incluir el bono mensual', bonusNote: 'Disponible al completar las cuatro etapas semanales.',
      review: 'Etapa de revisión', live: 'Publicación de la app', weekly: 'Etapas semanales', monthly: 'Bono mensual',
      estimate: 'Estimación del primer mes', upto: 'Hasta',
      note: 'El cálculo presupone que cada cuenta completa las etapas de revisión y publicación. Los pagos semanales y el bono opcional dependen de las etapas acordadas. Es un ejemplo, no un pago garantizado; las condiciones finales se confirman de forma individual.',
      cta: 'Recibir una oferta personalizada',
      summary: 'Consulta sobre alquiler: {accounts} cuenta(s), {weeks} etapas semanales, bono mensual {bonus}. El cálculo estima hasta {total} USDT para el primer mes. Por favor, confirmad los requisitos y las condiciones individuales.',
      yes: 'incluido', no: 'no incluido', announcement: 'Total estimado: hasta {total} USDT.'
    }
  };
  const state = { accounts: 1, weeks: 4, bonus: true };
  let generatedMessage = null;
  let language = copy[document.documentElement.lang] ? document.documentElement.lang : 'en';
  const t = (key, values = {}) => Object.entries(values).reduce(
    (result, [name, value]) => result.replaceAll(`{${name}}`, String(value)), copy[language][key]
  );
  const formatters = Object.fromEntries(Object.keys(copy).map(key => [key, new Intl.NumberFormat(key === 'pt' ? 'pt-PT' : key)]));
  const number = value => formatters[language].format(value);
  const amounts = () => ({ review: 80 * state.accounts, live: 80 * state.accounts,
    weekly: 80 * state.weeks * state.accounts,
    monthly: state.weeks === 4 && state.bonus ? 100 * state.accounts : 0 });
  const total = () => Object.values(amounts()).reduce((sum, amount) => sum + amount, 0);

  mount.innerHTML = `
    <section class="partnership-calculator" aria-labelledby="calculator-title">
      <div class="calculator-layout">
        <div class="calculator-controls">
          <div class="calculator-heading">
            <h3 id="calculator-title" data-calc-copy="title"></h3>
            <p data-calc-copy="intro"></p>
          </div>
          <div class="calculator-field">
            <label for="calculator-accounts" data-calc-copy="accounts"></label>
            <div class="calculator-stepper">
              <button type="button" data-calc-step="-1">−</button>
              <input id="calculator-accounts" type="number" min="1" max="25" step="1" inputmode="numeric" value="1">
              <button type="button" data-calc-step="1">+</button>
            </div>
          </div>
          <div class="calculator-field calculator-weeks">
            <div class="calculator-range-label">
              <label for="calculator-weeks" data-calc-copy="weeks"></label>
              <output for="calculator-weeks" data-calc-weeks aria-live="off"></output>
            </div>
            <div class="calculator-range">
              <div class="calculator-range-rail" aria-hidden="true"><span></span></div>
              <input id="calculator-weeks" type="range" min="1" max="4" step="1" value="4">
            </div>
            <div class="calculator-range-ticks" aria-hidden="true"><span data-calc-week="1">1</span><span data-calc-week="2">2</span><span data-calc-week="3">3</span><span data-calc-week="4">4</span></div>
          </div>
          <label class="calculator-bonus">
            <input type="checkbox" id="calculator-bonus" checked aria-describedby="calculator-bonus-note">
            <span class="calculator-bonus-check" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="m5 10 3.5 3.5L15 7"></path></svg></span>
            <span><strong data-calc-copy="bonus"></strong><small id="calculator-bonus-note" data-calc-copy="bonusNote"></small></span>
          </label>
        </div>
        <div class="calculator-result">
          <p class="calculator-result-label" data-calc-copy="estimate"></p>
          <div class="calculator-total"><span data-calc-copy="upto"></span><div class="calculator-amount"><output data-calc-total for="calculator-accounts calculator-weeks calculator-bonus" aria-live="off">580</output><span>USDT</span></div></div>
          <div class="calculator-composition" aria-hidden="true"><span data-calc-segment="review"></span><span data-calc-segment="live"></span><span data-calc-segment="weekly"></span><span data-calc-segment="monthly"></span></div>
          <dl class="calculator-breakdown">
            <div data-calc-row="review"><dt data-calc-copy="review"></dt><dd data-calc-amount="review"></dd></div>
            <div data-calc-row="live"><dt data-calc-copy="live"></dt><dd data-calc-amount="live"></dd></div>
            <div data-calc-row="weekly"><dt data-calc-copy="weekly"></dt><dd data-calc-amount="weekly"></dd></div>
            <div data-calc-row="monthly"><dt data-calc-copy="monthly"></dt><dd data-calc-amount="monthly"></dd></div>
          </dl>
          <a href="#contact" class="button calculator-cta"><span data-calc-copy="cta"></span><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 9h12m-5-5 5 5-5 5"></path></svg></a>
        </div>
      </div>
      <p class="calculator-note" data-calc-copy="note"></p>
      <p class="calculator-announcement" role="status" aria-live="polite" aria-atomic="true"></p>
    </section>`;

  const accountsInput = mount.querySelector('#calculator-accounts');
  const weeksInput = mount.querySelector('#calculator-weeks');
  const bonusInput = mount.querySelector('#calculator-bonus');
  const totalOutput = mount.querySelector('[data-calc-total]');
  const amountDisplay = mount.querySelector('.calculator-amount');
  const section = mount.querySelector('.partnership-calculator');
  const bonusLabel = mount.querySelector('.calculator-bonus');
  const composition = mount.querySelector('.calculator-composition');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const activeAnimations = new Map();
  let inView = !('IntersectionObserver' in window);
  let previousAmounts = null;
  let previousWeeks = state.weeks;
  let previousBonus = state.bonus;
  let totalFrame = 0;
  let displayedTotal = total();
  let targetTotal = displayedTotal;
  const canAnimate = () => !reducedMotion.matches && !document.hidden && inView;

  function animateElement(node, frames, options = {}) {
    if (!canAnimate() || typeof node?.animate !== 'function') return;
    activeAnimations.get(node)?.cancel();
    const animation = node.animate(frames, { duration: 500, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards', ...options });
    activeAnimations.set(node, animation);
    const release = () => { if (activeAnimations.get(node) === animation) activeAnimations.delete(node); };
    animation.finished.then(release, release);
  }

  function syncMotion() {
    section.dataset.calcMotion = canAnimate() ? 'active' : 'paused';
    if (canAnimate()) return;
    activeAnimations.forEach(animation => animation.cancel());
    activeAnimations.clear();
    renderTotal();
  }

  function renderTotal(animate = false) {
    const nextTotal = total();
    if (!animate || !canAnimate()) {
      cancelAnimationFrame(totalFrame);
      totalFrame = 0;
      targetTotal = displayedTotal = nextTotal;
      totalOutput.textContent = number(nextTotal);
      amountDisplay.classList.remove('is-updating');
      return;
    }
    if (nextTotal === targetTotal) return;

    cancelAnimationFrame(totalFrame);
    const startTotal = displayedTotal;
    const startedAt = performance.now();
    targetTotal = nextTotal;
    amountDisplay.classList.add('is-updating');
    animateElement(totalOutput, [
      { transform: `translateY(${nextTotal > startTotal ? 7 : -7}px)`, opacity: .65 },
      { transform: 'translateY(0)', opacity: 1 }
    ], { duration: 480 });
    const step = now => {
      const progress = Math.min((now - startedAt) / 520, 1);
      const eased = 1 - (1 - progress) ** 3;
      displayedTotal = Math.round(startTotal + (nextTotal - startTotal) * eased);
      totalOutput.textContent = number(displayedTotal);
      if (progress < 1) {
        totalFrame = requestAnimationFrame(step);
      } else {
        totalFrame = 0;
        amountDisplay.classList.remove('is-updating');
      }
    };
    totalFrame = requestAnimationFrame(step);
  }

  reducedMotion.addEventListener('change', syncMotion);
  document.addEventListener('visibilitychange', syncMotion);
  window.addEventListener('pagehide', () => { inView = false; syncMotion(); });
  window.addEventListener('pageshow', () => {
    const bounds = section.getBoundingClientRect();
    inView = bounds.bottom > 0 && bounds.top < window.innerHeight;
    syncMotion();
  });
  const announce = () => {
    mount.querySelector('.calculator-announcement').textContent = t('announcement', { total: number(total()) });
  };
  function render(animateTotal = false) {
    mount.querySelectorAll('[data-calc-copy]').forEach(node => { node.textContent = t(node.dataset.calcCopy); });
    mount.querySelector('[data-calc-step="-1"]').setAttribute('aria-label', t('decrease'));
    mount.querySelector('[data-calc-step="1"]').setAttribute('aria-label', t('increase'));
    mount.querySelector('[data-calc-step="-1"]').disabled = state.accounts <= 1;
    mount.querySelector('[data-calc-step="1"]').disabled = state.accounts >= 25;
    mount.querySelector('[data-calc-weeks]').textContent = t('weekValue', { weeks: state.weeks });
    weeksInput.setAttribute('aria-valuetext', t('weekValue', { weeks: state.weeks }));
    bonusInput.disabled = state.weeks !== 4;
    bonusInput.checked = state.weeks === 4 && state.bonus;
    bonusLabel.classList.toggle('is-disabled', bonusInput.disabled);
    bonusLabel.classList.toggle('is-selected', bonusInput.checked);
    mount.querySelector('.calculator-weeks').style.setProperty('--week-progress', String((state.weeks - 1) / 3));
    mount.querySelectorAll('[data-calc-week]').forEach(node => {
      const week = Number(node.dataset.calcWeek);
      node.classList.toggle('is-complete', week <= state.weeks);
      node.classList.toggle('is-current', week === state.weeks);
      if (animateTotal && week > previousWeeks && week <= state.weeks) {
        animateElement(node, [{ transform: 'translateY(4px)', opacity: .4 }, { transform: 'translateY(0)', opacity: 1 }], { delay: (week - previousWeeks - 1) * 45 });
      }
    });
    renderTotal(animateTotal);
    const breakdown = amounts();
    let rowDelay = 0;
    mount.querySelectorAll('[data-calc-amount]').forEach(node => {
      const key = node.dataset.calcAmount;
      node.textContent = `${number(breakdown[key])} USDT`;
      if (animateTotal && previousAmounts && breakdown[key] !== previousAmounts[key]) {
        animateElement(node, [{ transform: 'translateY(6px)', opacity: .35 }, { transform: 'translateY(0)', opacity: 1 }], { delay: rowDelay });
        rowDelay += 45;
      }
    });
    const sum = total();
    mount.querySelectorAll('[data-calc-segment]').forEach(node => {
      const amount = breakdown[node.dataset.calcSegment];
      node.style.flexGrow = String(amount);
      node.textContent = amount ? number(Math.round(amount / sum * 1000) / 10) + '%' : '';
    });
    mount.querySelectorAll('[data-calc-row]').forEach(node => {
      node.classList.toggle('is-zero', breakdown[node.dataset.calcRow] === 0);
    });
    if (animateTotal && previousAmounts && total() !== Object.values(previousAmounts).reduce((sum, value) => sum + value, 0)) {
      animateElement(composition, [{ opacity: .55, transform: 'scaleY(.7)' }, { opacity: 1, transform: 'scaleY(1)' }]);
    }
    if (animateTotal && bonusInput.checked && !previousBonus) {
      animateElement(mount.querySelector('.calculator-bonus-check'), [{ transform: 'scale(.8)' }, { transform: 'scale(1.16)', offset: .45 }, { transform: 'scale(1)' }], { duration: 440 });
    }
    previousAmounts = breakdown;
    previousWeeks = state.weeks;
    previousBonus = bonusInput.checked;
  }
  function readAccounts(commit = false) {
    if (!commit && accountsInput.value === '') return;
    state.accounts = Math.max(1, Math.min(25, Math.trunc(Number(accountsInput.value)) || 1));
    accountsInput.value = String(state.accounts);
    render(true);
  }
  accountsInput.addEventListener('input', () => readAccounts());
  accountsInput.addEventListener('change', () => { readAccounts(true); announce(); });
  mount.querySelectorAll('[data-calc-step]').forEach(button => {
    button.addEventListener('click', () => {
      accountsInput.value = String(state.accounts + Number(button.dataset.calcStep));
      readAccounts();
      animateElement(accountsInput, [{ transform: `translateY(${Number(button.dataset.calcStep) > 0 ? 5 : -5}px)`, opacity: .5 }, { transform: 'translateY(0)', opacity: 1 }], { duration: 280 });
      announce();
    });
  });
  weeksInput.addEventListener('input', () => {
    state.weeks = Number(weeksInput.value);
    render(true);
  });
  weeksInput.addEventListener('change', announce);
  bonusInput.addEventListener('change', () => {
    state.bonus = bonusInput.checked;
    render(true);
    announce();
  });
  const form = document.querySelector('[data-contact-form]');
  const service = form?.querySelector('[name="service"]');
  const message = form?.querySelector('[name="message"]');
  service?.addEventListener('change', () => {
    if (service.value === 'rent' || !generatedMessage) return;
    if (message?.value === generatedMessage) {
      message.value = '';
      message.dispatchEvent(new Event('input', { bubbles: true }));
    }
    generatedMessage = null;
  });
  mount.querySelector('.calculator-cta').addEventListener('click', () => {
    if (form?.getAttribute('aria-busy') === 'true') return;
    if (service) {
      service.value = 'rent';
      service.dispatchEvent(new Event('input', { bubbles: true }));
      service.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (message && (!message.value.trim() || message.value === generatedMessage)) {
      generatedMessage = t('summary', { accounts: state.accounts, weeks: state.weeks,
        bonus: t(state.weeks === 4 && state.bonus ? 'yes' : 'no'), total: number(total()) });
      message.value = generatedMessage;
      message.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  document.addEventListener('aureon:languagechange', event => {
    const nextLanguage = event.detail?.language || document.documentElement.lang;
    language = copy[nextLanguage] ? nextLanguage : 'en';
    render();
    mount.querySelector('.calculator-announcement').textContent = '';
  });
  render();
  syncMotion();
  if ('IntersectionObserver' in window) {
    const visibility = new IntersectionObserver(entries => {
      inView = entries[0].isIntersecting;
      syncMotion();
    });
    visibility.observe(section);

    // Reveal only the pieces actually entering the viewport, including the stacked mobile result.
    const entrance = new IntersectionObserver(entries => {
      let delay = 0;
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entrance.unobserve(entry.target);
        const isComposition = entry.target === composition;
        animateElement(entry.target, [{ opacity: 0, transform: isComposition ? 'scaleX(0)' : 'translateY(18px)' }, { opacity: 1, transform: isComposition ? 'scaleX(1)' : 'translateY(0)' }], { duration: 650, delay });
        if (entry.target.classList.contains('calculator-total') && canAnimate()) {
          displayedTotal = targetTotal = 0;
          renderTotal(true);
        }
        delay += 45;
      });
    }, { threshold: .15 });
    mount.querySelectorAll('.calculator-heading > *, .calculator-field, .calculator-bonus, .calculator-result-label, .calculator-total, .calculator-composition, .calculator-breakdown > div, .calculator-cta > span, .calculator-note').forEach(node => entrance.observe(node));
  }
})();
