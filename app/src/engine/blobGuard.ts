/**
 * Output verification (node plan Phase 2): an export must never save an
 * empty file silently. Every write path funnels through here so a failed
 * encode surfaces as an error the caller already reports, instead of a
 * zero-byte file the user discovers later.
 */
export function requireBlob(blob: Blob | null | undefined, what: string): Blob {
  if (!blob?.size)
    throw Error(`${what} export produced no data. Nothing was saved — try a different format or resolution.`);
  return blob;
}
