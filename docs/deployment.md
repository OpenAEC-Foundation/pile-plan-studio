# Build and Deployment

Open Pile Plan Studio's browser application is a static Vite build. It needs no
application server, database, or native file-system access.

## Development prerequisites

Use a current Node.js 22 or 24 release (CI uses 22), stable Rust, `wasm-pack`,
and the `wasm32-unknown-unknown` Rust target. The npm build and development
scripts regenerate the browser core; do not edit generated WASM files manually.

Native Rust tests and Tauri builds compile HiGHS and require a C++ toolchain,
CMake on `PATH`, and libclang for bindgen. On Windows, use the MSVC C++ build
tools and set `LIBCLANG_PATH` to the directory containing `libclang.dll` if it
is not discovered automatically. If CMake selects an unavailable Visual Studio
version, set `CMAKE_GENERATOR` to the installed generator, for example
`Visual Studio 17 2022`. These are build-time dependencies; desktop users do not
need to install HiGHS separately.

Desktop optimization starts an isolated worker from the same application
executable using the internal `--opps-ilp-worker` argument. It communicates only
through parent-owned pipes and creates no window, MCP listener or project-file
writes. No sidecar executable or additional runtime installation is required.
Desktop acceptance must exercise Stop during spatial optimization, verify that
the worker has exited before the UI leaves its stopping state, and then start
another run. Also verify Cancel discards the preview and closing the app leaves
no optimizer worker behind.

The Tauri crate is outside the root Rust workspace. From the repository root,
verify both independently:

```powershell
cargo test --workspace
$env:CARGO_TARGET_DIR = Join-Path $PWD 'target'
cargo test --manifest-path apps/pile-plan-studio/src-tauri/Cargo.toml
```

A short target directory helps avoid Windows MSBuild path limits. The repository
root `target` directory works for typical checkouts; use a shorter absolute
path if needed. This override also moves locally built installers beneath that
target directory. CI uses the default Tauri target path shown in the workflow.

## SuperCloud browser build

Run `npm run build:platform` from `apps/pile-plan-studio`. The separate
`dist-platform/` bundle uses relative asset URLs for a path such as
`/werkplek/app/pile-plan-studio/`. It omits analytics, feedback and external
links, includes local fonts and WASM, and publishes `mcp-tools.json`.
The ordinary browser and desktop build commands keep their own output.

The platform expects the Blueprint host to inject `window.openaecHost`
before startup or signal `openaec-host-ready` after injection. Projects use IFCX. Open lists the
documents in the current Docs folder. Save reads the latest contents and
sends the merged project with that version and ID. Importing an older
`.ifcpp` file creates a new `.ifcx` file on first save. Save As creates and binds a new
file. The returned name is shown when Docs saves a conflict copy. A read-only
document can be inspected and saved as a separate copy. CSV and XLSX exports
use the host's download interception. The host also supplies language, theme
and optional persistent settings.

For local acceptance, serve the bundle under a nested path and frame it with
`sandbox="allow-scripts allow-modals"`. Serve module, worker, font and WASM
assets with the cross-origin headers required by the opaque frame, and use the
SuperCloud module-worker and download shims. Inject a test host and exercise
launch from Docs, Open, Save, Save As, a read-only file, and the assistant
bridge. See [the Blueprint contract](https://github.com/OpenAEC-Foundation/OpenAEC-Blueprint/blob/main/docs/supercloud-koppeling.md).

## Browser build

From the repository root:

```powershell
cd apps\pile-plan-studio
npm ci
npm run build
```

The deployable files are written to:

```text
apps/pile-plan-studio/dist/
```

Deploy the complete contents of this directory from one commit or release tag.
This includes the Rust core WASM, HiGHS WASM and Worker assets; the browser solver
does not load its executable code from a CDN.

To publish the browser app, manually run the
[site workflow](../.github/workflows/live.yml) on `main`:

```powershell
gh workflow run live.yml --ref main
```

The workflow builds and deploys the `main` commit selected at dispatch. Merging
and pushing to `main`, deploying the browser app, and preparing a desktop
release are separate operations. Desktop installer builds use
[`release.yml`](../.github/workflows/release.yml), with release tags and manual
dispatch as described below.

The [OpenAEC product page](https://open-aec.com/open-pile-plan-studio/) is
maintained in the separate `OpenAEC-Foundation/website` repository. Its download
block selects actual published Windows/macOS/Linux assets, while its release
notes come from that website's generated release data. Publishing an app build
or release does not itself update the product page: let the website data update
and deploy, then verify the displayed version, direct installer link, and release
notes on the live page. If changing shared website CSS or JavaScript with
long-lived caching, version the asset URL in every affected language page; the
download anchor must leave its title visible below the sticky navigation.

## Hosting Requirements

- Serve the application over HTTPS.
- Serve `.wasm` files as `application/wasm`.
- Preserve hashed files below `/assets/`.
- Return `index.html` for unknown application navigation routes.
- Do not cache `index.html` indefinitely; hashed assets may use long-lived
  immutable caching.
- Do not add cross-origin isolation headers unless the hosting platform has been
  tested with file import and download.

## Verification

After deployment, test in current Chrome and Edge:

1. The sample project opens and pile-option analysis completes.
2. Pan, zoom, click selection, Shift+click, and Shift+drag work.
3. A CSV/XLSX project import completes.
4. IFCX download opens a save prompt and produces a project that can be
   reopened.
5. The WASM request returns successfully with no console or MIME errors.
6. Optimization starts its HiGHS Worker, updates the best-found plan, and
   supports stop-and-use-best and cancel without corrupting the project.
7. Opening the browser app in an OpenAEC Installer tab reaches the home screen
   and opens the sample project. The tab uses the browser's WebAssembly core.

The browser build and Windows desktop build use the same Rust calculation core.

## Release versions and preparation

The app `package.json` is the source of the product version and release metadata:
`version`, `release.channel` and `release.date`. Set `release.channel` to
`stable` for a stable release or `alpha` for a prerelease before preparing its
version. The app displays the version and adds a badge for alpha builds.
The GitHub draft uses the selected channel. Both channels share the numeric
version sequence.

New releases use `YYYY.W.N` and tags use `vYYYY.W.N`, without an alpha suffix or
leading zeros. `YYYY` is the ISO week-numbering year, `W` the ISO week and `N` a
sequence starting at zero for each week. For example, 1 January 2027 belongs to
2026 week 53, while 4 January belongs to 2027 week 1. No next release week is
fixed in advance. Existing published tags remain unchanged. The legacy `0.x.y`
development version remains buildable until an actual release is prepared;
it cannot pass the new release gate and its release date must be `null`.

From `apps/pile-plan-studio`, preview preparation, then prepare when the release
date and source contents have been chosen:

```powershell
npm run release:prepare -- --dry-run
npm run release:prepare
```

The default date is today's date in `Europe/Amsterdam`. For a reproducible,
explicit input, use `--date YYYY-MM-DD` with the chosen actual release date.
Preparation reads local and current remote tags and chooses the highest numeric
sequence for that ISO week plus one, or zero if none exists. All release channels
share that sequence. A remote read failure stops preparation before any write.
A tag, including one whose build failed, reserves its number. Build retries on
the same tag use the same source commit and version.

Preparation synchronizes npm, all three Rust crate manifests, and Tauri config;
refreshes the npm and both Cargo lockfiles; and regenerates WASM with the existing
`npm run build:wasm` script. Install the prerequisites and run `npm ci` first.
Only the product package versions may change in the lockfiles: dependency
upgrades are rejected. An ignored `.release-preparation.json` marker retains the
dependency baseline if a generator fails. The normal consistency check rejects
an incomplete preparation. Resolve the reported cause and rerun with the same
date; do not bypass the check by deleting the marker. Inspect the resulting diff.

```powershell
npm run release:check
npm run release:check -- --release --publish --available
```

The first command checks all source versions, lock records and generated WASM
package metadata without network access or dependence on today's date. Tests
and browser builds include this check. The second command additionally requires
the new release format, checks the current Amsterdam publication week and verifies
that the intended tag is still unused locally and remotely. Run it immediately
before tagging; if another release used that number, prepare again. Preparation
does not reserve a remote number or create any Git refs.

## Windows release build and proof

Windows packaging explicitly uses NSIS both locally and in CI. A local build is:

```powershell
npm run tauri build -- --bundles nsis
```

MSI requires a separately designed version mapping: its major version cannot
exceed 255, so the year cannot be used directly. macOS uses a universal DMG;
Linux uses deb and AppImage. See the [Tauri configuration reference](https://v2.tauri.app/reference/config/#wixconfig).

Before tagging, run the Rust and separate Tauri tests above, then `npm test` and
`npm run build`. Check both About views in the browser and desktop. Verify the
actual running executable path and product version. Prepare release notes and
update current-release references such as the README badge at release time.

The [release workflow](../.github/workflows/release.yml) supports release
candidates, tagged releases, and platform proofs:

- A manual branch dispatch with `release_candidate=true` builds and signs all
  three platforms from the selected commit. After native tests, signing, and
  package acceptance pass, the final job creates the tag and attaches those
  same packages to an unpublished GitHub release draft using the prepared channel.
- A `vYYYY.W.N` tag push validates the prepared commit and builds all three desktop
  platforms. Windows uses Azure signing for the app, NSIS uninstaller and
  installer; Linux signs its downloads with OpenPGP; macOS signs/notarizes/staples
  a universal app and DMG. Native tests and package checks run before the signed
  Linux/macOS GUI scenarios. Only after every build and runtime job succeeds
  does the final job assemble a GitHub release draft. Version/tag mismatches
  fail before building; package versions are checked again after the build.
- Manual dispatch without `release_candidate` takes a `release_tag` in the same format and checks it against
  the selected prepared source. By default it builds an **unsigned proof** and performs the
  version, installation, executable-path and launch checks on the disposable
  runner. It uploads a workflow artifact, skips signing and never creates a
  GitHub release. This does not prove the signing route.
- Manual dispatch with `sign_proof=true` explicitly enables a **signed proof**
  using the existing Azure identity. It checks all three signatures on the
  installed files and uploads the installer, app, uninstaller and JSON signature
  report as a workflow artifact. It never creates a tag, draft or GitHub release.

Packaging first builds the app without bundling. The Azure action signs that
binary and installs its supported signing tools. Tauri then bundles with a
temporary `bundle.windows.signCommand` configuration, re-signing the app after
patching its bundle metadata and signing the NSIS uninstaller and installer.
Signing metadata stays under `RUNNER_TEMP`; credentials are passed through the
environment and are not written into the configuration. Ordinary local builds
and default unsigned proofs need no signing credentials.

For an explicitly authorized signed test on a feature branch, without publishing:

```powershell
$signingInfo = node tools/release.mjs info | ConvertFrom-Json
$signingBranch = git branch --show-current
gh workflow run release.yml --ref $signingBranch -f "release_tag=$($signingInfo.tag)" -f sign_proof=true
```

Use the tag-format value matching the tested branch's prepared source version;
this input validates the version and does not create or move that tag. Inspect
the workflow summary and `signatures.json`, including the installed app and
uninstaller. Signature and silent-install tests do not reproduce SmartScreen
reputation checks after an ordinary browser download.

Manual dispatch is available once the workflow exists on the default branch.
Local route and validator tests exercise the release logic. To verify tag
delivery or a manual dispatch, inspect the corresponding GitHub Actions run.

## Linux and macOS packages and proof builds

Manual dispatch of the existing `release.yml` accepts `proof_platform`:
`windows` (default), `linux`, `macos`, or `all`. Release candidates and tag
releases build all platforms. Proof runs use the selected platforms.
Push and workflow execution require separate authorization.
Independent platform selections use separate workflow concurrency groups, so a
Linux proof does not hold a macOS proof in the queue.

After editing the acceptance checks, use a signed Linux or macOS proof to
exercise packages from an existing run. Pass `linux_proof_run_id` for the Debian
package and AppImage, or `macos_proof_run_id` for the universal DMG. For example:

```powershell
gh workflow run release.yml --ref $releaseBranch -f "release_tag=$releaseTag" -f proof_platform=linux -f sign_proof=true -f "linux_proof_run_id=$sourceRunId"
```

The source run must be a dispatch of this workflow on the same branch in this
repository. Its packages must still be available and the build and native
workspace, Tauri and frontend test steps must have passed. Before downloading,
CI compares the application, Rust workspace, toolchain settings and WASM build
helper against the source commit. It then verifies package signatures and runs
the current acceptance checks on the selected platform. The report records the
package commit and source test evidence alongside the verifier commit. Changed
application source needs a fresh build. Release candidates, tag releases and
unsigned proofs require freshly built packages.

Linux builds AppImage and Debian packages on Ubuntu 22.04 x64; runtime jobs
install the Debian package and launch both formats on Ubuntu 22.04 and 24.04.
AppImage uses its normal FUSE route. macOS builds a universal Apple Silicon/Intel
DMG with a configured minimum of macOS 15.0, then inspects and launches the same
DMG on native `macos-15` and `macos-15-intel` runners. The Apple Silicon builder
runs the native Rust/Tauri and frontend tests once. The matching Intel source
tests run in parallel with the builder. The draft waits for both test suites
and all package checks. Linux and macOS retain native HiGHS.

### Cargo cache and build timing

Windows, Linux and both macOS build jobs cache Cargo dependencies for the root
workspace and the Tauri crate. GitHub scopes caches to the ref and lets release
branches and tags restore compatible entries from the default branch. An
unsigned proof of the selected platforms on `main` can seed that shared cache
when a compatible entry is missing. Cargo dependencies are cached separately
for each operating system, runner architecture and Rust toolchain.

To measure the benefit, run the same proof twice on the same branch and commit
and compare the Cargo test and bundle durations, including cache restore and
save time. Use the Actions job timestamps to compare overall duration and
runner wait time separately:

```powershell
gh run view $runId --json headSha,createdAt,updatedAt,jobs
```

`sign_proof=false` produces unsigned proofs. `sign_proof=true` requires existing
organization credentials and fails if they are unavailable. macOS reuses
`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`,
`APPLE_API_KEY_CONTENT`, `APPLE_API_KEY`, and `APPLE_API_ISSUER`. The certificate
and temporary keychain are removed in an always-run cleanup step. Both the app
and the DMG require Developer ID signing, notarization and stapled tickets.
Linux reuses secrets `OPENAEC_GPG_PRIVATE_KEY`, `OPENAEC_GPG_PASSPHRASE` and
variable `OPENAEC_GPG_FINGERPRINT`. It signs the AppImage, Debian package and
`SHA256SUMS`, exports the public key and checks the signatures again in a fresh
public keyring. Compare the full fingerprint with the organization's trusted
source before importing a downloaded public key. These are download signatures;
they do not configure apt repository trust or the Tauri updater.

Proof artifacts contain package metadata, dependencies, source SHA, version and
process paths. Their `interactive-acceptance.txt` explicitly records GUI checks
as **NOT RUN**: a surviving process does not prove webview readiness. Before
claiming platform support, verify native open/save/save-as, Unicode paths,
CSV/XLSX import/export, IFCX reopening, the shared native/browser ILP fixture,
optimization stop/cancel/apply and undo, plus session-gated MCP access on each
OS. Check Finder/open-with both cold and with the app already running. Test
additional distributions or older macOS releases before making compatibility claims.

Automated proof results verified on 2 November 2026:

- [Linux signed proof](https://github.com/OpenAEC-Foundation/pile-plan-studio/actions/runs/41428425085):
  AppImage and Debian package signed with the existing OpenAEC GPG signing subkey;
  both formats started on Ubuntu 22.04 and 24.04 x64. Downloaded checksums and
  detached signatures were independently verified against the known organization
  fingerprint `13F6D414ADEE4ED4CD09AC60601D86C93C504D29`.
- [macOS package verification](https://github.com/OpenAEC-Foundation/pile-plan-studio/actions/runs/41436989346):
  the same universal DMG was verified and started on macOS 15.8.2 arm64 and
  macOS 15.7.9 Intel. Both the app and DMG passed Developer ID/Gatekeeper and
  stapled-ticket checks. The [source build and notarization job](https://github.com/OpenAEC-Foundation/pile-plan-studio/actions/runs/41431616378/job/125231363662)
  produced that DMG; the verification run records its source commit and reuses
  successful native/frontend tests only after confirming identical application
  source. The DMG SHA-256 is
  `c0f353db601300ff2df4b3a852433c4051842d6e4e87390141739e1c3ae43731`.

Apple ticket delivery briefly lost its CloudKit connection during these proofs.
The helpers retry ticket stapling/validation at most three times for delivery
errors 65/68; other errors and exhausted attempts still fail. Rejected notarization
is never accepted by this retry path.

These remain workflow proof artifacts. GUI acceptance is recorded separately
below; public Linux/macOS downloads remain pending. No release is created by dispatch.
Release integration, a new version/tag, public download links and the separate
product website remain subsequent work after reviewing platform evidence.

### Packaged desktop acceptance

The Linux/macOS runtime jobs in `.github/workflows/release.yml` exercise signed packages
through the operating system's accessibility APIs, with native keyboard and
pointer input. The controller is external to the application: the delivered
app has no test plugin, test HTTP listener or modified signature. The runtime
jobs have read-only repository/Actions permissions. A separate final job has
permission to assemble an unpublished draft after all checks succeed.

The four scenarios cover the rendered drawing and desktop scale; native
open/save/save-as/cancel/overwrite/reopen with Unicode and space-containing
paths; CSV/XLSX export with source-data checks; installed OS file association
both cold and warm; and an ILP run through the interface, visible progress,
cancellation without persisting previews, a committed new plan and one-step
undo. The 328-point sample includes example tension advice in the IFCX file.

Linux runs deb and normal FUSE AppImage scenarios separately on Ubuntu 22.04
and 24.04 x64. Debian installs the IFCX and IFCPP MIME definitions and desktop entry with
file-argument forwarding. A portable AppImage does not install host-wide file
associations; its corresponding scenario checks cold/warm file arguments.
Linux file-type checks use GIO, matching the tested graphical file opener;
headless `xdg-mime query filetype` reported generic JSON on these runners while
GIO recognized the installed IFCPP type. macOS runs the
same signed universal DMG on both ARM and Intel runners.

Each acceptance artifact includes `results.json`, screenshots, accessible UI
trees, actual executable path/version/OS/source evidence, and IFCX snapshots
before and after cancellation, optimization and undo. Review screenshots as
well as assertions. A startup helper's `interactive-acceptance.txt` describes
only that helper; the separate scenario report records GUI acceptance.
See `tools/desktop-acceptance/README.md` for controller setup and coverage.
MCP client acceptance remains separate under issue #48; these four desktop
scenarios concern issue #47 and do not complete its publication work.

The Linux acceptance checks exposed a missing file association in the first
proof package. The corrected [Linux build/signing job](https://github.com/OpenAEC-Foundation/pile-plan-studio/actions/runs/41445723226/job/125278295151)
adds the MIME definition and file forwarding in the desktop entry. Native
workspace, Tauri and frontend tests passed before packaging. The new deb and
AppImage checksums and all three detached GPG signatures were independently
verified against the organization fingerprint above. The revised SHA-256 values
are `24a3918307340958c6dce7ff6dff553502cc036da1abc5177336168a8df09354`
(deb) and `8be834c555b0cb570b96b823dccbaceb2c9897bbc1ed8fc4e1a51e854b11a99f`
(AppImage). The macOS DMG is unchanged from the notarized source proof above.

The [final packaged GUI acceptance run](https://github.com/OpenAEC-Foundation/pile-plan-studio/actions/runs/41452190108)
passed all four scenarios in each of these six configurations on 2 November 2026:

| System | Delivered package | Result |
| --- | --- | --- |
| Ubuntu 22.04 x64 | deb | 4 / 4 passed |
| Ubuntu 22.04 x64 | AppImage, normal FUSE launch | 4 / 4 passed |
| Ubuntu 24.04 x64 | deb | 4 / 4 passed |
| Ubuntu 24.04 x64 | AppImage, normal FUSE launch | 4 / 4 passed |
| macOS 15.8.2 ARM | universal DMG/app | 4 / 4 passed |
| macOS 15.7.9 Intel | same universal DMG/app | 4 / 4 passed |

The downloaded GUI evidence was also checked independently: cancellation and
one undo restore the entire persisted project content, and all six platform /
package combinations return 303 optimized locations and a cost of EUR 207,941 for
the same sample. Screenshots show the drawing, native dialogs, solver result
and the correct project after a warm file-open request. This records the agreed
four-scenario acceptance for the tested OS versions. Public downloads remain pending.

## Tagging and publication

Release builds collect one Windows installer, one universal macOS DMG and two
Linux packages from the same source commit. Producer filenames are normalized
before Linux signing so GitHub download names match the signed checksum file.
The final job preserves that file and signature as `SHA256SUMS-linux` and
`SHA256SUMS-linux.asc`; `SHA256SUMS` covers all four installers. The draft also
contains detached Linux package signatures, its public key/fingerprint and
`release-manifest.json` recording package digests, source commit and build run.

Draft assembly checks that the release is an unpublished draft with the prepared
channel and exact tag. A retry skips identical assets and uploads only missing files;
a different digest stops the job. Existing drafts are found through the complete
authenticated release list; GitHub's tag endpoint omits unpublished drafts.
For a transient failure, retry in the same workflow run to keep the original
commit and reuse artifacts from successful jobs. The job retry also reruns
dependent jobs. Use the numeric job ID (`databaseId` in the job list).

```powershell
gh run rerun $runId --failed
# Or retry one job and its dependents.
gh run view $runId --json jobs
gh run rerun $runId --job $jobId
```

Do not move a tag or replace published files. Manual proof dispatches never
reach this draft-creation job. Publish the GitHub draft when the installer
release is ready. Browser deployment and updates to the separate product
website each have their own workflow.

Use the release candidate dispatch for new releases. Commit the reviewed release
version and notes on a clean release branch, and push that branch without a tag.
From the repository root, verify the intended version and dispatch the workflow:

```powershell
$releaseInfo = node tools/release.mjs info | ConvertFrom-Json
$releaseTag = $releaseInfo.tag
$releaseBranch = git branch --show-current
node tools/release.mjs check --release --publish --available
gh workflow run release.yml --ref $releaseBranch -f "release_tag=$releaseTag" -f release_candidate=true
```

The workflow creates the tag on the exact commit that produced the packages.
For an in-place Windows upgrade check, also pass
`-f windows_upgrade_from=2026.47.1` with the published version to test. The
Windows runner checks the previous installer's signature, installs it, updates
it in place and checks the installed version before running the clean-install
check.
If tests fail before the tag exists, fix the branch and dispatch again with the
same intended version. If the final job fails after creating the tag, rerun the
failed job to complete the draft from the same artifacts. An existing tag on a
different commit stops the run.

Check the workflow summary and
downloaded installer's product version, Authenticode publisher and SHA-256 hash.
The runner checks installation and startup; manually check relevant native
interactions as well. Replace generated notes with the prepared release notes.
Immediately before publishing, from the exact tagged source, run:

```powershell
node tools/release.mjs check --tag $releaseTag --publish
$releaseInfo = node tools/release.mjs info | ConvertFrom-Json
$prerelease = $releaseInfo.prerelease.ToString().ToLowerInvariant()
gh release edit $releaseTag --notes-file target/release-notes.md "--prerelease=$prerelease" --draft=false
```

If publication has moved to another ISO week, prepare a new version, build and
tag. Leave the old tag unchanged and the old draft unpublished. Historical
consistency checks and rebuilds deliberately do not check today's week.

Finally verify the public release and signed download. Browser deployment and
the product website/download links are independent publication steps described
above; a successful Windows release does not establish that they are updated.

The repository requires access to these OpenAEC GitHub Actions secrets:

- `AZURE_TENANT_ID`
- `AZURE_CLIENT_ID`
- `AZURE_CLIENT_SECRET`
- `AZURE_ENDPOINT`
- `AZURE_TRUSTED_SIGNING_ACCOUNT_NAME`
- `AZURE_CERTIFICATE_PROFILE_NAME`

