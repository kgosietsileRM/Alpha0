/** Drop delayed selection results after a newer gesture or an invalid context. */
export class SelectionJobs<T> {
  private version = 0;
  private waiting = false;
  get pending() {
    return this.waiting;
  }
  invalidate() {
    this.version++;
    this.waiting = false;
  }
  run(job: Promise<T | undefined>, valid: () => boolean, fallback: () => T, apply: (value: T) => void) {
    const version = ++this.version;
    this.waiting = true;
    void job
      .catch(() => undefined)
      .then((value) => {
        if (this.version !== version) return;
        this.waiting = false;
        if (valid()) apply(value ?? fallback());
      });
  }
}
