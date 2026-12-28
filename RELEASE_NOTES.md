# Open Pile Plan Studio Release Notes

## 2026.53.0

Projects are now saved as `.ifcx`. Older versions of the app cannot open these
files. The app still opens `.ifcpp` projects. The first save creates a new
`.ifcx` file and leaves the old one as it was.

### Added

- Open IFCX projects made by other applications and `.ifcgeo` files from Open
  Geotechniek Studio. The app reports what it found and what is missing.
- Take CPTs and foundation advice from an `.ifcx` or `.ifcgeo` project when you
  start a project or update its sources. If the file has several advices, choose
  which one belongs to the pile plan.
- Number piles per plan, with an optional prefix, suffix and leading zeros.
  Exports and change tables use these numbers.
- Export the pile plan as an IFCX drawing.

### Improved

- Saving to a shared file keeps the data of other applications and combines
  separate edits. If two people changed the same value, the app names the
  conflict and does not overwrite the file.
- CPTs keep their source ID, including leading zeros. Updating the sources in
  another order keeps manual CPT choices with the right CPT.
- Driving records show deviations from the plan in red. A different pile size
  counts as a deviation.
- The app has the same look as open-aec.com.

### Known limitations

- An IFCX section package opens as one project. Save your work as a new IFCX
  file, without the division into layers.

## 2026.52.0

### Fixed

- The Linux AppImage opens again on computers with a recent graphics driver.
  Its window stayed blank there.

## 2026.49.0

### Added

- Export the selected pile plan as a CAD drawing or PDF. Choose quadrants and
  include the pile symbols, tip-level regions and legend.
- Apply a coordinate transformation when importing CPT locations so they can be
  aligned with the project drawing.
- Filter cumulative pile-driving records by driving date. The date filter
  combines with the file and warning filters and preserves the original day
  numbering.

### Improved

- Fit CAD exports to the complete pile plan and align the IFCCAD export with
  Open CAD Studio 2026.48.

## 2026.48.0

### Stable desktop release

- Publish the first stable desktop release for Windows, macOS and Linux.
- Show the product version in the app and retain the engineering review
  notice. A qualified professional must verify results before they are used
  in foundation design, procurement or construction.
- Open the web app inside the OpenAEC Installer tab using the browser runtime.

### Compatibility

- Continue reading existing IFCPP project files, including legacy schemas
  1 through 9 and the current IFCX-based profile.

## 2026.47.1

### Added

- Choose filled tip-level regions or connection strips in the View ribbon.
  The project saves the style and visibility separately. Existing projects
  without a saved style open with filled regions.
- Record driving status notes and save driving status color visibility with the
  project. Toggle group conflict markers from the View ribbon.

### Improved

- Filled regions follow the plan outline and use shared boundaries around
  neighboring areas. In the pile options list, the tip-level color appears
  behind the size symbol, matching the viewer.
- Review driving record checks and edit driving statuses for multiple locations
  at once.

### Fixed

- Keep the New pile plan button below the list and reachable when scrolling.

## 2026.47.0

### Added

- Start from a dedicated screen with recent projects, a sample project and a
  guided flow for creating a project from source files.
- Recover unsaved browser projects after a reload. Choose how the browser and
  desktop app open on startup.
- Save named defaults for pile legends and costs and reuse them across projects.
- Show and edit pile numbers in the plan and match them to driving records.

### Improved

- Map source columns from their headings while inspecting sample values in
  source, pile-plan, driving-record and change-table imports (#60).
- Edit and reorder export columns in the export preview. Change-table export
  opens its preview after the location links are confirmed.
- Recognize square pile sizes such as `290x290` in a Type column. Show a
  warning next to the import button when pile assignments will be omitted.
- Automatically select all usable foundation-advice worksheets with their table
  settings collapsed. Set the number of piles per cap for a whole file or per
  worksheet. Identical advice values are counted once and conflicting values
  are reported before import.

### Fixed

- Align packaged desktop acceptance with the start screen and IFCX project saves.
- Let the macOS desktop MCP connection wait for request data from the client.

### Compatibility

- New saves use the IFCX alpha profile inside `.ifcpp` files. This release
  also reads existing IFCPP projects in legacy schemas 1 through 9.

## 2026.46.4

### Added

- Import daily CSV or Excel pile-driving records and match pile numbers by Revit
  Mark or location ID. Inspect plan checks, end blow counts and trends, blow
  energy, and nearby comparable piles from the driving records panel.
- Mark matched locations with warnings in the plan viewer for the selected
  driving log or across all imported logs.
- Save original driving records and check settings in the IFCPP project. Remove
  individual files and restore them through project history.
- Add a separate SuperCloud web bundle for opening and saving IFCPP projects
  through Docs and inspecting the project with the SuperCloud assistant (#58).
  Read-only Docs projects can still be inspected or saved as a separate copy.

### Improved

- Update the OpenAEC Blueprint components and icons used in the explorer,
  ribbon, legend and dialogs. Improve numeric field alignment and step controls.
- Keep internal Blueprint file metadata out of the Workplace bundle and mark
  assistant write tools for host confirmation (#64). Workplace tools use the
  `pileplan_*` names.

### Compatibility

- IFCPP schema 9 includes embedded driving records. Supported older IFCPP
  projects remain readable in this version.
- The SuperCloud bundle requires a host that implements the Blueprint contract.
  Docs and the assistant integration were tested locally in a sandboxed frame.
  Acceptance in the live Workplace is tracked in #63.

## 2026.46.0

This alpha brings the application interface onto the shared OpenAEC Blueprint
components, with consistent controls and themes across the browser and desktop.
It also adopts the approved white pile cap with three amber piles as its app logo.

### Added

- Apply the approved app logo consistently to the title bar, About page, browser
  favicon, Windows app/installer icons, macOS Dock icon and Linux package icons.
  Keep the original artwork and reproducible icon-generation checks in the source.

### Improved

- Migrate settings, inspection and optimization panels, imports/exports, source
  viewers, explorer, legend editor, ribbon, File menu, title and status bars to
  shared Blueprint controls. Retain compact layouts and Dutch/English labels.
- Improve icon clarity, table headings, ordinary-button readability, numeric
  stepping and alignment, and tooltips outside scrolling panels.
- Let the plan workspace follow the theme or use a separate light/dark background.
  Improve CPT labels and selection contrast, including high-contrast themes.
- Reopen recent IFCPP files on desktop. In the browser, retain up to ten local
  copies and offer **Save locally and continue** when switching projects with
  edits. Downloading an IFCPP remains a separate action; edits are not saved
  automatically into recent copies.
- Send public feedback through Open Feedback Studio without requiring a GitHub
  account, with optional images and private contact details for the maintainers.

### Fixed

- Run native project calculations and file processing off the desktop event
  thread. Limit tip-level-region requests to assigned configuration candidates
  instead of repeatedly transferring the full pile-option catalogue. Transfer
  bulk desktop analyses as compressed bytes while retaining all result facts
  and the original command route for older WebViews.
- Stop or cancel desktop optimization even during solver phases that cannot
  service interruption callbacks. Confirm that the isolated solver process has
  exited before finishing; Stop retains the latest validated solution, while
  Cancel discards it. A new optimization can then start normally.
- Finish lasso selection when releasing outside the viewer in browser and desktop.
  Clear unfinished rectangles on focus loss or leaving selection/lock editing,
  preventing stale lock gestures from surviving their editing mode.
- Recognize standard foundation-advice column order when generic spreadsheet
  headings omit CPT and tip-level names, without overriding explicit mappings.
- Clarify pile-assignment import choices after columns are linked manually and
  improve import-column row spacing.
- Keep current edits available when local project storage fails and show the
  error inside the project-switch warning.

### Compatibility

- Retain the signed Windows, Linux and universal macOS package routes introduced
  in 2026.45.1. Engineering calculations and IFCPP schema 8 are unchanged;
  supported older IFCPP projects remain readable.
- The application remains Alpha; engineering results require professional review.

## 2026.45.1

This alpha adds signed Linux and macOS desktop packages alongside Windows,
using the same Rust engineering core and IFCPP project format.

### Added

- A universal macOS DMG for Apple Silicon and Intel, requiring macOS 15 or newer.
  The app and DMG use Developer ID signing, Apple notarization and stapled tickets.
- Linux x64 Debian and AppImage packages, tested on Ubuntu 22.04 and 24.04.
  Detached OpenPGP signatures and a signed Linux checksum manifest are included.
- An all-platform release build that waits for native tests, package inspection
  and signed Linux/macOS interface acceptance before assembling a draft release.
  Installer checksums and a source/build manifest accompany the downloads.

### Improved and fixed

- Open IFCPP projects from Finder both at startup and in an existing macOS app
  window, including paths with spaces and Unicode characters.
- Register the IFCPP file type and pass selected files to the installed Linux
  app. The portable AppImage supports project arguments without installing a
  system-wide file association.
- Exercise the actual packaged drawing, native file dialogs, save/reopen,
  CSV/XLSX exports and optimization progress/cancel/commit/undo on Linux and
  both macOS architectures. The app contains no test automation plugin.

### Compatibility and limitations

- Engineering calculations, source-import rules and IFCPP schema 8 are unchanged
  from 2026.44.4. Supported older IFCPP projects remain readable.
- Linux coverage is Ubuntu 22.04/24.04 x64; AppImage execution uses FUSE.
  macOS coverage is macOS 15 on Apple Silicon and Intel.
- Existing Windows Authenticode signing remains in place. Linux download
  signatures do not configure an apt repository or an application updater.
- MCP client readiness is tracked separately in issue #48.
- The application remains Alpha; engineering results require professional review.

## 2026.44.4

This alpha adds compression and tension checks, flexible source and pile-plan
imports, and foundation advice for specific pile counts. It also improves
large-project interaction and makes location review consistent across workflows.

### Added

- Import optional design tension loads from standard tables or RFEM envelopes.
  Switch between compression and tension under **Plan**. Combined option statuses
  and drawing markers expose failures or missing data in either direction;
  status buttons switch directly to the affected direction. Zero demand passes
  its check with zero utilization.
- Include imported tension in cheapest default assignments and optimizer checks,
  with an explicit optimizer setting for compression-only runs. Pile-cap
  proposals redistribute compression and tension separately without netting.
- Preview selected files before assigning columns, with automatic recognition,
  editable header/data rows, worksheets and units. RFEM previews show processed
  locations rather than the original envelope layout. Completely empty selected
  force or resistance columns are rejected.
- Add several foundation-advice files at once. Import a worksheet per pile size,
  and advice applying to all cap counts or one exact count. Specific advice
  overrides general advice for matching CPT/size/tip/direction keys; explicitly
  missing specific values remain missing. Inspect the applicable advice for a
  selected pile and CPT directly in the highlighted advice table.
- Configure pile-plan import columns and identify locations by ID, coordinates,
  or both. Reuse the visual location editor for source refreshes, pile-plan
  imports and change tables, with editable tolerance, undo/redo and clear
  import-location/project-location terminology.
- Export proposed pile positions through configured CSV/XLSX exports, with
  deterministic export IDs, original-location provenance and an optional
  proposal code. Change tables treat replaced original positions as removed
  and proposed positions as added, without automatically linking them.
- Add optional governing-CPT, pile-length and technical-status export columns,
  with configurable status text/codes. Configure each change-table coordinate
  column to use old coordinates within the matching tolerance or new coordinates;
  X/Y default to retaining the old coordinates for stable downstream matching.

### Improved and fixed

- Speed up pan, zoom and selection on large projects by reusing calculation
  signatures, persistence snapshots and unchanged marker/group geometry. Replace
  per-marker blur filters with shared status glows and enlarge the status halos.
- Type symbol size and desired utilization limits directly by clicking their
  values. Enter confirms, Escape cancels, and both close the editor. Overlapping
  range handles can be separated again, including 0–0% and 100–100%.
- Focus selected locations and their selected CPTs, or reduce a multiselection
  to the inspected location. Sort the selection overview in spatial row order,
  keeping groups together and sorting members within each group the same way.
- Use one immediate tooltip layer, dismiss obsolete help after clicking,
  dragging or expanding, and omit help that merely repeats visible text.
  Source-data viewers now use the available panel height.
- Keep location review stationary after manual selection and bring automatically
  selected pending locations into view. Use the application undo/redo controls
  for matching edits and support bulk nearest-location matching consistently.
- Show optimizer-preview group conflicts for the displayed plan instead of the
  original plan. Reject late assessments after switching back to a previous plan,
  and restore completed technical assessments after a temporary pause.
- Label missing costs explicitly in both themes; show an unknown total rather
  than a zero subtotal when costs are missing. Correct Dutch CPT usage counts.

### Compatibility and limitations

- New saves use IFCPP schema 8. Supported older projects remain readable and
  usable without tension data; absent tension import remains distinct from zero
  demand and missing imported demand. Loads and resistances are supplied design
  values; the application applies no additional factors.
- Cap-specific resistance is a supplied per-pile design value. A one-pile advice
  table is not an automatic fallback for larger caps. Cap geometry, moments,
  eccentricity, soil-block effects and structural adequacy are not recalculated.
- Compression and tension can share columns in a standard advice table. Matrix
  layouts require separate worksheets for each direction.
- The bundled sample retains its geometry and RFEM tension loads and includes
  explicitly fictional tension resistances for software testing only. These
  values must not be used for foundation design.
- Proposed positions and export IDs are export representations, not new source
  locations. Existing unconfigured API/MCP export contracts remain unchanged.
- The application remains Alpha; engineering results require professional review.

## 2026.44.3

This alpha adds configurable pile-plan exports and change tables, with a large
visual workspace for reviewing old-to-new location links.

### Added

- Choose which pile plan to export without switching the viewed plan. Configure
  output columns, drag their order, rename captions, add or remove columns, and
  choose their content and formatting. Keep column settings and the live table
  preview in separate collapsible sections, initially closed.
- Configure dimension notation, coordinate/level units and additional text.
  Add spatial Mark numbering and tip-level codes using letters or numbers,
  ordered from high to low or low to high. Default captions follow the interface
  language; custom captions stay intact. New captions only receive a numeric
  suffix when the plain name already exists.
- Create a change table from a previous CSV/XLSX pile-plan table and a chosen
  project plan or new export file. Inspect worksheets, map source columns and
  units, and retain additional old data at linked locations. Output is a table;
  importing it into Revit or another target application is a separate step.
- Configure an optional change-code column: movement, size, tip level, additions
  and removals default to M/S/L/A/R, with editable codes, separator and movement
  threshold. Missing optional source fields do not produce false size/level codes.
- Preserve existing Marks and number additions above the previous maximum, or
  renumber the active new plan using the chosen rule. Removed rows retain their
  old Marks. Detect a candidate numbering rule from the previous table and allow
  it to be adjusted, including row/column tolerance.
- Review old/new links in an integrated pan/zoom drawing with a sidebar editor.
  Start on unresolved locations and advance after each decision. Select occupied
  partners directly to reassign them, use explicit added/removed decisions, or
  resolve remaining locations in bulk by nearest distance or as added/removed.

### Improved and fixed

- Reuse visual location review when refreshing load points from a new RFEM export,
  including load-only refreshes that retain the current foundation advice.
  Reviewed mappings carry linked assignments, locks and CPT selections to the new
  node numbers across plans; node numbers are not assumed to be stable identities.
- Distinguish old selection/hover with a dashed ring and new selection/hover with
  a solid orange ring. Escape or an empty drawing click clears selection. Pending
  badges and progress counters expose unresolved locations. Grid and all link
  lines start enabled; thin straight center-to-center lines render above symbols,
  without a halo, and coincident locations show no line.
- Keep export editing scroll positions stable while adding, removing or reordering
  columns, including change tables. Correct the old/new layer icons in dark themes.
- Keep the existing outline line weight while shrinking dash length and gaps at
  compact symbol sizes for context rings and pile-cap proposal contours. (#54)
- Clear obsolete optimizer outcomes when source data changes. Remap pile-cap
  proposal members through reviewed location links and warn when removed members
  require a proposal to be dropped.

### Compatibility and limitations

- Supported IFCPP project schemas and engineering calculations remain unchanged.
  Export column/numbering preferences are application settings; source tables and
  matching review are transient and are not stored in the project.
- Change tables retain removed rows and their original IDs/Marks. After full
  renumbering, a removed old Mark may coincide with an active new Mark.
- CSV/XLSX export remains unavailable for plans containing pile-cap proposals;
  save those variants as IFCPP or export a separate plan without proposals.
- Existing unconfigured API/MCP export writers retain their numeric/default
  contract. Browser and native interfaces use the same Rust matching/export rules.
- The application remains Alpha; engineering results require professional review.

## 2026.44.2

This alpha adds persistent pile-cap proposals and optional pile-count optimization,
with a compact overview for exploring changes within each pile plan.

### Added

- Propose one to twenty piles per cap using count, 90-degree rotation and Reset
  controls beside the selection's grouping action. Keep proposals independently
  in each pile plan, including after saving and reopening a project.
- Open **Plan > Pile cap changes** to compare original and proposed pile counts.
  Select and center a group at the current zoom, edit it directly above the list,
  or reset every proposal in the active plan with one undoable action.
- Optionally let the optimizer change pile counts in groups and at single-pile
  locations. Choose individual allowed counts and a maximum, defaulting to six.
  Existing larger groups are preserved, and locked groups retain their count.
- Weight differences in pile count between neighboring caps alongside the
  existing tip-level and pile-size weights.

### Improved and fixed

- Preserve insufficient-capacity and missing-data markers on proposal piles.
  Make tip-level regions follow the proposed layout.
- Keep the active plan's existing proposal display visible while count edits are
  validated, avoiding a brief flash of the original source layout.
- Reduce schematic spacing near neighboring locations while retaining symbol
  sizes and distinguishable pile centers. Keep count controls in fixed positions.
- Show compact, wrapping proposal and lock summaries in the explorer. Keep the
  proposal overview's row order stable during edits.

### Compatibility and limitations

- **CSV/XLSX export is not available for pile plans containing pile-cap proposals.**
  Save these plans as IFCPP, which retains all proposals, or export a separate
  plan without proposals. Export is blocked to avoid silently exporting only the
  original source locations.
- IFCPP schema 6 stores per-plan proposals. Supported older project versions
  remain readable. Proposal changes participate in recovery and undo/redo;
  original load points and assignments are retained.
- Proposals are indicative: original FEd values are added and redistributed
  equally using the source members' combined CPT selections. Moments, eccentricity,
  cap design and pile-group effects are not recalculated. Layout spacing is
  schematic, and indicative costs include piles but exclude cap costs.
- The application remains Alpha; engineering results require professional review.

## 2026.44.1

This alpha improves pile-plan exports, inspection within grouped selections,
and the readability of legends and side panels.

### Added

- Choose numeric pile sizes (`290`) or square dimensions (`290x290`) in one
  shared Excel/CSV export block. The choice is remembered across restarts.
  Square dimensions use the project's pile-shape settings; round and unknown
  shapes retain numeric sizes and unassigned cells remain empty. (#52)
- Re-import both export notations from CSV and XLSX. Equal square dimensions
  accept `x`, `X` or `×`; unequal or invalid dimensions are rejected with a
  source-cell diagnostic.
- Inspect a member of a selected group or multiple selection by clicking it
  again in the drawing. Keep the other context members visible with dashed
  gray rings, show the inspected count, and return to the entire selection. (#53)

### Improved and fixed

- Prioritize CPTs for both hover and clicking during manual CPT editing, even
  when load points are the stored foreground preference. Clear stale hover
  candidates when that priority changes and retain explicit Space cycling.
- Show the tip-level region color beside the numeric tip level in pile-option
  rows when using size-colored symbols and tip-colored regions. Preserve both
  color channels for single and multiple selections, even with regions hidden.
  Inactive levels retain a gray indicator and an explicit inactive label. (#50)
- Use consistent icons, aligned actions and one shared notation control for
  Excel and CSV exports.
- Apply the bundled interface font consistently to menus, dialogs and form
  controls. Improve secondary-text contrast across light and dark themes.

### Compatibility and limitations

- Numeric export remains the default for existing API/MCP callers.
- Supported IFCPP project versions and engineering calculations are unchanged.
  Inspection context remains transient; export notation is a user preference.
- The application remains Alpha; engineering results require professional review.

## 2026.43.2

This alpha unifies grouped location selection, streamlines CPT editing, and
improves foundation-advice import recognition.

### Added

- Use one shared location overview in Pile options, CPTs and the combined panel.
  Show group context, select individual members or whole groups, and navigate
  the current selection in group order. Resize or collapse the overview; four
  location rows are visible by default.
- Enable optional columns for governing resistance, the critical location's
  governing CPT and design load in multiple selection. The design-load column
  is also available for a single location. New columns are hidden by default.

### Improved and fixed

- Keep location selection synchronized between the drawing, source table and
  shared overview. Rename the load-point inspector to Pile options.
- Offer automatic CPT selection and nearest-only selection outside edit mode.
  Save CPT edits when selecting in the drawing or switching to Pile options;
  retain validation and a single undo step.
- Preserve automatic CPT selection when restoring and saving a group instead
  of accidentally saving an empty manual selection.
- Recognize more foundation-advice table layouts and capacity headers, with
  clearer source previews and diagnostics for unsupported or ambiguous data.

### Compatibility and limitations

- Supported IFCPP project versions and engineering calculations are unchanged.
- The application remains Alpha; engineering results require professional review.

## 2026.43.1

This alpha adds multi-source foundation-advice import and signs the Windows app,
uninstaller and installer with the Impertio publisher identity.

### Added

- Import pile-capacity advice from multiple CSV/XLSX files and selected worksheets.
  Recognize pile sizes, tip levels and capacity columns, and preview each source
  before applying the combined advice.
- Add advice to an existing project or replace a selected advice source while
  retaining the other sources. Keep source ownership in saved IFCPP projects.

### Improved and fixed

- Report identical duplicates, conflicting capacity values, empty cells and
  unknown CPT positions separately. Block conflicting advice before applying it.
- Preserve atomic project edits, undo/redo and the current-project checks when
  refreshing advice through the interface or desktop MCP connection.
- Explain which load-point or CPT files are still missing when creating a project
  instead of showing a misleading advice-selection error or empty preview.
- Sign the final Windows app, NSIS uninstaller and installer with trusted
  timestamps. Verify all three signatures, installation and startup during
  release builds.

### Compatibility and limitations

- Supported IFCPP project versions and engineering calculations are unchanged.
- Valid code signatures do not guarantee the absence of SmartScreen reputation
  warnings for a newly downloaded release.
- The application remains Alpha; engineering results require professional review.

## 2026.43.0

This alpha improves CPT editing for grouped load points, adds support for RFEM 6
exports, and introduces ISO-week release numbers with Alpha shown separately.

### Added

- Import RFEM 6 load-point coordinates and support reactions from a workbook
  containing both source tables. Read global Cartesian X/Y coordinates and
  paired Pz envelope rows, and skip summary rows.
- Use `YYYY.W.N` release numbers: ISO week-year, week and sequence starting at
  zero. Keep Alpha as a separate application status and GitHub prerelease flag.

### Improved and fixed

- Edit CPT selections for all selected load points or one group member, with
  per-location automatic/manual state and a count of changed locations.
- Preserve individual selections when saving without changes or changing only
  part of a group. Restore automatic selection and undo accepted changes as one
  project edit. CPT choices remain shared by all pile plans.
- Validate consistent application, Rust, WASM and Windows installer versions
  before release, and verify signed installer installation and startup in CI.

### Compatibility and limitations

- RFEM 6 coordinates and reactions must be in the same workbook; separate-file
  import is not supported. Invalid or inconsistent source rows are rejected.
- Supported IFCPP project versions and engineering calculations are unchanged.
- The application remains Alpha; engineering results require professional review.

## 0.4.3-alpha

This maintenance alpha simplifies project-session, import, and MCP orchestration
and strengthens regression coverage while preserving the engineering model and
supported project formats.

### Improved and fixed

- Show a specific duplicate-size message when adding a pile cost entry whose
  size is already saved, instead of reporting an invalid number.
- Centralize cost validation, immutable project edits, and shared browser/native
  request models. Remove obsolete helpers and an unused optimizer result route.
- Separate project editing, import previews, and MCP session lifecycles into
  focused modules with the existing revision and editing-permission checks.
- Add interaction tests for imports, costs, settings, tables, shortcuts, and
  application controls, replacing tests tied to implementation text.
- Verify the signed Windows installer's installation and launch on the build
  server before creating the release draft.

### Compatibility and limitations

- Supported IFCPP project versions and engineering calculations are unchanged.
- MCP remains available only in the Windows desktop app.
- This remains an alpha release; engineering results require professional review.

## 0.4.2-alpha

This alpha adds an MCP connection to the Windows desktop app. A local AI client
such as ChatGPT Desktop or Claude Desktop can inspect the open project, propose
edits, run optimization, and work with project files through the same Rust
engineering rules used by the interface.

### Added

- Enable a local, token-protected MCP connection in Settings. Reading and
  editing have separate session controls; editing starts disabled.
- Read project settings, load points, CPTs, advice, groups, plans, costs,
  technical assessments, and optimization results through MCP. Compare two
  named plans without changing the active one.
- Apply assignments, locks, manual CPT selections, grouping changes, settings,
  legend styles, project properties, and targeted source corrections. Bulk
  changes use Rust validation and one Undo step.
- Start, monitor, stop, or cancel optimization through MCP. The same time-limit
  preference is available in the app, including an explicit unlimited option.
- Create or refresh a project from converted CSV source data, import an existing
  pile plan, open or save IFCPP projects, and export a chosen plan to CSV/XLSX.
  Native file dialogs require the user's choice for local files.

### Improved and fixed

- Keep foundation advice when only CPT positions or identifiers change and
  equivalent CPTs can be reconciled during source refresh.
- Clarify that the coherence cost allowance is measured against the optimizer's
  cost reference, not the current pile plan.
- Keep MCP work tied to the currently open project revision and reject stale
  operations rather than applying them after the project changes.

### Compatibility and limitations

- MCP is available in the Windows desktop app. The browser app still uses the
  same Rust engineering core but does not expose an MCP listener.
- The MCP address stays local to this computer. Its access token is renewed
  each time the bridge starts and must be updated in the AI client.
- IFCPP project schema remains compatible with supported older projects.
  Engineering results still require professional review.

## 0.4.1-alpha

This alpha makes load-point groups explicit planning and optimization units,
with automatic grouping and project-saved manual overrides. It also improves
viewer alignment and stability across zoom, window resizing, and display scales.

### Added

- Select a whole group by clicking one member, or inspect an individual member
  from the selection list. Group and ungroup selected locations in the selection
  panel or grouping settings, with explanations when an edit is unavailable.
- Show group contours from the View ribbon. The contour follows Gabriel-connected
  group members rather than a convex hull. Conflicting assignments use a red
  contour and warning marker; complete selections use an orange contour.
- Review the number of manual grouping changes in Grouping settings and undo all
  of them. Manual groups and explicit separations are saved with the project and
  participate in undo and redo.

### Improved and fixed

- Use complete, transitive groups as optimization units with one pile
  configuration per group. Block disconnected manual groups and retain valid
  overrides when refreshing load-point source data.
- Preserve the project point at the viewer centre when resizing the window or
  moving it between displays. Render symbols, rings, contours, CPT labels, and
  tip-level regions in one SVG coordinate system, and stabilize grid lines on
  the physical-pixel lattice.
- Keep hover feedback on the pointed-at group member. Inspecting only one member
  shows its orange ring and one gray group contour instead of overlapping
  selection and related-member rings.

### Compatibility and limitations

- IFCPP schema version 5 stores manual grouping changes and group visibility.
  Supported older projects migrate when opened.
- This remains an alpha release; engineering results and assignment conflicts
  require professional review.

## 0.4.0-alpha

This alpha introduces HiGHS optimization in both the browser and Windows app,
with live results and more control over practical pile-plan coherence. It also
makes the inspection panels and pile-option tables easier to customize.

### Added

- Minimize pile-plan costs within configurable tip-level, size and configuration
  limits, or minimize differences between neighboring units within a cost budget.
  The default additional-cost budget is 5%; configuration limits default to unlimited.
- Use Quick improve for a local improvement without waiting for a full spatial
  solve. Feasible current plans and improved starting solutions help warm-start
  the solver.
- Follow the best validated solution live, with its score, lower bound and gap.
  View another pile plan while optimization continues, stop and use the best
  result, or cancel and discard the preview. Completed results belong to the plan.
- Choose specific candidate configurations using a matrix with row and column
  selection, and optionally skip locations that have no valid configuration.
- Inspect load points and CPTs together using the optional split view, with
  compact CPT details and a resizable divider whose position is remembered.
- Show, hide and drag-reorder pile-option columns. Preferences are remembered
  separately for single-location and multiple-location selections.
- Return from input sources to the active pile plan with a close button, keeping
  the current selection and viewport.

### Improved and fixed

- Replace the former greedy optimizer with one optimization panel. Use collapsible
  settings, clearer result quality, named output plans and preserved selections.
- Reject non-positive net design resistance as an unavailable pile option rather
  than accepting negative utilization.
- Improve warning text and link contrast, themed controls, numeric field stepping,
  validation styling and compact panel spacing.
- Refresh application dependencies.

### Compatibility and limitations

- Supported older IFCPP projects continue to open; legacy optimizer settings are
  normalized. New projects and saved optimizer outcomes use the current project format.
- Browser and desktop use the same Rust optimization model, solved by HiGHS.
  Search progress and run time can differ between platforms.
- Quick improvement does not prove global optimality. A solver stopped early or
  at its time limit returns the best validated result available, with its quality
  reported separately from the cost reference.
- This remains an alpha release; engineering results require professional review.

## 0.3.4-alpha

This maintenance alpha simplifies the Rust core and application structure while
preserving the engineering model and project format. It also keeps grouped load
points visually consistent across interface themes.

### Improved

- Split the Rust analysis and optimization implementation into focused feature
  modules, including pile options, CPT selection, source data, optimization,
  and pile-tip-level regions.
- Build and reuse one foundation-advice index per analysis request, and use the
  more precise `PileOptionAnalysisResult` name for the request-scoped result.
- Remove unused legacy and test-only APIs from the core and application,
  including obsolete pile-count handling.
- Organize application state, core clients, domain helpers, viewer layers, and
  side panels into clearer feature folders.
- Keep the related-group selection ring at the same neutral contrast in light
  and dark themes.
- Document the current module boundaries, domain ownership, and viewer colour
  invariants for future maintenance.

### Compatibility

- IFCPP schema version 4 remains current; no project migration is required.
- Browser/WASM and desktop/Tauri continue to use the same Rust engineering
  rules, with unchanged intended calculation outcomes.

## 0.3.3-alpha

This alpha supports millimetre-precise pile-tip levels, consolidates project
interpretation and validation in the Rust core, and updates the built-in pile
cost estimates with a documented CROW basis indexed to the latest definitive
CBS GWW price level available during preparation of this release.

### Added

- Enter, import, store, compare, and optimize pile-tip levels at millimetre
  precision, including projects whose available levels are less than 100 mm
  apart.
- Explain the source, price level, and scope of the built-in pile cost table in
  the Cost Settings panel, with a detailed derivation in the documentation.
- Validate persisted pile cost tables at the project boundary in the Rust core.

### Improved

- Use `Peil t.o.v. NAP` in Dutch and `Reference level` in English for the
  project level from which pile length and cost are calculated. The tooltip
  clarifies its relationship to the foundation and pile cut-off level.
- Centralize IFCPP project normalization, validation, serialization, runtime
  interpretation, and engineering decisions in the Rust core. Browser recovery
  now keeps project content opaque until the core accepts it.
- Remove superseded TypeScript, WebAssembly, and Tauri project-contract logic,
  leaving TypeScript responsible for React state and interface choices.
- Refresh built-in round and square concrete pile cost rates using CROW
  foundation cost ranges and the CBS GWW input price index. Existing projects
  and personal defaults remain unchanged unless the built-in defaults are
  explicitly selected.

### Compatibility

- IFCPP schema version 4 remains current. Existing supported projects continue
  to open and retain their stored pile cost table.
- Pile-tip levels stored by older releases remain valid; new projects may now
  preserve finer increments without rounding them to decimetres.

## 0.3.2-alpha

This alpha makes automatic load-point grouping configurable and visible,
rejects ambiguous coincident load-point positions at project boundaries, and
simplifies the spatial topology used for pile-tip-level regions. It also
improves desktop project opening and Undo/Redo feedback.

### Added

- Enable or disable automatic load-point grouping and set the maximum distance
  between connected group members. These settings are stored in the IFCPP
  project and participate in Undo and Redo.
- Show the other members of a selected group with neutral selection rings and
  explain the number of involved groups and marked locations for both single
  and multiple selections.
- Open associated `.ifcpp` files directly in the desktop app, including files
  opened while Pile Plan Studio is already running.

### Improved

- Reject load-point sources and IFCPP projects containing different locations
  at exactly the same coordinates. Import previews identify every conflicting
  location, and source refreshes leave the current project unchanged when the
  replacement data is invalid.
- Use load-point identifiers directly throughout the Gabriel graph, bounded
  faces, pile-tip-level topology, WebAssembly contract, and viewer geometry.
  The removed geometric-site indirection is no longer needed because
  coincident positions are invalid.
- Keep unavailable Undo and Redo buttons inactive while providing clear
  keyboard-shortcut feedback for Ctrl+Z, Ctrl+Y, and Ctrl+Shift+Z.

### Compatibility

- IFCPP schema version 4 remains current. Existing supported projects without
  explicit grouping settings use the automatic grouping defaults when opened.
- Manual load-point grouping remains planned for a future release.

## 0.3.1-alpha

This alpha makes legend activation specific to each pile plan and extends the
legend editor for comparing and coordinating multiple plan variants.

### Added

- Store active pile sizes and pile-tip levels separately for every pile plan,
  so switching variants restores the intended legend configuration without
  changing other plans.
- Select one or more pile plans as the assignment scope in the legend editor.
  The editor identifies configurations used outside that scope and explains
  duplicate symbols and colours in the affected plans.
- Encode pile size and pile-tip level with colour at the same time: pile-tip
  level colours fill the connected regions, while pile-size colours and the
  round or square shape from the cost table identify the load-point symbols.
- Pick manual colours directly from the selected colour scheme in addition to
  the native browser colour picker.

### Improved

- Reassign symbols and colours across the active legend items in the selected
  plan scope while preserving inactive items.
- Keep assigned configurations visible with a neutral marker when their legend
  value is inactive, and keep optimizer candidates aligned with the active
  configuration of the relevant pile plan.
- Keep the legend editor compact with collapsible encoding and plan-scope
  controls, equal active and inactive columns, and focused conflict details.

### Compatibility

- IFCPP schema version 4 stores legend activation per pile plan. Projects using
  schema versions 1 through 3 remain supported and are normalized when opened.

## 0.3.0-alpha

This alpha adds connected pile-tip-level regions, makes grouped pile
assignments and greedy optimization consistent, and provides clearer technical
feedback when pile configurations cannot be assigned.

### Added

- Show connected pile-tip-level regions in the plan viewer. Region boundaries
  are derived from the shared spatial topology and are coloured only where all
  boundary load points use the same pile-tip level.
- Treat nearby load points as assignment groups. Manual pile changes, default
  selection, locking, and greedy optimization now apply one common
  configuration to every group member or leave the complete group unchanged.
- Inspect aggregated pile options for multiple selected load points, including
  maximum utilization and the governing load point for each configuration.
- Open a compact list of the CPTs whose bearing-capacity data is missing for a
  configuration and navigate directly to those CPTs.

### Improved

- Distinguish missing bearing-capacity data, insufficient capacity, permanent
  grouped technical conflicts, and configurations excluded only by optimizer
  settings. The properties panel explains these states for single and multiple
  selections without relying on marker tooltips.
- Show every technically unassigned load point as a calm neutral marker while
  retaining the question-mark marker for assignments blocked specifically by
  optimization limits.
- Count unresolved optimization results by both load point and group, without
  treating permanent technical conflicts as optimizer failures.
- Use canonical pile-configuration identities throughout Rust, WebAssembly,
  project persistence, aggregation, grouping, and optimization.
- Keep map selection and status overlays centred on exact marker coordinates
  and below the selectable pile symbol.
- Rename the region control consistently to **Puntniveaugebieden**, give it a
  dedicated map-style icon, and enable the regions by default for the sample,
  new imports, and older projects without an explicit preference.
- Make symbol-size and preferred-utilization slider changes predictable in the
  project history: immediate Undo and Redo work while a slider has focus, and
  one continuous adjustment creates one history entry.

### Notes

- The optimizer remains a deterministic greedy heuristic and does not guarantee
  a global optimum. A future optimization method is tracked separately.
- Explicitly hidden pile-tip-level regions remain hidden when an existing
  project is reopened or its sources are refreshed.

## 0.2.2-alpha

This alpha adds live CPT-selection feasibility feedback, restores coordinate
inspection, and aligns selection behavior between source tables and the plan
viewer.

### Improved

- Preview CPT-selection feasibility while editing: single load-point
  selections show the design resistance for the assigned pile, while
  multi-selections show how often each CPT is governing. Governing CPTs are
  highlighted consistently in the table and viewer.
- Show localized X/Y coordinates consistently for inspected load points and
  CPTs in the properties panel and compact hover inspector, while omitting
  misleading coordinate values for multi-selections.
- Select load points and CPTs directly from their normalized source tables,
  including shared row highlighting, Explorer-style `Ctrl` toggles and
  `Shift` ranges for load points, selection persistence across workspace
  views, and clearing from the source header or with `Escape`.
- Use `Ctrl`+click to toggle individual load points in the plan viewer. Outside
  persistent box-selection mode, `Shift`+drag replaces the selection and
  `Ctrl`+`Shift`+drag adds to it; inside that mode, plain dragging replaces and
  `Ctrl`+drag adds.
- Source tables now measure their virtualized viewport immediately and after
  layout changes, keep pointer-driven selections stable while scrolling, and
  render all visible rows without requiring an initial scroll.
- Keep the ribbon tabs visibly separated from the title bar across interface
  scales.

## 0.2.1-alpha

This alpha makes constrained greedy optimization more predictable and easier
to inspect, adds persistent lasso selection, and completes the Windows
installer branding.

### Added

- Activate persistent box selection from the Plan ribbon. Plain dragging
  replaces the selection, clicking empty space clears it, and `Shift`+drag
  adds to the selection or controls the lasso during load-point lock editing.

### Improved

- Brand the Windows application, installer, and uninstaller with the Pile Plan
  Studio logo.
- Greedy optimization now keeps every enabled-value, utilization, size,
  tip-level, configuration, lock, and whole-plan limit in the shared Rust
  core instead of silently applying a fallback outside the selected
  configurations.
- Partial optimizer results explicitly report and persist load points that
  could not be assigned within the configured limits. The viewer distinguishes
  these outcomes from missing or invalid engineering options with a dedicated
  compact marker.
- Optimization summaries now report assigned, changed, and unassigned load
  points separately in both Dutch and English.

### Notes

- Configuration selection remains a deterministic local greedy heuristic:
  each step maximizes newly covered load points and then minimizes cost. It
  does not guarantee a global optimum; follow-up limitations are tracked in
  issue #31.

## 0.2.0-alpha

This alpha establishes a clearer project and application boundary, adds
inspectable imported sources, and makes pile-cost data reusable without
silently leaking project choices into other projects.

### Added

- Inspect normalized load points, CPTs, and foundation-advice rows directly
  from the project explorer, with combined column filters and sorting.
- Replace one imported source from its viewer while retaining matched pile
  assignments, CPT selections, project settings, and other source data.
- Store language, theme, interface scale, default currency, workspace panel
  layout, and explicit user cost defaults in one versioned user-settings file.
- Show or hide the explorer and properties panel from the View ribbon; both
  panels remain resizable and remember their last useful width.
- Require a pile head level when importing a new project and edit the project
  name, pile head level, and project currency through Project information.
- Add, edit, group, and remove pile-size cost rows. Project-used sizes are
  protected, missing rows are reported, and unrelated saved sizes stay
  available in a collapsed group.
- Save, load, or remove a personal pile-cost default explicitly, or restore the
  built-in catalog. Personal defaults apply automatically only to new imports.

### Improved

- IFCPP schema version 3 stores project currency, pile head level, viewer
  presentation, and currency-neutral costs while retaining migration support
  for schema versions 1 and 2.
- Keep equal X/Y geometry in the plan viewer and anchor the adaptive coordinate
  grid to the project origin, independent of panel dimensions.
- Keep world positions stable while resizing or hiding side panels, including
  across legend wrapping and application-scale changes.
- Use one shared compact interface scale in browser and desktop builds, with
  persistent desktop zoom controls and matching logical percentages.
- Preserve algorithm selection labels while manually refining CPT selections,
  and provide direct actions for restoring the algorithm or nearest CPT.
- Improve themed selects, number inputs, scrollbars, table filters, settings
  panels, and hover states across light and dark themes.
- Project viewer presentation participates in Undo and browser recovery, while
  workspace layout and reusable defaults remain application preferences.
- New-project cost catalogs merge personal, built-in, imported, and
  project-specific rows without dropping unmatched custom sizes.
- Source-table filtering no longer reads released React events during state
  updates.
- Windows release builds no longer open an accompanying terminal window; debug
  builds retain their console for development.
- Windows production builds start from bundled application assets and no longer
  depend on a running local development server.

### Notes

- Currency changes relabel amounts and do not convert numeric values.
- Source tables show interpreted project data rather than raw spreadsheet
  cells and remain read-only in this release.
- Automatic refresh from remembered source paths and imperial units remain out
  of scope.

## 0.1.9-alpha

This alpha adds project-scoped legend personalization and improves the visual
consistency and scaling of both the browser and desktop applications.

### Added

- Personalize pile-size and tip-level appearances through the legend editor.
- Choose whether pile size or tip level controls symbol shape, with the other
  property controlling color.
- Choose from 54 technical symbol and partial-fill combinations, including
  manually assigned colors and symbols.
- Reassign colors using Tableau Extended, Even Hue Spread,
  Colorblind-friendly, Rainbow, Light to dark, or Cool to warm schemes.
- Apply automatic symbol and color assignments to all legend items or only the
  active items while preserving manual overrides until explicitly reassigned.
- Scale the desktop interface from 50% to 150%, with `Ctrl+=`, `Ctrl+-`, and
  `Ctrl+0`, and save projects with `Ctrl+S`.
- Use a dedicated Pile Plan Studio application icon in the browser and Windows
  desktop application.

### Improved

- Legend usage updates immediately when assignments or pile plans change,
  without letting optimization alter project legend settings.
- Triangle partial fills now represent half of the visible inner area, and
  inactive editor items retain legible colors and controls.
- The browser starts with a more compact interface while pointer selection,
  lasso geometry, panel splitters, and modal placement remain coordinate-safe.
- Bundled fonts, themed scrollbars, corrected undo and redo icons, and native
  window controls improve consistency across light, dark, browser, and desktop
  environments.
- About views now show shared Pile Plan Studio product information and the
  build version instead of stale template content.

### Distribution

- This release includes the first signed Windows x64 NSIS installer published
  through the OpenAEC Azure Artifact Signing workflow.
- The browser build and signed desktop installer use the same Rust calculation
  core.

## 0.1.8-alpha

This alpha adds project history and browser recovery, and completes the first
single-plan file workflow for projects that contain multiple pile plans.

### Added

- Undo and redo project changes from the title bar or with standard keyboard
  shortcuts. History covers pile assignments, CPT selections, settings, pile
  plan management, source imports, and other persisted project content.
- Show a short history result near the bottom of the viewer, including the
  affected plan and number of changed assignments where relevant.
- Recover the latest browser project from IndexedDB after an accidental refresh
  or interrupted browser session.
- Resize the project explorer horizontally between compact and expanded widths,
  using the same lightweight drag behavior as the properties panel.

### Improved

- Excel and CSV exports now state that they contain the active pile plan and use
  that pile plan's name as the suggested file name.
- Importing a standard or Legacy pile-plan table now creates and activates a new
  pile plan named after the imported file. Existing plans remain unchanged and
  duplicate names receive a numeric suffix.
- Project pile-cost defaults once again come from the bundled sample data and
  are no longer silently changed across projects by editing one project.
- Activating the Load points or CPTs tab closes an open settings task panel,
  while selecting objects in the viewer keeps that task panel available.

### Notes

- Browser recovery is a convenience safeguard, not a replacement for saving or
  downloading an IFCPP project file.
- Excel and CSV contain one active pile plan. IFCPP remains the format for
  preserving all pile plans and project settings together.
- This release does not publish a Windows installer. The browser build and
  source code contain the 0.1.8-alpha changes.

## 0.1.7-alpha

This alpha adds per-plan load-point locking, a coordinate-based viewer grid,
and a more focused settings workflow.

### Added

- Lock and unlock load points per pile plan. Locked locations remain visible
  but dimmed, cannot be selected during ordinary plan editing, and are ignored
  by greedy optimization.
- Edit locked locations directly in the viewer using click and lasso
  interactions, with Apply, Cancel, and Unlock all controls.
- Show grid lines aligned to actual project coordinates, with adaptive spacing
  and a View-ribbon toggle.

### Improved

- Project, plan, inspection, settings, locking, and optimization actions are
  consolidated into a clearer ribbon layout.
- CPT, cost, and optimization settings open as dedicated task panels while the
  permanent right-panel tabs remain focused on load points and CPT inspection.
- The maximum optimization utilization is entered as a percentage field and
  configuration limits now allow temporary empty editing before validation.
- Pile head level and CPT-selection number fields use the same deferred
  validation on Enter or when leaving the field.
- The feedback dialog accepts every non-empty message and opens issues in the
  Pile Plan Studio repository.

### Notes

- This release does not publish a Windows installer. The browser build and
  source code contain the 0.1.7-alpha changes.

## 0.1.6-alpha

This alpha adds multiple pile plans per project and introduces explicit,
project-wide control over the pile-size and tip-level legend.

### Added

- Store multiple named pile plans in one IFCPP project and switch between them
  from the project explorer.
- Duplicate, rename, and remove pile plans while showing the estimated cost of
  each plan.
- Create a fresh pile plan from the cheapest valid assignments.
- Optionally preserve the current plan as a separate variant when running the
  greedy optimizer.
- Edit enabled pile sizes and tip levels in a dedicated legend editor with
  separate active and inactive groups.
- Quickly activate only the sizes and tip levels used by the current pile plan
  from the legend toolbar.

### Improved

- The legend now distinguishes used, unused, and disabled configurations
  without changing project settings after optimization.
- A used but disabled legend item remains visible with a warning, so existing
  pile assignments never disappear silently.
- Clicking a legend item selects all load points with that property;
  Shift+click combines size and tip filters using the existing union and
  intersection rules.
- Legend usage updates immediately after pile assignment, optimization, or
  switching to another pile plan.
- The legend editor supports Apply and Cancel, bulk activation actions,
  keyboard focus containment, and localized English and Dutch labels.

### Notes

- Enabled legend configurations belong to the project. Pile assignments and
  locked locations belong to each individual pile plan.
- This release does not publish a Windows installer. The browser build and
  source code contain the 0.1.6-alpha changes.

## 0.1.5-alpha

This alpha improves control over the pile-plan viewer and makes dense or
overlapping project data easier to inspect.

### Added

- Adjust viewer symbol size continuously from 10% to 200%.
- Set a preferred utilization range and highlight assignments below or above
  that range with progressively stronger green or red feedback.
- Choose whether ordinary load points or CPTs are drawn in the foreground.
- Configure a separate maximum utilization for greedy optimization.
- Show total project cost and the current zoom level in the status bar.

### Improved

- Viewer zoom now supports levels up to 1000% while preserving sharp vector
  symbols and responsive pan and zoom behavior.
- Selection rings, CPT labels, hover hit areas, and overlap detection now track
  the configured symbol size and exact project coordinates.
- The active object beneath the pointer is always raised above the selected
  foreground layer and can be cycled with Space when objects overlap.
- Hover instructions now describe nearby objects directly and show
  `Shift + Click` as an explicit multi-selection shortcut.
- The preferred-range control now colours only the interval between its two
  handles.
- Space no longer activates focused ribbon, legend, or numeric input controls;
  ordinary text fields retain normal text-entry behavior.

### Notes

- The preferred utilization range is a viewer setting. It does not redefine
  the engineering resistance check used for pile-option status.
- This release does not publish a new Windows installer. The browser build and
  source code contain the 0.1.5-alpha changes.

## 0.1.4-alpha

This alpha expands CPT selection workflows and makes project-source refreshes
safer for projects whose loads or source files change during design.

### Added

- Configure CPT-selection settings for all load points when no load point is
  selected, or apply them only to the current selection.
- Define a monopoly distance: when a CPT lies within this distance, it becomes
  the only automatically selected CPT for that load point.
- Edit manual CPT selections for multiple selected load points at once from the
  CPT panel, including removing CPTs, selecting CPTs in the viewer, and choosing
  only the nearest CPT.
- Choose whether bulk CPT-setting changes may overwrite existing manual CPT
  selections.
- Connect common CPT selections with thin plan lines when all selected load
  points use the same CPT set.
- Refresh one or more imported project sources without creating a new project.

### Improved

- Source refreshes preserve pile assignments, manual CPT selections, local CPT
  settings, and project identity wherever load points and CPTs can still be
  matched reliably.
- Refreshed load points are matched by validated ID first and then by a unique
  coordinate fallback.
- CPT-only refreshes show a non-blocking warning that the corresponding
  foundation advice should also be refreshed.
- Refresh requests accept persisted numeric identifiers consistently in both
  the browser and desktop calculation paths.
- Load points that cannot retain an existing assignment receive the cheapest
  valid default pile without replacing assignments that were matched and
  preserved.

### Notes

- Refreshing CPT coordinates without the matching foundation advice can make
  capacities and pile configurations temporarily unavailable. Refresh both
  sources together when the CPT set changes.
- This release does not publish a new Windows installer. The browser build and
  source code contain the 0.1.4-alpha changes.

## 0.1.3-alpha

This alpha adds pile-plan import and broadens compatibility with historical
Pile Plan Studio and RFEM project data.

### Added

- Import pile assignments from the standard Pile Plan Studio Excel or CSV
  table.
- Import pile assignments from legacy `Vergrendeld.xlsx` workbooks.
- Independently choose whether standard-table imports update pile assignments,
  manual CPT selections, or both.
- Preview matching results, coordinate fallbacks, skipped rows, and conflicts
  before applying an imported pile plan.
- Configure the coordinate matching tolerance, with a default of 1 mm.

### Improved

- Load points are matched by a validated ID first and then by one unique
  coordinate match within tolerance.
- Legacy RFEM names such as `Knoop 1603` are recognised as load-point IDs.
- Historical or duplicate Legacy rows are reconciled safely: a current ID match
  takes precedence, identical rows are deduplicated, and genuine conflicts are
  still skipped with warnings.
- RFEM import falls back to the first worksheet for nodes and the second for
  nodal reactions when direct structural detection is unavailable.
- RFEM reaction imports support both primed and unprimed PZ envelope layouts,
  including `Min PZ'`, `Min PZ`, and `Min` rows.
- The pile-plan import panel follows the existing OpenAEC backstage styling and
  uses the shared import icon alignment.

### Still Planned

- Store multiple pile plans in one project and expose them in the project
  explorer.
- Export one selected pile plan or all project plans as a ZIP archive.
- Edit manual CPT selections for multiple selected load points at once.

## 0.1.2-alpha

This alpha improves project-data exchange and adds an RFEM-oriented import
workflow for load points.

### Added

- Automatic detection and manual selection of import profiles.
- An RFEM Excel import profile that combines node coordinates and reactions
  into load points.
- Inline import previews with source diagnostics before project creation.
- Excel and CSV export of the current pile assignments, including the selected
  CPT identifiers for each load point.

### Improved

- Open, import, and export panels now share the OpenAEC backstage styling.
- Import sources are presented as clear role-based blocks for load points,
  CPTs, and foundation advice.
- The RFEM profile can be selected before choosing a file and is automatically
  restricted to compatible Excel sources.
- Import warnings and profile information are localized consistently.
- Browser-only actions are separated more clearly from desktop file actions.

### Planned Next

- Import pile assignments and CPT selections from the standard Pile Plan
  Studio table and the legacy Excel format.
- Store multiple pile plans in one project, expose them in the project
  explorer, and export one plan or all plans as a ZIP archive.
- Edit the manual CPT selection for multiple selected load points at once.

## 0.1.1-alpha

This alpha focuses on making dense pile plans easier to inspect and improving
the visual clarity of selections and engineering information.

### Added

- A compact hover inspector for load points and CPTs.
- Candidate detection for markers that overlap or lie very close together.
- Spacebar cycling between multiple markers beneath the pointer before
  selection.
- Compact marker previews that preserve pile, CPT, missing-option, and
  selection styling.

### Improved

- Viewer coordinates retain their full precision instead of being rounded for
  marker positioning.
- Overlapping marker selection now prioritizes the candidate nearest to the
  pointer.
- Candidate detection is limited to directly relevant visible markers, avoiding
  large transitive overlap groups.
- Selected CPTs remain above ordinary load points while selected load points
  retain the highest interaction layer.
- CPT numbers are positioned and scaled more consistently in both the plan and
  hover inspector.
- CPT names remain available when imported data does not contain a display
  name.
- CPT links in the selection and pile-option tables use consistent localized
  terminology.
- Selected CPT markers now use an opaque, light accent fill and accent contour
  in every theme.
- Pile-size symbols in the legend inherit the active theme text color.
- The selected pile-option row has a subtle accent background in addition to
  its accent bar.
- Pile-option hover rows use a visible neutral background in light and dark
  themes.

### Engineering Model

The pile-option calculation model, foundation-resistance checks, and greedy
optimization behavior are unchanged in this release. The changes primarily
improve inspection, marker selection, terminology, and visual feedback.

## 0.1.0-alpha

Initial public alpha with:

- CSV and XLSX import for load points, CPT coordinates, and foundation advice;
- IFCPP project save and reopen support;
- Rust-based pile-option analysis in desktop and browser environments;
- automatic and manual CPT selection;
- pile cost settings and cheapest-valid default assignments;
- multi-load-point selection and common pile options;
- greedy pile-plan optimization;
- browser demo and Windows desktop packaging.

See [Known Alpha Limitations](docs/known-limitations.md) before using results in
an engineering workflow.
