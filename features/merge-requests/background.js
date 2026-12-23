(() => {
  'use strict';

  async function deleteDraftInPage(token) {
    const item = document.querySelector('[data-glmrh-draft="' + token + '"]');
    const component = item && item.__vue__;
    const draft = component && component.draft;
    const stores = component && component.$pinia && component.$pinia._s;
    const store = stores && stores.get('batchComments');
    if (!draft || !store || !Array.isArray(store.drafts) || typeof store.deleteDraft !== 'function') return 'unsupported';

    const exists = () => store.drafts.some(({ id }) => id === draft.id);
    if (!exists()) return 'unsupported';
    try {
      await store.deleteDraft(draft);
    } catch (e) {
      return 'failed';
    }
    return exists() ? 'failed' : 'deleted';
  }

  async function revealDraftInPage(token) {
    const item = document.querySelector('[data-glmrh-draft-reveal="' + token + '"]');
    const component = item && item.__vue__;
    const draft = component && component.draft;
    const stores = component && component.$pinia && component.$pinia._s;
    const diffs = stores && stores.get('legacyDiffs');
    if (!draft || !diffs || !Array.isArray(diffs.diffFiles) || typeof diffs.scrollToFile !== 'function') return 'unsupported';

    const discussion = component.discussion;
    const path = draft.file_path || (discussion && discussion.diff_file && discussion.diff_file.file_path);
    if (!path || !(draft.file_hash || (discussion && discussion.diff_discussion))) return 'not-diff';

    const notes = stores.get('legacyNotes');
    const head = notes && notes.noteableData && notes.noteableData.diff_head_sha;
    if (head && draft.position && draft.position.head_sha !== head) return 'outdated';

    const hash = '#note_' + draft.id;
    const findNote = () => document.querySelector('#diffs ' + hash);
    if (findNote()) return 'native';

    const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
    const inView = (el) => {
      const { top, bottom } = el.getBoundingClientRect();
      return bottom > 120 && top < window.innerHeight - 120;
    };
    const cancelEvents = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const controller = new AbortController();
    const cancel = () => controller.abort();
    cancelEvents.forEach((type) => window.addEventListener(type, cancel, { capture: true, passive: true }));

    try {
      let requested = diffs.viewDiffsFileByFile;
      let stable = 0;
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        const note = findNote();
        if (note) {
          if (location.hash !== hash) history.replaceState(history.state, '', hash);
          if (stable && inView(note)) stable += 1;
          else {
            note.scrollIntoView({ block: 'center', behavior: 'instant' });
            stable = 1;
          }
          if (stable > 5) return 'revealed';
        } else {
          stable = 0;
          if (!requested && diffs.diffFiles.some((file) => file.file_path === path)) {
            diffs.scrollToFile({ path });
            requested = true;
          }
        }
        await pause();
        if (controller.signal.aborted) return 'cancelled';
      }
      return 'timeout';
    } finally {
      cancelEvents.forEach((type) => window.removeEventListener(type, cancel, { capture: true }));
    }
  }

  const ACTIONS = {
    'mergeRequests.deleteDraft': deleteDraftInPage,
    'mergeRequests.revealDraft': revealDraftInPage
  };

  async function runInPage({ tab, frameId }, func, token) {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [frameId] },
      world: 'MAIN',
      func,
      args: [token]
    });
    return (injection && injection.result) || 'failed';
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !Object.hasOwn(ACTIONS, message.type) || !sender.tab) return false;
    runInPage(sender, ACTIONS[message.type], String(message.token)).catch((e) => {
      DevHelper.log(message.type, 'не выполнено:', e && e.message);
      return 'failed';
    }).then(sendResponse);
    return true;
  });
})();
