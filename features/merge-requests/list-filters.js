(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  const MR = DevHelper.mergeRequests;

  const FILTERS_ID = 'glmrh-list-filters';
  const LIST_PATH_RE = /\/-\/merge_requests\/?$|^\/dashboard\/merge_requests(?:\/search)?\/?$/;
  const SEARCH_BAR = '.issuable-list-container .vue-filtered-search-bar-container';
  const PAGE_PARAMS = ['page', 'page_after', 'page_before', 'first_page_size', 'last_page_size'];
  const GON_USERNAME_RE = /gon\.current_username\s*=\s*("(?:[^"\\]|\\.)*")/;

  let gonUsername = '';

  function currentUsername() {
    if (!gonUsername) {
      for (const script of document.scripts) {
        const match = !script.src && script.textContent.match(GON_USERNAME_RE);
        if (!match) continue;
        gonUsername = JSON.parse(match[1]);
        break;
      }
    }
    return gonUsername || MR.myUsernames[0] || '';
  }

  function buildFilter(label, title, param, value) {
    const url = new URL(location.href);
    const values = url.searchParams.getAll(param);
    const active = values.length === 1 && values[0].toLowerCase() === value.toLowerCase();
    for (const name of [param, ...PAGE_PARAMS]) url.searchParams.delete(name);
    if (!active) url.searchParams.set(param, value);

    const link = document.createElement('a');
    link.className = 'glmrh-list-filter';
    link.href = url.href;
    link.title = active ? 'Снять фильтр' : title;
    link.setAttribute('role', 'switch');
    link.setAttribute('aria-checked', String(active));
    link.addEventListener('keydown', (event) => {
      if (event.key !== ' ') return;
      event.preventDefault();
      link.click();
    });
    const track = document.createElement('span');
    track.className = 'glmrh-list-filter-track';
    const text = document.createElement('span');
    text.textContent = label;
    link.append(track, text);
    return link;
  }

  function buildFilters(username) {
    const block = document.createElement('div');
    block.id = FILTERS_ID;
    if (username) {
      block.append(
        buildFilter('Мои MR', 'Только MR, где автор — ' + username, 'author_username', username),
        buildFilter('Без моих апрувов', 'Только MR, которые ' + username + ' ещё не апрувнул(а)', 'not[approved_by_usernames][]', username)
      );
    }
    block.append(buildFilter('Убрать черновики', 'Скрыть MR в статусе Draft', 'draft', 'no'));
    return block;
  }

  function mountListFilters() {
    const bar = LIST_PATH_RE.test(location.pathname) && document.querySelector(SEARCH_BAR);
    if (!bar) {
      unmountListFilters();
      return;
    }

    const username = currentUsername();
    const key = username + ' ' + location.href;
    const existing = document.getElementById(FILTERS_ID);
    if (existing && existing.dataset.key === key && existing.previousElementSibling === bar) return;

    unmountListFilters();
    const block = buildFilters(username);
    block.dataset.key = key;
    bar.insertAdjacentElement('afterend', block);
  }

  function unmountListFilters() {
    const block = document.getElementById(FILTERS_ID);
    if (block) block.remove();
  }

  Object.assign(MR, {
    mountListFilters,
    unmountListFilters
  });
})();
