/**
 * Deploy-time settings. Edit this file instead of hunting through the markup.
 * `releaseStage` switches the site between the pre-launch reservation flow and
 * real downloads: set it to "live" and fill in the download URLs.
 */
window.ALPHA0_SITE = {
  version: '0.1.0',
  releaseStage: 'prelaunch', // "prelaunch" | "live"
  salesEmail: 'hello@alpha0.studio',
  supportEmail: 'support@alpha0.studio',
  repoUrl: 'https://github.com/kgosietsileRM/Alpha0',
  catalogUrl: './catalog.json',
  // Absolute URLs (dmg, msi, AppImage, App Store, Play Store) once builds ship.
  downloads: {
    macOS: null,
    Windows: null,
    Linux: null,
    iOS: null,
    Android: null,
  },
  // Optional: a hosted checkout base URL (e.g. Paddle/Lemon Squeezy checkout).
  // Used for the "reserve" mailto until it exists.
  storeUrl: null,
};
