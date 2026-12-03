(() => {
  const copy = {
    en: {
      sell_cta: 'Get a purchase offer', rent_cta: 'Calculate rental income', valuation_cta: 'Get a free valuation',
      partnership_title: 'Partnership at a glance', payment_label: 'Payment method', response_label: 'Response time', response_value: 'Within 24 hours', private_short: 'Private',
      ask_team: 'Ask our team ↗', copy_email: 'Copy email address', copied: 'Email address copied', copy_failed: 'Select the email address above to copy it.',
      form_title: "Let's discuss your account", form_intro: 'About a minute. No obligation.',
      consent: 'I agree to the processing of my details to respond to this enquiry.', privacy: 'Privacy policy',
      back_top: 'Back to top', calculate: 'Calculate income', get_offer: 'Get an offer ↗', quick_actions: 'Quick actions'
    },
    ru: {
      sell_cta: 'Получить предложение о покупке', rent_cta: 'Рассчитать доход от аренды', valuation_cta: 'Получить бесплатную оценку',
      partnership_title: 'Сотрудничество в цифрах', payment_label: 'Способ оплаты', response_label: 'Время ответа', response_value: 'В течение 24 часов', private_short: 'Приватно',
      ask_team: 'Задать вопрос команде ↗', copy_email: 'Скопировать email', copied: 'Email скопирован', copy_failed: 'Выделите email выше, чтобы скопировать его.',
      form_title: 'Обсудим ваш аккаунт', form_intro: 'Около минуты. Без обязательств.',
      consent: 'Я согласен на обработку моих данных для ответа на это обращение.', privacy: 'Политика конфиденциальности',
      back_top: 'Наверх', calculate: 'Рассчитать доход', get_offer: 'Получить предложение ↗', quick_actions: 'Быстрые действия'
    },
    uk: {
      sell_cta: 'Отримати пропозицію купівлі', rent_cta: 'Розрахувати дохід від оренди', valuation_cta: 'Отримати безкоштовну оцінку',
      partnership_title: 'Співпраця в цифрах', payment_label: 'Спосіб оплати', response_label: 'Час відповіді', response_value: 'Протягом 24 годин', private_short: 'Приватно',
      ask_team: 'Запитати команду ↗', copy_email: 'Скопіювати email', copied: 'Email скопійовано', copy_failed: 'Виділіть email вище, щоб скопіювати його.',
      form_title: 'Обговорімо ваш акаунт', form_intro: 'Близько хвилини. Без зобов’язань.',
      consent: 'Я погоджуюся на обробку моїх даних для відповіді на це звернення.', privacy: 'Політика конфіденційності',
      back_top: 'Нагору', calculate: 'Розрахувати дохід', get_offer: 'Отримати пропозицію ↗', quick_actions: 'Швидкі дії'
    },
    pt: {
      sell_cta: 'Receber uma proposta de compra', rent_cta: 'Calcular rendimento do aluguer', valuation_cta: 'Pedir avaliação gratuita',
      partnership_title: 'A parceria em números', payment_label: 'Método de pagamento', response_label: 'Tempo de resposta', response_value: 'Até 24 horas', private_short: 'Privado',
      ask_team: 'Perguntar à equipa ↗', copy_email: 'Copiar endereço de email', copied: 'Endereço de email copiado', copy_failed: 'Selecione o email acima para o copiar.',
      form_title: 'Vamos falar sobre a sua conta', form_intro: 'Cerca de um minuto. Sem compromisso.',
      consent: 'Concordo com o tratamento dos meus dados para responder a este pedido.', privacy: 'Política de Privacidade',
      back_top: 'Voltar ao início', calculate: 'Calcular rendimento', get_offer: 'Pedir proposta ↗', quick_actions: 'Ações rápidas'
    },
    es: {
      sell_cta: 'Recibir una oferta de compra', rent_cta: 'Calcular ingresos por alquiler', valuation_cta: 'Solicitar una valoración gratuita',
      partnership_title: 'La colaboración de un vistazo', payment_label: 'Método de pago', response_label: 'Tiempo de respuesta', response_value: 'En un plazo de 24 horas', private_short: 'Privado',
      ask_team: 'Consultar al equipo ↗', copy_email: 'Copiar correo electrónico', copied: 'Correo electrónico copiado', copy_failed: 'Selecciona la dirección de correo que aparece arriba para copiarla.',
      form_title: 'Cuéntanos sobre tu cuenta', form_intro: 'Solo un minuto. Sin compromiso.',
      consent: 'Acepto el tratamiento de mis datos para responder a esta consulta.', privacy: 'Política de privacidad',
      back_top: 'Volver arriba', calculate: 'Calcular ingresos', get_offer: 'Recibir una oferta ↗', quick_actions: 'Acciones rápidas'
    }
  };
  let toastKey = null;
  const currentCopy = () => copy[document.documentElement.lang] || copy.en;
  const localize = () => {
    document.querySelectorAll('[data-ui-text]').forEach(node => {
      node.textContent = currentCopy()[node.dataset.uiText] || copy.en[node.dataset.uiText];
    });
    document.querySelector('[data-contact-bar]')?.setAttribute('aria-label', currentCopy().quick_actions);
    const activeToast = document.querySelector('[data-site-toast]');
    if (toastKey && activeToast && !activeToast.hidden) activeToast.textContent = currentCopy()[toastKey];
  };
  localize();
  document.addEventListener('aureon:languagechange', localize);

  document.querySelectorAll('[data-service-choice]').forEach(link => {
    link.addEventListener('click', () => {
      const input = document.querySelector('[name="service"]');
      if (!input) return;
      input.value = link.dataset.serviceChoice;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });

  const toast = document.querySelector('[data-site-toast]');
  let toastTimer;
  document.querySelector('[data-copy-email]')?.addEventListener('click', async () => {
    let key = 'copied';
    try {
      await navigator.clipboard.writeText('aur.ent.global@gmail.com');
    } catch {
      key = 'copy_failed';
    }
    if (!toast) return;
    clearTimeout(toastTimer);
    toastKey = key;
    toast.textContent = currentCopy()[key];
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 4000);
  });

  const backTop = document.querySelector('[data-back-top]');
  const contactBar = document.querySelector('[data-contact-bar]');
  const activeForms = new Set();
  let frame = 0;
  const updateShortcuts = () => {
    frame = 0;
    if (backTop) backTop.hidden = window.scrollY < 700;
    if (contactBar) contactBar.hidden = window.scrollY < 700 || activeForms.size > 0;
  };
  window.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(updateShortcuts);
  }, { passive: true });
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) activeForms.add(entry.target);
        else activeForms.delete(entry.target);
      });
      updateShortcuts();
    });
    const contact = document.getElementById('contact');
    if (contact) observer.observe(contact);
    const calculator = document.querySelector('[data-partnership-calculator]');
    if (calculator) observer.observe(calculator);
    const orbit = document.querySelector('.orbital-experience');
    if (orbit) observer.observe(orbit);
  }
  updateShortcuts();
})();
