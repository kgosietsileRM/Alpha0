# Alpha0 0.1.0 Â· React + Tauri project

Alpha0 is a React 19, TypeScript and Vite creative editor wrapped as a native desktop app with Tauri 2. The React source in this folder is the authoritative application: Artist, Writer, the local Marketplace, Developer node graph, floating export panel and the latest creative plugin starter packages are all implemented here.

## Requirements

- Node.js 20.19+ on the 20.x line or 22.12+
- pnpm 10+
- Rust 1.94+ (`rustup`)
- The platform prerequisites for Tauri 2 (WebView2 on Windows, Xcode command line tools on macOS, the WebKitGTK packages on Linux)
- `just` for the task recipes

## Run locally

```sh
pnpm install
just
```

`just` and `just dev` both launch the Tauri desktop app. The React UI runs on Vite inside the native window.

For the browser-only development server (no desktop window), run:

```sh
just web-dev
```

Tauri uses its own Vite port (`1420`), so `just web-dev` can stay open on `5173` at the same time.

## Build

```sh
just build           # web build in dist/
just build-portable  # single, self-contained dist/portable/index.html
just tauri-build     # native installers and executables
```

Tauri bundles are written to `src-tauri/target/release/bundle`.

## Verify

```sh
just typecheck
just test
just build-portable
just test-e2e
```

Browser tests default to the portable build. To test an existing server, set `KINETIC_URL` to its address. The older variable name is retained for the test harness only.

Use `just --list` to list every recipe, including `just format`, `just icons` and `just check`.

The app icon is generated from `src-tauri/app-icon.svg` with `just icons`; the generated icons live in `src-tauri/icons`.

## Desktop shell

The desktop window uses a custom title bar (`decorations: false`): drag the top bar to move the window and use the minimize, maximize/restore and close controls at the right. Window operations are handled in `src/components/WindowControls.tsx`.

Desktop WAV and PNG-sequence audio exports use a bounded Rust PCM16 encoder on a background thread. Loading Alpha0 studio PCM16 WAVs also uses Rust to decode samples and calculate waveform peaks; recorded takes use Rust PCM encoding and decoding before being saved. Imported audio waveform peaks are calculated in Rust after browser audio decoding. Offline beat detection also analyzes bounded audio in Rust; live audio-reactive previews remain in TypeScript. ZIP assembly for image sequences, artboards and material maps also runs in Rust when the request fits the native limits. Mesh binding packs the alpha silhouette and labels its components in Rust before constructing the mesh. Wand, quick and object pixel selections, crop, clear, flat-color and gradient bucket fills, gradient painting, magic erase, selected moves, content-aware moves, sampled patches and convex perspective crop projections process bounded pixels in Rust on desktop. Material normal-map, packed ORM and channel-isolation exports use Rust processors; material-proof histograms also use Rust with coalesced preview requests. Footage slow-motion block matching and motion-compensated frame blending, and GIF export palette quantization, mapping and frame compression, also run in Rust when requests fit the native limits; other live preview processing remains in TypeScript. Offline audio mixing uses Rust on desktop for direct clips and for bounded plain-timeline console mixes, including clip and strip racks, automation, pan/fades, buses, sends/returns, ducking and effect tails. Pure-synthesis node graphs made from tone and wave oscillators, value/math/clamp/mix/map-range/seeded-noise scalar nodes, gain, fader, envelope, mixer and audio-output nodes also mix in Rust, including scalar modulation and static group fades; graphs with clip inputs, processors, other scalar nodes or outputs, nested child scenes, reel cuts, live taps or pre-roll history lead-in stay on the TypeScript mixer, which is also the browser and portable fallback. Graph WAV exports use the native encoder on desktop and the existing TypeScript encoder in the browser. If a native command fails or exceeds its 64 MiB input limit, the app falls back to the TypeScript implementation. Playback and live monitoring remain Web Audio/TypeScript, and this is still an incremental migration rather than a complete native rendering engine.

The native capability is `src-tauri/capabilities/media-editor.json`. It grants core window/event access, scoped file-system read/write inside Documents, Downloads, Desktop, Pictures, Audio, Video and AppData, dialogs, and shell open plus scoped execution of `ffmpeg`, `ffprobe`, `sox`, `convert` and `magick`. The matching plugins are registered in `src-tauri/src/lib.rs`; adjust the scopes rather than widening them globally.

## Current scope

Projects save as `.a0`, templates as `.a0t`, custom nodes as `.and`, and declarative plugins as `.a0x`. Marketplace is local/offline; public accounts, publishing and payments require future services. Developer's visual graph builds constrained panel plugins. Limited creative `.a0x` graphs can be packaged in Artist and installed locally. The full synthesizer and MIDI workflow, Lightroom-like editing suite, vector effects suite, linked Developer graphs and creative-graph authoring directly in Developer are not complete.

See [Alpha0 guide](docs/alpha0.md) for usage and precise limitations. The [Artist reference](docs/artist-reference.md) preserves the earlier detailed guide, but its old product names and file-format instructions are historical.

## Licensing

Alpha0 is sold as Personal, Studio and Studio Team. One key covers all five platforms and is paired with the buyer's email. Activation happens online in **License & plans** (Help menu, Home chip, or any gated action) and binds the license to a device fingerprint generated on that machine; the app then verifies an ES256 token offline, so editing and rendering never require the network.

- Catalog (prices, limits, entitlements): `../pricing/catalog.json`, mirrored in `src/licensing/plans.ts`
- Core layer: `src/licensing/` — `keys.ts`, `device.ts`, `token.ts`, `status.ts`, `api.ts`, `store.ts`, `gate.tsx`
- UI: `src/components/LicenseManager.tsx`; a gated action calls `requireFeature('export')` and opens the dialog when the license does not cover it
- Native device hints: `src-tauri/src/device.rs` (`device_identity`)
- Service and deployment: `../licensing/server/README.md`; architecture: `../docs/licensing.md`
- Verified students can hold a Studio license for up to 24 months free, issued as two 12-month terms (`program: "student"`). The app reflects the `program` claim with a "Student · N days left" chip and a "Student Studio term" detail line; it does not verify enrolment — that happens in the license-server admin flow. Student terms allow 2 devices and 2 profiles and omit hosted review and priority support.

Point the app at the local service with `A0_LICENSE_PROXY=http://127.0.0.1:8787` and issue a development key with `node ../licensing/server/src/cli.mjs issue --email you@example.com --plan studio --mode annual`.

The plans tab sends buyers to `VITE_STORE_URL` (default `https://alpha0.studio/pricing.html#plans`) with plan, billing and seat parameters; the site opens the matching order dialog. Set `VITE_STORE_URL` when deploying the site somewhere else.
