// What the workbench forgets when a model is not judged: nothing said of the files as they were stands for the files
// as they are. And when an answer says the device refused LexLean its memory, so the same worker is not asked again.

/**
 * Nothing stands proved. `page` is the workbench's own: its `state`, `clearMarks(path, owner)`, the contract's
 * `contractUnjudged`, `hideMatch` for the line that compares the model with the running app, and `proofChanged`, which
 * draws the status bar and the theorems' lenses again. `unread` is true when LexLean gave no diagnostics either, so
 * the ones it gave for earlier files go too.
 */
export function forgetVerdict(page, paths, { unread = false } = {}) {
  page.contractUnjudged();
  for (const path of paths) {
    page.clearMarks(path, 'prism-guarantees');
    if (unread) page.clearMarks(path, 'lexlean');
  }
  page.state.proof = null;
  page.hideMatch();
  page.proofChanged();
}

/** Why a worker's answer holds no verdict for want of memory, or null. A build says it in the build, a check beside it. */
export function refusedForMemory(reply) {
  const at = reply?.built ?? reply;
  return at?.code === 'lexlean.wasm-memory' ? String(at.message ?? at.error ?? 'LexLean was refused the memory it needs') : null;
}
