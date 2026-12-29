import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { open as openShell } from '@tauri-apps/plugin-shell';
import { modal, say } from '@/app/overlays';
import { confirmDialog } from '@/components/Fields';
import { Icon } from '@/components/controls';
import { TextInput } from '@/components/FormControls';
import { PLANS, POLICY, TRIAL_MONTHS, money, planById, planName } from '@/licensing/plans';
import { shortDate, statusChip } from '@/licensing/status';
import { useEvaluation, useLicense } from '@/licensing/store';
import type { BillingMode, LicenseDevice, PlanId } from '@/licensing/types';
import s from './LicenseManager.module.css';

export type LicenseTab = 'overview' | 'plans' | 'devices';

const STORE_URL = (import.meta.env?.VITE_STORE_URL as string | undefined) ?? 'https://alpha0.studio/pricing.html#plans';

export function openLicense(tab: LicenseTab = 'overview', reason?: string, reasonTitle?: string) {
  modal('License & plans', <LicenseManager initialTab={tab} reason={reason} reasonTitle={reasonTitle} />, {
    width: 840,
    minWidth: 560,
    minHeight: 420,
    nofooter: true,
    icon: 'BadgeCheck',
    key: 'license',
    submit: () => false,
  });
}

function LicenseManager({
  initialTab,
  reason,
  reasonTitle,
}: {
  initialTab: LicenseTab;
  reason?: string;
  reasonTitle?: string;
}) {
  const state = useLicense();
  const evaluation = useEvaluation();
  const [tab, setTab] = useState<LicenseTab>(initialTab);

  useEffect(() => {
    void state.init();
    // The store guards against double initialisation; this only matters for
    // dialogs opened before the app-level hydration effect has run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={s.root} data-status={evaluation.status}>
      {reason && (
        <div className={s.reason} role="note">
          <span className={s.reasonIcon} aria-hidden="true">
            <Icon name="LockKeyhole" size={16} />
          </span>
          <div>
            <strong>{reasonTitle ?? 'This feature needs a license'}</strong>
            <p>{reason}</p>
          </div>
        </div>
      )}

      <header className={s.hero}>
        <span className={s.heroIcon} aria-hidden="true">
          <Icon name={evaluation.status === 'trial' ? 'Sparkles' : 'ShieldCheck'} size={20} />
        </span>
        <div className={s.heroText}>
          <strong>{headline(evaluation.status, evaluation.plan, evaluation.mode, evaluation.program)}</strong>
          <p>{evaluation.detail}</p>
        </div>
        <span className={s.pill}>{statusChip(evaluation)}</span>
      </header>

      {state.error && (
        <p className={s.error} role="alert">
          <Icon name="CircleAlert" size={15} />
          {state.error}
        </p>
      )}

      <nav className={s.tabs} aria-label="License sections">
        {(
          [
            ['overview', state.license || state.token ? 'License' : 'Activate'],
            ['plans', 'Plans & pricing'],
            ['devices', `Devices${state.devices.length ? ` · ${state.devices.length}` : ''}`],
          ] as [LicenseTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={s.tab}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className={s.body}>
        {tab === 'overview' && <Overview onChangeTab={setTab} />}
        {tab === 'plans' && <Plans />}
        {tab === 'devices' && <Devices />}
      </div>

      <footer className={s.footer}>
        <span>
          <Icon name="Cloud" size={13} />
          Licensing v1 · {POLICY.platforms.join(' · ')}
        </span>
        <span>
          {TRIAL_MONTHS}-month trial · {POLICY.refundDays}-day money-back · prices in USD
        </span>
      </footer>
    </div>
  );
}

function headline(
  status: string,
  plan: PlanId | null,
  mode: BillingMode | null,
  program: 'student' | null
): string {
  if (status === 'trial') return 'Alpha0 trial';
  if (status === 'active' || status === 'grace') {
    if (program === 'student') return 'Student Studio';
    if (mode === 'perpetual') return `${planName(plan)} license · owned`;
    return `${planName(plan)} subscription`;
  }
  if (status === 'expired') return 'License expired';
  if (status === 'revoked') return 'License revoked';
  if (status === 'invalid') return 'License needs attention';
  return 'Activate Alpha0';
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

function Overview({ onChangeTab }: { onChangeTab: (tab: LicenseTab) => void }) {
  const state = useLicense();
  const evaluation = useEvaluation();
  const [email, setEmail] = useState(state.email);
  const [key, setKey] = useState('');
  const [deviceName, setDeviceName] = useState(state.device?.name ?? '');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [apiBase, setApiBase] = useState(state.apiBase);
  const [replacing, setReplacing] = useState(false);
  const licensed = !!(state.token || state.license);

  useEffect(() => setDeviceName(state.device?.name ?? ''), [state.device]);
  useEffect(() => setApiBase(state.apiBase), [state.apiBase]);

  async function activate() {
    const ok = await state.activate({ email, key, deviceName });
    if (ok) {
      setKey('');
      setReplacing(false);
      say('License activated on this device', 'BadgeCheck');
    }
  }

  async function refresh() {
    await state.refresh();
    if (useLicense.getState().error) say('Could not refresh the license', 'CircleAlert');
    else say('License refreshed', 'RefreshCw');
  }

  function deactivate() {
    confirmDialog(
      'Deactivate this device',
      'This device will stop using the license and free its device slot. You can activate it again with the same key.',
      'Deactivate',
      () => {
        void state.deactivateSelf().then((ok) => {
          if (ok) say('Device deactivated', 'Laptop');
        });
      }
    );
  }

  function signOut() {
    confirmDialog(
      'Forget this license',
      'Remove the stored key and license from this device? Your projects are not affected.',
      'Forget license',
      () => {
        state.signOut();
        say('License removed from this device', 'Trash2');
      }
    );
  }

  function copyDeviceId() {
    const id = state.device?.id;
    if (!id) return;
    void navigator.clipboard
      ?.writeText(id)
      .then(() => say('Device ID copied', 'Copy'))
      .catch(() => say('Could not copy the device ID', 'CircleAlert'));
  }

  const showForm = !licensed || replacing;

  return (
    <div className={s.stack}>
      {licensed && !replacing && (
        <>
          <div className={s.stats}>
            <Stat label="Licensed to" value={state.email || 'This device'} />
            <Stat
              label="Plan"
              value={
                evaluation.program === 'student'
                  ? 'Verified student'
                  : `${planName(evaluation.plan)}${evaluation.mode ? ` · ${modeLabel(evaluation.mode)}` : ''}`
              }
            />
            <Stat label="Devices" value={`${state.devices.length || 0} of ${evaluation.deviceLimit}`} />
            <Stat
              label={
                evaluation.program === 'student'
                  ? 'Term ends'
                  : evaluation.mode === 'perpetual'
                    ? 'Updates until'
                    : 'Renews'
              }
              value={dateLabel(
                evaluation.mode === 'perpetual' ? evaluation.updatesUntil : evaluation.expiresAt
              )}
            />
            <Stat label="Key" value={state.license?.keyHint ?? 'Stored on this device'} mono />
            <Stat label="Last verified" value={agoLabel(state.lastOnlineAt)} />
          </div>

          <div className={s.actionsRow}>
            <button type="button" className="button" onClick={() => void refresh()} disabled={state.busy}>
              <Icon name="RefreshCw" size={14} /> {state.busy ? 'Refreshing…' : 'Refresh now'}
            </button>
            <button
              type="button"
              className="button"
              onClick={() => onChangeTab('devices')}
              disabled={state.busy}
            >
              <Icon name="Laptop" size={14} /> Manage devices
            </button>
            <button type="button" className="button" onClick={() => setReplacing(true)} disabled={state.busy}>
              <Icon name="KeyRound" size={14} /> Use another key
            </button>
            <span className={s.spacer} />
            <button type="button" className="button" onClick={signOut} disabled={state.busy}>
              Forget license
            </button>
            <button type="button" className="button" onClick={deactivate} disabled={state.busy}>
              Deactivate this device
            </button>
          </div>
        </>
      )}

      {licensed && !replacing && evaluation.status !== 'active' && evaluation.status !== 'trial' && (
        <div className={s.upsell}>
          <div>
            <strong>Keep exporting without interruption</strong>
            <p>Renew the subscription or activate a paid license on this device.</p>
          </div>
          <button type="button" className="button primary" onClick={() => onChangeTab('plans')}>
            View plans
          </button>
        </div>
      )}

      {evaluation.status === 'trial' && !licensed && (
        <div className={s.trialNote}>
          <Icon name="Sparkles" size={17} />
          <div>
            <strong>{evaluation.detail}.</strong>
            <p>
              The trial includes Personal and Studio tools on every platform. Pick a plan before it ends to
              keep exporting and authoring plugins — nothing you have made is locked away.
            </p>
          </div>
          <button type="button" className="button primary" onClick={() => onChangeTab('plans')}>
            Choose a plan
          </button>
        </div>
      )}

      {showForm && (
        <section className={s.formCard} aria-label="Activate a license">
          <header>
            <h3>{replacing ? 'Use another key' : 'Activate this device'}</h3>
            <p>
              Enter the email address and key from your purchase. One license covers macOS, iOS, Android,
              Windows and Linux.
            </p>
          </header>
          <div className={s.form}>
            <label className={s.field}>
              <span>Email</span>
              <TextInput
                ariaLabel="License email"
                type="email"
                autoComplete="email"
                placeholder="you@studio.com"
                value={email}
                onChange={setEmail}
              />
            </label>
            <label className={s.field}>
              <span>License key</span>
              <TextInput
                ariaLabel="License key"
                placeholder="A0-PERS-XXXX-XXXX-XXXX-XXXX-X"
                autoComplete="off"
                spellCheck={false}
                value={key}
                onChange={(value) => setKey(value.toUpperCase())}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void activate();
                  }
                }}
              />
            </label>
            <label className={s.field}>
              <span>Device name</span>
              <TextInput ariaLabel="Device name" maxLength={64} value={deviceName} onChange={setDeviceName} />
            </label>
          </div>
          <div className={s.formActions}>
            <button
              type="button"
              className="button primary"
              onClick={() => void activate()}
              disabled={state.busy || !key.trim() || !email.trim()}
            >
              {state.busy ? <Icon name="LoaderCircle" size={14} /> : <Icon name="KeyRound" size={14} />}
              {state.busy ? 'Activating…' : 'Activate this device'}
            </button>
            {replacing && (
              <button type="button" className="button" onClick={() => setReplacing(false)}>
                Cancel
              </button>
            )}
            <span className={s.hint}>
              <Icon name="Wifi" size={13} /> Registration happens online, once. After that the signed license
              works offline for up to {POLICY.offlineDays} days without a check-in.
            </span>
          </div>
        </section>
      )}

      <section className={s.deviceFacts} aria-label="This device">
        <div>
          <strong>This device</strong>
          <p>{state.device ? `${state.device.name} · ${state.device.os}` : 'Detecting hardware…'}</p>
        </div>
        <button type="button" className="button" onClick={copyDeviceId} disabled={!state.device}>
          <Icon name="Copy" size={13} /> Device ID
        </button>
      </section>

      <section className={s.advanced}>
        <button
          type="button"
          className={s.advancedToggle}
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((open) => !open)}
        >
          <Icon name="Cloud" size={14} /> License server
          <span>{state.apiBase}</span>
        </button>
        {advancedOpen && (
          <div className={s.advancedBody}>
            <p>
              Activation uses this endpoint. Point it at your own deployment for private studios or testing.
            </p>
            <div className={s.inlineForm}>
              <TextInput
                ariaLabel="License server address"
                value={apiBase}
                onChange={setApiBase}
                placeholder="https://license.alpha0.studio/v1"
              />
              <button
                type="button"
                className="button"
                onClick={() => {
                  if (state.setApiBase(apiBase)) say('License server updated', 'Cloud');
                }}
              >
                Save
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className={s.stat}>
      <span>{label}</span>
      <strong className={mono ? s.mono : undefined}>{value}</strong>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Plans                                                               */
/* ------------------------------------------------------------------ */

function Plans() {
  const evaluation = useEvaluation();
  const [billing, setBilling] = useState<'annual' | 'monthly'>('annual');
  const [seats, setSeats] = useState<number>(POLICY.minTeamSeats);
  const current = evaluation.status === 'trial' ? null : evaluation.plan;

  return (
    <div className={s.stack}>
      <div className={s.plansHead}>
        <div>
          <h3>Subscribe or own it</h3>
          <p>
            Every plan includes all five platforms. Subscriptions keep every update; one-off licenses keep the
            version you bought, plus {POLICY.includedUpdatesMonths} months of updates.
          </p>
        </div>
        <div className={s.toggle} role="group" aria-label="Billing period">
          <button type="button" aria-pressed={billing === 'annual'} onClick={() => setBilling('annual')}>
            Annual <span>2 months free</span>
          </button>
          <button type="button" aria-pressed={billing === 'monthly'} onClick={() => setBilling('monthly')}>
            Monthly
          </button>
        </div>
      </div>

      <div className={s.planGrid}>
        {PLANS.map((plan) => {
          const isTeam = plan.id === 'team';
          const unit =
            billing === 'annual'
              ? (plan.prices.annual ?? plan.prices.annualPerSeat ?? 0)
              : (plan.prices.monthly ?? plan.prices.monthlyPerSeat ?? 0);
          const total = isTeam ? unit * seats : unit;
          return (
            <article
              key={plan.id}
              className={s.plan}
              data-featured={plan.id === 'studio' || undefined}
              data-current={current === plan.id || undefined}
            >
              <header>
                <div className={s.planTitle}>
                  <h4>{plan.name}</h4>
                  {plan.id === 'studio' && <span className={s.tag}>Most popular</span>}
                  {current === plan.id && <span className={s.tagCurrent}>Current</span>}
                </div>
                <p>{plan.tagline}</p>
                <div className={s.price}>
                  <strong>{money(unit)}</strong>
                  <span>
                    {isTeam ? 'per seat / ' : 'per '}
                    {billing === 'annual' ? 'year' : 'month'}
                  </span>
                </div>
                <p className={s.priceNote}>
                  {billing === 'annual'
                    ? `≈ ${money(unit / 12)}/mo${isTeam ? ' per seat' : ''} · billed yearly`
                    : 'billed monthly · cancel anytime'}
                  {isTeam && (
                    <>
                      <br />
                      {seats} seats · {money(total)} {billing === 'annual' ? '/ year' : '/ month'}
                    </>
                  )}
                </p>
                {isTeam && (
                  <div className={s.seats}>
                    <span>Seats</span>
                    <button
                      type="button"
                      className={s.step}
                      aria-label="Fewer seats"
                      onClick={() => setSeats((value) => Math.max(POLICY.minTeamSeats, value - 1))}
                    >
                      −
                    </button>
                    <b>{seats}</b>
                    <button
                      type="button"
                      className={s.step}
                      aria-label="More seats"
                      onClick={() => setSeats((value) => Math.min(60, value + 1))}
                    >
                      +
                    </button>
                  </div>
                )}
              </header>
              <ul className={s.planList}>
                {plan.highlights.map((item) => (
                  <li key={item}>
                    <Icon name="Check" size={13} />
                    {item}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className={plan.id === 'studio' ? 'button primary' : 'button'}
                onClick={() => buy(plan.id, billing, isTeam ? seats : 1)}
              >
                <Icon name="CreditCard" size={14} />
                Choose {plan.name}
                <Icon name="ExternalLink" size={12} />
              </button>
            </article>
          );
        })}
      </div>

      <section className={s.own}>
        <header>
          <div>
            <h3>Own it outright</h3>
            <p>
              Pay once. Keep that version forever, including {POLICY.includedUpdatesMonths} months of updates.
              Hosted review needs a subscription because it runs on our servers.
            </p>
          </div>
          <Icon name="Receipt" size={20} />
        </header>
        <div className={s.ownGrid}>
          {PLANS.filter((plan) => plan.prices.perpetual).map((plan) => (
            <article key={plan.id} className={s.ownCard}>
              <div>
                <strong>{plan.name}</strong>
                <span>{plan.audience}</span>
              </div>
              <div className={s.ownBuy}>
                <b>{money(plan.prices.perpetual ?? 0)}</b>
                <button type="button" className="button" onClick={() => buy(plan.id, 'perpetual', 1)}>
                  Buy once
                </button>
              </div>
            </article>
          ))}
        </div>
        <ul className={s.finePrint}>
          <li>{POLICY.majorUpgradeDiscountPercent}% off future major versions for owners.</li>
          <li>
            Verified students: up to {POLICY.studentFreeMonths} months of Studio free, issued as{' '}
            {POLICY.studentFreeMonths / POLICY.studentTermMonths} × {POLICY.studentTermMonths}-month terms.
          </li>
          <li>
            {POLICY.educationDiscountPercent}% off Studio and Team for teachers and registered non-profits;{' '}
            {POLICY.educationDiscountPercent}% off for 12 months after a student term ends.
          </li>
          <li>{POLICY.refundDays}-day money-back guarantee; taxes calculated at checkout.</li>
        </ul>
      </section>

      <p className={s.plansFoot}>
        Prices are in USD. One key covers all five platforms. Students can apply at{' '}
        <a href="mailto:education@alpha0.studio">education@alpha0.studio</a>. Need an invoice or a purchase
        order? Email <a href="mailto:hello@alpha0.studio">hello@alpha0.studio</a>.
      </p>
    </div>
  );
}

async function buy(planId: PlanId, billing: BillingMode, seats = 1) {
  let url: URL;
  try {
    url = new URL(STORE_URL, typeof window === 'undefined' ? undefined : window.location.href);
  } catch {
    say('The store address is not configured in this build.', 'CircleAlert');
    return;
  }
  url.searchParams.set('plan', planId);
  url.searchParams.set('billing', billing);
  if (planId === 'team') url.searchParams.set('seats', String(seats));
  const target = url.toString();
  if (isTauri()) {
    try {
      await openShell(target);
      return;
    } catch {
      /* fall through to window.open */
    }
  }
  window.open(target, '_blank', 'noopener,noreferrer');
}

/* ------------------------------------------------------------------ */
/** Compact license summary embedded in Studio preferences (License section). */
export function LicensePanel() {
  const state = useLicense();
  const evaluation = useEvaluation();

  useEffect(() => {
    void state.init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={s.stack}>
      <div className={s.stats}>
        <Stat label="Status" value={statusChip(evaluation)} />
        <Stat
          label="Plan"
          value={
            evaluation.program === 'student'
              ? 'Verified student'
              : evaluation.plan
                ? `${planName(evaluation.plan)}${evaluation.mode ? ` · ${modeLabel(evaluation.mode)}` : ''}`
                : 'None yet'
          }
        />
        <Stat
          label={evaluation.status === 'trial' ? 'Trial ends' : 'Profile slots'}
          value={
            evaluation.status === 'trial'
              ? `${evaluation.daysLeft ?? 0} days left`
              : `${evaluation.profileLimit} on this device`
          }
        />
        <Stat label="Devices" value={`${state.devices.length || 0} of ${evaluation.deviceLimit}`} />
      </div>
      <div className={s.actionsRow}>
        <button type="button" className="button primary" onClick={() => openLicense('overview')}>
          <Icon name="BadgeCheck" size={14} /> Manage license &amp; plans
        </button>
        <button type="button" className="button" onClick={() => openLicense('devices')}>
          <Icon name="Laptop" size={14} /> Devices
        </button>
        <span className={s.spacer} />
        <span className={s.hint}>
          <Icon name="Cloud" size={13} /> Licenses are per device. Profiles are per device, too — every
          user here shares this license.
        </span>
      </div>
    </div>
  );
}

/* Devices                                                             */
/* ------------------------------------------------------------------ */

function Devices() {
  const state = useLicense();
  const evaluation = useEvaluation();
  const currentId = state.device?.id;
  const list: LicenseDevice[] =
    state.devices.length > 0
      ? state.devices
      : state.device
        ? [
            {
              id: state.device.id,
              name: state.device.name,
              platform: state.device.platform,
              os: state.device.os,
              activatedAt: new Date().toISOString(),
              lastSeenAt: new Date(state.lastOnlineAt ?? Date.now()).toISOString(),
            },
          ]
        : [];

  function remove(device: LicenseDevice) {
    confirmDialog(
      device.id === currentId ? 'Deactivate this device' : `Deactivate ${device.name}`,
      `Free this device slot? ${device.id === currentId ? 'This device will need the key again to reactivate.' : 'The person using it will need the key to reactivate.'}`,
      'Deactivate',
      () => {
        void state.removeDevice(device.id).then((ok) => {
          if (ok) say('Device deactivated', 'Laptop');
        });
      }
    );
  }

  return (
    <div className={s.stack}>
      <div className={s.devicesHead}>
        <div>
          <h3>Activated devices</h3>
          <p>
            {list.length} of {evaluation.deviceLimit} slots used. Each install on macOS, iOS, Android, Windows
            or Linux uses one slot. Deactivate before moving to a new machine.
          </p>
        </div>
        <button type="button" className="button" onClick={() => void state.refresh()} disabled={state.busy}>
          <Icon name="RefreshCw" size={14} /> Refresh
        </button>
      </div>

      <div className={s.devices}>
        {list.map((device) => (
          <article key={device.id} className={s.device} data-current={device.id === currentId || undefined}>
            <span className={s.deviceIcon} aria-hidden="true">
              <Icon
                name={
                  device.platform === 'iOS' || device.platform === 'Android' ? 'MonitorSmartphone' : 'Laptop'
                }
                size={18}
              />
            </span>
            <div className={s.deviceText}>
              <strong>
                {device.name}
                {device.id === currentId && <span className={s.thisDevice}>This device</span>}
              </strong>
              <p>
                {device.platform}
                {device.os ? ` · ${device.os}` : ''} · last seen {agoLabel(Date.parse(device.lastSeenAt))}
              </p>
            </div>
            <button type="button" className="button" onClick={() => remove(device)} disabled={state.busy}>
              Deactivate
            </button>
          </article>
        ))}
        {!list.length && <p className={s.muted}>No devices are activated yet.</p>}
      </div>

      <p className={s.muted}>
        Device IDs are a local fingerprint (installed ID plus hardware hints such as the machine id and, where
        available, network adapter addresses) hashed on this device. The license server only stores the hash,
        a friendly name and the platform — never a raw MAC address.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

function modeLabel(mode: BillingMode): string {
  if (mode === 'perpetual') return 'Owned';
  return mode === 'annual' ? 'Annual' : 'Monthly';
}

function dateLabel(timestamp: number | null | undefined): string {
  if (!timestamp) return '—';
  return shortDate(new Date(timestamp));
}

function agoLabel(timestamp: number | null | undefined): string {
  if (!timestamp) return 'Never';
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return shortDate(new Date(timestamp));
}

/* Re-exported for the home screen chip without pulling in the whole store. */
export function licensePlanLabel(plan: PlanId | null): string {
  return planById(plan)?.name ?? 'Alpha0';
}
