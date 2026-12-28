/** Local UI drafts must be committed before document-wide operations inspect it. */
const drafts = new Set<() => void>();

export function registerDraft(flush: () => void): () => void {
  drafts.add(flush);
  return () => {
    drafts.delete(flush);
  };
}

export function flushDrafts(): void {
  for (const flush of [...drafts]) flush();
}
