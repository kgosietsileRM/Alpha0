set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]
set working-directory := 'app'

# Launch the Tauri desktop app
default: dev

# Launch the Tauri desktop app
dev: tauri-dev

# Launch the Tauri desktop app
tauri-dev:
    pnpm tauri dev

# Vite-only web dev server (no desktop window)
web-dev:
    pnpm dev

tauri-build:
    pnpm tauri build

install:
    pnpm install

build:
    pnpm build

build-portable:
    pnpm build:portable

build-apk:
    pnpm tauri android build --target aarch64 --apk

build-win:
    pnpm tauri build --bundles msi nsis

build-ios:
    pnpm tauri ios build

build-mac:
    pnpm tauri build --bundles app dmg

build-lnx:
    pnpm tauri build --bundles deb appimage rpm

typecheck:
    pnpm typecheck

test:
    pnpm test

test-e2e:
    pnpm exec playwright install chromium
    pnpm test:e2e

format:
    pnpm format

icons:
    pnpm tauri icon src-tauri/app-icon.svg

check: typecheck test
