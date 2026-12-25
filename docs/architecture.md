# Устройство расширения

Сборщика нет: каждый файл — обычный скрипт (IIFE), общий код и фичи общаются через глобальный `DevHelper`.
Порядок подключения задают списки файлов: `importScripts` в `background.js`, `<script>` в `options/options.html`
и `popup/popup.html`, `content.js` в описании фичи.

## Реестр фич

`common/core.js` — `DevHelper.registerFeature(definition)`. Фича описывается частями, повторная регистрация
дополняет описание:

- `features/<slug>/feature.js` — метаданные, `defaults`, `content`; подключается во всех контекстах;
- `features/<slug>/options.js` — секция страницы настроек (`options: { init, load, collect }`);
- `features/<slug>/options.html` — разметка секции, поля с `data-field` загружаются и собираются автоматически.

Настройки хранятся в `chrome.storage.sync` отдельными ключами `<id фичи>.<настройка>` (`common/storage.js`).

**Группа** — запись реестра с `kind: 'group'` (`features/jira/feature.js`): общие настройки нескольких фич.
Своего content script и переключателя «Включено» у неё нет; на странице настроек — свой раздел, в экспорте —
как обычная фича. Фича с `content.hostsFrom: '<id группы>'` берёт сайты из группы: блока «Сайты» у неё нет,
background регистрирует её content script на хостах группы, а общие настройки она читает через `use`.

## Content scripts

Background регистрирует content script фичи только на хостах из её настройки `hosts`, к которым выдан доступ.
Файлы скрипта — `DevHelper.sites.scriptsFor(feature)`: сначала базовые `common/core.js`, `common/text.js`,
`common/storage.js`, `common/content.js`, затем `content.js` из описания фичи. Базовые файлы в описании
не перечисляются.

Жизненный цикл скрипта — `DevHelper.mountFeature` (`common/content.js`):

```js
const { sync } = DevHelper.mountFeature({
  feature,
  use: { jira: { excludedLabels: '' } },
  onSettings(settings, changes, initial) {},
  onUse(featureId, values, changes, initial) {},
  render() {}
});
```

- загружает настройки фичи и вызывает `onSettings` с полными настройками; при изменении — с полными
  настройками и только изменёнными значениями (`initial = false`);
- `use` — настройки других фич и групп с умолчаниями: загружаются и отслеживаются только перечисленные,
  `onUse` получает их полностью и только изменённые (`initial` — первая загрузка);
- `render` вызывается не чаще раза за кадр (`requestAnimationFrame`) после загрузки, изменения настроек,
  вызова `sync` и любой мутации DOM (`MutationObserver` на `document.documentElement`, `observe: false` — без него);
- `render` должен писать в DOM только при изменении, иначе мутация снова вызовет `render`.

До загрузки настроек `render` ничего не вставляет: у выключенной фичи не мелькают кнопки.

## Service worker

`background.js` подключает общие файлы и `feature.js` всех фич, затем — файлы из поля `background` описаний фич
(`background: ['common/redirects.js', 'features/redirects/background.js']`, без повторов). Фоновый файл фичи
сам подписывается на события Chrome (`onInstalled`, `onStartup`, `storage.onChanged`, сообщения).

Команды из `manifest.commands`: фича забирает свою через `DevHelper.onCommand(command, handler(tab))`,
остальные background пересылает во вкладку сообщением `{ type: 'command', command }`.

В корневом `background.js` остаются регистрация content scripts и пересылка команд.

## Merge requests

Content script фичи разбит по блокам, общее — в пространстве имён `DevHelper.mergeRequests` (`MR`):

| Файл | Что внутри |
|---|---|
| `page.js` | адрес, название, ветка и автор MR, правила по проектам, шаблон текста, иконки; создаёт `MR` |
| `review-button.js` | кнопка «Отправить на ревью»: название, блокировки, копирование |
| `jira-button.js` | кнопка «Открыть задачу в Jira» |
| `stage.js` | апрув, кнопка «Создать MR на stage», переходы из Jira («Залить на stage», «Pipeline ветки») |
| `conflicts.js` | предупреждение о конфликтах |
| `size.js` | размер MR |
| `actions.js` | блок кнопок в шапке MR: `mount` / `unmount` |
| `list.js` | кнопки в списках MR |
| `list-filters.js` | быстрые фильтры над списком MR: ссылки с параметрами поиска GitLab |
| `comment-prefixes.js` | кнопки префиксов в форме комментария |
| `drafts.js` | черновики в панели «Submit your review»: кнопка удаления, переход к комментарию |
| `draft-collapse.js` | черновики в диффе и тредах: сворачивание по одному, скрытие всех сразу |
| `merge-confirm.js` | подтверждение мержа в защищённую ветку |
| `content.js` | жизненный цикл (`mountFeature`), настройки, горячая клавиша |

Файлы подключаются в этом порядке. Каждый в конце публикует свои функции и константы через
`Object.assign(MR, { … })`; чужие вызывает как `MR.имя()` — во время работы, а не при загрузке файла.
Общее изменяемое состояние (`settings`, `enabled`, `myUsernames`, …) живёт прямо в `MR`.

### Удаление черновика

В разметке панели нет id черновика, а порядок строк GitLab не гарантирует, поэтому сопоставлять строки с ответом API
нельзя. Точный черновик знает только Vue-компонент строки, но из content script (isolated world) он не виден:

1. `drafts.js` помечает строку `data-glmrh-draft="<uuid>"` и шлёт `{ type: 'mergeRequests.deleteDraft', token }`.
2. `background.js` фичи выполняет функцию в `world: 'MAIN'` (`chrome.scripting.executeScript`).
3. Она берёт `draft` из `__vue__` строки и вызывает `deleteDraft(draft)` хранилища Pinia `batchComments`.
4. Ответ: `deleted`, `failed` (черновик остался в хранилище) или `unsupported` (данных нет — ничего не удаляется).

### Сворачивание черновиков

`draft-collapse.js` ставит на `.draft-note` атрибут `data-glmrh-draft-collapsed`, тело скрывает CSS. Атрибут, а не класс:
классы этого элемента Vue перезаписывает при правке черновика. Виртуальный скролл удаляет и создаёт черновики заново,
поэтому состояние хранится в памяти, а не в DOM: множество id свёрнутых и общий флаг `hidden`. Флаг ставит `data-glmrh-drafts-hidden` на `<html>`,
черновики и их строки в диффе прячет CSS. Клик по черновику в панели ревью снимает флаг в фазе capture, до перехода GitLab.
Черновик с классом `is-editing` не скрывается.

Нейтральный цвет задаёт только CSS — для черновиков, в которых есть кнопка `.glmrh-draft-toggle`, поэтому он пропадает
вместе с ней при выключении настройки. Подсветку `:target` у `.timeline-content` не перекрываем.

### Переход к черновику

`scrollToDraft` GitLab ищет `#note_<id>` в DOM, а виртуальный скролл не держит там далёкие файлы: без элемента
меняется только адрес. По клику на заголовок черновика `drafts.js` шлёт `mergeRequests.revealDraft`
(метка строки — `data-glmrh-draft-reveal`), а `background.js` в `world: 'MAIN'`:

1. Выходит, если комментарий уже в DOM (`native`), не из диффа (`not-diff`) или относится к старой версии MR
   (`outdated`: GitLab сам открывает нужный коммит).
2. Ждёт файл в `diffFiles` хранилища `legacyDiffs` и вызывает его `scrollToFile({ path })`. В режиме «по одному файлу»
   файл открывает сам GitLab, остаётся только дождаться комментария.
3. Когда `#note_<id>` появился, возвращает его в адрес и прокручивает к нему, пока положение не устоится:
   высота файлов меняется по мере отрисовки.

Действие пользователя (колесо, касание, клик, клавиша) прерывает ожидание — `cancelled`, предел — 15 секунд (`timeout`).

## Списки на странице настроек

`DevHelper.listEditor(container, options)` (`options/list-editor.js`) — строки из полей и кнопки «✕»:

```js
const editor = DevHelper.listEditor(root.querySelector('[data-rules="topics"]'), {
  columns: [
    { key: 'project', placeholder: 'group/project' },
    { key: 'url', type: 'url', spellcheck: false, className: 'url' },
    { key: 'color', render: (column, value) => ({ nodes: [/* элементы */], read: () => value }) }
  ],
  rowClass: 'row',
  removeTitle: 'Удалить правило',
  keep: (item) => item.project && item.url,
  onRow: (cells, row) => {},
  onChange: () => {}
});
editor.set(items);
editor.add();
editor.values();
```

- колонка по умолчанию — `<input>` с классом `className` (или `key`), значение читается с `trim`;
- `render(column, value)` — своя ячейка: `{ nodes, read }` и любые поля для `onRow`;
- `set` пустым списком оставляет одну пустую строку;
- `values` отбрасывает строки, не прошедшие `keep`;
- `onRow` вызывается при создании строки и на `input` / `change` в ней, `onChange` — на `input` и удаление строки.
