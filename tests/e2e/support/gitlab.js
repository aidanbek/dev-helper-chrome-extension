// Фейковый GitLab на gitlab.example.com: минимальная разметка страницы MR с теми селекторами,
// на которые опирается features/merge-requests/content.js. Запросы к сайту перехватывает Playwright.
const HOST = 'gitlab.example.com';
const ORIGIN = 'https://' + HOST;
const PROJECT = 'group/project';

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function labelLink(label) {
  return '<a class="gl-label-link" href="/' + PROJECT + '/-/merge_requests?label_name[]=' + encodeURIComponent(label) + '">' +
    escapeHtml(label) + '</a>';
}

function mrUrl(iid = 12) {
  return ORIGIN + '/' + PROJECT + '/-/merge_requests/' + iid;
}

function draftNote({ id, text }) {
  return `<div class="diff-grid-drafts"><ul class="notes draft-notes"><li id="note_${id}" class="note draft-note" data-testid="draft-note">
    <div class="timeline-content"><div class="note-header">
      <div class="note-header-info">jdoe <span class="gl-badge">Pending</span></div>
      <div class="note-actions"><button type="button" class="js-note-edit">Edit</button></div>
    </div>
    <div class="timeline-discussion-body"><div class="note-text">${escapeHtml(text)}</div></div></div>
  </li></ul></div>`;
}

function reviewButton(count) {
  return `<div data-testid="review-drawer-toggle"><button type="button" class="btn gl-button" data-testid="review-drawer-toggle">
    Your review ${count ? '<span data-testid="reviewer-drawer-drafts-count-badge">' + count + '</span>' : ''}
  </button></div>`;
}

function draftNotesBlock(notes) {
  return notes ? '<style>.draft-note, .timeline-content { border: 1px solid orange; background: orange; }</style>' +
    reviewButton(notes.length) + '<div id="draft-notes">' + notes.map(draftNote).join('') + '</div>' : '';
}

function reviewPanel(iid, drafts) {
  if (!drafts.length) return '';
  const items = drafts.map(({ id, text, path = 'app/a.php' }) => `
    <div class="pending-review-item" data-id="${id}">
      <div class="review-comment-icon"></div>
      <div class="draft-body">
        <button type="button" class="btn btn-link gl-button" data-testid="preview-item-header">
          <span class="gl-button-text"><span class="gl-truncate">${escapeHtml(path)}</span> :<span>42</span></span>
        </button>
        <p>${escapeHtml(text)}</p>
      </div>
    </div>`).join('');
  return `<style>
    .merge-request-review-drawer { width: 400px; overflow-x: hidden; }
    .pending-review-item { position: relative; display: flex; gap: 8px; }
    .review-comment-icon { width: 24px; height: 24px; }
    .draft-body { display: flex; flex-direction: column; }
    .draft-body .gl-button { display: inline-flex; padding: 0; white-space: nowrap; }
    .draft-body .gl-button-text, .gl-truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .draft-body p { overflow-wrap: anywhere; }
  </style>
  <div class="merge-request-review-drawer">${items}</div>
  <div id="diffs" class="tab-pane">
    <div style="height: 6000px"></div>
    <div id="far-file"></div>
    <div style="height: 6000px"></div>
  </div>
  <script>
    const renderNotes = (path) => {
      document.querySelector('#far-file').innerHTML = store.drafts.filter((draft) => draft.file_path === path)
        .map(({ id }) => '<div class="draft-note-component"><div id="note_' + id + '">draft</div></div>').join('');
    };
    const diffs = {
      diffFiles: [],
      viewDiffsFileByFile: false,
      scrollToFile({ path }) {
        document.body.dataset.scrolledTo = path;
        setTimeout(() => history.replaceState(null, '', '#file-hash'));
        setTimeout(() => renderNotes(path), 300);
      }
    };
    const loadFiles = () => { diffs.diffFiles = store.drafts.map(({ file_path }) => ({ file_path })); };
    const store = {
      drafts: ${JSON.stringify(drafts)},
      async deleteDraft(draft) {
        const response = await fetch('/${PROJECT}/-/merge_requests/${iid}/drafts/' + draft.id, { method: 'DELETE' });
        if (!response.ok) return;
        store.drafts = store.drafts.filter(({ id }) => id !== draft.id);
        document.querySelector('.pending-review-item[data-id="' + draft.id + '"]').remove();
      }
    };
    const $pinia = { _s: new Map([['batchComments', store], ['legacyDiffs', diffs]]) };
    for (const item of document.querySelectorAll('.pending-review-item')) {
      item.__vue__ = { $pinia, draft: store.drafts.find(({ id }) => String(id) === item.dataset.id) };
      item.querySelector('[data-testid="preview-item-header"]').addEventListener('click', () => {
        const note = document.querySelector('#diffs #note_' + item.dataset.id);
        location.hash = 'note_' + item.dataset.id;
        if (note) note.scrollIntoView();
      });
    }
    loadFiles();
  </script>`;
}

// approvals — сколько аватарок в блоке апрувов, unresolved — нерешённых тредов
// labels — метки в сайдбаре (ссылки на список MR с фильтром, как у GitLab), descriptionLabels — такие же ссылки в описании
function mrPage({
  iid = 12, title, author = 'jdoe', source, target = 'develop', approvals = 0, unresolved = 0, labels = [], descriptionLabels = [], drafts = [],
  draftNotes = null
}) {
  const avatars = Array.from({ length: approvals }, (_, i) =>
    '<a href="/approver' + i + '"><img class="avatar" alt=""></a>').join('');
  return `<!doctype html>
<html>
<head><meta charset="utf-8">
<!-- Из стилей GitLab — только размер иконок: без него SVG кнопок и модалок растягиваются -->
<style>.s16 { width: 16px; height: 16px; }</style>
<title>${escapeHtml(title)} (!${iid}) · Merge requests · Group / Project · GitLab</title></head>
<body>
  <div class="merge-request-details">
    <h1 data-testid="title-content">${escapeHtml(title)}</h1>
    <div class="merge-request-author-container">
      <a class="author-link" data-testid="author-link" data-username="${escapeHtml(author)}" href="/${escapeHtml(author)}">
        <span class="author">${escapeHtml(author)}</span>
      </a>
      requested to merge
      <span class="ref-container" data-testid="source-branch">${escapeHtml(source)}</span>
      into
      <span class="ref-container" data-testid="target-branch">${escapeHtml(target)}</span>
    </div>
    <div class="merge-request-tabs-container"><a href="#">Overview</a> <a href="#">Changes</a></div>
    <div data-testid="approvals-summary-content">${avatars}</div>
    <div data-testid="discussions-counter-text">${unresolved}</div>
    <div class="description">${descriptionLabels.map(labelLink).join('')}</div>
    <aside>${labels.map(labelLink).join('')}</aside>
    <div class="mr-widget">
      <button type="button" class="btn" data-testid="merge-button" onclick="document.body.dataset.merged = 'yes'">Merge</button>
    </div>
  </div>
  ${draftNotesBlock(draftNotes)}
  ${reviewPanel(iid, drafts)}
</body>
</html>`;
}

function mrListPage({ username = 'jdoe' } = {}) {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Merge requests</title>
<script>window.gon = {}; ${username ? 'gon.current_username=' + JSON.stringify(username) + ';' : ''}</script></head>
<body>
  <div class="issuable-list-container">
    <div class="vue-filtered-search-bar-container"><input type="text"></div>
    <ul class="issuable-list"></ul>
  </div>
</body>
</html>`;
}

// Файлы MR для diffs_metadata.json: изменённый, новый, удалённый и переименованный
const DIFF_FILES = [
  { old_path: 'app/a.php', new_path: 'app/a.php', new_file: false, deleted_file: false, added_lines: 10, removed_lines: 4 },
  { old_path: 'app/b.php', new_path: 'app/b.php', new_file: true, deleted_file: false, added_lines: 30, removed_lines: 0 },
  { old_path: 'app/c.php', new_path: 'app/c.php', new_file: false, deleted_file: true, added_lines: 0, removed_lines: 12 },
  { old_path: 'app/d.php', new_path: 'app/e.php', new_file: false, deleted_file: false, renamed_file: true, added_lines: 1, removed_lines: 1 }
];

// realSize — как в урезанном большом MR: «1000+»
function diffsMetadata(files, realSize = String(files.length)) {
  return {
    real_size: realSize,
    added_lines: files.reduce((sum, f) => sum + f.added_lines, 0),
    removed_lines: files.reduce((sum, f) => sum + f.removed_lines, 0),
    diff_files: files
  };
}

// Подменяет GitLab в контексте. mr — параметры страницы MR (см. mrPage), conflicts — ответ widget.json,
// diffFiles и realSize — diffs_metadata.json (diffsStatus — код ошибки вместо него), apiLabels — метки MR в ответе API
async function fakeGitlab(context, { conflicts = false, diffFiles = DIFF_FILES, realSize, diffsStatus = 200, apiLabels = [], draftStatus = 200, list = {}, ...mr }) {
  const pagePath = new URL(mrUrl(mr.iid)).pathname;
  const apiPath = '/api/v4/projects/' + encodeURIComponent(PROJECT) + '/merge_requests/' + (mr.iid || 12);
  await context.route(ORIGIN + '/**', (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === pagePath + '/widget.json') {
      return route.fulfill({ json: { has_conflicts: conflicts } });
    }
    if (pathname.startsWith(pagePath + '/drafts/')) {
      return route.fulfill({ status: draftStatus, body: '' });
    }
    if (pathname === apiPath) {
      return route.fulfill({ json: { iid: mr.iid || 12, labels: apiLabels } });
    }
    if (pathname === pagePath + '/diffs_metadata.json') {
      if (diffsStatus !== 200) return route.fulfill({ status: diffsStatus, body: 'error' });
      return route.fulfill({ json: diffsMetadata(diffFiles, realSize) });
    }
    if (pathname === '/' + PROJECT + '/-/merge_requests') {
      return route.fulfill({ contentType: 'text/html', body: mrListPage(list) });
    }
    if (pathname === pagePath) {
      return route.fulfill({ contentType: 'text/html', body: mrPage(mr) });
    }
    return route.fulfill({ status: 404, body: 'not found' });
  });
  return mrUrl(mr.iid);
}

module.exports = { HOST, ORIGIN, PROJECT, draftNote, mrUrl, mrPage, fakeGitlab };
