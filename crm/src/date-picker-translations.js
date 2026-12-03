const entries = [
  ['Choose a date', 'Виберіть дату', 'Выберите дату', 'Seleccionar una fecha'],
  ['Previous month', 'Попередній місяць', 'Предыдущий месяц', 'Mes anterior'],
  ['Next month', 'Наступний місяць', 'Следующий месяц', 'Mes siguiente'],
  ['Previous year', 'Попередній рік', 'Предыдущий год', 'Año anterior'],
  ['Next year', 'Наступний рік', 'Следующий год', 'Año siguiente'],
  ['Previous years', 'Попередні роки', 'Предыдущие годы', 'Años anteriores'],
  ['Next years', 'Наступні роки', 'Следующие годы', 'Años siguientes'],
  ['Choose month and year', 'Виберіть місяць і рік', 'Выберите месяц и год', 'Seleccionar mes y año'],
  ['Return to calendar', 'Повернутися до календаря', 'Вернуться к календарю', 'Volver al calendario'],
  ['Today', 'Сьогодні', 'Сегодня', 'Hoy'],
  ['Clear date', 'Очистити дату', 'Очистить дату', 'Borrar fecha'],
  ['Arrows move dates; Page Up/Down changes month; Shift changes year. Ctrl+Up chooses a year. T selects today; Enter confirms.', 'Стрілки змінюють дату, Page Up/Down — місяць, із Shift — рік. Ctrl+Up відкриває вибір року. T вибирає сьогодні, Enter підтверджує.', 'Стрелки меняют дату, Page Up/Down — месяц, с Shift — год. Ctrl+Up открывает выбор года. T выбирает сегодня, Enter подтверждает.', 'Las flechas cambian la fecha; Page Up/Down cambia el mes; con Mayús, el año. Ctrl+flecha arriba permite elegir un año. T selecciona hoy; Intro confirma.']
];
export const datePickerTranslations = {
  uk: Object.fromEntries(entries.map(([source, uk]) => [source, uk])),
  ru: Object.fromEntries(entries.map(([source, , ru]) => [source, ru])),
  es: Object.fromEntries(entries.map(([source, , , es]) => [source, es]))
};
