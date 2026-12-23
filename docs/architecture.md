# Architecture

Open Pile Plan Studio follows the OpenAEC application model:

- Rust contains the domain core: CPT selection, bearing-capacity checks, pile
  option calculation, cost calculation, and project data operations.
- Tauri exposes the Rust core to the desktop application through native
  commands.
- TypeScript is kept as the viewer layer: UI state, map interaction, rendering,
  formatting, symbols, and browser-specific presentation behavior.
- The frontend calls the Rust core through `@tauri-apps/api/core` commands when
  it runs inside Tauri.
- The browser build uses `crates/pile-plan-wasm`, a thin WebAssembly wrapper
  around the same Rust core. This keeps the Vite preview aligned with the
  desktop calculation model.

Shared browser/desktop request and response models live in the core's
`transport_requests.rs`. WASM and Tauri deserialize the same types; adapters
retain their own command entry points and transport conversion. These models
contain wire fields only, with engineering behavior in the feature modules.

The guiding rule is that engineering decisions must be implemented and tested in
`crates/pile-plan-core` first. Frontend code may present results, but should not
be the source of truth for calculations.

`AppSession` composes runtime features. Pile-option cost batching lives in
`app/derived-state/pileOptionCosts.ts`, with its cancellable React effect in
`usePileOptionCosts.ts`; only Rust calculates individual costs. The explorer
labels missing costs explicitly with a theme-aware text badge. When costs are
missing and the known subtotal is zero, it displays an unknown total (—), while
a complete, genuinely zero-cost plan still displays zero. MCP snapshot
freshness is coordinated by `app/mcp/useMcpDerivedState.ts`, which reuses the
shared snapshot gate for groups, technical assignment, and group conflicts.
Viewer and right-panel group conflicts use the displayed plan's assignments
during optimization previews; MCP keeps using the stored project. Outdated
conflicts are hidden while a different assignment set is assessed. Returning
to a completed assessment invalidates any intervening in-flight assessment.
`app/derived-state/useProjectTechnicalAssignment.ts` prepares the effective
pile options and gates Rust assessment on completed upstream analysis and the
current CPT preview. Its preparation and error precedence are isolated in
`projectTechnicalAssignment.ts`; engineering assessment remains in Rust.

`app/project/pileAssignmentController.ts` coordinates manual pile assignment
and removal through the Rust group-assignment evaluator. It captures the active
plan, assignment map, effective groups and lock signature, and checks them again
after evaluation and inside the history update. `usePileAssignment.ts` supplies
live callbacks and invalidates pending requests on unmount; `AppSession` provides
the history commit and translated notices. All accepted changes are installed
immutably in one history step, including group-expanded changes and removals.

Manual grouping, ungrouping and reset of grouping overrides are coordinated by
`app/project/groupEditController.ts` and its React adapter `useGroupEdit.ts`.
They reuse the Rust preview and edit evaluators, reject concurrent edits and
stale source/settings snapshots, and commit copied grouping records with the
appropriate selection and history action. Group edits preserve pile assignments;
conflicts remain visible through the Rust-derived assessment.

Lock-editing state transitions live in `domain/pile-plans/loadPointLockEditing.ts`,
beside the per-plan lock helpers. Entry snapshots the transient selection; cancel
restores it; apply installs the detached draft in the active plan. AppSession
dispatches draft changes as runtime updates and applies locks as one project
commit, so unchanged locks do not add an undo step.

`app/project/newPilePlanController.ts` coordinates fresh-plan creation from the
full technical option set through Rust's default-choice evaluator. It rejects
concurrent starts and stale analysis, CPT-preview, group, cost or active-plan
inputs before committing one plan. `useNewPilePlan.ts` supplies live session
callbacks and cancels installation when the session unmounts.

`app/derived-state/cptSelectionPreview.ts` runs the transient manual CPT preview;
`useCptSelectionPreview.ts` binds its lifetime to the draft and source/settings
references. It uses the existing Rust pile-option analysis client. Cancellation
and captured-input guards prevent late results from installing a preview,
while base options and project assignments remain unchanged. Explicit automatic
resets remove overrides from preview input and display the returned Rust CPT
selections; further manual edits use those selections.

The CPT editor captures per-location effective selections when opened. A
transient location picker scopes table rows, viewer CPT toggles, nearest-only
selection and automatic reset without changing the selected load-point group.
Usage counts expose their actual members and open a member directly in this
editor. Navigating between members retains one shared draft and shows which
locations will change. CPT ownership and technical assessment remain per load
point; the union displayed for a group does not become every member's selection.

`app/project/manualCptEditController.ts` sends only effective changes and
explicit resets through Rust's existing manual-CPT bulk validator. It guards
the draft and project inputs before and during the immutable history commit.
Valid changes commit in one undo step and request analysis only for changed
locations; blocked or stale batches commit nothing. Nearest-only and automatic
reset are staged until Save, and Cancel discards all staged changes. Saving an
unchanged or genuinely reverted selection retains its original automatic/manual
mode and does not change project history, dirty state or analysis requests.
Explicit automatic reset removes an override even if its effective CPT set is
unchanged. Empty manual selections stay distinct from automatic selection.
These UI-specific no-op rules do not filter explicit MCP manual writes.
Manual choices stay attached to their locations after ungrouping and apply
across all pile plans. The edit snapshot, focus and previews are runtime state;
the IFCPP schema is unchanged.

Import panels keep their form state and present the existing immutable draft
models in `domain/imports/`. Both the views and runtime import that pure logic.
`app/import/projectImportPreviewController.ts` coordinates source-file
reads and Rust previews independently per project role;
`pilePlanImportPreviewController.ts` handles pile-plan previews against the
current project inputs and configuration catalog. Their React hooks invalidate
pending work on unmount. Request identity is captured before file reads, so a
late read, result or error cannot replace a newer preview or a changed context.
Preview updates remain transient; final import validation stays in Rust.
`app/import/projectImportRequest.ts` prepares the selected source bytes and
project properties using the same readiness model as the import panel.
Advice files use immutable source identities, per-sheet selections, and a
joint project preview. `adviceImportPreviewController.ts` rejects stale file,
selection, mode, and project-context results. Rust `import/` owns discovery,
column-table parsing, exact conflict detection before orphan filtering, and
refresh merging. `preview_project_import_files` uses the same merge rules as
final import on WASM and native. Preview is read-only project context.

Advice provenance stores durable `advice_id` and normalized `capacity_keys` in
existing import-log `profile_details`. Shared identical keys retain all owners;
replacing one owner preserves values owned by another. CPT refresh remaps these
keys. Incomplete historical provenance is represented as one combined legacy
advice. Explicit append/replace operations preserve unrelated sources; legacy
requests without operations retain their previous whole-advice replacement
semantics. No IFCPP schema bump is required.

Behavior tests cover request preparation and preview timing; source inspections
remain for view conventions.

## Desktop MCP connection

MCP project writes are narrowed against their published schemas into a typed
operation before dispatch to the write adapters. The operation name determines
the argument type; bulk proposals reuse the core transport models. Rust still
validates engineering rules, and the session dispatcher enforces editing
permission and the current project instance and revision.

`app/mcp/connectionController.ts` owns connection status, startup cancellation,
and disposal of the import/file sessions belonging to each connection.
`useMcpConnection.ts` publishes that lifecycle to React. A replacement listener
waits for the previous stop and any cancelled startup to complete, so delayed
native cleanup cannot stop the replacement connection.

The desktop app can expose the open project to a local MCP client after the
user enables the AI connection in Settings. Tauri owns the fixed loopback HTTP
listener, per-session bearer token, request limits, and request correlation.
Its accept loop dispatches bounded concurrent requests so one slow core call
does not hold later MCP calls at the TCP listener.
The webview's `app/mcp/` code owns MCP tool discovery and uses the current
`AppSession` project state. It calls the existing Rust core clients for current
cost calculations and group assessment. Editing requires a separate session
toggle. Write calls carry an expected project instance and revision, use the
same project operations and Rust group assignment rules as the interface,
and commit through project history. Bulk writes are validated as a whole by
the Rust core, then committed once, so all changed locations share one Undo
entry. No separate copy of the project is opened.

`app/mcp/projectSession.ts` builds the project-facing session for each connection:
source imports, file operations, pile-plan imports, dispatcher, and read snapshots.
It reads live project/settings/derived-state getters and captures the current
project instance and revision for snapshot freshness checks. Each import/file
adapter shares the active-session and editing-permission check. Disposing this
session clears both import transaction stores and invalidates its file operations.
`AppSession` supplies the existing atomic installation callbacks, including
refresh history, replacement paths, save signatures, navigation, and dirty state.

`app/mcp/sessionDispatcher.ts` connects protocol requests to live session state,
validated writes, optimizer controls, and the import/file sessions. `AppSession`
supplies current-state getters and atomic history or navigation callbacks. The
dispatcher rechecks edit permission and snapshot freshness after write validation
and verifies installed content before returning success.

MCP reads do not enter undo history or dirty state. The browser build has no
listener. See [MCP connection](mcp.md) for user-facing connection steps and
settings edit contracts. Automatic CPT rule edits, grouping settings and project
cost-catalog edits use focused Rust evaluators via the same WASM/native core
wrappers; accepted MCP batches commit one immutable project change and Undo
entry. Manual CPT overwrite is explicit, group settings never reconcile pile
assignments, and used pile-size cost rows cannot be removed.

The cost editor and MCP tools share `preparePileCostCatalogEdit` in
`app/project/projectEditOperations.ts`. Loading cost defaults and merging
defaults into a new imported project also pass their proposed changes through
this Rust validator. Accepted edits enter history once; rejected rows do not
change project content. TypeScript retains preference precedence and input drafts.

Project-owned optimization settings, per-plan active configurations, visual
legend styles, project properties, and targeted source edits use a shared
Rust evaluator over the current `ProjectDocumentDraft`. It returns a canonical
validated project only after the complete edit passes; TypeScript maps that
result into immutable project content and commits it once. Source deletions
prune dependent references, reconcile activation and groups, invalidate old
optimizer summaries, and schedule new technical analysis. The evaluator is
available through both Tauri and WASM, although only desktop has an MCP
listener.

`app/project/projectEditOperations.ts` adapts this evaluator to the live
project state for both MCP and the project-information and legend editors.
The legend editor evaluates appearance and active configurations before one
history commit, so its combined action is one Undo step. UI edits reject a
stale project revision before committing. The optimization panel still keeps
its per-field draft interaction in the interface; MCP applies a complete
settings object through the Rust evaluator.

MCP optimization controls call the same `useIlpOptimization` coordinator as
the panel. A start call validates the active plan and explicit target IDs,
returns a run ID before the solver finishes, and reuses the Tauri native Rust
optimizer. Stop and Cancel address that exact run ID. Progress and terminal
outcomes remain transient; only a solved plan is committed through project
history. The personal run-duration preference belongs to app settings, while
an MCP call may override it or explicitly request no limit for one run.

Excel foundation-advice discovery and final parsing share a Rust layout
classifier and profile resolver. Size matrices cannot fall back to the
positional standard-table parser. Bare numeric size headings use millimetres;
matrices with generic first headings require an explicit Sizes in columns
choice (`needs-profile`) before parsing. Typed diagnostics retain the source
location, raw value and expected meaning; the interface translates them into
messages with recovery actions and keeps the profile choice and primary reason
visible. Joint preview distinguishes unavailable counts from a validated zero
result. These rules also apply to append/replace operations and do not
reinterpret stored project advice.

MCP source import is a transient transaction in `app/mcp/`: the webview stages
bounded UTF-8 CSV chunks, then calls the existing Rust preview and complete
import/refresh clients. The standard-table CSV contract is exposed by the
Rust import module through one native command. Validation holds the candidate
project in memory and reports diagnostics without changing IFCPP, Undo, or
dirty state. Apply checks the captured project marker again. Refresh commits
one history entry; new-project import uses the app's replacement path and
refuses to replace unsaved content. Staged data is cleared when the MCP bridge
stops or the transaction expires. The browser has no MCP listener, while its
ordinary import UI still uses the same Rust import clients through WASM.

`app/mcp/sourceImportOperations.ts` owns the source preview, Rust import/refresh
calls, validation summary, and guarded application of a staged result.
`AppSession` supplies live state and permission getters and atomic installation
callbacks. New-project imports recheck lifecycle, edit permission, project
marker, and unsaved content after cost defaults have been validated.

Existing pile-plan CSV import has a separate transient MCP transaction. Rust
supplies the standard-table format contract and parses the uploaded CSV against
the current load points, CPTs, and configuration catalog. The webview stages
bounded chunks and reports paged diagnostics; applying a validated patch also
passes assignment changes through Rust's group and lock batch validator. The
new plan, any project-wide manual CPT changes, and analysis invalidation commit
as one history entry. The transaction is tied to a project revision and is
discarded when the bridge stops.

`app/mcp/pilePlanImportOperations.ts` coordinates Rust preview, group and lock
batch validation, and guarded installation through the session. It rejects
group-expanded assignments outside the import patch and verifies the committed
project before reporting success. The new plan and shared CPT edits remain one
history entry.

Pile-plan import reads optional pile numbers from the Revit Mark column. IFCPP
stores these numbers per plan, keyed by load-point ID and independent of the pile
assignment. Source refresh remaps them with other location references. Plan
duplicates and optimization plans inherit the numbers from the source plan.
The viewer labels assigned numbers as **Pile** on hover. Selection, pile options
and CPT selection share one transient display setting. The button shows the
mode it switches to, **Pile numbers** or **Location numbers**. Unnumbered
locations retain their load-point label.

**Plan > Pile numbers** edits this same per-plan map. The dialog captures the
opening selection, plan and load points. Rust previews fill, renumber or clear
operations using the shared row/column ordering and tolerance. Numbers
kept in the plan reserve their numeric value for digit-only labels, including
zero-padded variants. Prefix and suffix are optional and stored as part of the
complete number. Labels with non-digit characters reserve their exact text.
Both WASM and Tauri return only changed locations. Applying the reviewed patch
replaces the map in one history entry if the plan and locations are still
current. The dialog state and preview stay outside project content.

The driving records panel holds open files and shared or per-file import settings.
The Rust batch preview exposes raw table previews even when a column assignment
or worksheet needs correction. It detects known driving headers and resolves
shared manual mappings by header, or by position for unnamed columns. The default
match field is the pile number if the reference plan has one for any current load
point, with location ID as the fallback. Stored pile numbers keep their leading
zeros. Excel text cells match exactly. Excel cells with nonnegative integers match
digit-only pile numbers by numeric value. CSV uses the same numeric comparison
for digit-only values by default. The shared or per-file **Ignore leading zeros**
setting can switch CSV back to exact matching. A numeric match requires a single
candidate. The source preview shows the link or match status for each row, and
the registrations table displays a changed number as `1 → Pile 001`. The all-files
view retains each registration's source file and measurement details.
The panel's transient date filter uses the normalized registration dates and
combines with the file and warning filters for the overview, detail lookup and
filter-following selection. It does not change the Rust batch preview, all-file
assessments, or saved sources.
The same Rust preview assesses the raw measurements against the committed
reference plan and session check settings. Check results are derived and
remain outside the project document, recovery data and undo history.
The batch returns the highest severity per matched location across all files.
Manual status overrides belong to project inputs, are undoable and follow the
location identity mapping during source refresh. The map toggle is transient
and scoped to the current project. It selects driving status halos in place of
utilization and missing-data halos.
The trend check compares average blow counts across equal halves of a
configurable window of consecutive full final increments.
For the neighborhood check, the session passes the effective CPT IDs for each
load point. Rust compares a configurable window of final consecutive full
increments across open files. The default is six increments. Each matched
location contributes once. Conflicting blow counts or recorded sizes across
registrations exclude that location as a reference. The minimum peer count
defaults to three. Below that threshold, the configured CPT matching policy
controls whether Rust may include supersets and then peers missing one CPT.
Each peer shares at least one CPT.
Energy checks use a separate window of final increments per registration,
defaulting to four. The mean blow energy shown in neighborhood details
uses the same energy window. A configured target and shared tolerance determine the
target check for that recorded size. For sizes without a target, each pile
contributes its measured range from the configured windows. The largest
difference between two distinct piles of the same size determines the
warning. A file error leaves other previews available.
The batch emits one warning per registration with nonblank remarks.
The UI filters registrations and their displayed warning badges. The
checks and assigned driving statuses continue to use the full assessment.

Both import transactions share an apply lock acquired before asynchronous
content-digest checks. They recheck transaction lifetime and project identity
after the digest, preventing concurrent or discarded transactions from applying.
The lock is released after failure so a valid transaction can be retried.

Desktop file operations use the app's existing IFCPP reader/writer and
CSV/XLSX export clients. MCP starts a native file dialog asynchronously and
polls a short-lived operation ID so the dialog never holds an HTTP request.
The operation checks the project revision after each await and before writing;
the response exposes a basename but no local path.
`app/mcp/projectFileOperations.ts` wires the native
dialogs, validated file opening, serialization, and save callbacks to the shared
project-file lifecycle runner. `AppSession` supplies current state and installs
opened projects or records successful saves.

Export reads an explicit plan ID without changing the viewed plan. Two-plan comparison reads immutable
plan state and uses the Rust cost calculator before returning paged assignment
and lock differences.

## Frontend module boundaries

The React application is divided by responsibility rather than by runtime:

- `App.tsx` owns startup and installs `app/session/AppSession.tsx` only after
  the core and user settings are ready;
- `app/session/` composes the active application session, `app/derived-state/`
  owns asynchronous Rust-result snapshots and stale-request protection, and
  `app/project/` coordinates project lifecycle transitions;
- `core/*Client.ts` contains the platform adapters. `coreClient.ts` is the
  stable facade, and the project, analysis, and pile-plan clients choose the
  browser/WASM or desktop/Tauri transport without making engineering choices;
- `domain/` contains pure immutable application and presentation logic grouped
  by feature: `project/` (including `history/` and `recovery/`), `pile-plans/`
  (including `optimization/`), `pile-options/`, `legend/`, `cpt-selection/`,
  `source-data/`, `settings/`, and `workspace/`. Only the genuinely shared
  `formatting.ts` remains directly in `domain/`; and
- `components/domain/` owns feature views. Imports, pile-plan editing, project
  dialogs, source-data tables, the right panel, and the plan viewer are grouped
  under `imports/`, `pile-plans/`, `project/`, `source-data/`, `right-panel/`,
  and `pile-plan-viewer/`. Feature-specific models, tests, styles, and controls
  live with their owning view; only reusable view primitives live under
  `components/domain/shared/`.

These boundaries do not move engineering authority into React. CPT selection,
pile-option evaluation, capacity, cost, grouping, assignment, optimization, and
project validation remain authoritative in `crates/pile-plan-core`.

The right panel defaults to a single view. Its optional split view keeps pile
options above a compact CPT pane, with independent scrolling and a draggable,
keyboard-accessible divider. The divider ratio is an application preference;
the chosen view and selections remain transient workspace state. Opening a CPT
or editing its selection keeps the split view active. Source tables have a close
button that returns to the active pile plan without changing selection or viewport.

Pile-option column visibility and order are application preferences, stored
separately for single-location and multiple-location selections. Defaults preserve
the existing columns; hidden columns do not participate in filtering or sorting.
Changing this layout does not change project content, undo history, or dirty state.
One permanent selection overview sits above the pile-options, CPT and combined
content, with one location list and navigation control in every view. The list
has no column headers and defaults to four rows before scrolling. A draggable,
keyboard-accessible separator adjusts the visible row count from one to twelve;
double-click restores four rows. The heading collapses/expands the overview.
Row count and collapsed state are application preferences, independent of project
history and dirty state. Members of the
effective Rust-derived groups appear together with a clickable group label in
the left rail; clicking that label selects the complete group. Locations follow
default Mark numbering order: descending Y rows bounded to 1 mm,
then ascending X, with ID resolving coincident positions. A group occupies the
position of its first member in that order; its members follow the same row
order and remain contiguous. The presentation order is cached for the immutable
load-point source and shared with Previous/Next navigation. The list includes
unselected group members as context and highlights the actual selection. The
group label is also accented when every member is selected. A row click inspects
one location; pile options and CPT edits follow that same selection in both
panels and the viewer. Load-point coordinates remain available in the hover
panel. FEd labels and force values use shared aligned
grid tracks across all groups. The list scrolls the first selected member into
view when selection or group context changes. The former group-selection banner
is replaced by these inline labels; assignment-conflict notices remain separate.
The current group/multiselection remains as transient navigation context while
inspecting its members. The shared overview offers Previous/Next in the displayed
group order, both inside and outside editing. Selecting outside this context
replaces it; clearing the selection clears the context. The compact arrow control
sits beneath the list, alongside an Entire selection action. The CPT content
provides its edit actions beneath this shared block. Navigating through the list during CPT
editing captures newly visited locations without losing earlier draft changes.
Save validates and commits all changed locations together; Cancel discards the
entire draft. Zero changed locations is plain text; the changed-location details
only expand when there are actual member links. Automatic reset and Only nearest
are also available outside editing and validate/commit directly without exposing
an intermediate draft. Viewer point/background/lasso selection and switching to
Pile options finish editing by saving first; the requested UI transition runs
inside the successful guarded commit. Failed or stale saves keep the editor and
selection intact. Source selection and shared-list navigation can still change
edit targets without discarding staged changes.
The CPT batch client normalizes Rust's absent CPT IDs to explicit `null` across
WASM and native transport: this means automatic selection, whereas an explicit
empty array means a deliberately empty manual selection.
Optional columns default to hidden, including when older saved layouts are
normalized. Single selection offers FEd in addition to the existing columns.
Multiple selection also offers governing resistance (R_c;net;d min), governing
CPT and FEd for each configuration's critical load point, as identified by Rust
aggregation (maximum utilization). These critical metrics remain unavailable
when capacity data is incomplete; single-location FEd remains available because
it comes directly from the load point.

The Rust core is divided into feature modules rather than broad utility or
orchestration catch-alls. Its main grouped subsystems are:

- `import/` owns source profiles, table and RFEM parsing, project construction,
  and refresh reconciliation;
- `pile_options/` owns the advice index, option evaluation and aggregation,
  technical status, cost calculation, and batched option analysis;
- `optimization/` owns optimization-unit preparation, ILP solving and quick local improvement;
  and
- `tip_level_regions/` owns load-point topology, Gabriel-graph construction,
  bounded faces, and pile-tip-level region grouping.

Gabriel defines the neighbors for tip-level regions and optimization, as well
as for group contours, manual group validation, and import refresh.
The View ribbon controls area visibility and switches between Connection strips
and Filled. The project stores both settings, and older projects default to
Filled. Connection strips render circles, connections, and bounded faces for points that share a
selected pile tip level.

Filled mode reserves compact footprints around assigned locations
and routes within each same-tip-level Gabriel component.
The viewer reserves rectangular bays from repeated rows and columns before
assigning the remaining blocks inside the rounded Gabriel outline.
The viewer fills open space twice using horizontal and vertical rectangular
blocks, then compares bends and narrow overhang on the two maps. A block can
extend an existing boundary when two halves score better than any whole
assignment. The viewer straightens narrow projections with a single attached
end when the move simplifies the boundary and leaves the protected tiles
and Gabriel connections intact. The viewer clips the chosen map to the
shared rounded Gabriel outline. Aligned perimeter rows share an inward grid
line, which takes precedence over nearby regular cuts. Cuts that separate
locations or preserve their clearance can still be added.

Filled mode searches the Gabriel connections for candidate dividers before
assigning leftover tiles. It places smaller components
in compact bays when there is room. A proposed division replaces only its local
area and only if it joins the reference layout, simplifies the visible borders,
keeps the Gabriel connections, and preserves clearance around nearby sites.
Short steps between parallel borders can become an aligned segment, a diagonal
transition, and another aligned segment, with the original endpoints fixed.
Only the active display geometry is computed. Both displays share the underlying
Gabriel topology and tip-level groups.

Focused top-level modules retain concepts that do not benefit from another
directory layer, such as `cpt_selection.rs`, `load_point_groups.rs`,
`project.rs`, and `technical_assignment.rs`. A generic `analysis` or `spatial`
module is deliberately avoided because it would hide which feature owns the
behavior.

`PileOptionAnalysisResult` is the request-scoped result of
`build_pile_option_analysis`. It is not a persisted project entity and does not
represent every possible project analysis. It combines, for the requested load
points, the selected CPTs and the pile options calculated from those selections.
Callers may additionally request foundation-advice display rows grouped by CPT;
the optional field avoids preparing that presentation data when it is not
needed.

Pile options with a governing resistance of zero or less are insufficient,
not usable configurations. They retain the source resistance and governing CPT,
but have no utilization ratio. Missing selected-CPT data still takes precedence
as `missing_capacity_data`; a present nonpositive resistance is not missing data.
Default assignment and both optimizers consume this same core assessment.

For CPT imports, the optional source coordinate transform is applied in Rust after column
unit conversion to millimetres. The source coordinates of the drawing origin and the
counterclockwise angle of the drawing X-axis are stored in its table import
settings. Import, refresh, and transformed preview coordinates all use the
same normalization. The original source coordinates remain visible in the
preview. The import log retains the transform within the IFCPP project and
the most recent CPT source's transform is suggested for a refresh.

The import uses a textual source ID to link the CPT and advice tables.
New CPTs are numbered in row order and calculations store the local numeric
ID. The IFCPP CPT record retains the source ID so a refresh can remap manual
selections, advice and source ownership when the local number changes. Legacy
projects without a source ID retain their numeric IDs on open and can match on
their legacy number or an unambiguous position during refresh.

Foundation advice remains stored as flat rows keyed by the local CPT ID. The batch
orchestrator builds one internal index and reuses it for all requested load
points, so CPTs without advice remain representable without repeated full-row
searches during option calculation.

The detailed ownership audit, including explicit reasons for behavior that
remains in TypeScript, is maintained in
[`docs/domain-ownership.md`](domain-ownership.md).

Canonical project persistence follows one boundary in both runtimes:

```text
Open: IFCX or legacy IFCPP text -> Rust migration and validation -> canonical project
                 -> TypeScript hydration -> React state

Save: React project content -> TypeScript project draft -> Rust validation and
                              serialization -> IFCX text
```

New `.ifcx` files use the [IFCX alpha profile 1.0.0](../schemas/ifcpp/README.md).
They import a fixed release of the shared OpenAEC schema.
The Rust codec resolves its versioned profile from the application bundle and
validates the envelope, structural ownership and reference targets offline.
Legacy schemas 1�9 pass through the existing normalization before migration.
The project, foundation, plans, piles and shared inputs have stable UUID
paths. Browser and desktop drafts carry an opaque Rust persistence record for
existing paths, source provenance and exact values that need to survive the
editable representation. Pile-tip levels use decimal metres on disk and
integer millimetres for identity. The pile-head level retains its `f64`
precision in metres.

Existing IFCX text travels in the opaque codec state. The core compares
the editable projection at open with the edited projection and applies the
difference using [ifcx-save](https://github.com/OpenAEC-Foundation/ifcx/blob/main/architecture/saving-and-merging.md).
The original text retains unknown fields, repeated foreign node paths,
numeric spelling, whitespace and UTF-8 BOM. Hydration keeps the stored legend
separate from display defaults. The core validates the result before returning
it. Ambiguous changes fail with a location instead of dropping hidden data.

The desktop writer, browser picker, local copies and Docs reread their target.
The merge ancestor tracks our own last saved projection so subsequent saves
preserve unseen edits by others. Reopen to view those changes. Desktop uses a
temporary sibling and a final comparison before replacement. Browser file
handles check the selected file again before writing. These checks cannot
lock out an unrelated writer during the final filesystem operation. Docs
sends the latest expected version and IndexedDB checks the previous contents
in its write transaction. Plain browser downloads create copies. Imported
`.ifcpp` paths never become write destinations.

IndexedDB, undo/redo, and dirty-state tracking remain TypeScript application
infrastructure. IndexedDB stores Rust-serialized IFCX text, restored text uses
the same Rust read path as an opened file, and undo/redo restores project-owned
content before Rust-derived analysis is recalculated.
In the browser, a worker builds the IFCX text so editing and rendering can
continue during serialization. Background download preparation and recovery
reuse the serialized output of the same immutable project draft.

Legacy IFCPP schema 5 introduced the automatic load-point grouping settings, manual group
records, explicit separations of automatic groups, and the viewer's group-
visibility toggle. Effective groups and their shared Gabriel topology are
derived by Rust and remain transient. Manual grouping is accepted only when the
selected locations form a connected induced subgraph of that topology. Grouping
is transitively closed, so overlapping automatic and manual connections always
produce one optimization unit. Ungrouping a manual group removes its manual
record; ungrouping an automatic group adds an explicit separation record.

All ordinary marker, additive, and lasso selection expands to complete effective
groups. The member list in the right-panel selection header is the intentional
escape hatch for inspecting one location without changing the group. Assignments,
default choices, technical assessment, and optimization consume the same last
completed effective-group snapshot; a recalculation never exposes an interim
singleton partition.

Pile tip levels remain metre values in IFCPP exchange data and physical
calculations. The Rust core validates those values and produces exact integer
millimetre keys for identity, equality, ordering, and deduplication. The file
codec supports the signed 64-bit range. The browser and desktop editors use
JavaScript's safe integer range for their working keys and apply locale-aware
metre formatting for presentation.

## Runtime Matrix

| Runtime | Core route | Best use |
| --- | --- | --- |
| Browser / Vite | Rust core compiled to WASM | Fast UI checks and web behavior |
| Desktop / Tauri | Native Rust commands | Final desktop behavior, file access, native integration |

Use the browser preview for most visual and interaction work. Use the desktop app
when testing anything that depends on Tauri, local file access, window behavior,
or native integrations.

## Viewer

The plan viewer uses a fixed, uniform project transform and keeps application
scale, layout compensation, and interactive plan zoom as separate layers. This
prevents markers and pointer interactions from drifting when panels resize or
when browser and desktop presentation scales differ. Whole-window and
display-scale changes preserve the project coordinate at the viewer centre;
panel and legend changes preserve the previous screen-position anchor. This
compensation is transient and does not alter the saved project viewport.

Within `components/domain/pile-plan-viewer/`, `PilePlanViewer.tsx` composes the
feature, `ViewerStage.tsx` owns the transformed stage and transparent marker
buttons, `ViewerDrawingSvg.tsx` owns one pointer-inert SVG for all project-
anchored drawing layers, and `viewerMarkerPresentation.ts` derives their
appearance and ordering. The region/group overlays, CPT connections, status
halos, pile/CPT symbols, labels, and selection/hover rings use the same
unrounded SVG coordinates. The HTML buttons retain pointer and keyboard input
without painting a second copy of each marker.
`useViewerPointerInteractions.ts` owns selection, hover, lasso, and pan input,
and `useViewerViewport.ts` owns the project transform, layout compensation,
grid drawing, and zoom commits. `viewerDomCoordinates.ts` is the single
browser-coordinate conversion boundary. The grid uses a viewport-sized canvas
outside the transformed marker stage; each world line is snapped independently
to the global physical-pixel lattice after projection, including the active CSS
scale and device-pixel ratio.

Pile-option inspection uses the pinned Blueprint Panel, Button, Checkbox and
Status components and a native shared Dialog for column preferences. The
selection summary/list/navigation shared with CPT inspection uses shared
Heading/Button composition. Its grouped selection context and resize preferences
remain app-owned. The interactive semantic pile-option table uses Blueprint
styles with body-font labels and left-aligned values; its headers,
filters, engineering subscripts and row pending guards remain app-owned because
the shared Table cannot express those headers. Sort indicators point down for
ascending and up for descending; aria-sort reports the numeric direction.
Rows support Enter/Space through the existing assignment callback. Embedded
inspection actions keep their independent behavior. Column visibility/order
remain application preferences, separate for single/multiple selection, and
native dialog cancellation closes without reverting those immediate preferences.
No engineering assessment or project-operation paths are duplicated in these
components.

CPT inspection uses the same shared Panel and controls for overview/detail
views, including removal, usage-member navigation and preview retry. Status and
Banner compose translated preview messages. Native details retain their member
expansion and tooltip behavior. The app-owned `.oa-table` markup preserves
engineering subscript headers, optional pile counts, governing/advice row
metadata and scroll-to-highlight behavior; values use the body font and align
left. Existing manual-selection draft/save/method/preview operations and pending
guards remain the sole edit paths. Control activation is isolated from viewer
shortcuts while Undo stays available.

The pile-cap changes overview uses the shared Panel, IconButton, Button and
Status, with an app-owned selectable list and stable active-plan ordering.
Inactive reason text, selection of remaining source locations and orphaned
proposal visibility are retained. The shared count/rotation/reset controls also
serve the ordinary selection block. Their width-reserved live readout, original
count, source-edit precedence and force formatting stay unchanged. Overview
values use the body font and align left; warning labels wrap. Edit/reset
callbacks, pending guards and core preview/validation paths remain unchanged.
Control activation keys are isolated from the viewer while Undo remains
available.

The compact legend strip uses shared quiet Buttons for selection and IconButtons
for used-only activation and editing, with a wrapping feature-owned layout.
Its three encoding modes reuse the existing symbol renderer and project colors;
inactive used configurations retain their warning/strike-through cues. Shift
selection, lock filtering and read-only edit guards retain their existing paths.
Tooltips use the application overlay; chrome/focus use Blueprint tokens.

The legend editor uses the shared native Dialog and Blueprint controls,
including real encoding Radio controls and plan-scope Checkboxes. Specialized
color/symbol/scheme pickers retain app-owned preview/popover composition with
shared Buttons, the labelled native color input and existing renderer/model
functions. Usage/conflict details handle focused Escape locally and restore
their trigger before native dialog cancellation; other modal keys stay out of
viewer shortcuts. Dialog content unmounts while closed to discard picker state,
and reopening resets the local draft/scope from the current project. Apply's
pending guard, rejection behavior and external close ownership stay unchanged.
Native modal focus behavior replaces the legacy draggable modal/focus trap.
Scoped Blueprint tokens/responsive layout supply chrome styling while sample
symbol geometry and plan-owned colors remain unchanged.

In the legend editor, **User defaults** saves reusable appearances by name in
application preferences. Expand the control beside **Reset default
appearance** to create or load a default. Use **Manage** to rename, update,
or remove the selected default. Saving uses the current draft. Updating replaces
styles for the pile sizes and tip levels
in that draft and keeps saved styles for values absent from it. Each default
stores the encoding mode, both palettes, and the automatic color and symbol
flags. Saving, updating, renaming, and removing defaults leave project
history and dirty state unchanged.

Loading a default copies styles for exact millimetre matches into the
current legend draft and reports how many values matched, were kept in the
project, or were skipped from the default. Project styles for other values
are retained. Changing a palette recalculates automatic colors, while manual
colors keep their assigned values. **Apply** commits the draft as one
undoable project edit. Pile-plan activation and tip-level region visibility
are independent of the default. Browser and desktop use the same preference
model through their existing storage adapters.

Pile-plan import and the normal/revision export screens compose shared Blueprint
controls and feedback. The import source editor uses its Blueprint variant;
export column/source metadata retains semantic native fields with Blueprint web
classes, and previews use semantic `.oa-table` tables. A shared source-file
Button activates a labelled native CSV/XLSX picker and resets it after selection.
The existing import/export hooks, Rust previews, category and confirmation gates,
column ordering, numbering, change codes and export callbacks remain responsible
for behavior. The location-matching entry and full-screen review workspace use shared controls.
The workspace composes Blueprint Button, Checkbox, Select, TextField, Heading,
Panel, Banner and Status around its existing resizable aside and canvas. The
scoped stylesheet supplies wrapping and scrolling while excluding numeric
steppers and transparent canvas hit targets from ordinary action styling.
Location projection, marker layers, picking, scoped undo/redo, evaluation guards
and explicit confirmation retain their existing ownership and behavior.

The project explorer uses Blueprint Panel, MonoLabel, Button, IconButton,
TextField and Status while retaining its domain source list and plan listbox.
The surrounding aside remains the layout/resizer boundary. Source and plan
activation, independent expansion preferences, inline rename lifecycle, cost
summaries, cap-change and lock metadata and management guards keep their existing
callbacks. The shared Sidebar does not expose the metadata or sibling management
actions needed here, so the row composition remains feature-owned.

The feedback window composes shared native Dialog/form/feedback components.
Its `app/feedback/` client posts multipart data to Open Feedback Studio's public
`/api/feedback` route for `open-pile-plan-studio`; no user GitHub account or token
is involved. Contact details remain separate from public text; images are
explicit and previewed, with the service's three-image/1 MiB/type limits. A
confirmed receipt distinguishes issue creation from storage without an issue
link. Pending guards prevent duplicate submission and dismissal; failed requests
retain the draft and have no automatic retry. Screenshot capture uses browser
foreign-object rendering to support modern theme colors, excludes the feedback
window and shares the normal attachment path. Only this transient draft owns
attachment blob URLs; project state/history and saved IFCPP content are untouched.

The application titlebar composes Blueprint IconButton/Button/Status controls
around its local logo, version lookup and responsive layout. The settings gear
comes from the same pinned sprite as the other titlebar actions.
Existing save/download, history, settings and feedback callbacks remain the
runtime boundary. Portal help and accessible shortcut metadata accompany the
controls; their Enter/Space activation stays out of drawing shortcuts. The
desktop scale notice uses shared Buttons with unchanged transient expiry and
callbacks. The footer uses the shared semantic StatusBar with app-owned slots
for message, centered product label and live rounded plan zoom. Shell height
aliases and native-frame ownership remain unchanged.

The appearance foundation comes from the pinned OpenAEC Blueprint web package
in `src/openaec/`: shared design 0.4 tokens, offline fonts and their licences.
`tools/sync-blueprint.mjs --check` verifies its source manifest during frontend
tests and builds. `themes.css` maps the existing `--theme-*` names onto shared
`--oa-*` roles, allowing components to migrate incrementally. Inter remains the
body font, including menus and dialogs outside the shell; numeric inputs use
Inter AEC. OPPS sets the Blueprint number alignment token to `left`. Ordinary
Blueprint action buttons use regular weight and primary actions use semibold.
Existing sizes and the compact application baseline are preserved.

The application settings window imports the pinned Blueprint React components
and component stylesheet without modifying their source. It composes native
modal Dialogs (settings and reset confirmation), horizontal Tabs, labelled
Selects, Buttons, IconButton, Checkbox, Slider and Heading. App-owned CSS supplies
window geometry and content layout. The browser handles modal focus containment
and restoration; Escape follows the same rollback path as Cancel and Close.
Other dialogs migrate separately. Desktop scale previews and session-scoped MCP
controls retain their existing preference and permission routes.

All numeric editors compose NumberInput/NumberField from the pinned Blueprint
React package, including merged PR 81 (issue 77). The translated template adapter supplies the
same inset CSS-triangle steppers in settings, costs, project reference levels,
import/export, location matching, optimization and ribbon percentages. Domain
draft parsing and commit boundaries remain with existing controllers. The
shared component uses browser steps for native number fields and reports comma
drafts as spinbuttons. Native `step="any"` fields use the pinned unit-step grid,
anchored at their minimum or zero, including the minimum as the empty-field
starting value. Shared stepping remains unmodified; application-specific field
validation stays with the caller.
Holding an arrow stops when the field loses focus.

Project information also composes the pinned native Dialog, IconButton,
TextField, Select and Button, with NumberField for the reference level.
App-owned CSS provides compact responsive layout;
reference-level help uses the shared information IconButton and tooltip styling.
App-owned layout wraps the long tooltip and associates its text with the input
and button. Keyboard focus reveals it; Escape dismisses it before closing the
dialog on a subsequent press. Existing name
normalization, decimal comma/point parsing and currency drafts still feed the
same project-save callback. Pending saves disable submission, rejected saves
retain drafts, and cancellation does not edit the project. Native dialog keys
are isolated from viewer shortcuts, with browser focus containment/restoration.

The unsaved-project replacement warning uses the pinned Dialog, IconButton and
Button components. Cancel, close and native Escape follow the same cancellation
route; the discard and save callbacks remain distinct. For the save action, AppSession still
requires a successful result before proceeding; continuing without saving remains
a separate explicit action. Browser and desktop retain their translated wording. App-owned CSS wraps longer
action labels; modal keys do not propagate to viewer shortcuts.

The CPT settings sidebar also composes the pinned Panel, Radio, Checkbox,
Button, IconButton and ChoiceTiles. Its application-owned algorithm diagrams are
retained in a separate SVG sprite for the tile visual slot. The app adapter
keeps one tab stop for mixed/unselected values and isolates tile navigation and
activation from viewer shortcuts; the shared component source stays unchanged.
Opt-in Blueprint variants of the shared sidebar section and numeric draft
controls use Heading and the NumberField preview; the numeric commit/clamp logic is shared
with the legacy rendering available to unmigrated controls. Field help is visible and
programmatically associated. This presentation migration does not change
settings scope, manual-overwrite semantics, validation or project history.

The cost settings sidebar uses the same pinned Panel, Table, Select,
Button, IconButton, Heading and Status components. App-owned composition supplies
compact form/table layout, NumberField controls and section styles with CPT settings. Native
row controls have size-specific labels and currency-labelled price fields.
The existing core cost-edit path, draft commit/rollback, pending guard, protected
used sizes and default actions remain unchanged; accepted edits still use
project history. Other sizes remain a native collapsed disclosure.

The grouping sidebar composes the same shared Panel, IconButton, Checkbox,
Heading and Button controls plus the NumberField preview. Its app-owned number-draft adapter keeps
the existing blur/Enter commit and non-negative clamp. A Blueprint variant of
`LoadPointGroupEditButton` shares the existing pending/stale-preview and core
validation/apply flow with the selection toolbar's legacy variant. Automatic
settings, manual-override reset and group visibility remain project operations;
no assignment, topology or grouping rules are computed in the new controls.
App-owned layout wraps long labels and isolates control activation keys from
viewer shortcuts while leaving history shortcuts available.

The optimization sidebar and its count dialog use the pinned Blueprint Panel,
Dialog, Heading, Button, IconButton, Checkbox and Radio with the NumberField preview. App-owned
composition retains disclosure preferences and a semantic candidate matrix
(shared Table headers cannot contain matrix selection controls). Its numeric
adapter reuses the existing scaled-draft parsers and step model while composing
shared fields/buttons, preserving decimal comma/point input, blank unlimited
limits, error handling and pointer/key stepping. Standalone values align left;
whole result-value columns keep their layout alignment. Native indeterminate matrix state,
count-dialog apply/cancel, run destination, pending/stopping gates and all result
proof/status distinctions remain on their existing paths. Modal/activation keys
are isolated from viewer shortcuts; history shortcuts remain available.

The title bar, File menu and both ribbon tabs use a generated subset of the shared B2 icon set
through `BlueprintIcon`, with exact 16/24 px drawings for their general actions.
The sprite is a local hashed build asset, with pinned source and generated
checksums in the same appearance manifest. Desktop Save and browser download
share the Save icon. The browser tooltip and accessible name explain that saving
downloads an IFCX file; the actions remain distinct. Native window management remains in the
platform frame. The quick actions are keyboard reachable, and visible focus,
hover, pressed and disabled states use Blueprint colour roles. The nominal
title-bar height comes from the shared 32 px shell token.

Plan and View use shared Blueprint React `Tabs`, `Button`, `Slider` and
`MonoLabel` components. File is a primary command button outside the tablist;
Plan/View use the shared roving keyboard selection and underline. App-owned
adapters retain the stacked icon/caption layout and numeric percentage editing.
The two-handle utilization slider remains local because the shared slider models
one value. Both sliders preserve their existing draft/commit boundaries.
Space and Enter activation stay inside the ribbon rather than reaching the
viewer keyboard handlers; application shortcuts continue to bubble. Additional
button help uses the application's portal tooltip layer.
Plan and View share a scoped Blueprint ribbon stylesheet using
shared label typography, primary/accent icon roles and explicit hover, pressed,
selected, disabled and keyboard-focus states. It preserves group order,
translated line breaks and command callbacks. Project information, lock editing,
optimization, grid and side-panel symbols use the pinned Blueprint artwork.
Reviewed local domain candidates are kept separately in
`components/template/icons/pile-plan-proposals.svg` and rendered by `PilePlanIcon`.
These include pile variants, CPTs, pile-cap changes, compression/tension,
rectangular selection, confirmation, regions and groups. The three settings
buttons use the drawings from merged Blueprint PR #95, awaiting canonical
inclusion in the shared icon set. A small lower-right gear
accompanies a CPT triangle, a coin stack or the View group symbol. The buttons sit horizontally
with short CPT/Costs/Groups labels, full translated tooltips and accessible names; their group caption remains below.
The settings gear, rename pencil, legend pencil, duplicate and column filter
also use the pinned sprite, following Blueprint issues 73, 82 and 84.
The shared shell tokens preserve the existing 28 px tab strip and 94 px content
height. Ribbon groups scroll horizontally at narrow widths. The File menu uses
the shared open/save/save-as/import/export and file-type icons while preserving
the native/browser command capabilities and routes. Its navigation uses shared
Blueprint buttons with an accessible current-page marker. `backstage/AboutPanel`
uses the shared heading, information-card and button components with existing
product metadata. The start screen, File menu, title bar and open shortcut call
the same session command. It activates the file input directly in the browser
and opens the native picker on desktop. The SuperCloud build opens its Docs
picker. Navigation keyboard activation is
isolated from drawing handlers, and handled Escape closes the menu without
clearing the drawing selection.

The standalone start screen is a view of the current `AppSession`. Returning
to it from the File menu retains the open project and its history. At startup,
the browser opens a valid recovery record with unsaved changes, including edits
to the sample. Desktop registers the project-open listener and drains pending
file requests before considering a recent project. The default for an ordinary
launch is the start screen. The optional user preference
`openLastProjectOnStartup` reopens the first recent project for the current
storage, using the browser's cached copy or the native file path. A missing or
invalid recent project leaves the app on the start screen. Project opens use
the same validation and unsaved-changes confirmation as the File menu.

Guided import presents the existing new-project form in steps, with its source
drafts and Rust-backed previews shared across those steps. Successful guided
and regular imports install the project through the same session operation.
The tour uses the bundled sample and keeps progress in the current view.
A scoped focus request centers the viewer on an unlocked load point before
selection. The tour highlights its row in the Selection overview and uses
the property-panel buttons to switch inspection views. During CPT inspection
the viewer frames the selected load point and the linked CPTs from core
analysis. The overlay follows workspace controls and map markers without
altering their geometry. The preview changes only the viewport. Highlighted
actions use the regular selection, assignment and optimization handlers.

Recent projects are application preferences owned by `AppSession`, rather than
menu-local state. `useRecentFiles` wraps the serialized recent-project controller;
validated opens, successful native save/save-as (including MCP saves), browser local saves, and completed
browser downloads refresh a maximum of ten entries. Windows path spelling is
normalized for deduplication; Unix case is preserved. An entry also keeps the shared
schema version of the opened or saved file. Start-screen cards show it, receive
the list and expose separate keyboard controls for opening and removal.

Desktop entries reopen their original path. Browser entries explicitly represent
local IFCX copies: opaque text is stored in the separate
`pile-plan-studio-recent-projects` IndexedDB database, while names/timestamps and
copy identities remain in preferences. Each download stores the exact completed
output blob, not later edits. A browser open or save without a current identity
reuses an existing copy with the same filename and contents, or assigns a new
identity. Saves from an identified session update that copy. Recovery metadata may
carry that identity across reloads as an optional version-one field; it never enters
the IFCPP document. Unsaved-session recovery remains separate from these copies.

Opening a recent copy still uses the ordinary unsaved-changes confirmation and Rust
project reader. In the browser its primary action saves the current Rust-serialized
IFCX directly to the local recent copy before continuing; it does not download a
file. The original copy identity is reused (or created for a new project). The
warning blocks duplicate submissions and dismissal during persistence. Storage
failure keeps the current project dirty and the warning open with an inline error;
a stale project snapshot cannot mark a newer state clean or permit replacement.
The toolbar download remains a separate action. It serializes the requested
snapshot after the save picker is accepted, or after the browser can paint the
busy state for a direct download. Session recovery schedules its own delayed
writes.
Recent copies are not updated
automatically by every edit. Invalid opens and cancelled saves do not refresh recents. A missing
copy has an actionable message; cache failure does not undo a successful file open
or download. Removing/clearing recent browser entries deletes their cached copies;
ordinary ten-entry eviction also prunes obsolete copies. Original disk files and
recovery records are unaffected.

Column settings in the source-import editor, export-column editor and revision
source-mapping editor use shared Blueprint TextField/Select components, retaining
their existing mapping callbacks and draft values. Template help is associated
with its input through the shared field frame. The import meaning selector adds
native per-option disabled metadata through a local adapter because the pinned
Select API does not yet expose that property; the existing empty-column rules
and explicit pile-plan clearing choices are retained.

The viewer's Focus control uses a shared Blueprint button without changing the
existing selected-point fitting or event isolation. Transient action messages
compose shared Banner components, with info/error icons and matching live-region
roles. Their bottom-center, pointer-inert presentation and AppSession-owned
3500ms lifetime are unchanged; this adapter intentionally does not use Toast's
different dismissal policy.

Application preferences offer Light, Dark, Blueprint, High contrast dark and
High contrast light. Loading older preferences maps Forge/OpenAEC to Dark and
Contrast to High contrast dark. The independent plan-background preference is
Theme (default), Light or Dark; Blueprint high-contrast themes enforce their own
workspace contrast. Appearance previews revert on Cancel and only Save writes
application preferences. They never change project history or dirty state.

The viewer also separates application theming from project drawing semantics.
Panels, controls, and other application chrome use the active `--theme-*`
palette. The plan background uses the shared workspace role. Neutral CPT fills,
outlines and number text adapt to that workspace, including explicit Light/Dark
overrides. Number text has a thin backing stroke for overlapping graphics.
Technical annotation colours retain their meaning independently of background
and theme. Selected CPTs use the same fixed orange as selected load-point groups,
rather than the theme-dependent text-accent colour. Load-point groups of at least two members are drawn from the union of
member circles, internal Gabriel edges, and fully enclosed topology faces. An
outside-only SVG morphology ring preserves concave and L-shaped silhouettes;
it is not a convex hull. Default contours are gray, the selected group contour
is orange, and conflicting assignments use a red contour plus a warning glyph,
so color is never the only conflict signal. These colors remain identical in
light and dark themes instead of inheriting themed text colors.
The orange group contour represents selection of every member. Inspecting one
member from the selection list instead leaves that member's orange ring and
shows the group once in gray, even when the global group display is off.
Hover highlights only the pointed-at member; clicking it selects the group.
Conflicting groups retain their red contour during partial inspection.

In `size-color-tip-region` legend mode, pile-option tables place a tinted
tip-level background behind the size-colored symbol. The numeric level is
shown in its own column. If the symbol column is hidden, the numeric level
has a swatch in the project legend color. Both single-location and aggregated
rows use the shared activation presentation independently of viewer region
visibility. Inactive tip levels use neutral gray and retain the inactive text
label. Absent legend colors also use neutral gray.

The Selection overview retains an explicit transient inspection context in
selection state. Navigating or inspecting a member keeps this context. Clicking
a member of a selected group or multiselection in the viewer inspects that member;
clicking another context member moves the focus. Clicking outside the context or
making a new source-table, legend, modifier, or lasso selection replaces it. The overview and viewer derive
the same ordered context from the core groups. Context members outside the active
selection have dashed gray rings on the drawing; hover and focus remain orange.
The overview shows both active and context counts while inspecting. These rings
do not add action targets, saved content, or undo steps. Context is discarded when
the load-point source changes.

Excel and CSV share an explicit, ordered column layout with stable field keys
independent from user captions. `export_columns.rs` validates layouts and projects
typed records, including size notation/templates, units and literal cells. Normal
layout and numbering/code options are application preferences. Default captions
follow the interface language and selected output units; edited captions and
imported source names remain explicit. The column list holds exported columns
only, with drag grips, keyboard reordering and per-row removal. Newly added
captions receive a free numeric suffix, retained when default captions change
language. The editor uses bounded lists/settings and reserves preview space;
while column/code recalculation is pending, it presents the previous table for
the same plan/source context with busy state and export disabled. It never
exports that cached presentation. Failed sheet/header interpretation retains
its controls so users can correct the choice. The original
unconfigured API/MCP writers retain their original seven-column contract.
Configured dimension notation renders square sizes as `290x290` and round sizes
as `Ø290`; unassigned values stay empty. Ordinary pile-plan import accepts numeric
and equal square dimensions. When an explicit size heading is absent, a Type
column containing square dimensions can be suggested as the size column.
Custom captions can be mapped in the shared column editor. Pile shapes come
from the project.

Pile-plan import uses the same file-first preview and column editor as project
sources. The matching section explains which rows need review or will be skipped
and when those rows' pile assignments will be omitted. `pile_plan_import/source.rs` inspects and parses mapped
CSV/XLSX tables with original row/column diagnostics, while `matching.rs` resolves
ID-only, X/Y-only and guarded combined matches. Optional table settings and
location decisions extend the existing request without changing IFCPP content.
Unmapped categories preserve values; mapped blank action cells retain explicit
clear semantics. Preview includes source rows with optional geometry and matching
results; unknown source positions and distances remain absent.

The shared location editor has an import mode with file/project labels, skip
rather than add/remove actions, and an importer-provided core evaluator. Its list
retains unlocated rows; the canvas filters them out and can highlight a linked
project partner. Review completion concerns source rows only. Ambiguous/conflicting
rows require reassignment or explicit skipping before the UI enables Import.
Legacy superseded rows become skipped rows in the same matching result. Confirming
review remains transient; final import uses the existing core group/lock validation
and creates one new plan in one undo step.

Source refresh, pile-plan import and change-table export expose the editor through
the same visible `LocationMatchingEntry` section: summary, review button and
automatic matching tolerance. Source refresh requires confirmed associations
before Apply. An explicit nearest bulk action uses `reconcile_locations` in all
three workflows, considering free coordinate pairs beyond automatic tolerance
while preserving confirmed links and skips. Import rows without coordinates
remain available for manual association; no positions are inferred for them.

The editor owns transient undo/redo snapshots of validated mappings, tolerance
and selection. These are separate from project history and discarded on Cancel.
Its automatic action applies the edited tolerance only to remaining free pairs,
preserving existing links and explicit added/removed/skipped choices; confirmation
passes mapping and tolerance to the destination together. Both layers use the
terms import locations and project locations. Rust supplies review row order via
the existing pile-numbering algorithm; presentation prefers available Marks and
places unlocated rows last. Navigation follows this order and pans the existing
viewport to the next selected location at its current scale. Explicit Show in
plan retains zoom-to-selection behavior.

Only automatic continuation or history restoration requests viewport focus;
direct map/list picks leave pan and zoom untouched. The active editor registers
its transient history with the matching surface so the existing title-bar
Undo/Redo buttons operate on mapping snapshots, then return to project history
when the editor closes. Tolerance and matching actions share a compact tool strip;
its information icon shows help immediately on hover or keyboard focus.

`ApplicationTooltip` is the shared application help layer. It adapts existing
title text and explicit data-tooltip help to immediate hover/focus popups,
temporarily suppresses native titles while preserving accessible names and
descriptions, and dismisses on Escape, scrolling or resize. Popups use theme
colors and the application layout scale and are rendered outside clipped panels.
Full source viewers compose shared Blueprint heading, file-action, icon-button,
filter-field, ordinary button and status components around a virtualized grid.
Feature-owned SourceDataViewer.css preserves the 30 px row metric used by window
calculations, the sticky header and the shared horizontal/vertical scroll area.
The view exposes table/cell/header semantics, sort state and virtual row indices;
selection, locks and source formatting continue through their existing models.
A source-kind key resets transient filters, sorting, popup and scroll state when
switching between load points, CPTs and advice, preventing a stale invisible
column filter from making another source appear empty.

Source import previews use a separate scroll class from full source viewers;
only import previews have a bounded height. Foundation-advice source views pair
pressure and tension resistance columns by CPT/size/tip without a direction
column. Load sources show tension demand in one column (known zero stays zero,
missing values show a dash with import-state help). These are presentation views
of the original core inputs, without changing their stored records.

`export_context.rs` evaluates an optional validated project draft and explicit destination
plan for configured exports. It reuses Rust pile-option and cost calculations for
optional resistance, utilization (numeric percent), governing CPT, per-pile cost,
length and technical-status columns. Incomplete capacity assessments leave
resistance/utilization/governing CPT empty; costs and length have independent
availability. Each technical-status column can retain localized standard text or map the five internal assessment states to user-defined text/codes; empty custom strings produce empty cells. These per-column preferences do not alter engineering facts. Historical source status cells without a known core state remain source values and are never decoded from their displayed text. Unconfigured seven-column writers keep their existing contract.

Proposal inclusion is an export preference. Enabling it appends a missing Export-ID column; entering a non-empty proposal code appends its missing column. These actions preserve the existing column order and never add duplicates; column removal remains available. Export-ID and proposal-code output fields are available only with proposal inclusion enabled. Disabling inclusion removes both columns; original-location provenance remains independently available. Older preferences are normalized accordingly. The Export-ID editor explains its numbering and distinction from location IDs and Mark. Original members are replaced with
fixed core-generated schematic positions and equal indicative demand per pile.
A proposal row has no original location ID. Numeric Export IDs start above the
maximum original project ID and follow sorted source-member sets and core pattern
order; original IDs remain reserved. Original-locations and optional proposal-code
columns retain provenance. Ordinary table exports read pile numbers as text
from the chosen plan. New proposal positions and unnumbered locations have
blank pile numbers. The panel, preview and proposal filename suffix
identify this as indicative, without RFEM recalculation.

Change tables force replaced source rows to removed and proposal rows to added,
even at coincident positions. When source IDs are unavailable, an ambiguous relationship to original project positions is resolved in a separate matching review before replacement is applied. These rows cannot be linked by automatic, manual
or bulk matching; ordinary rows retain the existing workflow. Removed source
metadata remains historical, while active project rows receive current facts.
External new tables can use Export ID as row identity without treating it as an
original project location.

`export_rules.rs` provides spatial ordering for plan numbering and change tables,
and applies tip-level code rules. Ordinary exports ignore spatial numbering settings.
`export_table.rs` writes the typed scalar table used by previews and CSV/XLSX.

Revision X/Y columns accept `coordinate_source` (`old_within_tolerance` or `new`).
The default preserves the previous coordinates of a linked location when its
Euclidean matching distance is at or below the revision tolerance. Outside that
range and for added rows, current coordinates are used; removed rows retain their
existing location. Each column chooses independently, so old and new X/Y can be
exported together. Formatting applies the column unit or the inherited source
unit after choosing the coordinate. Matching, project geometry and change-code
assessment are unaffected. Ordinary pile-plan exports use current coordinates.

`location_matching.rs` owns reciprocal unique automatic matching, explicit
one-to-one decisions, nearest/separate bulk actions and numbering-rule scoring.
`revit_revision/` retains its transport name but implements generic change tables.
Its inspector selects worksheets/header rows, suggests known column meanings
and units and returns an editable source layout even before full row validation.
Revision sources show file-wide settings and sample values together. The same
column-heading editor as in source and pile-plan imports lets users set the
meaning, units or size interpretation beside each source column. Mapping a field to a
new column replaces its previous assignment. The detected-numbering explanation
and action live only in the change table's Pile number column settings.
The comparison uses unique integer keys for matching, separate from the text
shown on both sides. Legacy numeric keys remain stable. The Rust revision
module detects a common prefix, digit run and suffix for generated numbers.
Ordering uses the counter within the series. A custom format can override
inference. The default retention mode uses free assigned numbers from the
new plan or file for added piles and links without an old number before
allocating any remaining numbers. Plain canonical integers stay numeric in
change tables. Padded and decorated values are text.
Pile-plan import keeps the user's category choices separate from their effective
availability. Missing column mappings temporarily disable a category without
forgetting its requested state; mapping both pile size and tip level restores
pile assignments automatically. A deliberate opt-out remains off. The preview
controller evaluates requested categories through the Rust core and excludes
unsupported categories before installing the final preview and matching patch.
Guidance distinguishes missing mappings, no selected categories, unresolved
matching, actual source errors and a preview with no importable changes.

Changing the revision matching tolerance also sets the movement-code threshold.
The threshold can then be edited independently without changing matching tolerance.
Editor changes take effect on confirmation; cancel and confirmation without a
tolerance change preserve a separately edited movement threshold. During a
same-source tolerance recalculation, the previous preview stays mounted for
stable editing; export still requires fresh results and confirmed matching.

Explicit field mapping accepts customized captions. Only old X/Y are required;
missing old size/shape/level remains optional and never produces false S/L codes.
The new file requires IDs and complete configurations. Comparison preserves
source metadata by index and existing pile numbers, allocates missing numbers,
regenerates active tip codes and computes configurable M/S/L/A/R-style codes.
The user can also renumber every active new location from the configured start.
Removed rows retain their old pile numbers in either mode, so a removed number
may overlap an active new one when renumbering.
The export destination plan is a transient session choice, initially the viewed
plan. Preview, writers, filenames and revision guards share this destination;
changing it invalidates matching review without switching the viewed plan.
In ordinary and revision export, users edit output captions and content from the
preview's column headings. In revision export, the preview becomes available
after the user confirms the location matches. Dragging a heading's grip or using
Left, Right, Home or End on the grip changes the output order for both file formats. Users can add
and remove output columns from the same view. The preview keeps its table space
during a recalculation and displays the latest validated output values. Source
mappings and inherited layouts remain transient. Layout/code edits preserve
confirmed links; source, interpretation or geometry changes invalidate them. RFEM refresh accepts the same
validated decisions through `import/refresh.rs`; ID reuse never establishes
identity in the reviewed workflow. Source refresh clears optimizer outcomes,
remaps pile-cap proposal member IDs and drops proposals with removed members
with a visible warning. Load-only previews validate the refreshed project and
preserve unchanged legacy advice instead of re-importing it through advice
reconciliation. Source advice/CPT changes retain their full validation.

The WASM and native wrappers expose matching, export previews/writers and
load-point refresh preparation. `app/exports/` guards asynchronous previews and
transient mapping decisions against changed source/project context. The shared
`components/domain/location-matching/` workspace renders core proposals and sends
all edits and bulk actions back to Rust. `locationMatchingSurface.tsx` registers
the review in the AppSession host below the ordinary title bar. Backstage stays
mounted and suspended so files and settings survive confirm/cancel. The viewport
mounts after its host becomes visible and reuses `useViewerViewport`, the shared
SVG surface, marker geometry and nearest-hit index. Review pan/zoom is transient.
Only the selected location has a dropdown; the list and SVG stay linear in the
number of points. Old symbols are outlined and new symbols filled, using the
project legend when source configuration data is available. Lines have
selected/all/off modes, initially all. Thin straight center-to-center lines render
after the symbols, without a halo; coincident endpoints render no line. The same
viewport hook draws the coordinate grid in its
untransformed canvas layer, enabled initially. Old hover/selection uses explicit
navy dashed rings; new hover/selection uses solid orange rings. Pending points
on both layers carry question badges. The review starts in old-partner picking
mode for the first unresolved new point, advances after accepted decisions,
then visits old orphans. Empty clicks/Escape clear selection, while drags pan.
An occupied target replaces conflicting edges in one immutable edit proposal;
Rust validates the complete one-to-one result. Displaced points stay unresolved.
Bulk actions and pending counters remain visible above the drawing. The RFEM review passes the confirmed
mapping with its project revision to the atomic refresh installer. No revision
source, link or preview enters IFCPP/history. Export settings are normalized
application preferences. Annotation options are opt-in; old API/MCP writers
retain their original contract and columns.

The implementation invariants, coordinate pipeline, regression symptoms, and
manual test procedure live beside the viewer code in
[`apps/pile-plan-studio/src/viewer/README.md`](../apps/pile-plan-studio/src/viewer/README.md).

## Pile-cap proposals

`pile_cap_proposals.rs` owns per-plan proposal definitions, edit validation,
centered one-to-twenty-pile patterns, force distribution, CPT union, option analysis
and indicative costs. `evaluate_pile_cap_proposals` is shared by WASM and Tauri
and uses the ordinary project-document validation boundary. Original load
points, assignments, locks and the shared grouping topology remain unchanged.

IFCPP schema 6 adds `pile_cap_proposals` to each pile plan. Supported older
schemas normalize to empty proposal lists. Only definitions are stored: sorted
source member IDs, count, quarter-turn rotation and optional configuration.
Calculated positions and results are transient. Counts 1–6 retain their existing
patterns; 7–20 use balanced centered rows, including 3×3, 4×3, 4×4 and 5×4 layouts.
Manual controls support 1–20. An original group above 20 is preserved and its minus
control enters the supported proposal range at 20; Reset restores the original. Changing a definition commits
one undo step; opening the compact control does not. A new plan starts empty;
duplication copies proposal definitions independently. A proposal whose source
members no longer form one effective group is retained but inactive.

`app/derived-state/pileCapProposalController.ts` guards calculations and edits
against project replacement, input changes, plan switches and disposal. The
controller retains the last validated result during an edit only when its source
array and full active-plan/input key still match. This prevents a temporary return
to source geometry while native validation is pending, without reusing assessed
previews after project, plan or engineering-input changes. The
selection header exposes a compact count/rotation/reset bar beside the grouping
action, and the existing pile-option table displays the proposal's core facts.
The Plan ribbon also opens a compact right task panel listing all proposals in
the displayed active plan, with source-member and proposed pile counts. Row
selection uses the existing transient viewer-selection path (including pending
CPT edits), keeps the overview open, and does not edit project content. Inactive
proposals remain listed with core-provided status; missing source members are
not selected. The overview is derived from existing per-plan records, not saved
as additional project content. Selecting a row issues a one-shot, project/plan-scoped
viewer focus request after selection completes. The viewport hook centers the
source centroid using its fixed projection, current zoom and layout compensation;
it cancels pending wheel commits and acknowledges the request without adding
project content. The overview reuses the selected group's ordinary cap control
and edit guards above its list. These controls remain available after Reset removes
the last proposal. Rows stay sorted by source IDs when a core edit replaces a record.
The overview's Reset all action prepares an immutable cleared draft for the active
plan, validates it through the same core boundary, and commits all removals in one
undo step. It includes inactive records and preserves other plans and original
assignments. Empty plans are a no-op; async results retain the ordinary source,
plan and input guards.
Reset removes only that proposal and restores the original source presentation; it is one undoable project edit. Validated edit results are reused by the following derived-state refresh, with the same project/input guards. Core evaluation selects CPTs only for proposal source members instead of calculating all original pile options.
The whole source group is the edit target, including singletons. A union of the
members' effective CPT selections applies to every hypothetical pile; an empty
member selection cannot be hidden by that union.

The viewer projects the core pattern through its existing fixed transform.
`viewer/pileCapProposalGeometry.ts` normalizes schematic spacing to the symbol size and
reduces it around nearby ordinary markers and neighboring proposal centers.
Symbols and status halos retain their ordinary size; only the pattern spacing
changes, without changing engineering input. Members of the same proposal may
overlap partially, with a minimum center spacing of one third of the symbol
diameter. Spacing never exceeds the original group spacing or the core pattern;
an already tighter original spacing also caps the readability minimum. If
these bounds cannot fit around the fixed center, the viewer exposes the
remaining spacing limitation on hover. Dashed contours
remain visible without selection or ordinary group visibility; no additional
permanent viewer labels are drawn. Proposal piles reuse the ordinary marker
status halos and utilization-range preferences, including red insufficient-capacity
and yellow missing-data feedback after deselection. Markers and lasso selection map back to the
original group. Region presentation reuses the core's existing topology with
the proposal's configuration and core-produced option facts. Region geometry
replaces source-marker circles with the displayed proposal positions and
reanchors existing core connections to those positions. A rounded footprint
joins the core-owned cap pattern, so added piles and rotated or reduced layouts
remain inside their region. It does not compute a second inter-location topology
or change source coordinates. The compact cap control reserves label/count width
so its minus and plus buttons stay in place across count and proposal changes.

Effective cost/count summaries replace each active proposal's original members
once. Missing proposal choices or costs remain incomplete. These are indicative
pile costs, not a cap cost or structural cap check. Configured CSV/XLSX export can use original source piles or replace each proposal’s members with its fixed schematic core positions. IFCPP save and recovery preserve proposal definitions.

`optimization/ilp/pile_caps.rs` prepares cap-aware unit domains from a captured
project draft, validated against the run's source locations, groups and cost
settings. The shared `PileCapAnalysis` evaluates manual and optimized cap
candidates through the same CPT selection and resistance rules. Existing counts
are fixed unless `allow_pile_count_changes` is explicitly enabled (default
false). New counts must be selected in `allowed_pile_counts` and must not exceed
`max_piles_per_cap` (default 6, supported range 1–20). Missing fields normalize to
maximum 6 and all counts 1–20 selected, preserving old projects. Both settings
are project content and are captured with result metadata. The count popup edits
them together in one undo step. Existing source/proposal counts above the maximum
remain preservation options, including original groups above 20; disallowed
counts within the maximum are not silently reintroduced as original-count choices. Any locked member fixes its cap's effective count and configuration.
With count coherence disabled, each configuration retains its least-cost
eligible count and cost ties prefer the current count. With a positive
`pile_count_milli` and coherence enabled, every eligible count/configuration
combination remains in the unit domain: a more expensive count can improve
neighbor coherence within the cost budget. Original-count choices retain the
ordinary source demand model.

Validated solutions include explicit `pile_cap_proposals` alongside the source
member coverage assignments. The frontend retains original assignments and
references for those hypothetical caps; ordinary-count assignments remove a
target's proposal. New destinations inherit outside proposals. Definitions and
result metadata commit in one undo step. Live proposals use the existing
transient display state and never enter history, save or recovery. Run and
result fingerprints include proposal definitions. Whole-plan limits, boundary
transitions, both solver phases, local search and limit diagnosis use the same
prepared domains. Historical solutions/settings without these fields remain
readable.

## ILP optimization

The Plan ribbon exposes one Optimize button that opens the Optimization panel.
Run and Quick improve remain in the panel; ILP terminology is confined to method
explanations rather than user-facing titles. The side panel contains
the optimizer settings and plan-specific results. The retired greedy optimizer,
its ribbon group and its native/WASM commands have been removed.
Rust `optimization/ilp/` owns preparation, the shared sparse linear model, typed solver
execution, cost reference caching, cap relaxation and independent
assignment validation. `tip_level_regions/optimization_unit_graph.rs` contracts
the Gabriel graph to optimization units, counting each pair of
neighboring units once.

A browser Worker owns its WASM session. Tauri owns one background job with atomic
cancellation and retains the session between runs. `app/optimization/` rejects
stale results; `domain/pile-plans/ilp-optimization/` installs a validated result
immutably as one history change. Stop never installs a partial result.
The panel and MCP share this path. The run captures its time limit at start:
one to 7200 seconds, or no deadline. The panel stores its chosen default in
personal app preferences, not in IFCPP. A solved MCP run can be read after
commit even though installing a new destination plan makes the original run
fingerprint no longer current.

New projects start with unlimited tip-level, size and configuration counts
(empty limit fields); importing source data does not turn catalog counts into limits.
Saved project limits remain unchanged when reopening a project.
IFCPP settings contain optional `ilp_optimization`; Rust normalizes absent data
from the legacy optimizer with a 5% budget, tip/size weights 1/1 and an unlimited total
configuration count. Target/save/boundary
choices and in-flight results remain transient. Completed plan results are stored
in optional `pile_plans[].ilp_result` (solution, diagnostics, settings, currency and
a versioned content fingerprint). Older plans omit this field. The canonical
project schema is version 8; versions 1–7 migrate on read.
The persisted coherence switch defaults to enabled for older projects. Disabling
it runs only the cost phase; a zero transition objective also skips the spatial
solve. A bounded local improvement of the reference supplies a validated fallback
before the spatial ILP. Only the exact solve (or a zero-score lower-bound proof)
can establish spatial optimality. Applying a result preserves the workspace selection.
The [early performance measurements](designs/2026-09-18-ilp-performance.md) are
a historical record. The current solver and additive weights are described below.

### Native ILP solver

The `pile-plan-core/native-highs` feature is enabled by default for native builds
and by the Tauri shell. Browser WASM disables native default features.
`model.rs` and its small internal `linear_model.rs` builder produce one integer
CSR matrix, exposed through `IlpSolverModel`. There is no secondary Rust solver
or modeling-library dependency. Native HiGHS and browser highs-js consume the
same formulation, with complete initial values for assignment and auxiliary columns.

`highs_backend.rs` encapsulates native callbacks and cooperative interruption;
HiGHS uses one thread with parallel solving off. The browser Worker loads the
pinned `highs` package and its locally bundled WASM asset only on its first run.
`highsBrowserSolver.ts` handles numeric solver transport, warm starts, finite-bound
filtering, status classification and disposal. The WASM session calls this adapter
synchronously through a scoped callback; phase orchestration, deadlines, reference
caching, cap diagnosis and all engineering validation remain in Rust. A candidate
from JavaScript is checked against the matrix, integral domains and independent
assignment validation before it can become a live plan. Solver progress is throttled
to 400 ms, while improved solutions are forwarded immediately. An expired deadline
or missing primal solution never establishes optimality. Temporary HiGHS instances
are disposed even when a callback fails; the Worker retains its Rust cache between
completed runs. Browser stop/cancel terminates the Worker, retaining or discarding
the last validated snapshot respectively.

The desktop shell also isolates optimization in a persistent worker process,
started from the same executable with `--opps-ilp-worker` before Tauri, window,
single-instance and MCP initialization. Length-framed MessagePack named maps
carry the existing run/progress/outcome DTOs over private stdin/stdout pipes,
preserving floating-point values and optional fields. Completed runs reuse the
worker's `IlpOptimizationSession` cache. Stop and cancel terminate and reap only
that worker before acknowledging completion, including solver presolve phases
that do not service cooperative callbacks. The frontend retains the last
validated solution for Stop and discards it for Cancel. A subsequent run starts
a fresh worker after interruption. Closing the parent pipe also makes the worker
exit during non-cooperative solving; it owns no project files or preferences.
Windows workers create no console or additional application window. This is an
internal process route, not an external service or a separately installed solver.

The UI retains validated snapshots for stop-and-use-best; normal cancellation and
stale-context rejection remain separate. Local-only is a transient run parameter,
not an IFCPP schema change. Live previews project the best validated spatial
assignment into the workspace and explorer, at most once per second. Each snapshot
is derived from the original run state, so a new-plan preview keeps one stable ID.
The preview is runtime-only: save/recovery and history continue to use the real
project. Completion or stop-and-use-best commits once; cancel, stale input, worker
failure and disposal discard the preview. Viewer interactions strip preview plan
fields before updating selection or viewport. Selection changes do not change the
captured optimization targets. The run owns a fixed source and destination plan;
viewing a different plan does not cancel it or redirect subsequent snapshots.
Completing a background run preserves the viewed plan. The sidebar separates the
named ongoing run from the viewed plan's saved result. A stale historical result
remains visible with an explicit warning after assignment or engineering-input
changes; changing future optimizer settings alone does not invalidate it.
Cancellation stays in the running/stopping state until the transport acknowledges
completion, preventing a new run while native HiGHS is still stopping.
Plan editing is disabled during the run; relevant
engineering-input changes still cancel it. The solver runs independently of drawing
and tip-level-region updates.

Native development requires a C++ toolchain, CMake and libclang (for bindgen).
Windows builds should use a short `CARGO_TARGET_DIR` to avoid MSBuild path limits.
For this checkout, the repository-level `target` directory works. Set
`CMAKE_GENERATOR="Visual Studio 17 2022"` if CMake selects an unavailable VS version,
and `LIBCLANG_PATH` to the directory containing libclang.dll. CMake must be on PATH.
These are build-time dependencies; HiGHS is linked statically into the desktop app.

To exercise the production backend with an exported request:
`cargo run -p pile-plan-core --features native-highs --example ilp_run_request -- request.json output.json 600000`.
The feature is also enabled by default. The example emits progress snapshots as JSONL;
an optional fourth argument requests cancellation after that many milliseconds.

Neighbor differences use three nonnegative weights: tip level, pile size and
pile count per cap. A difference in each dimension contributes its weight once;
2 versus 3 piles is the same categorical mismatch as 2 versus 6. Contributions
are independent and additive. Fixed neighbors outside the selected target carry
their effective pile counts, including existing proposals. Solver constraints,
warm starts, local improvement, independently validated scores and result
transition counts use the same rule. The cap-count weight is serialized as
`pile_count_milli`; a missing historical value means zero, and older result
transition metadata normalizes a missing `pile_count` to zero. Current project
settings omit the retired
`both_milli` field; historical plan results preserve it only as read-only metadata
alongside their original score. Older requests cannot override the additive rule.

Import/export controls backed by numbers use `NumericValueInput` around the
shared themed stepper. It keeps incomplete or empty text in local interface
state, emits only finite values within the control bounds (and integral values
for row numbers, pile sizes and Mark starts), and restores the latest applied
value when an invalid or empty draft loses focus or Enter is pressed. External
value changes synchronize the draft. Existing string-owned settings drafts keep
their domain-specific commit rules. Typing an empty value never coerces it to0
or mutates the project/import settings.

Numeric optimization fields use the shared themed stepper, including decimal
percentages and weights. Decimal drafts accept a point or comma; arrow buttons
and up/down keys change the displayed value by one within its allowed bounds.

The ILP sidebar keeps run controls and the compact result together above its
settings. Independent disclosure sections remember their expanded state in the
application-wide user settings, outside project history and IFCPP content. Target locations and
configuration limits start expanded; result details and neighbor weights start
collapsed. Single-choice settings remain directly visible without disclosure headers. Solution proof, blocking status and corrective actions remain visible. Detailed
diagnostic messages have their own disclosure, closed initially for each outcome,
with message and affected-location counts. Single-choice rows use prominent labels
without disclosure headers.

Blocked ILP results summarize the affected locations above the messages. When
the core reports solvable targets, a shortcut enables skipping unsolvable units
for the next run, preserving the current selection and target scope.

The ILP save-as-new-plan choice and editable name share a Save as disclosure.
Its expansion state is an application preference (initially collapsed); the draft
name is transient. An untouched or empty name uses the next localized
Optimization/Optimalisatie number. The run captures the name once, using it for
both live previews and the committed plan; updating an existing plan preserves
that plan's name.

Candidate configurations and utilization/cost settings have separate disclosures,
initially collapsed. ILP candidate sources are all available, active legend and
custom selection. The optional `custom_configurations` setting stores exact
size/tip-level pairs in the IFCPP project and defaults to an empty list for older
projects. Rust selects the candidate domain from this list in custom mode; the
frontend matrix only edits the list. Empty custom lists never mean unrestricted.
Existing lock behavior still fixes locked groups independently of candidate filters.
Legacy optimizer settings are consumed only during project migration, then
discarded; saved projects contain only the current ILP settings.

The candidate matrix row/column headers toggle all available pairs for one tip
level or size, with an indeterminate checkbox for partial selections. Each group
toggle is one settings change and does not create unavailable size/level pairs.

## Frontend test boundaries

`npm test` in `apps/pile-plan-studio` runs both the Node unit/contract suite
(`npm run test:unit`) and the rendered React suite (`npm run test:ui`). React
component and hook tests use Vitest, Testing Library, and jsdom; `.test.tsx`
files are colocated with their feature. The UI runner shares the browser Vite
configuration and real Dutch/English translations. Shared DOM setup and the
canonical sample-project fixture live in `src/test/`.

Test interactions through rendered controls and observable callbacks/state.
Mock external boundaries such as Rust requests, file operations, and native
services; keep presentation logic and immutable domain operations real.
Use controlled promises for stale responses and fake timers for repeated or
expiring controls. These tests do not launch a native window or open external
links. jsdom cannot verify drawing geometry or actual browser layout, so retain
the browser/native verification appropriate to those changes.

Source inspection tests are limited to explicit architecture wiring, static
styling, translation, and view conventions. They complement behavioral tests;
they do not establish that clicks, asynchronous guards, or history updates work.
Session shortcut dispatch and symbol-scale gesture history have small shared
controllers, tested through actual DOM events and the project history reducer.


## Compression and tension

IFCPP schema 7 stores optional `LoadPoint.tension` as `not_imported`,
`missing`, or `known { value_kn }`. Explicit zero is known zero, never a substitute
for missing input. Schemas 1–6 remain supported: FEd and historical resistances
retain their compression meaning; historical optimizer results retain compression
scope. Both new and old projects work entirely without tension input or advice.

`BearingCapacity.direction` defaults to `compression`; tension advice uses the
same CPT, size and tip keys with direction as an additional key. Import merging,
conflict detection, ownership and replacement all include direction. Advice may
use separate tables/sheets, including tension-only sources, or a standard table
with an explicitly selected additional tension-resistance column. Values are
already design resistances: no additional factors or self-weight corrections
are applied. A pressure-only source refresh preserves prior matched tension
values and provenance unless explicitly cleared. Replacing one resistance
direction preserves owned values in the other direction.

The Rust pile-option subsystem evaluates each direction independently against
the shared effective CPT selection. Each positive demand requires complete
capacity data at all selected CPTs and uses the minimum applicable resistance;
governing CPTs may differ. Known zero needs no capacity proof, passes the
directional check and has utilization 0 (also in maximum utilization). Joint technical suitability and default choices respect all
applicable demands. Missing demand differs from missing capacity.

After choosing a file, the shared import editor shows the table and file-wide
settings together for source data, pile plans and driving records. Column headings
show the current assignment and open an editor for its meaning, source unit or
matrix pile size. The preview retains source row numbers and links validation
messages to visible rows or cells. The chosen header row is shown as column
captions. File-wide controls include worksheet, headers, data start and CSV
delimiter. Rust `import/table_mapping.rs`
owns inference, whole-file validation and normalization into the existing role
parsers. Header inference uses known captions and textual rows followed by numeric
data. A numeric fifth load column is suggested as tension. Entirely empty columns
cannot be mapped; optional partially empty tension remains missing. Original
source rows/columns and serialized table settings are retained in diagnostics
and provenance. Existing positional API requests remain supported.

Standard advice may assign compression, tension or both resistance fields;
matrix advice assigns CPT/tip columns and a size per resistance column, with one
direction per worksheet. Combined matrix imports require separate worksheets.
RFEM shows processed load points instead of its original reaction layout and
does not expose a tension-column selector. The interface enables RFEM tension
by default, with an explicit opt-out; legacy API requests retain their explicit
`import_tension` scope. RFEM vertical envelopes produce
compression `max(0, -minimum PZ)` and tension `max(0, maximum PZ)`. Missing maxima
remain missing tension demand. RFEM 6 uses only structural Pz component pairs,
not overall workbook summaries. Project source logs preserve original vertical
row evidence, including row/column, signed reaction and original source cells
containing available combination references.

`LoadDirectionProvider` owns an application preference for compression/tension
presentation. Components project core directional facts for loads, capacity,
utilization, governing CPT and drawing color; source/project state, shared
assignments, history, export and running optimization remain independent.
Unimported tension is labelled not assessed, without utilization-error coloring.
The display switch is in the Plan ribbon. Pile-option rows show one combined
status: selected-direction failures take precedence; other-direction failures
name that direction and offer a mode-switch action without assigning the row.
Missing demand/resistance and known zero remain distinct in the core; known zero
uses the same compact OK label and green styling as a passing check. Status
tooltips explain the abbreviated labels. This uses the core's
directional facts for single/multiple selections and pile-cap proposals.
Viewer status halos first inspect both directional core assessments, independent
of display mode: missing demand/capacity is yellow (the joint core priority), then
insufficient capacity is red. The selected mode still determines displayed loads,
utilization and preferred-range coloring when no technical warning is present.
Known zero utilization participates in the viewer's preferred-range coloring:
it receives the same green below-range halo as any other utilization below the
configured minimum. Unimported demand remains neutral.

Initial assignments and new pile plans choose the cheapest common valid
configuration per effective group from the joint compression/tension assessment.
Present tension therefore constrains this default independently of display mode
or the optimizer's separate include-tension setting. Missing imported tension
prevents a default choice; unimported tension preserves pressure-only defaults.

The optimizer's project-owned `include_tension` defaults true and is separate
from the view preference. Core scope projection occurs before both ordinary and
pile-cap candidate preparation; result validation and cost reference use that
same prepared problem. Maximum utilization applies to each included demand.
Settings snapshots and directional count diagnostics record the actual scope;
compression-only optimization does not suppress the general tension assessment.
Poer proposals sum compression and tension separately, then divide each by the
proposed count. Mixed known/unimported or missing source tension stays incomplete.
The distribution is indicative and does not reconstruct combinations or moments.

Configured exports add optional tension demand/resistance/utilization/governing
CPT, separate direction statuses, and assessment scope. Existing numeric FEd and
capacity field keys remain compression fields and the seven-column legacy export
stays unchanged. Custom per-column status strings support no load, not assessed
and missing demand without overwriting historical five-state mappings. Current
facts always belong to the explicitly chosen export plan, regardless of view.


### Foundation advice applicability

IFCPP schema8 adds optional `BearingCapacity.pile_count` (`null`/absent means
explicitly valid for all cap counts) and a `missing` marker for scoped empty
source cells. Supported schemas1–7 normalize to universal, available rows.
Schema 8 prevents older applications from silently treating specific advice as
universal. Application and release versions are independent of the document schema.

Legacy IFCPP schema 9 introduced optional driving records in `inputs.pile_driving`. Each
file retains its original CSV or XLSX bytes as base64, its name and its own
import overrides when present. The project also stores shared import and
check settings. File and settings edits use project history and recovery.
The selected file, derived preview, warnings and neighborhood inspection
are transient. Opening an older project defaults to no embedded driving records.
Target-energy editors use a zero-based native unit-step grid. An optional empty
target remains valid; a nonempty zero or negative value has a translated inline
error associated with the field and native custom validity, blocking submission.
The Rust core retains its strictly positive target-energy validation. Draft
typing does not update project content; applying valid settings uses history.

Resistance identity is CPT, pile size, tip level, direction and optional cap count.
The core index first looks for the exact count, then universal data for the same
key. An explicit missing exact entry blocks universal fallback; a genuine zero
remains an insufficient resistance for a positive demand. Advice for another
count, including1, is never reused or interpolated. Existing zero-demand and
unimported-tension assessment rules still apply. Count is part of conflict,
deduplication, provenance ownership, refresh and MCP add/update/remove identity.
Replacing a source replaces its imported directions, including obsolete scopes,
while unrelated sources and unimported directions are preserved.

A derived location group represents a physical cap: ordinary per-location demand
is assessed using that group's member count. A proposal redistributes demand as
before and uses its proposed count. Core analysis requests carry grouping settings
and complete source geometry, so a partial CPT preview retains the actual cap
count. Group edits and Undo/Redo invalidate analysis. Optimizer preparation,
default assignment, direction statuses and project-context export use these same
core evaluations. Resolved per-CPT directional resistance facts supply the CPT
inspection view without a second frontend engineering lookup.

Foundation-advice import supports a fixed pile size per selected worksheet,
suggested from an unambiguous `prefab <size>` worksheet name when there is no
size column. Ordinary and matrix advice can declare universal or exact-count
applicability. The import overview offers one setting per file or separate
settings per worksheet. It flags files with overlapping advice for the same CPT,
size, tip level, resistance direction and applicability. The interface initially
selects all usable worksheets with the table settings collapsed, and offers a
bulk action to restore that selection. The core merges identical advice values
and reports conflicts between different values. The mapper recognizes `Naam Sondering`, `PPN` and
`Rt;d Indicatief` and proposes the latter as tension resistance, ignoring the
separate soil-block/weight/cohesive-contribution columns. Values are imported
unchanged; the app applies no extra factors, weight addition or soil-block formula.
The stored import log preserves source headers, selected table settings and
scoped ownership keys. Input/CPT viewers keep counts separate and display
explicit missing entries as empty values. Geometry/spacing applicability remains
a requirement of the supplied advice, not something count matching establishes.


Import previews run in a persistent browser worker so XLSX inspection and joint
validation do not block form interactions. Desktop previews continue to invoke
the same Rust functions. Advice setting changes coalesce for 120 ms; draft
changes invalidate submission immediately and existing generation/request guards
reject stale responses. The core keeps a process-local LRU of raw XLSX cells,
keyed by exact source bytes and filename, limited to eight workbooks and a
64 MiB estimated payload budget. Returned tables are independent copies; column
mapping, scope, diagnostics and engineering validation always rerun. This cache
and all preview state are transient and never enter project history or IFCPP.

Foundation-advice column recognition includes `Kenmerk` (pile size) and `Waarde`
(resistance) only for advice sources. Clearly named standard advice headers can
be reordered. Without meaningful headings, the standard order is CPT ID, tip
level (m), pile size (mm), resistance (kN). Position-matching `KolomN`/`ColumnN`
placeholders retain that default even alongside recognized names such as
`Kenmerk` and `Waarde`; explicitly named columns and user mappings take precedence.
The suggested preview settings use the same mapping for the subsequent import.
Ambiguous legacy/matrix layouts retain their existing validation.

The CPT advice panel requests read-only `inspect_foundation_advice` core facts
for the current assigned configurations and CPT. The Rust operation derives cap
counts from full project grouping context, uses proposed counts/configurations
when present, and shares the engineering index's exact-count/general/missing
lookup. Its result identifies source rows, including explicit missing overrides,
without changing load-point CPT selection or project history. The UI highlights
matching rows with a marker and row emphasis, and scrolls only the advice table.
Browser inspection shares the background worker; Tauri has a thin native wrapper.

Application tooltips dismiss on pointer press, drag, click, window blur and
removal of their anchor. Clicked controls remain suppressed until pointer leave;
open missing-data popovers omit their trigger tooltip. Other-direction status
pills are direct mode-switch buttons with action help. Ribbon buttons omit
native titles that merely repeat visible labels; icon-only help is retained.


The drawing's top-right **Focus selection** control fits the currently selected
load points (including displayed proposal positions) together with their selected
CPTs and any individually inspected CPT. During CPT editing, it follows the same
draft/preview selection shown on the drawing. It uses the existing fixed project projection,
layout compensation and scale limits; the overlay control is outside the zoomed
stage. It changes only the transient viewport. **Only this location** beside
selection navigation replaces the earlier inspection context with an exclusive
single-location context. Source grouping and assignment validation are unchanged.

Selection and viewport updates reuse the session's persistence draft/signature
while immutable project-content references, the active plan and its assignment
map are unchanged. MCP revision observation uses the same selector contract.
Technical-assignment signatures follow the memoized technical input, so transient
UI updates do not traverse all pile options again. Content edits, plan changes
and undo/redo invalidate these snapshots through their normal immutable updates.

The viewer memoizes individual marker graphics, status halos and hit targets;
cached hit targets call the latest committed interaction handlers. Group contour
shapes retain their projected circles, Gabriel edges and faces when selection
styling changes. Their SVG definitions and unchanged tip-level regions are
retained, while selection/conflict styling and CPT connections can update.
These are presentation caches only; the existing projection, stacking order,
engineering status and single-stage viewport transform remain authoritative.

Utilization halo fills use a radius of 1.5 times the ordinary pile-symbol radius.
Their outer glow uses three shared radial gradients, rather than a Gaussian
filter per location, to avoid many offscreen filter surfaces during pan/zoom.
The central status gradients, opacity/intensity and theme-independent colors
remain viewer-owned. Geometry remains centred on the same project coordinates.

The preferred-utilization slider has one pointer track and two keyboard-accessible
range inputs. When the handles overlap, dragging left chooses the minimum and
dragging right the maximum, including the 0–0 and 100–100 endpoints. Symbol size
uses a local ribbon draft while dragging or repeating adjustment keys; it applies
to the drawing on release/cancel, key release or blur as one undoable gesture,
like the preferred-utilization range.

The displayed symbol-size percentage and each preferred-range endpoint can be
edited in place. Compact numeric drafts allow empty typing; Enter or blur applies
one rounded value within the existing slider bounds, while Escape cancels.
The range endpoints cannot cross, and successful edits use the same project
operations and undo grouping as their sliders.

The shared tooltip layer suppresses help that merely repeats an unclipped visible
label, including labels inside a larger control. It also suppresses native title
fallbacks during hover. Additional explanations, shortcuts, icon-only labels and
the full text of clipped labels remain available. Explicit duplicate tooltips
are omitted from location inspection rows and other text-labelled controls.

### macOS document-open events

The native shell routes macOS Finder file URLs from Tauri's `RunEvent::Opened`
into the same pending project-path queue used by command-line and single-instance
launches. Local file URLs are decoded by Tauri's URL type, filtered by the shared
case-insensitive IFCX and IFCPP extension check, and consumed by the existing frontend
project-open flow. The event does not bypass dirty-project prompts, project
validation or history. Cold opens remain queued until the frontend consumes them.

### Native command scheduling

Potentially expensive owned core/IO requests in the Tauri shell use `tauri::command(async)` so command argument conversion, calculation and result serialization run on the async executor instead of the native event thread. Tauri's initial IPC JSON decoding still precedes command dispatch; moving a handler alone does not remove the cost of large payloads. The Rust core and request/response/error contracts stay unchanged. Tiny cost arithmetic, pending launch-path drains, native state and window callbacks retain their existing scheduling. Frontend generation/signature checks continue rejecting stale analysis results. Test-only MockRuntime IPC tests exercise the real registered commands and verify that their responders complete outside the invoking thread; mock support is a dev-dependency, not a shipped automation plugin.

Tip-level region requests in both runtimes carry only candidates matching each assigned pile size and canonical tip-level key, instead of the whole option catalogue. Invalid and duplicate matching candidates and their raw presentation levels are retained: the Rust core builds the topology from the assigned levels and can preserve a usable matching option's presentation value. This reduces desktop serialization and IPC work without changing engineering decisions or drawing geometry. Regression checks compare full and reduced requests through the actual WASM core.

Desktop WebViews with Compression Streams send bulk pile analysis, technical assessment, aggregation, default-choice and region-topology requests through `run_analysis_payload`. The allowlisted command accepts gzip JSON bytes and decodes directly into the existing typed requests on the async executor; complete results return as gzip bytes. This avoids the usual large intermediate IPC JSON tree and repeated property conversion. Structured core errors retain their existing objects. WebViews without the stream APIs use the original commands; Tauri postMessage byte-array fallbacks are supported in both directions. Browser analysis continues using WASM directly. This transport owns no project state, persistent cache or engineering decisions; frontend stale-request guards continue to apply. Temporary performance observers and logging commands are not part of the application.

### CAD drawing export

**File → Export → CAD drawing** writes the selected pile plan as
editable 2D model space in project millimetres. The drawing and export table
have independent plan selectors. The drawing selector starts on the active
plan and uses the chosen variant's assignments and saved numbers. Standard round and square pile
blocks use Revit-inspired quadrant fills by size. The legend matches each
symbol to its size and type mark. Pile labels, CPTs, the legend,
tip-level fills, outlines and labels occupy separate CAD layers.
The legend lists pile marks, sizes, and counts next to their symbols, followed
by tip-level swatches and the CPT symbol. Sans-serif labels scale with the
extents for an A0 landscape plot. Pile label placement tries progressively
smaller plot heights, using the text widths, symbols, other labels and
boundaries in the drawing. It keeps the largest height that places the most
numbers, with a compact label available at individual obstructions. By
default, assigned piles display their
saved pile number. Gaps in saved numbering are filled at export using the
Revit export's start value and ordering, skipping saved numbers. The drawing
settings can show location numbers, omit numbering, or use a smaller range
of plot heights for numbers. They can also omit the CPT layer or use the viewer's
size symbols in monochrome. In quadrant mode the drawing settings offer a
pattern picker for assigned sizes in the selected export plan. Within a pile shape,
selecting a pattern already in use exchanges the two assignments. Applied
choices are specific to the selected plan in the open panel. The legend and model reuse
the same symbol blocks. Unassigned locations use a cross symbol. Close parallel rows place
numbers outside the cluster. Longer rows and columns align labels along
their edges, alternating sides where a single line is too crowded. Label
tracks can shift to clear tip-level boundaries. Staggered and displaced
labels use short leaders. A smaller label can fit in tight
spaces. Labels that still have no room are omitted. Each connected
tip-level area gets its own label. Placement
looks for clearance around the text from area boundaries and holes, pile
and CPT symbols, and the labels and leaders already placed. A narrow zone
can use its Z-mark from the legend when there is too little space for the
full level text.

Tip-level regions use the viewer's fill layout and its Gabriel outline. The CAD
export intersects the geometry with the outline in project coordinates, with
round strokes approximated to within 1.5 mm and vertices rounded to 0.1 mm.
Hatch boundaries and their holes are editable CAD data. The drawing settings
can show the filled areas, keep the contours and level labels with their legend
references, or hide the tip-level areas. The export is independent of the
viewer's display toggles.

The browser and desktop generate the same OpenCADDocument and use its adapters
for IFCX, DWG and DXF in the Download CAD format selector. A standalone IFCX
drawing has a distinct -CAD.ifcx name and cannot overwrite a project. It
uses profile 0.13.0, matching Open CAD Studio 2026.48 via OpenCADDocument
8f6f3c7 and IFCCAD 207a5ad. Download PDF plots that
same drawing as vectors on one landscape A0 sheet with its legend and an
embedded font, using the core's own PDF plotter and `pdf-writer`. It fits
the drawing to the page and does not depend on the OCS web app. Use the CAD files in Open CAD
Studio for a custom paper size or plot scale. The export supports model
space and leaves construction sheets, dimensions and pile cap proposals
outside its scope.

CAD drawings include a fitted model-space view of the plan, annotations,
and legend. The optional development viewer can open the DWG in a new tab
through Open CAD Studio's same-origin bridge. For local testing, extract an
official OCS web release (tested with
[2026.48](https://github.com/HakanSeven12/OpenCADStudio/releases/tag/v2026.48))
into the frontend's ignored `public/app/` directory. Keep this optional
test bundle outside production builds. The hosted OCS deep link needs a
fetchable HTTP(S) drawing URL. The generated in-memory drawing can be
downloaded and opened manually in the official OCS application.
