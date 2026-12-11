(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = DevHelper.mergeRequests;
  const log = DevHelper.log;

  // ---------- список merge requests ----------

  // Иконка-кнопка как у «Copy branch name» в шапке MR
  function buildRowButton(link, title, url) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gl-button btn btn-icon btn-sm btn-default btn-default-tertiary ' + MR.ROW_BTN_CLASS + ' has-tooltip';
    btn.dataset.glmrhUrl = url;
    btn._glmrhLink = link;
    btn.setAttribute('data-container', 'body');
    btn.appendChild(MR.buildIcon(MR.ICON_COPY));
    MR.trackHover(btn);
    MR.setBlocked(btn, MR.blockReason(title));
    MR.renderButton(btn);
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      MR.handleCopy(btn, event, title, url);
    });
    return btn;
  }

  function mountListButtons() {
    if (MR.isMrPage()) return;

    const links = document.querySelectorAll('a[href*="/-/merge_requests/"]');
    let added = 0;

    for (const link of links) {
      const href = link.getAttribute('href') || '';
      if (!MR.MR_LINK_RE.test(href)) continue;

      const row = link.closest('[data-testid="merge-request"], li, .issuable-info-container');
      const existing = row
        ? row.querySelector('.' + MR.ROW_BTN_CLASS)
        : link.nextElementSibling && link.nextElementSibling.classList.contains(MR.ROW_BTN_CLASS)
          ? link.nextElementSibling
          : null;

      if (!MR.isOwnMr(MR.getRowAuthorUsername(row))) {
        if (existing) existing.remove();
        continue;
      }
      if (existing) {
        // В строке бывает несколько ссылок на MR (например, счётчик комментариев) — статус берём по названию
        if (existing._glmrhLink === link) MR.setBlocked(existing, MR.blockReason(link.textContent));
        continue;
      }

      const title = MR.cleanTitle(link.textContent);
      if (!title) continue;

      // link.href уже абсолютный; отрезаем хвост вида /diffs, #note_1, ?tab=
      const url = link.href.replace(/(\/-\/merge_requests\/\d+).*$/, '$1');
      link.insertAdjacentElement('afterend', buildRowButton(link, title, url));
      added++;
    }

    if (added) log('кнопок в списке добавлено:', added);
  }

  function unmountListButtons() {
    document.querySelectorAll('.' + MR.ROW_BTN_CLASS).forEach((btn) => btn.remove());
  }

  Object.assign(MR, {
    mountListButtons,
    unmountListButtons
  });
})();
