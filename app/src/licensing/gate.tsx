import { Icon } from '@/components/controls';
import { openLicense } from '@/components/LicenseManager';
import { can, useLicense } from './store';
import type { FeatureId } from './types';
import s from './Gate.module.css';

const MESSAGES: Record<FeatureId, { title: string; body: string; tab: 'overview' | 'plans' }> = {
  core: { title: 'Alpha0', body: 'This feature is always available.', tab: 'overview' },
  export: {
    title: 'Exporting needs a license',
    body: 'Your 3-month Personal and Studio trial has ended. Activate a license to render and export again — your projects and edits stay on this device.',
    tab: 'overview',
  },
  marketplaceInstall: {
    title: 'Plugins need an active license',
    body: 'Installing local .a0x panels, creative packages and .and node packs is part of every paid plan.',
    tab: 'plans',
  },
  developerAuthoring: {
    title: 'Developer is a Studio tool',
    body: 'Graph authoring, plugin packaging and the ability to publish plugins are included with Studio. Your existing projects and installed plugins keep working.',
    tab: 'plans',
  },
  collaboration: {
    title: 'Profiles are a Studio feature',
    body: 'Studio adds up to 8 local profiles for shared machines, plus shared templates and clean hand-off.',
    tab: 'plans',
  },
  collabHosted: {
    title: 'Hosted review needs a Studio subscription',
    body: 'Review links, comments and version history run on our servers, so they are included with the Studio subscription rather than the one-off license.',
    tab: 'plans',
  },
  prioritySupport: {
    title: 'Priority support is a Studio feature',
    body: 'Studio and Team plans include email support with a one-business-day target response.',
    tab: 'plans',
  },
  adminConsole: {
    title: 'Team admin is part of Studio Team',
    body: 'Central billing, seat management and pooled device slots are included with Studio Team.',
    tab: 'plans',
  },
};

const STUDENT_MESSAGES: Partial<
  Record<FeatureId, { title: string; body: string; tab: 'overview' | 'plans' }>
> = {
  collabHosted: {
    title: 'Hosted review is not part of student terms',
    body: 'Student Studio terms cover local editing, exports and plugins, but hosted review runs on our servers. A paid Studio subscription adds review links, comments and version history.',
    tab: 'plans',
  },
  prioritySupport: {
    title: 'Priority support is not part of student terms',
    body: 'Student Studio terms include the app; priority support is reserved for paid Studio and Team plans. Support email still works for activation problems.',
    tab: 'plans',
  },
};

/**
 * Gate a feature at the point of use. Returns true when allowed; otherwise it
 * opens the license dialog with a context-specific explanation and returns
 * false so the caller can stop.
 */
export function requireFeature(feature: FeatureId): boolean {
  if (can(feature)) return true;
  const student = useLicense.getState().evaluation.program === 'student';
  const message = (student && STUDENT_MESSAGES[feature]) || MESSAGES[feature];
  openLicense(message.tab, message.body, message.title);
  return false;
}

export function StudioLock({
  feature,
  title,
  body,
  bullets,
}: {
  feature: FeatureId;
  title: string;
  body: string;
  bullets: string[];
}) {
  const message = MESSAGES[feature];
  return (
    <div className={s.lock}>
      <span className={s.icon} aria-hidden="true">
        <Icon name="LockKeyhole" size={22} />
      </span>
      <p className={s.eyebrow}>ALPHA0 / STUDIO</p>
      <h1>{title}</h1>
      <p className={s.body}>{body}</p>
      <ul className={s.bullets}>
        {bullets.map((item) => (
          <li key={item}>
            <Icon name="Check" size={14} />
            {item}
          </li>
        ))}
      </ul>
      <div className={s.actions}>
        <button
          type="button"
          className="button primary"
          onClick={() => openLicense('plans', message.body, message.title)}
        >
          See Studio plans
        </button>
        <button type="button" className="button" onClick={() => openLicense('overview')}>
          I have a license key
        </button>
      </div>
      <p className={s.note}>
        Your projects, timelines and installed plugins stay on this device. Only Studio authoring is paused
        until a license is active.
      </p>
    </div>
  );
}
