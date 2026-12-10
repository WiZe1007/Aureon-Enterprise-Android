(() => {
  'use strict';
  const languages = ['en', 'uk', 'ru', 'pt', 'es'];
  const rows = {
    skip: ['Skip to content', 'Перейти до вмісту', 'Перейти к содержимому', 'Ir para o conteúdo', 'Ir al contenido'],
    navigation: ['Page navigation', 'Навігація сторінки', 'Навигация страницы', 'Navegação da página', 'Navegación de la página'],
    footerNavigation: ['Footer', 'Нижня навігація', 'Нижняя навигация', 'Rodapé', 'Pie de página'],
    language: ['Change language', 'Змінити мову', 'Изменить язык', 'Alterar idioma', 'Cambiar idioma'],
    menuOpen: ['Open menu', 'Відкрити меню', 'Открыть меню', 'Abrir menu', 'Abrir menú'],
    menuClose: ['Close menu', 'Закрити меню', 'Закрыть меню', 'Fechar menu', 'Cerrar menú'],
    backWebsite: ['Back to website', 'На головний сайт', 'На основной сайт', 'Voltar ao site', 'Volver al sitio'],
    navWorkflow: ['How it works', 'Як це працює', 'Как это работает', 'Como funciona', 'Cómo funciona'],
    navInside: ['Features', 'Можливості', 'Возможности', 'Funcionalidades', 'Funciones'],
    contact: ['Contact us', 'Зв’язатися', 'Связаться', 'Contacte-nos', 'Contáctanos'],
    open: ['Open platform', 'Відкрити платформу', 'Открыть платформу', 'Abrir plataforma', 'Abrir plataforma'],
    heroTitle: ["Aureon Platform.", "Aureon Platform.", "Aureon Platform.", "Aureon Platform.", "Aureon Platform."],
    heroAccent: ["Your Google Play partnership, organized.", "Ваші консолі Google Play — в одному робочому просторі.", "Ваши консоли Google Play — в одном рабочем пространстве.", "A sua parceria Google Play, organizada.", "Tu colaboración en Google Play, organizada."],
    heroText: ["Submit consoles for review. Follow application stages, agreed terms and payments in your own workspace.", "Надсилайте консолі на перевірку. Слідкуйте за етапами додатків, узгодженими умовами та виплатами у власному кабінеті.", "Отправляйте консоли на проверку. Следите за этапами приложений, согласованными условиями и выплатами в своём кабинете.", "Envie consolas para análise. Acompanhe as etapas das aplicações, as condições acordadas e os pagamentos no seu espaço.", "Envía consolas a revisión. Sigue las etapas de las aplicaciones, las condiciones acordadas y los pagos en tu propio espacio."],
    seeWorkflow: ["How it works", "Як це працює", "Как это работает", "Como funciona", "Cómo funciona"],
    previewTitle: ["The client workspace", "Кабінет клієнта", "Кабинет клиента", "O espaço do cliente", "El espacio del cliente"],
    expandPreview: ["View full size", "Відкрити повністю", "Открыть полностью", "Ver em tamanho completo", "Ver a tamaño completo"],
    closePreview: ['Close screenshot', 'Закрити скріншот', 'Закрыть скриншот', 'Fechar captura de ecrã', 'Cerrar captura de pantalla'],
    screenshotAlt: ['Aureon Platform client dashboard with console statuses, applications and payment records.', 'Клієнтська панель Aureon Platform зі статусами консолей, додатками та записами про виплати.', 'Клиентская панель Aureon Platform со статусами консолей, приложениями и записями о выплатах.', 'Painel de cliente da Aureon Platform com estados de consolas, aplicações e registos de pagamentos.', 'Panel de cliente de Aureon Platform con estados de consolas, aplicaciones y registros de pago.'],
    screenshotCaption: ['Real Aureon Platform interface with sample data.', 'Реальний інтерфейс Aureon Platform із демонстраційними даними.', 'Реальный интерфейс Aureon Platform с демонстрационными данными.', 'Interface real da Aureon Platform com dados de demonstração.', 'Interfaz real de Aureon Platform con datos de demostración.'],
    accountReview: ['Account Review', 'Перевірка акаунта', 'Проверка аккаунта', 'Análise da conta', 'Revisión de cuenta'],
    accountApproved: ['Account approved', 'Акаунт схвалено', 'Аккаунт одобрен', 'Conta aprovada', 'Cuenta aprobada'],
    accountRejected: ['Account rejected', 'Акаунт відхилено', 'Аккаунт отклонён', 'Conta rejeitada', 'Cuenta rechazada'],
    appPreparing: ['App preparing', 'Підготовка додатка', 'Подготовка приложения', 'Aplicação em preparação', 'Aplicación en preparación'],
    appModeration: ['App moderation', 'Модерація додатка', 'Модерация приложения', 'Aplicação em análise', 'Aplicación en revisión'],
    appLive: ['App live', 'Додаток опубліковано', 'Приложение опубликовано', 'Aplicação publicada', 'Aplicación publicada'],
    workflowTitle: ["Start with your console.", "Почніть зі своєї консолі.", "Начните со своей консоли.", "Comece com a sua consola.", "Empieza con tu consola."],
    workflowIntro: ["One place to manage your partnership with Aureon Enterprise, from the first submission onward.", "Усе для співпраці з Aureon Enterprise в одному місці — від першої заявки.", "Всё для партнёрства с Aureon Enterprise в одном месте — с первой заявки.", "Um só lugar para gerir a sua parceria com a Aureon Enterprise, desde o primeiro envio.", "Un lugar para gestionar tu colaboración con Aureon Enterprise, desde el primer envío."],
    step1Title: ['Create your account.', 'Створіть акаунт.', 'Создайте аккаунт.', 'Crie a sua conta.', 'Crea tu cuenta.'],
    step1Text: ['Register on Aureon Platform and add your profile and preferred payout details.', 'Зареєструйтеся на Aureon Platform, заповніть профіль і вкажіть бажаний спосіб отримання виплат.', 'Зарегистрируйтесь на Aureon Platform, заполните профиль и укажите предпочтительный способ получения выплат.', 'Registe-se na Aureon Platform, complete o perfil e indique os seus dados de pagamento preferidos.', 'Regístrate en Aureon Platform, completa tu perfil y añade tus datos de cobro preferidos.'],
    step2Title: ['Submit your console.', 'Надішліть консоль.', 'Отправьте консоль.', 'Envie a sua consola.', 'Envía tu consola.'],
    step2Text: ['Share the console details and supporting files. Our team reviews your submission and records the decision.', 'Додайте дані консолі та необхідні файли. Наша команда перевірить заявку та зафіксує рішення.', 'Добавьте данные консоли и необходимые файлы. Наша команда проверит заявку и зафиксирует решение.', 'Partilhe os detalhes da consola e os ficheiros de apoio. A nossa equipa analisa o envio e regista a decisão.', 'Comparte los datos de la consola y los archivos de apoyo. Nuestro equipo revisa el envío y registra la decisión.'],
    step3Title: ["Follow the progress.", "Слідкуйте за прогресом.", "Следите за прогрессом.", "Acompanhe o progresso.", "Sigue el progreso."],
    step3Text: ['Follow application stages, milestone dates, agreed prices and payment records as your partnership develops.', 'Слідкуйте за етапами додатків, важливими датами, узгодженими цінами та записами про виплати протягом співпраці.', 'Следите за этапами приложений, важными датами, согласованными ценами и записями о выплатах в ходе партнёрства.', 'Acompanhe as etapas das aplicações, as datas importantes, os preços acordados e os registos de pagamentos durante a parceria.', 'Sigue las etapas de las aplicaciones, las fechas clave, los precios acordados y los registros de pago durante la colaboración.'],
    lifecycleTitle: ["A status for every stage.", "Статус кожного етапу.", "Статус каждого этапа.", "Um estado para cada etapa.", "Un estado para cada etapa."],
    lifecycleIntro: ["Account reviews and application progress are tracked separately. See the latest decision and the history behind it.", "Перевірка акаунтів та робота з додатками мають окремі статуси. Переглядайте останнє рішення та історію змін.", "Проверка аккаунтов и работа с приложениями имеют отдельные статусы. Смотрите последнее решение и историю изменений.", "As análises das contas e o progresso das aplicações são acompanhados separadamente. Consulte a última decisão e o histórico.", "La revisión de cuentas y el progreso de aplicaciones se siguen por separado. Consulta la última decisión y su historial."],
    accountDecision: ["Account review", "Перевірка акаунта", "Проверка аккаунта", "Análise da conta", "Revisión de cuenta"],
    decisionNote: ['The team records the outcome. Where changes are needed, you can update your submission and resubmit it.', 'Команда фіксує результат. Якщо потрібні зміни, можна оновити заявку та надіслати її повторно.', 'Команда фиксирует результат. Если нужны изменения, можно обновить заявку и отправить её повторно.', 'A equipa regista o resultado. Se forem necessárias alterações, pode atualizar o envio e submetê-lo novamente.', 'El equipo registra el resultado. Si se necesitan cambios, puedes actualizar el envío y volver a presentarlo.'],
    applicationProgress: ['Application progress', 'Етапи роботи з додатком', 'Этапы работы с приложением', 'Progresso da aplicação', 'Progreso de la aplicación'],
    preparingText: ['Preparation and application details', 'Підготовка та дані додатка', 'Подготовка и данные приложения', 'Preparação e detalhes da aplicação', 'Preparación y datos de la aplicación'],
    moderationText: ['Submitted for store review', 'Надіслано на перевірку магазину', 'Отправлено на проверку магазина', 'Submetida à análise da loja', 'Enviada a revisión de la tienda'],
    liveText: ['Publication recorded in your workspace', 'Публікацію зафіксовано у просторі', 'Публикация зафиксирована в пространстве', 'Publicação registada no seu espaço', 'Publicación registrada en tu espacio'],
    statusNote: ['Review, publication, update and ban dates stay connected to each application.', 'Дати перевірки, публікації, оновлення та блокування зберігаються в записі кожного додатка.', 'Даты проверки, публикации, обновления и блокировки сохраняются в записи каждого приложения.', 'As datas de análise, publicação, atualização e bloqueio ficam associadas a cada aplicação.', 'Las fechas de revisión, publicación, actualización y suspensión quedan vinculadas a cada aplicación.'],
    featuresTitle: ["The details behind every console.", "Усі деталі кожної консолі.", "Все детали каждой консоли.", "Os detalhes de cada consola.", "Los detalles de cada consola."],
    paymentTitle: ["Agreed terms. Clear payment records.", "Узгоджені умови. Зрозумілий облік виплат.", "Согласованные условия. Понятный учёт выплат.", "Condições acordadas. Registos de pagamento claros.", "Condiciones acordadas. Registros de pago claros."],
    paymentText: ['See the agreed amount, payout method, scheduled and paid dates, and transaction reference in one payment record.', 'Узгоджена сума, спосіб виплати, запланована й фактична дати та номер транзакції — в одному записі.', 'Согласованная сумма, способ выплаты, плановая и фактическая даты и номер транзакции — в одной записи.', 'Consulte o montante acordado, o método, as datas previstas e efetivas e a referência da transação num único registo.', 'Consulta el importe acordado, el método de cobro, las fechas previstas y efectivas y la referencia de la transacción en un solo registro.'],
    datesTitle: ["Key dates, in the calendar.", "Важливі дати в календарі.", "Важные даты в календаре.", "Datas importantes no calendário.", "Fechas clave en el calendario."],
    datesText: ['Review, publication, updates and bans: application milestones stay linked to the right console and appear in the calendar.', 'Перевірка, публікація, оновлення та блокування: події додатків пов’язані з відповідною консоллю й відображаються в календарі.', 'Проверка, публикация, обновления и блокировки: события приложений связаны с нужной консолью и отображаются в календаре.', 'Análise, publicação, atualizações e bloqueios: as etapas das aplicações ficam ligadas à consola certa e aparecem no calendário.', 'Revisión, publicación, actualizaciones y suspensiones: los hitos de cada aplicación están vinculados a su consola y aparecen en el calendario.'],
    historyTitle: ["Files and activity, together.", "Файли та історія дій поруч.", "Файлы и история действий рядом.", "Ficheiros e atividade, juntos.", "Archivos y actividad, juntos."],
    historyText: ['Keep console details, supporting files, notes and activity together. Review the context before the next step.', 'Дані консолі, додані файли, нотатки та активність зберігаються разом. Переглядайте контекст перед наступним кроком.', 'Данные консоли, прикреплённые файлы, заметки и активность хранятся вместе. Смотрите контекст перед следующим шагом.', 'Mantenha os detalhes da consola, ficheiros, notas e atividade juntos. Reveja o contexto antes do próximo passo.', 'Reúne los datos de la consola, archivos, notas y actividad. Consulta el contexto antes del siguiente paso.'],
    accessTitle: ["Your own client account.", "Ваш особистий кабінет.", "Ваш личный кабинет.", "A sua conta de cliente.", "Tu propia cuenta de cliente."],
    accessText: ['See your own consoles, review decisions, application stages and payment details in a dedicated client account.', 'Переглядайте власні консолі, рішення щодо перевірок, етапи додатків і деталі виплат в окремому клієнтському акаунті.', 'Просматривайте свои консоли, решения по проверкам, этапы приложений и детали выплат в отдельном клиентском аккаунте.', 'Consulte as suas consolas, decisões de análise, etapas das aplicações e detalhes de pagamentos numa conta de cliente dedicada.', 'Consulta tus consolas, decisiones de revisión, etapas de aplicaciones y detalles de pago en tu propia cuenta de cliente.'],
    finalTitle: ["Your next step starts here.", "Наступний крок починається тут.", "Следующий шаг начинается здесь.", "O seu próximo passo começa aqui.", "Tu siguiente paso empieza aquí."],
    finalText: ["Sign in to your workspace, create an account or talk to our team about your Google Play console.", "Увійдіть у кабінет, створіть акаунт або обговоріть свою консоль Google Play із нашою командою.", "Войдите в кабинет, создайте аккаунт или обсудите свою консоль Google Play с нашей командой.", "Entre no seu espaço, crie uma conta ou fale com a nossa equipa sobre a sua consola Google Play.", "Accede a tu espacio, crea una cuenta o habla con nuestro equipo sobre tu consola de Google Play."],
    website: ['Visit website', 'На головний сайт', 'На основной сайт', 'Visitar o site', 'Visitar el sitio'],
    privacy: ['Privacy policy', 'Політика конфіденційності', 'Политика конфиденциальности', 'Política de privacidade', 'Política de privacidad'],
    footerNote: ["Your Google Play console workspace", "Кабінет для ваших консолей Google Play", "Кабинет для ваших консолей Google Play", "Espaço para as suas consolas Google Play", "Espacio para tus consolas de Google Play"],
    title: ['Aureon Platform | Your Google Play Partnership Workspace', 'Aureon Platform | Робочий простір вашої співпраці', 'Aureon Platform | Рабочее пространство вашего партнёрства', 'Aureon Platform | O espaço da sua parceria Google Play', 'Aureon Platform | El espacio de tu colaboración Google Play'],
    description: ['Meet Aureon Platform: submit Google Play consoles for review and follow account decisions, applications, payment records and partnership milestones in one workspace.', 'Aureon Platform: надсилайте консолі Google Play на перевірку та слідкуйте за рішеннями, додатками, записами про виплати й етапами співпраці в одному просторі.', 'Aureon Platform: отправляйте консоли Google Play на проверку и следите за решениями, приложениями, записями о выплатах и этапами партнёрства в одном пространстве.', 'Conheça a Aureon Platform: envie consolas Google Play para análise e acompanhe decisões, aplicações, pagamentos e etapas da parceria num só espaço.', 'Conoce Aureon Platform: envía consolas Google Play a revisión y sigue las decisiones, aplicaciones, registros de pago y etapas de la colaboración en un solo espacio.']
  };
  const root = document.documentElement;
  const languageToggle = document.querySelector('.px-language-toggle');
  const languageList = document.querySelector('.px-language-list');
  const languageButtons = [...document.querySelectorAll('[data-px-lang]')];
  const menuToggle = document.querySelector('.px-menu-toggle');
  const mobileNav = document.querySelector('.px-mobile-nav');
  const dialog = document.querySelector('.px-preview-dialog');
  const previewButton = document.querySelector('[data-px-open-preview]');
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const progress = document.querySelector('.px-reading-progress');
  const pageSections = [...document.querySelectorAll('main > section[id]')];
  const sectionLinks = [...document.querySelectorAll('.px-nav a[href^="#"], .px-mobile-nav a[href^="#"]')];
  let language = 'en';
  let progressFrame = 0;
  let revealObserver;
  let activityObserver;
  const readLanguage = () => { try { const saved = localStorage.getItem('aureon_lang'); return languages.includes(saved) ? saved : 'en'; } catch { return 'en'; } };
  const t = key => rows[key]?.[languages.indexOf(language)] ?? rows[key]?.[0] ?? key;

  function setLanguageMenu(open, focusTrigger = false) {
    languageToggle.setAttribute('aria-expanded', String(open));
    languageList.hidden = !open;
    if (focusTrigger) languageToggle.focus();
  }
  function setMobileMenu(open, focusTrigger = false) {
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', t(open ? 'menuClose' : 'menuOpen'));
    mobileNav.hidden = !open;
    if (focusTrigger) menuToggle.focus();
  }
  function applyScreenshotTheme() {
    const light = root.dataset.aureonTheme === 'light';
    document.querySelectorAll('source[data-px-dark-src]').forEach(source => {
      source.srcset = light ? source.dataset.pxLightSrc : source.dataset.pxDarkSrc;
    });
    document.querySelectorAll('img[data-theme-dark-src]').forEach(image => {
      const source = light ? image.dataset.themeLightSrc : image.dataset.themeDarkSrc;
      if (image.getAttribute('src') !== source) image.setAttribute('src', source);
    });
  }
  function applyLanguage(next, persist = false) {
    language = languages.includes(next) ? next : 'en';
    root.lang = language;
    document.querySelectorAll('[data-px]').forEach(node => { node.textContent = t(node.dataset.px); });
    document.querySelectorAll('[data-px-aria]').forEach(node => { node.setAttribute('aria-label', t(node.dataset.pxAria)); });
    document.querySelectorAll('[data-px-alt]').forEach(node => { node.setAttribute('alt', t(node.dataset.pxAlt)); });
    document.querySelector('[data-px-language-label]').textContent = language === 'uk' ? 'UA' : language.toUpperCase();
    languageButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.pxLang === language)));
    document.title = t('title');
    document.querySelector('meta[name="description"]').setAttribute('content', t('description'));
    document.querySelector('meta[property="og:title"]').setAttribute('content', t('title'));
    document.querySelector('meta[property="og:description"]').setAttribute('content', t('description'));
    menuToggle.setAttribute('aria-label', t(mobileNav.hidden ? 'menuOpen' : 'menuClose'));
    if (persist) { try { localStorage.setItem('aureon_lang', language); } catch { /* Visible choice still works. */ } }
    document.dispatchEvent(new CustomEvent('aureon:languagechange', {detail: {language}}));
  }

  languageToggle.addEventListener('click', () => {
    const open = languageList.hidden;
    setMobileMenu(false);
    setLanguageMenu(open);
    if (open) languageButtons.find(button => button.dataset.pxLang === language)?.focus();
  });
  languageButtons.forEach(button => button.addEventListener('click', () => { applyLanguage(button.dataset.pxLang, true); setLanguageMenu(false, true); }));
  languageList.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = languageButtons.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? languageButtons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + languageButtons.length) % languageButtons.length;
    languageButtons[next].focus();
  });
  menuToggle.addEventListener('click', () => { setLanguageMenu(false); setMobileMenu(mobileNav.hidden); });
  mobileNav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => setMobileMenu(false)));
  document.addEventListener('click', event => {
    if (!event.target.closest('.px-language')) setLanguageMenu(false);
    if (!event.target.closest('.px-header')) setMobileMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (!languageList.hidden) { event.preventDefault(); setLanguageMenu(false, true); }
    else if (!mobileNav.hidden) { event.preventDefault(); setMobileMenu(false, true); }
  });
  document.addEventListener('focusin', event => {
    if (!event.target.closest('.px-language')) setLanguageMenu(false);
    if (!event.target.closest('.px-header')) setMobileMenu(false);
  });
  function onMediaChange(query, listener) {
    if (typeof query.addEventListener === 'function') query.addEventListener('change', listener);
    else if (typeof query.addListener === 'function') query.addListener(listener);
  }
  const desktop = window.matchMedia('(min-width: 881px)');
  onMediaChange(desktop, event => { if (event.matches) setMobileMenu(false); });
  window.addEventListener('storage', event => { if (event.key === 'aureon_lang' || event.key === null) applyLanguage(readLanguage()); });
  window.addEventListener('pageshow', () => { applyLanguage(readLanguage()); applyScreenshotTheme(); queueProgress(); });
  document.addEventListener('aureon:themechange', applyScreenshotTheme);
  document.querySelectorAll('[data-px-year]').forEach(node => { node.textContent = String(new Date().getFullYear()); });
  applyLanguage(readLanguage());
  applyScreenshotTheme();

  previewButton.addEventListener('click', () => {
    if (!dialog.open) dialog.showModal();
  });
  dialog.addEventListener('close', () => previewButton.focus({preventScroll: true}));
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });

  function queueProgress() {
    if (progressFrame) return;
    progressFrame = requestAnimationFrame(() => {
      progressFrame = 0;
      const range = document.documentElement.scrollHeight - window.innerHeight;
      progress.style.transform = `scaleX(${range > 0 ? Math.min(1, Math.max(0, window.scrollY / range)) : 0})`;
      const candidates = pageSections.filter(section => section.getBoundingClientRect().top <= window.innerHeight * .45);
      const active = candidates[candidates.length - 1] || pageSections[0];
      sectionLinks.forEach(link => {
        if (link.getAttribute('href') === `#${active.id}`) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    });
  }
  window.addEventListener('scroll', queueProgress, {passive: true});
  window.addEventListener('resize', queueProgress, {passive: true});
  queueProgress();

  function configureMotion() {
    revealObserver?.disconnect();
    activityObserver?.disconnect();
    const enabled = !motionPreference.matches && 'IntersectionObserver' in window;
    document.body.classList.toggle('px-motion', enabled);
    const revealNodes = [...document.querySelectorAll('[data-px-reveal]')];
    if (!enabled) {
      revealNodes.forEach(node => node.classList.add('px-revealed'));
      document.querySelectorAll('[data-px-active]').forEach(node => node.removeAttribute('data-px-active'));
      return;
    }
    revealObserver = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add('px-revealed'); revealObserver.unobserve(entry.target); }
    }), {threshold: .06, rootMargin: '0px 0px -12px 0px'});
    revealNodes.forEach((node, index) => {
      node.style.setProperty('--px-reveal-delay', `${Math.min(index % 3, 2) * 80}ms`);
      revealObserver.observe(node);
    });
    activityObserver = new IntersectionObserver(entries => entries.forEach(entry => {
      entry.target.dataset.pxActive = String(entry.isIntersecting && !document.hidden);
    }), {threshold: 0});
    document.querySelectorAll('.px-preview-wrap, .px-steps, .px-lifecycle-grid, .px-final').forEach(node => activityObserver.observe(node));
  }
  onMediaChange(motionPreference, configureMotion);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) document.querySelectorAll('[data-px-active]').forEach(node => { node.dataset.pxActive = 'false'; });
    else configureMotion();
  });
  configureMotion();
})();
