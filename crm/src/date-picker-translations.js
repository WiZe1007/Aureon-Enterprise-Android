const entries = [
  ['Choose a date', 'Виберіть дату', 'Выберите дату'],
  ['Previous month', 'Попередній місяць', 'Предыдущий месяц'],
  ['Next month', 'Наступний місяць', 'Следующий месяц'],
  ['Previous year', 'Попередній рік', 'Предыдущий год'],
  ['Next year', 'Наступний рік', 'Следующий год'],
  ['Previous years', 'Попередні роки', 'Предыдущие годы'],
  ['Next years', 'Наступні роки', 'Следующие годы'],
  ['Choose month and year', 'Виберіть місяць і рік', 'Выберите месяц и год'],
  ['Return to calendar', 'Повернутися до календаря', 'Вернуться к календарю'],
  ['Today', 'Сьогодні', 'Сегодня'],
  ['Clear date', 'Очистити дату', 'Очистить дату'],
  ['Arrows move dates; Page Up/Down changes month; Shift changes year. Ctrl+Up chooses a year. T selects today; Enter confirms.', 'Стрілки змінюють дату, Page Up/Down — місяць, із Shift — рік. Ctrl+Up відкриває вибір року. T вибирає сьогодні, Enter підтверджує.', 'Стрелки меняют дату, Page Up/Down — месяц, с Shift — год. Ctrl+Up открывает выбор года. T выбирает сегодня, Enter подтверждает.']
];
export const datePickerTranslations = {
  uk: Object.fromEntries(entries.map(([source, uk]) => [source, uk])),
  ru: Object.fromEntries(entries.map(([source, , ru]) => [source, ru]))
};
