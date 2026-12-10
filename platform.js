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
    navExperience: ['The platform', 'Про платформу', 'О платформе', 'A plataforma', 'La plataforma'],
    navWorkflow: ['How it works', 'Як це працює', 'Как это работает', 'Como funciona', 'Cómo funciona'],
    navInside: ['Features', 'Можливості', 'Возможности', 'Funcionalidades', 'Funciones'],
    contact: ['Contact us', 'Зв’язатися', 'Связаться', 'Contacte-nos', 'Contáctanos'],
    open: ['Open platform', 'Відкрити платформу', 'Открыть платформу', 'Abrir plataforma', 'Abrir plataforma'],
    heroTitle: ['Your partnership.', 'Ваша співпраця.', 'Ваше партнёрство.', 'A sua parceria.', 'Tu colaboración.'],
    heroAccent: ['One clear view.', 'Усе перед очима.', 'Всё перед глазами.', 'Uma visão clara.', 'Todo a la vista.'],
    heroText: ['From your first console submission to app milestones and payment records. A dedicated workspace for your partnership with Aureon Enterprise.', 'Від першої заявки на перевірку консолі до етапів роботи з додатками та записів про виплати. Окремий робочий простір для вашої співпраці з Aureon Enterprise.', 'От первой заявки на проверку консоли до этапов работы с приложениями и записей о выплатах. Отдельное рабочее пространство для вашего партнёрства с Aureon Enterprise.', 'Da primeira consola enviada às etapas das aplicações e aos registos de pagamentos. Um espaço dedicado à sua parceria com a Aureon Enterprise.', 'Desde el envío de tu primera consola hasta las etapas de las aplicaciones y los registros de pago. Un espacio dedicado a tu colaboración con Aureon Enterprise.'],
    seeWorkflow: ['See how it works', 'Дізнатися, як це працює', 'Узнать, как это работает', 'Veja como funciona', 'Descubre cómo funciona'],
    privateNote: ['Your account. Your consoles. Your partnership.', 'Ваш акаунт. Ваші консолі. Ваша співпраця.', 'Ваш аккаунт. Ваши консоли. Ваше партнёрство.', 'A sua conta. As suas consolas. A sua parceria.', 'Tu cuenta. Tus consolas. Tu colaboración.'],
    previewTitle: ['A closer look at your workspace', 'Зазирніть у робочий простір', 'Загляните в рабочее пространство', 'Conheça o seu espaço de trabalho', 'Conoce tu espacio de trabajo'],
    previewLabel: ['Workspace preview', 'Приклад робочого простору', 'Пример рабочего пространства', 'Pré-visualização do espaço', 'Vista previa del espacio'],
    clientView: ['Client view', 'Для клієнтів', 'Для клиентов', 'Para clientes', 'Para clientes'],
    teamView: ['Team view', 'Для команди', 'Для команды', 'Para a equipa', 'Para el equipo'],
    overview: ['Overview', 'Огляд', 'Обзор', 'Visão geral', 'Resumen'],
    consoles: ['Consoles', 'Консолі', 'Консоли', 'Consolas', 'Consolas'],
    applications: ['Applications', 'Додатки', 'Приложения', 'Aplicações', 'Aplicaciones'],
    payments: ['Payments', 'Виплати', 'Выплаты', 'Pagamentos', 'Pagos'],
    clients: ['Clients', 'Клієнти', 'Клиенты', 'Clientes', 'Clientes'],
    partnerAccount: ['Partner account', 'Акаунт партнера', 'Аккаунт партнёра', 'Conta de parceiro', 'Cuenta de colaborador'],
    teamAccount: ['Aureon team', 'Команда Aureon', 'Команда Aureon', 'Equipa Aureon', 'Equipo Aureon'],
    previewAccount: ['Illustrative workspace', 'Приклад простору', 'Пример пространства', 'Espaço ilustrativo', 'Espacio ilustrativo'],
    previewOnly: ['Product preview', 'Приклад інтерфейсу', 'Пример интерфейса', 'Pré-visualização', 'Vista del producto'],
    trackStatus: ['Track every status', 'Статуси під контролем', 'Статусы под контролем', 'Acompanhe os estados', 'Sigue cada estado'],
    followProgress: ['Follow the progress', 'Слідкуйте за етапами', 'Следите за этапами', 'Siga o progresso', 'Sigue el progreso'],
    console: ['Console', 'Консоль', 'Консоль', 'Consola', 'Consola'],
    status: ['Status', 'Статус', 'Статус', 'Estado', 'Estado'],
    consoleOne: ['Console 01', 'Консоль 01', 'Консоль 01', 'Consola 01', 'Consola 01'],
    consoleTwo: ['Console 02', 'Консоль 02', 'Консоль 02', 'Consola 02', 'Consola 02'],
    consoleThree: ['Console 03', 'Консоль 03', 'Консоль 03', 'Consola 03', 'Consola 03'],
    sampleNote: ['Example records. Your workspace shows your own submissions.', 'Приклади записів. У вашому просторі будуть ваші заявки.', 'Примеры записей. В вашем пространстве будут ваши заявки.', 'Registos de exemplo. O seu espaço apresenta os seus próprios envios.', 'Registros de ejemplo. Tu espacio muestra tus propios envíos.'],
    submitted: ['Submitted for review', 'Надіслано на перевірку', 'Отправлено на проверку', 'Enviada para análise', 'Enviada a revisión'],
    accountReview: ['Account Review', 'Перевірка акаунта', 'Проверка аккаунта', 'Análise da conta', 'Revisión de cuenta'],
    accountApproved: ['Account approved', 'Акаунт схвалено', 'Аккаунт одобрен', 'Conta aprovada', 'Cuenta aprobada'],
    accountRejected: ['Account rejected', 'Акаунт відхилено', 'Аккаунт отклонён', 'Conta rejeitada', 'Cuenta rechazada'],
    decisionRecorded: ['Decision recorded', 'Рішення зафіксовано', 'Решение зафиксировано', 'Decisão registada', 'Decisión registrada'],
    appPreparing: ['App preparing', 'Підготовка додатка', 'Подготовка приложения', 'Aplicação em preparação', 'Aplicación en preparación'],
    appModeration: ['App moderation', 'Модерація додатка', 'Модерация приложения', 'Aplicação em análise', 'Aplicación en revisión'],
    appLive: ['App live', 'Додаток опубліковано', 'Приложение опубликовано', 'Aplicação publicada', 'Aplicación publicada'],
    workflowEyebrow: ['FROM FIRST CONTACT TO EVERY NEXT STEP', 'ВІД ПЕРШОГО ЗНАЙОМСТВА ДО КОЖНОГО НАСТУПНОГО КРОКУ', 'ОТ ПЕРВОГО ЗНАКОМСТВА ДО КАЖДОГО СЛЕДУЮЩЕГО ШАГА', 'DO PRIMEIRO CONTACTO A CADA PASSO SEGUINTE', 'DESDE EL PRIMER CONTACTO HASTA CADA SIGUIENTE PASO'],
    workflowTitle: ['A simpler way to work together.', 'Співпрацювати стало простіше.', 'Работать вместе стало проще.', 'Uma forma mais simples de colaborar.', 'Colaborar es más sencillo.'],
    workflowIntro: ['A clear place for the details that matter, without losing them across conversations.', 'Важливі деталі в одному місці, щоб не шукати їх у різних розмовах.', 'Важные детали в одном месте, чтобы не искать их в разных разговорах.', 'Um lugar claro para os detalhes importantes, sem se perderem entre conversas.', 'Un lugar claro para los detalles importantes, sin perderlos entre conversaciones.'],
    step1Title: ['Create your account.', 'Створіть акаунт.', 'Создайте аккаунт.', 'Crie a sua conta.', 'Crea tu cuenta.'],
    step1Text: ['Register on Aureon Platform and add your profile and preferred payout details.', 'Зареєструйтеся на Aureon Platform, заповніть профіль і вкажіть бажаний спосіб отримання виплат.', 'Зарегистрируйтесь на Aureon Platform, заполните профиль и укажите предпочтительный способ получения выплат.', 'Registe-se na Aureon Platform, complete o perfil e indique os seus dados de pagamento preferidos.', 'Regístrate en Aureon Platform, completa tu perfil y añade tus datos de cobro preferidos.'],
    step1Meta: ['Your dedicated workspace', 'Ваш окремий робочий простір', 'Ваше рабочее пространство', 'O seu espaço dedicado', 'Tu espacio dedicado'],
    step2Title: ['Submit your console.', 'Надішліть консоль.', 'Отправьте консоль.', 'Envie a sua consola.', 'Envía tu consola.'],
    step2Text: ['Share the console details and supporting files. Our team reviews your submission and records the decision.', 'Додайте дані консолі та необхідні файли. Наша команда перевірить заявку та зафіксує рішення.', 'Добавьте данные консоли и необходимые файлы. Наша команда проверит заявку и зафиксирует решение.', 'Partilhe os detalhes da consola e os ficheiros de apoio. A nossa equipa analisa o envio e regista a decisão.', 'Comparte los datos de la consola y los archivos de apoyo. Nuestro equipo revisa el envío y registra la decisión.'],
    step2Meta: ['A documented review process', 'Історія перевірки зберігається', 'История проверки сохраняется', 'Um processo de análise documentado', 'Un proceso de revisión documentado'],
    step3Title: ['Stay in the picture.', 'Будьте в курсі.', 'Будьте в курсе.', 'Mantenha-se a par.', 'Mantente al día.'],
    step3Text: ['Follow application stages, milestone dates, agreed prices and payment records as your partnership develops.', 'Слідкуйте за етапами додатків, важливими датами, узгодженими цінами та записами про виплати протягом співпраці.', 'Следите за этапами приложений, важными датами, согласованными ценами и записями о выплатах в ходе партнёрства.', 'Acompanhe as etapas das aplicações, as datas importantes, os preços acordados e os registos de pagamentos durante a parceria.', 'Sigue las etapas de las aplicaciones, las fechas clave, los precios acordados y los registros de pago durante la colaboración.'],
    step3Meta: ['All the important details together', 'Усі важливі деталі разом', 'Все важные детали вместе', 'Todos os detalhes importantes juntos', 'Todos los detalles importantes juntos'],
    lifecycleEyebrow: ['CLARITY AT EVERY STAGE', 'ЗРОЗУМІЛО НА КОЖНОМУ ЕТАПІ', 'ПОНЯТНО НА КАЖДОМ ЭТАПЕ', 'CLAREZA EM CADA ETAPA', 'CLARIDAD EN CADA ETAPA'],
    lifecycleTitle: ['Know where things stand.', 'Завжди знайте поточний стан.', 'Всегда знайте текущий статус.', 'Saiba em que ponto está.', 'Conoce el estado de cada paso.'],
    lifecycleIntro: ['Account decisions and application progress have their own statuses. See the current stage and the history behind it.', 'Рішення щодо акаунта та робота з додатками мають окремі статуси. Переглядайте поточний етап і його історію.', 'Решения по аккаунту и работа с приложениями имеют отдельные статусы. Смотрите текущий этап и его историю.', 'As decisões sobre contas e o progresso das aplicações têm estados próprios. Consulte a etapa atual e o seu histórico.', 'Las decisiones sobre cuentas y el progreso de las aplicaciones tienen sus propios estados. Consulta la etapa actual y su historial.'],
    accountDecision: ['Account decision', 'Рішення щодо акаунта', 'Решение по аккаунту', 'Decisão sobre a conta', 'Decisión sobre la cuenta'],
    decisionNote: ['The team records the outcome. Where changes are needed, you can update your submission and resubmit it.', 'Команда фіксує результат. Якщо потрібні зміни, можна оновити заявку та надіслати її повторно.', 'Команда фиксирует результат. Если нужны изменения, можно обновить заявку и отправить её повторно.', 'A equipa regista o resultado. Se forem necessárias alterações, pode atualizar o envio e submetê-lo novamente.', 'El equipo registra el resultado. Si se necesitan cambios, puedes actualizar el envío y volver a presentarlo.'],
    applicationProgress: ['Application progress', 'Етапи роботи з додатком', 'Этапы работы с приложением', 'Progresso da aplicação', 'Progreso de la aplicación'],
    preparingText: ['Preparation and application details', 'Підготовка та дані додатка', 'Подготовка и данные приложения', 'Preparação e detalhes da aplicação', 'Preparación y datos de la aplicación'],
    moderationText: ['Submitted for store review', 'Надіслано на перевірку магазину', 'Отправлено на проверку магазина', 'Submetida à análise da loja', 'Enviada a revisión de la tienda'],
    liveText: ['Publication recorded in your workspace', 'Публікацію зафіксовано у просторі', 'Публикация зафиксирована в пространстве', 'Publicação registada no seu espaço', 'Publicación registrada en tu espacio'],
    statusNote: ['Review, publication, update and ban dates stay connected to each application.', 'Дати перевірки, публікації, оновлення та блокування зберігаються в записі кожного додатка.', 'Даты проверки, публикации, обновления и блокировки сохраняются в записи каждого приложения.', 'As datas de análise, publicação, atualização e bloqueio ficam associadas a cada aplicação.', 'Las fechas de revisión, publicación, actualización y suspensión quedan vinculadas a cada aplicación.'],
    featuresEyebrow: ['THE DETAILS, CONNECTED', 'УСІ ДЕТАЛІ ПОВ’ЯЗАНІ', 'ВСЕ ДЕТАЛИ СВЯЗАНЫ', 'OS DETALHES, LIGADOS', 'LOS DETALLES, CONECTADOS'],
    featuresTitle: ['Built around your partnership.', 'Усе для вашої співпраці.', 'Всё для вашего партнёрства.', 'Pensada para a sua parceria.', 'Pensada para tu colaboración.'],
    paymentTitle: ['Payments you can follow.', 'Прозорий облік виплат.', 'Понятный учёт выплат.', 'Pagamentos que pode acompanhar.', 'Pagos que puedes seguir.'],
    paymentText: ['See the agreed amount, payout method, scheduled and paid dates, and transaction reference in one payment record.', 'Узгоджена сума, спосіб виплати, запланована й фактична дати та номер транзакції — в одному записі.', 'Согласованная сумма, способ выплаты, плановая и фактическая даты и номер транзакции — в одной записи.', 'Consulte o montante acordado, o método, as datas previstas e efetivas e a referência da transação num único registo.', 'Consulta el importe acordado, el método de cobro, las fechas previstas y efectivas y la referencia de la transacción en un solo registro.'],
    paymentNote: ['Payment details and references stay linked to the agreed terms.', 'Деталі виплат і підтвердження зберігаються разом з узгодженими умовами.', 'Детали выплат и подтверждения сохраняются вместе с согласованными условиями.', 'Os detalhes e referências dos pagamentos ficam associados às condições acordadas.', 'Los detalles y referencias de pago quedan vinculados a las condiciones acordadas.'],
    datesTitle: ['The dates that matter.', 'Важливі дати поруч.', 'Важные даты под рукой.', 'As datas que importam.', 'Las fechas que importan.'],
    datesText: ['Review, publication, updates and bans: application milestones stay linked to the right console and appear in the calendar.', 'Перевірка, публікація, оновлення та блокування: події додатків пов’язані з відповідною консоллю й відображаються в календарі.', 'Проверка, публикация, обновления и блокировки: события приложений связаны с нужной консолью и отображаются в календаре.', 'Análise, publicação, atualizações e bloqueios: as etapas das aplicações ficam ligadas à consola certa e aparecem no calendário.', 'Revisión, publicación, actualizaciones y suspensiones: los hitos de cada aplicación están vinculados a su consola y aparecen en el calendario.'],
    historyTitle: ['A history you can return to.', 'Історія, до якої можна повернутися.', 'История, к которой можно вернуться.', 'Um histórico que pode consultar.', 'Un historial al que volver.'],
    historyText: ['Keep console details, supporting files, notes and activity together. Review the context before the next step.', 'Дані консолі, додані файли, нотатки та активність зберігаються разом. Переглядайте контекст перед наступним кроком.', 'Данные консоли, прикреплённые файлы, заметки и активность хранятся вместе. Смотрите контекст перед следующим шагом.', 'Mantenha os detalhes da consola, ficheiros, notas e atividade juntos. Reveja o contexto antes do próximo passo.', 'Reúne los datos de la consola, archivos, notas y actividad. Consulta el contexto antes del siguiente paso.'],
    accessTitle: ['A workspace for each side.', 'Свій простір для кожної сторони.', 'Своё пространство для каждой стороны.', 'Um espaço para cada lado.', 'Un espacio para cada parte.'],
    accessText: ['Clients follow their own partnership. The Aureon team manages reviews, client records, application stages and payment records.', 'Клієнти бачать власну співпрацю. Команда Aureon керує перевірками, даними клієнтів, етапами додатків і записами про виплати.', 'Клиенты видят своё партнёрство. Команда Aureon управляет проверками, данными клиентов, этапами приложений и записями о выплатах.', 'Os clientes acompanham a sua própria parceria. A equipa Aureon gere análises, registos de clientes, etapas das aplicações e pagamentos.', 'Los clientes siguen su propia colaboración. El equipo Aureon gestiona las revisiones, los datos de clientes, las etapas de las aplicaciones y los registros de pago.'],
    finalTitle: ['The next step is yours.', 'Наступний крок — за вами.', 'Следующий шаг — за вами.', 'O próximo passo é seu.', 'El siguiente paso es tuyo.'],
    finalText: ['Already a partner? Sign in. Getting started? Create an account or talk to our team about your console.', 'Уже співпрацюєте з нами? Увійдіть в акаунт. Тільки починаєте? Зареєструйтеся або обговоріть свою консоль із командою.', 'Уже работаете с нами? Войдите в аккаунт. Только начинаете? Зарегистрируйтесь или обсудите свою консоль с командой.', 'Já é parceiro? Inicie sessão. Está a começar? Crie uma conta ou fale com a nossa equipa sobre a sua consola.', '¿Ya colaboras con nosotros? Inicia sesión. ¿Estás empezando? Crea una cuenta o habla con nuestro equipo sobre tu consola.'],
    website: ['Visit website', 'На головний сайт', 'На основной сайт', 'Visitar o site', 'Visitar el sitio'],
    privacy: ['Privacy policy', 'Політика конфіденційності', 'Политика конфиденциальности', 'Política de privacidade', 'Política de privacidad'],
    footerNote: ['A clearer connection.', 'Співпраця стає зрозумілішою.', 'Партнёрство становится понятнее.', 'Uma ligação mais clara.', 'Una conexión más clara.'],
    title: ['Aureon Platform | Your Google Play Partnership Workspace', 'Aureon Platform | Робочий простір вашої співпраці', 'Aureon Platform | Рабочее пространство вашего партнёрства', 'Aureon Platform | O espaço da sua parceria Google Play', 'Aureon Platform | El espacio de tu colaboración Google Play'],
    description: ['Meet Aureon Platform: submit Google Play consoles for review and follow account decisions, applications, payment records and partnership milestones in one workspace.', 'Aureon Platform: надсилайте консолі Google Play на перевірку та слідкуйте за рішеннями, додатками, записами про виплати й етапами співпраці в одному просторі.', 'Aureon Platform: отправляйте консоли Google Play на проверку и следите за решениями, приложениями, записями о выплатах и этапами партнёрства в одном пространстве.', 'Conheça a Aureon Platform: envie consolas Google Play para análise e acompanhe decisões, aplicações, pagamentos e etapas da parceria num só espaço.', 'Conoce Aureon Platform: envía consolas Google Play a revisión y sigue las decisiones, aplicaciones, registros de pago y etapas de la colaboración en un solo espacio.']
  };
  const previewRows = {
    eyebrow: [['YOUR PARTNERSHIP', 'ВАША СПІВПРАЦЯ', 'ВАШЕ ПАРТНЁРСТВО', 'A SUA PARCERIA', 'TU COLABORACIÓN'], ['AUREON WORKSPACE', 'РОБОЧИЙ ПРОСТІР AUREON', 'РАБОЧЕЕ ПРОСТРАНСТВО AUREON', 'ESPAÇO AUREON', 'ESPACIO AUREON']],
    heading: [['Everything in its place.', 'Усе на своєму місці.', 'Всё на своём месте.', 'Tudo no seu lugar.', 'Cada cosa en su lugar.'], ['The next review, in focus.', 'Наступна перевірка — у фокусі.', 'Следующая проверка — в фокусе.', 'A próxima análise, em foco.', 'La próxima revisión, en foco.']],
    summary1: [['Consoles & decisions', 'Консолі та рішення', 'Консоли и решения', 'Consolas e decisões', 'Consolas y decisiones'], ['Review queue', 'Черга перевірок', 'Очередь проверок', 'Fila de análise', 'Cola de revisión']],
    listTitle: [['Your consoles', 'Ваші консолі', 'Ваши консоли', 'As suas consolas', 'Tus consolas'], ['Console review queue', 'Консолі на перевірці', 'Консоли на проверке', 'Consolas para análise', 'Consolas en revisión']],
    detailKicker: [['CONSOLE 01', 'КОНСОЛЬ 01', 'КОНСОЛЬ 01', 'CONSOLA 01', 'CONSOLA 01'], ['TEAM REVIEW', 'ПЕРЕВІРКА КОМАНДОЮ', 'ПРОВЕРКА КОМАНДОЙ', 'ANÁLISE DA EQUIPA', 'REVISIÓN DEL EQUIPO']],
    detailTitle: [['Review in progress', 'Перевірка триває', 'Проверка идёт', 'Análise em curso', 'Revisión en curso'], ['The context, together.', 'Увесь контекст разом.', 'Весь контекст вместе.', 'Todo o contexto junto.', 'Todo el contexto junto.']],
    detailText: [['Your submission and the team’s decision stay together.', 'Ваша заявка та рішення команди зберігаються разом.', 'Ваша заявка и решение команды хранятся вместе.', 'O seu envio e a decisão da equipa ficam juntos.', 'Tu envío y la decisión del equipo, en un mismo lugar.'], ['Review details and supporting files before recording the outcome.', 'Перевірте дані та додані файли перед тим, як зафіксувати рішення.', 'Проверьте данные и прикреплённые файлы перед фиксацией решения.', 'Consulte os detalhes e ficheiros antes de registar o resultado.', 'Consulta los datos y archivos antes de registrar el resultado.']],
    caption: [['For clients: submit consoles and follow your own records, applications and payments.', 'Для клієнтів: надсилайте консолі та слідкуйте за власними заявками, додатками й виплатами.', 'Для клиентов: отправляйте консоли и следите за своими заявками, приложениями и выплатами.', 'Para clientes: envie consolas e acompanhe os seus registos, aplicações e pagamentos.', 'Para clientes: envía consolas y sigue tus propios registros, aplicaciones y pagos.'], ['For the Aureon team: review submissions, manage client records and keep partnership details up to date.', 'Для команди Aureon: перевіряйте заявки, керуйте даними клієнтів і оновлюйте деталі співпраці.', 'Для команды Aureon: проверяйте заявки, управляйте данными клиентов и обновляйте детали партнёрства.', 'Para a equipa Aureon: analise envios, gira registos de clientes e mantenha os detalhes da parceria atualizados.', 'Para el equipo Aureon: revisa envíos, gestiona datos de clientes y mantén actualizados los detalles de la colaboración.']]
  };
  const root = document.documentElement;
  const languageToggle = document.querySelector('.px-language-toggle');
  const languageList = document.querySelector('.px-language-list');
  const languageButtons = [...document.querySelectorAll('[data-px-lang]')];
  const menuToggle = document.querySelector('.px-menu-toggle');
  const mobileNav = document.querySelector('.px-mobile-nav');
  const viewButtons = [...document.querySelectorAll('[data-px-view]')];
  const preview = document.querySelector('#px-workspace-preview');
  const product = document.querySelector('.px-product');
  let language = 'en';
  let view = 'client';
  let animationTimer = 0;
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
  function renderPreview(animate = false) {
    const index = view === 'team' ? 1 : 0;
    document.querySelectorAll('[data-px-dynamic]').forEach(node => {
      const key = node.dataset.pxDynamic;
      const statusKeys = {status1: 'accountReview', status2: index ? 'accountApproved' : 'appLive', status3: index ? 'accountReview' : 'appPreparing'};
      node.textContent = statusKeys[key] ? t(statusKeys[key]) : previewRows[key]?.[index]?.[languages.indexOf(language)] ?? '';
      if (statusKeys[key]) {
        node.classList.toggle('px-status-review', statusKeys[key] === 'accountReview');
        node.classList.toggle('px-status-live', ['accountApproved', 'appLive'].includes(statusKeys[key]));
      }
    });
    document.querySelectorAll('.px-team-only').forEach(node => { node.hidden = !index; });
    document.querySelector('.px-product-profile strong').textContent = t(index ? 'teamAccount' : 'partnerAccount');
    viewButtons.forEach(button => {
      const active = button.dataset.pxView === view;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    });
    preview.setAttribute('aria-labelledby', index ? 'px-team-tab' : 'px-client-tab');
    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      product.removeAttribute('data-switching');
      window.clearTimeout(animationTimer);
      requestAnimationFrame(() => { product.setAttribute('data-switching', ''); });
      animationTimer = window.setTimeout(() => product.removeAttribute('data-switching'), 300);
    }
  }
  function applyLanguage(next, persist = false) {
    language = languages.includes(next) ? next : 'en';
    root.lang = language;
    document.querySelectorAll('[data-px]').forEach(node => { node.textContent = t(node.dataset.px); });
    document.querySelectorAll('[data-px-aria]').forEach(node => { node.setAttribute('aria-label', t(node.dataset.pxAria)); });
    document.querySelector('[data-px-language-label]').textContent = language === 'uk' ? 'UA' : language.toUpperCase();
    languageButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.pxLang === language)));
    document.title = t('title');
    document.querySelector('meta[name="description"]').setAttribute('content', t('description'));
    document.querySelector('meta[property="og:title"]').setAttribute('content', t('title'));
    document.querySelector('meta[property="og:description"]').setAttribute('content', t('description'));
    menuToggle.setAttribute('aria-label', t(mobileNav.hidden ? 'menuOpen' : 'menuClose'));
    renderPreview();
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
  viewButtons.forEach(button => {
    button.addEventListener('click', () => { if (view !== button.dataset.pxView) { view = button.dataset.pxView; renderPreview(true); } });
    button.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? viewButtons[0] : event.key === 'End' ? viewButtons[1] : viewButtons[view === 'client' ? 1 : 0];
      view = next.dataset.pxView;
      renderPreview(true);
      next.focus();
    });
  });
  const desktop = window.matchMedia('(min-width: 881px)');
  desktop.addEventListener('change', event => { if (event.matches) setMobileMenu(false); });
  window.addEventListener('storage', event => { if (event.key === 'aureon_lang' || event.key === null) applyLanguage(readLanguage()); });
  window.addEventListener('pageshow', () => applyLanguage(readLanguage()));
  document.querySelectorAll('[data-px-year]').forEach(node => { node.textContent = String(new Date().getFullYear()); });
  applyLanguage(readLanguage());
  if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add('px-revealed'); observer.unobserve(entry.target); }
    }), {threshold: .08, rootMargin: '0px 0px -10px 0px'});
    document.body.classList.add('px-motion');
    document.querySelectorAll('[data-px-reveal]').forEach(node => observer.observe(node));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') document.querySelectorAll('[data-px-reveal]').forEach(node => { if (node.getBoundingClientRect().top < window.innerHeight) node.classList.add('px-revealed'); }); });
  }
})();
