# The command document

A project has one active plan. The persistence boundary is
`projectDraftFromState` (via `captureProjectContent`), validated and encoded
by pile-plan-core. A draft also synchronizes the active plan's assignments.
IFCX provenance stays opaque to JavaScript. Reopening must preserve the
original paths, unknown data, exact decimals and references.

| Owner / screen | Project content | Outside the document |
| --- | --- | --- |
| AppSession, start, project information | Name, author, organization, description, references, units, currency, head level | File destination and baseline, recent files, dirty state, recovery, cloud permissions |
| Sources, import and refresh | Load points including both load directions, CPTs, capacity rows, import profiles and log | Staged files, mappings in progress, reconciliation previews |
| Viewer, CPT and grouping panels | Global and per-point CPT settings, manual selections, automatic grouping, manual groups, explicit separations | Selection, zoom, topology, derived options, conflicts, draft edits |
| Plan explorer and options | Active plan, plan names and ids, sizes, levels, assignments, locks, external references, cap proposals, pile numbers | Filters, sort, focus, column order, panel sizes |
| Costs and optimization | Cost catalogue, optimization settings, plan outcomes and unresolved locations | Running solver, time limit preference, previews, progress and cancellation |
| Legend and drawing | Symbols, colours, utilization thresholds, scale, foreground layer, grid, regions, group, conflict and driving visibility | Hover, visible panels, theme and language |
| Driving, revision and export | Driving files and matching overrides, committed marks | Preview rows, unmatched choices, export settings and output path |
| Settings and AI | None | Defaults, connection permission, allowed folders, launcher choice and update state |

A read must never commit a derived result. Imports and optimization publish only
their validated final change. File reads and exports on behalf of an assistant
must pass through the session's file host.
