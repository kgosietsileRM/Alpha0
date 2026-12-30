import { useRef, useState } from 'react';
import { closeDialog, modal } from '@/app/overlays';
import { confirmDialog, inputDialog } from '@/components/Fields';
import { Icon } from '@/components/controls';
import {
  addUser,
  deleteUser,
  fittedImageFile,
  renameUser,
  setUserAvatar,
  setUserColor,
  switchUser,
  USER_COLORS,
  useUserProfiles,
  type AppUser,
} from '@/state/userProfiles';
import { say } from '@/app/overlays';
import s from './UserManager.module.css';
import { TextInput } from '@/components/FormControls';
import { openLicense } from '@/components/LicenseManager';
import { useEvaluation } from '@/licensing/store';

function UserAvatar({ user }: { user: AppUser }) {
  if (user.avatar)
    return (
      <span className={s.avatar} aria-hidden="true">
        <img className={s.avatarImg} src={user.avatar} alt="" />
      </span>
    );
  return (
    <span
      className={s.avatar}
      aria-hidden="true"
      style={{
        background: `${user.color}26`,
        border: `1px solid ${user.color}80`,
        color: user.color,
      }}
    >
      {user.name.trim()[0]?.toUpperCase() || 'A'}
    </span>
  );
}

export function UserManagerBody({ embedded = false, onClose }: { embedded?: boolean; onClose?: () => void }) {
  const users = useUserProfiles((state) => state.users);
  const activeId = useUserProfiles((state) => state.activeId);
  const [name, setName] = useState('');
  const pictureRef = useRef<HTMLInputElement>(null);
  const [pictureFor, setPictureFor] = useState<string | null>(null);
  const evaluation = useEvaluation();
  const profileLimit = evaluation.profileLimit;

  async function pickPicture(file: File | undefined) {
    const id = pictureFor;
    setPictureFor(null);
    if (!id || !file) return;
    if (!file.type.startsWith('image/')) {
      say('Choose an image file for the profile picture', 'CircleAlert');
      return;
    }
    try {
      const avatar = await fittedImageFile(file, 256);
      if (setUserAvatar(id, avatar)) say('Profile picture updated', 'ImagePlus');
    } catch (error) {
      say(error instanceof Error ? error.message : 'Could not use that image', 'CircleAlert');
    }
  }

  function submitNew() {
    if (users.length >= profileLimit) {
      openLicense(
        'plans',
        evaluation.program === 'student'
          ? `Student Studio terms include ${profileLimit} local profiles on this device.`
          : `This license allows ${profileLimit} local profile${profileLimit === 1 ? '' : 's'} on this device. Studio raises the limit to 8 and Studio Team to 24.`
      );
      return;
    }
    const user = addUser(name);
    if (!user) return;
    setName('');
    switchUser(user.id);
    onClose?.();
  }

  function remove(user: AppUser) {
    confirmDialog(
      'Remove user',
      `Remove ${user.name} and their settings, shortcuts, layout, recent projects and templates from this device? This cannot be undone.`,
      'Remove user',
      () => deleteUser(user.id)
    );
  }

  return (
    <div className={s.body}>
      {embedded && <h3 className={s.heading}>Users on this device</h3>}
      <ul className={s.list}>
        {users.map((user) => {
          const active = user.id === activeId;
          return (
            <li key={user.id} className={`${s.row} ${active ? s.rowActive : ''}`}>
              <UserAvatar user={user} />
              <span className={s.identity}>
                <strong>{user.name}</strong>
                {active && <span className={s.badge}>Active user</span>}
              </span>
              <span className={s.colorRow} role="group" aria-label={`Accent color for ${user.name}`}>
                {USER_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={`${s.colorDot} ${user.color === color ? s.colorDotActive : ''}`}
                    style={{ background: color }}
                    aria-label={`Set accent color ${color} for ${user.name}`}
                    aria-pressed={user.color === color}
                    title="Accent color"
                    onClick={() => setUserColor(user.id, color)}
                  />
                ))}
              </span>
              <span className={s.rowActions}>
                {!active && (
                  <button
                    type="button"
                    className={s.switchBtn}
                    aria-label={`Switch to user ${user.name}`}
                    onClick={() => {
                      switchUser(user.id);
                      onClose?.();
                    }}
                  >
                    Switch
                  </button>
                )}
                <button
                  type="button"
                  className={s.iconBtn}
                  aria-label={`${user.avatar ? 'Change' : 'Set'} profile picture for ${user.name}`}
                  title="Set profile picture"
                  onClick={() => {
                    setPictureFor(user.id);
                    pictureRef.current?.click();
                  }}
                >
                  <Icon name="ImagePlus" size={15} />
                </button>
                {user.avatar && (
                  <button
                    type="button"
                    className={`${s.iconBtn} ${s.dangerBtn}`}
                    aria-label={`Remove profile picture for ${user.name}`}
                    title="Remove profile picture"
                    onClick={() => setUserAvatar(user.id, null)}
                  >
                    <Icon name="CircleX" size={15} />
                  </button>
                )}
                <button
                  type="button"
                  className={s.iconBtn}
                  aria-label={`Rename user ${user.name}`}
                  title="Rename user"
                  onClick={() =>
                    inputDialog('Rename user', 'User name', user.name, (value) => renameUser(user.id, value))
                  }
                >
                  <Icon name="PencilLine" size={15} />
                </button>
                {users.length > 1 && (
                  <button
                    type="button"
                    className={`${s.iconBtn} ${s.dangerBtn}`}
                    aria-label={`Remove user ${user.name}`}
                    title="Remove user"
                    onClick={() => remove(user)}
                  >
                    <Icon name="Trash2" size={15} />
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      {/* A div, not a form: the dialog shell already renders a form and a
          nested form is invalid HTML (React hydration warning). */}
      <div className={s.addRow}>
        <TextInput
          className={s.nameInput}
          ariaLabel="New user name"
          placeholder="Name for the new user"
          maxLength={42}
          autoComplete="off"
          value={name}
          onChange={setName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submitNew();
            }
          }}
        />
        <button type="button" className={s.addBtn} disabled={!name.trim()} onClick={submitNew}>
          <Icon name="UserPlus" size={15} />
          Add user
        </button>
      </div>

      <input
        ref={pictureRef}
        type="file"
        accept="image/*"
        hidden
        aria-label="Profile picture image"
        onChange={(event) => {
          void pickPicture(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <p className={s.note}>
        Each user keeps their own settings, shortcuts, workspace layout, recent projects, templates and hero
        background on this device. {users.length} of {profileLimit} profile slots are in use. A new user
        starts with default settings and empty project lists.
      </p>

      {onClose && (
        <div className={s.footer}>
          <button type="button" className="button" onClick={onClose}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}

/** Embedded version used in Studio preferences (Profiles section). */
export function UsersPanel() {
  return <UserManagerBody embedded />;
}

/** Modal switcher opened from the hero user card and the header profile menu. */
export function openUserManager() {
  modal('Users on this device', <UserManagerBody onClose={closeDialog} />, {
    width: 520,
    icon: 'CircleUserRound',
    nofooter: true,
    submit: () => false,
  });
}
