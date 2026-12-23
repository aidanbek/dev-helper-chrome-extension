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

  async function deleteDraft({ tab, frameId }, token) {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [frameId] },
      world: 'MAIN',
      func: deleteDraftInPage,
      args: [token]
    });
    return (injection && injection.result) || 'failed';
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'mergeRequests.deleteDraft' || !sender.tab) return false;
    deleteDraft(sender, String(message.token)).catch((e) => {
      DevHelper.log('черновик не удалён:', e && e.message);
      return 'failed';
    }).then(sendResponse);
    return true;
  });
})();
