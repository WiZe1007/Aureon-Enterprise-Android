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
  const number = value => new Intl.NumberFormat(language === 'pt' ? 'pt-PT' : language).format(value);
  const amounts = () => ({ review: 80 * state.accounts, live: 80 * state.accounts,
    weekly: 80 * state.weeks * state.accounts,
    monthly: state.weeks === 4 && state.bonus ? 100 * state.accounts : 0 });
  const total = () => Object.values(amounts()).reduce((sum, amount) => sum + amount, 0);

  mount.innerHTML = `
    <section class="partnership-calculator" aria-labelledby="calculator-title">
      <div class="calculator-heading">
        <p class="calculator-eyebrow" data-calc-copy="eyebrow"></p>
        <h3 id="calculator-title" data-calc-copy="title"></h3>
        <p data-calc-copy="intro"></p>
      </div>
      <div class="calculator-layout">
        <div class="calculator-controls">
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
            <input id="calculator-weeks" type="range" min="1" max="4" step="1" value="4">
            <div class="calculator-range-ticks" aria-hidden="true"><span>1</span><span>2</span><span>3</span><span>4</span></div>
          </div>
          <label class="calculator-bonus">
            <input type="checkbox" id="calculator-bonus" checked aria-describedby="calculator-bonus-note">
            <span><strong data-calc-copy="bonus"></strong><small id="calculator-bonus-note" data-calc-copy="bonusNote"></small></span>
          </label>
        </div>
        <div class="calculator-result">
          <p class="calculator-result-label" data-calc-copy="estimate"></p>
          <div class="calculator-total"><span data-calc-copy="upto"></span><div class="calculator-amount"><output data-calc-total for="calculator-accounts calculator-weeks calculator-bonus" aria-live="off">580</output><span>USDT</span></div></div>
          <dl class="calculator-breakdown">
            <div><dt data-calc-copy="review"></dt><dd data-calc-amount="review"></dd></div>
            <div><dt data-calc-copy="live"></dt><dd data-calc-amount="live"></dd></div>
            <div><dt data-calc-copy="weekly"></dt><dd data-calc-amount="weekly"></dd></div>
            <div><dt data-calc-copy="monthly"></dt><dd data-calc-amount="monthly"></dd></div>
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
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let totalFrame = 0;
  let displayedTotal = total();
  let targetTotal = displayedTotal;

  function renderTotal(animate = false) {
    const nextTotal = total();
    if (!animate || reducedMotion.matches || document.hidden) {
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
    const step = now => {
      const progress = Math.min((now - startedAt) / 200, 1);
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

  reducedMotion.addEventListener('change', () => renderTotal());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) renderTotal();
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
    mount.querySelector('.calculator-bonus').classList.toggle('is-disabled', bonusInput.disabled);
    renderTotal(animateTotal);
    const breakdown = amounts();
    mount.querySelectorAll('[data-calc-amount]').forEach(node => {
      node.textContent = `${number(breakdown[node.dataset.calcAmount])} USDT`;
    });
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
  mount.querySelector('.calculator-cta').addEventListener('click', () => {
    const form = document.querySelector('[data-contact-form]');
    if (form?.getAttribute('aria-busy') === 'true') return;
    const service = form?.querySelector('[name="service"]');
    if (service) {
      service.value = 'rent';
      service.dispatchEvent(new Event('input', { bubbles: true }));
      service.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const message = form?.querySelector('[name="message"]');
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
})();
