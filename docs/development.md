# Voxril development & architecture

How Voxril is put together, how to build it locally, and where it's heading. Contributing rules and the
pre-PR checklist live in [CONTRIBUTING.md](../CONTRIBUTING.md); the release pipeline is in
[releasing.md](releasing.md).

---

## Architecture and module map

```
┌─────────────────────────────────────────────────────────┐
│                   Desktop Shell (Tauri 2)                │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────┐ │
│  │  React SPA   │◀─▶  Rust Core   │◀─▶  Python Engine  │ │
│  │  (Vite + TS) │  │  (Commands)  │  │  (PyTorch MPS)  │ │
│  └──────────────┘  └──────────────┘  └────────────────┘ │
└─────────────────────────────────────────────────────────┘
```

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | React 19 + TypeScript + Vite 8 | UI, Ant Design 6 dark theme, Zustand state, React Router |
| Rust core | Tauri 2 commands | file/workspace handling, audio decoding, merge & export, SQLite history, process control |
| Python engine | PyTorch MPS + ONNX Runtime | RVC v2 inference, training pipeline, vocal separation (`audio-separator`) |

Live mode adds a Rust real-time audio engine (`src-tauri/src/audio_engine/`): mic capture → F0 detection →
melody snap → phase-vocoder retune → mix with the instrumental.

---

## Workspace layout

The workspace is the `workspace/` folder inside your data folder, and there is only one layout:

| Folder | Holds |
|---|---|
| `inputs/` | raw source audio and training audio |
| `work/` | datasets, runs, cache, cover jobs |
| `outputs/draft` + `outputs/final` | drafts, and finalized keeps |
| `models/<voice>/weights` | per-voice weights, indexes and run batches |

See [ARTIFACT_LIFECYCLE_AND_WORKSPACE_LAYOUT.md](ARTIFACT_LIFECYCLE_AND_WORKSPACE_LAYOUT.md) for the full
lifecycle and cleanup rules.

---

## Development setup

Prerequisites: Rust toolchain, Node 20+, pnpm 10+, Python 3.10+ (for development only — the packaged app
bundles its own runtime).

```bash
git clone https://github.com/Harrison-Yuan/Voxril.git
cd Voxril

# Bundled Python runtime (not committed; fetched once for packaging)
bash tools/fetch_python_runtime.sh

# Python side — `pnpm build` runs tools/verify_build_deps.py --quick against this venv
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Frontend dependencies (pnpm workspace includes web/)
pnpm install

# Tauri CLI
cargo install tauri-cli --version "^2"   # or: npm install -g @tauri-apps/cli@^2

pnpm dev    # Vite on :1430 + the Tauri window
pnpm build  # bumps the patch version, then builds the .dmg
```

UI-only changes can be developed in a browser: `pnpm -C web dev` — no models or Python venv needed.

---

## Release

Push a `v*` tag — or run the **Release** workflow manually to rebuild an existing tag.
[release.yml](../.github/workflows/release.yml) builds the `.app` with the Tauri CLI, wraps it into a DMG
with `hdiutil`, takes the version from the tag, publishes the Release with a `SHA256SUMS.txt`, and signs +
notarizes the build when the Apple secrets are configured (so users can double-click it). See
[releasing.md](releasing.md) for the secrets, the cold-start checklist and troubleshooting.

---

## Roadmap

- [x] Voice model training (preprocess → feature extraction → train → index)
- [x] Vocal separation (BS-RoFormer + MDX-Net)
- [x] Offline voice conversion (PyTorch MPS + ONNX)
- [x] Merge converted vocals with the instrumental and export
- [x] One-click cover pipeline (separate → convert → merge in a single run)
- [x] Output library with star, finalize and a 7-day trash
- [x] Per-voice training batches with archived weights
- [x] Live singing with real-time retune, synced lyrics and a desktop lyric window
- [x] Bundle a Python runtime so users don't need to install Python
- [x] One-click onboarding wizard for first-time users
- [x] Windows support (x64 installer, CPU inference by default)
- [ ] Pre-trained voice gallery (download & sing)
