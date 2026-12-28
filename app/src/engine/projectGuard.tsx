import { closeDialog, modal } from '@/app/overlays';
import { editor, workingProject } from '@/state/editor';
import { flushDrafts } from '@/state/drafts';

/** Do not replace an unsaved document unless the user explicitly chooses to. */
export function confirmProjectTransition(save: () => Promise<boolean>): Promise<boolean> {
  flushDrafts();
  if (!editor().dirty && !editor().pending) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false,
      saving = false;
    const finish = (value: boolean) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    modal(
      'Unsaved project changes',
      <p>
        Changes to “{workingProject().name}” have not been saved to the project file. Save them before
        continuing, or discard them.
      </p>,
      {
        icon: 'TriangleAlert',
        ok: 'Discard changes',
        danger: true,
        footer: (
          <button
            type="button"
            className="button"
            onClick={() => {
              saving = true;
              closeDialog();
              void save()
                .then((saved) => finish(saved && !editor().dirty))
                .catch(() => finish(false));
            }}
          >
            Save project…
          </button>
        ),
        submit: () => {
          finish(true);
        },
        onclose: () => {
          if (!saving) finish(false);
        },
      }
    );
  });
}
