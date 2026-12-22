<!--
Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
SPDX-License-Identifier: BSD-3-Clause
-->

# Subsystem Link Deletion — Design

Requirements: [subsystem-link-deletion-requirements.md](subsystem-link-deletion-requirements.md)

**Status:** Approved and implemented

## 1. Decision

Use one shared deletion coordinator for context-menu and keyboard deletion.
Prepare affected paths before any mutation, ask for scope once when necessary,
then execute the prepared selection under the existing mutation lock.

Alternatives considered:

- Prompts inside individual delete handlers: simple for one link, but produces
  multiple prompts and inconsistent decisions for mixed selections.
- A backend whole-path delete operation: would simplify transaction handling,
  but the current frontend API exposes individual-link deletion. This design
  uses existing deletion operations.

The coordinator extends the existing selection command, keeps the visualizer
independent of deletion-domain logic, and follows the widget's existing QUI
dialog pattern. The UI and path planner can be changed independently.

## 2. Prompt Eligibility

An action requires a scope prompt only when selected links or nodes affect a
subsystem-related path.

| Selection                                                     | Scope prompt                                      |
| ------------------------------------------------------------- | ------------------------------------------------- |
| Data/control segment involving a subsystem                    | Yes                                               |
| Main module-to-module link with associated subsystem segments | Yes                                               |
| Module with at least one connection through a subsystem       | Yes                                               |
| Eligible subsystem with affected link paths                   | Yes                                               |
| Multiple or mixed selections with any affected subsystem path | One for the entire action                         |
| Module with no subsystem-related connections                  | No                                                |
| Ordinary links with no associated subsystem segments          | No                                                |
| Items whose deletion is disallowed by existing rules          | No deletion; retain existing eligibility behavior |

Use underlying connections and subsystem identities to determine eligibility.
Module membership inside a subsystem alone does not imply a connected path.
Similarly, neither collapsed visual edges nor the current navigation level
determines whether a path involves a subsystem.

Subsystem deletion currently has an empty-children restriction in the context
menu. Preserve it and the protection for the active subsystem. This feature
does not introduce recursive non-empty subsystem deletion. Apply the same
eligibility rules when preparing keyboard deletion.

## 3. Boundaries and Files

All source paths below are relative to `packages/react-app/src/`.

| Location                                               | Responsibility                                                                                |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `features/graph-designer/model/deletion-plan.types.ts` | Scope, prepared plan, path, and resolution-result types                                       |
| `features/graph-designer/lib/subsystem-link-paths.ts`  | Pure path indexing and resolution from connections and endpoint metadata                      |
| `features/graph-designer/lib/prepare-deletion.ts`      | Selection normalization, eligibility, incident-path collection, and deletion-plan preparation |
| `features/graph-designer/lib/multi-select-delete.ts`   | Execute chosen scope and reconcile node cascades and remaining links                          |
| `features/graph-designer/lib/subsystem-operations.ts`  | Reconcile confirmed incident-link cleanup on successful subsystem deletion                    |
| `features/graph-designer/index.ts`                     | Export only the planner/executor contracts consumed by the widget                             |
| `widgets/graph-designer/ui/use-selection-deletion.ts`  | One request lifecycle shared by all widget deletion entry points                              |
| `widgets/graph-designer/ui/delete-scope-dialog.tsx`    | QUI dialog and explicit scope actions                                                         |
| `widgets/graph-designer/ui/graph-designer.tsx`         | Connect the coordinator to visualizer events and render the dialog                            |
| `widgets/graph-designer/lib/context-menu-config.ts`    | Dispatch deletion to the injected coordinator instead of executing directly                   |

The widget imports the feature's public API. The feature receives plain data
and never imports the widget, React UI, or another feature. Keep pure path
resolution separate from store access and backend requests.

Reuse node-kind, ancestry, and cascade filtering helpers in the existing
selection-delete implementation; expose or extract them within the feature
only where preparation and execution both need them.

## 4. Prepared Plan and Local State

Use plain arrays and objects for the prepared plan:

- Original requested node and edge IDs, preserved for the visualizer result.
- Eligible selected roots and selected links after deduplication.
- Affected paths: segment IDs with link kind, terminal module/port identities
  when resolved, and the selected items that affect each path.
- Incident links expected to be removed by each selected node's backend cascade.
- Whether a scope prompt is required.
- Whether all affected paths are resolved, with a user-facing reason otherwise.
- A graph snapshot identity for revalidation before execution.

The scope is `selected-items` or `entire-paths`. Do not store promise resolvers
or graph indexes in Zustand. Ephemeral indexes may use maps or sets inside the
pure resolver, but returned plans are serializable.

The widget hook owns one lifecycle:

`idle → preparing → awaiting-scope → deleting → idle`

Preparation can go directly to deletion when no prompt is required. Cancel
from the scope dialog returns the empty deletion result without any DELETE
requests. A ref guards the request synchronously, so repeated Delete presses
cannot open a second dialog while React state is updating.

Pending promise completion stays in refs. Cancel and unmount settle a waiting
request with empty deleted-ID arrays. A late async result cannot reopen a
dialog or mutate a different project/tab. Cancellation does not undo requests
already submitted after confirmation.

## 5. Path Resolution

### 5.1 Source data

Use `UsecaseGraphData.connections` and module/subsystem metadata, never the
rendered `graph` or level-view edges. Graph loading already flattens nested
subsystem children into this underlying collection, so navigating into a
subsystem or collapsing it does not truncate the planner's input.

Where the available collection cannot establish a complete path, use existing
read APIs to obtain its component context before mutation. The hierarchical
component query, `getUsecaseComponentsFilteredBySubsystem`, supplies nested
subsystem collections for known usecases. Module-port link discovery already
exists through `getSpfModuleDataLinksWithUsecases` and
`getSpfModuleControlLinksWithUsecases`; its
usecase associations can identify additional component context needed for a
selected module's paths.

Read results are preparation context, not an instruction to replace the active
canvas selection or reload the edit session. Use the current staging-session
request context and preserve newer in-memory mutation results. Do not infer
that a path is complete merely because it is complete in the visible view.

If existing read contracts cannot resolve the affected path, report incomplete
resolution rather than guessing link IDs or deleting only a partial path under
the entire-path label. The main operation remains available through the
selected-items scope.

### 5.2 Matching

Index incident links by link kind, component system ID, and port system ID.
Follow a segment across a subsystem boundary only through the same subsystem
port. The backend's dedicated-port guarantee means this does not require
branch selection and must never join other ports of the same subsystem.

For data links, preserve source/destination endpoint semantics. Control links
may be traversed from either endpoint; matching still uses both component and
port identities and remains separate from data links.

Stop each walk at a module endpoint. Resolve the terminal module/port pair and
include a separately stored main module-to-module connection when present.
The boundary chain itself can represent the complete logical connection;
do not require an additional direct-link record. Match exact
endpoint ports and link kind; names and module IDs alone are insufficient.
If several main connections cannot be distinguished, treat resolution as
incomplete rather than choosing one.

Starting from a main module-to-module link, find its associated boundary chain
using the same exact terminal identities. A direct connection without any
associated subsystem chain follows the ordinary delete flow.

Maintain visited segment IDs to terminate malformed cycles. Missing boundary
continuations or unresolved endpoint metadata make the whole-path choice
unavailable. Existing damaged paths left by earlier selected-only deletions
must not cause unrelated connections to be included.

### 5.3 Node and mixed selections

Collect incident links for eligible selected nodes before any cascade runs.
Resolve every affected subsystem path, even when no edges were selected.
Use existing ancestry logic to identify selected cascade roots.

Deduplicate paths and segments across selected nodes and links. Retain the
association between each path and its triggering selections: this is needed
to decide whether extra cleanup is valid when a selected node fails to delete.

## 6. Dialog

Use the project's existing `Dialog.Root`, portal, body, heading, footer, and
QUI `Button` pattern. No radio group or preselected destructive scope is needed.

**Title:** Choose deletion scope

**Explanation:** The selected items affect connections through subsystems.
Choose whether to delete only the selected items or their entire
module-to-module paths.

When nodes are selected, include: Deleting a node also removes its attached
links. Other path segments remain unless you delete entire paths.

Actions:

- **Cancel** — close and settle the request without deletion.
- **Delete selected items only** — selected node/link deletion with the
  backend's usual incident-link cleanup.
- **Delete entire module-to-module paths** — selected items plus all affected
  path segments.

Initial focus goes to Cancel. Use QUI modal focus containment and restoration;
Escape cancels before execution. Outside interaction does not confirm a scope.
If dismissal closes the dialog, it follows the same cancel path.

If any affected path is incomplete, show the reason inline and disable the
entire-path action for the whole request. Selected-items and Cancel remain
available. Do not silently mix full and partial path deletion.

After confirmation, prevent repeated submission and expose deletion progress.
Use semantic QUI colors and Tailwind utilities, following existing dialog
styling. No application-native controls are needed.

## 7. Execution and Reconciliation

Revalidate edit mode, mutation availability, selected-item existence, deletion
eligibility, and the prepared graph before submitting requests. If the plan
has become stale, settle the request without deletion and tell the user to
retry; do not execute a newly expanded scope under an old confirmation.

Acquire one existing mutation lock for execution, not while awaiting user
input. Reuse inner delete handlers so they do not acquire nested locks or emit
individual success/failure toasts.

### Selected-items scope

Retain normal selected-node and selected-link deletion. Backend node cascades
remove incident links; other segments are not included merely because the
selected item belongs to their path.

Reconcile confirmed incident-link cleanup for module and subsystem deletion
in either scope. The subsystem handler's existing removal of subsystem
metadata alone is insufficient: remove its confirmed incident links through
the existing collection and bookkeeping mechanisms as well.

### Entire-path scope

1. Execute eligible selected cascade roots first.
2. Reconcile successful node deletions and their confirmed incident-link
   cleanup. Existing module deletion already consumes a deleted collection;
   subsystem deletion must also remove links attached to the successfully
   deleted subsystem from graph data and bookkeeping.
3. Build the remaining explicit link requests from the prepared paths and
   explicitly selected links. Omit IDs already removed by confirmed cascades.
4. Do not run extra cleanup for a path whose only triggering selections were
   nodes that failed to delete. A path independently triggered by a selected
   link or another successfully deleted node remains eligible for cleanup.
5. Delete remaining segments once each using the existing data/control inner
   handlers. Reconcile each confirmed success through the existing collection
   and port-count/bookkeeping mechanisms.

The operation uses several existing backend requests and is not atomic. Show
one combined result message for the action. Retain failed items and segments
and distinguish partial completion from full success. Do not report a full
path as deleted if any of its required deletions failed.

Execute mutation handlers serially because collection reconciliation reads
graph snapshots across awaits. Use prepared endpoints to update surviving
module port counts for confirmed hidden-link deletions; do not add hidden
segments to the visible graph just to recover their endpoint metadata.

Return confirmed deleted IDs for originally requested items through the
visualizer's existing `DeleteSelectionResult` contract. Additional path
segments disappear through graph-store reconciliation, including those hidden
by the current view. Failed requested items remain selected where the current
visualizer behavior supports it.

## 8. Verification

Tests live under `packages/react-app/tests/`, mirroring the source locations.
Mock `~shared/lib/logger` in suites exercising logging paths.

### Resolver and planner tests

- Data and control paths crossing one or several nested subsystem boundaries.
- Two independent paths through different dedicated ports on the same subsystem.
- Main module-to-module links and their separately represented meta segments.
- Exact module/port matching, including several connections on the same module.
- Node-only deletion collecting incident paths without selected edges.
- Mixed node/link selections and duplicate segments of the same path.
- A module inside a subsystem with no subsystem-related connection requires no
  prompt; neither does a module outside one with only ordinary connections.
- Same scope regardless of collapsed or navigated canvas state.
- Incomplete paths, missing metadata, and cycles do not expand into unrelated
  connections and cannot be confirmed as complete-path deletions.

### Executor tests

- Selected-only node deletion retains remaining path segments.
- Entire-path deletion removes remaining segments after node cascades.
- Backend-deleted incident links are not submitted a second time.
- Failed node deletion does not trigger independent cleanup of its paths.
- Mixed selections retain valid cleanup triggered by successful selections.
- Partial link failures retain failed segments and produce one combined result.
- Subsystem deletion reconciles its incident links and session bookkeeping.
- Mode, mutation, and stale-plan checks reject invalid execution.

### Widget integration tests

- Context-menu and keyboard deletion use the same coordinator.
- One dialog for multi-selection, including module and eligible subsystem nodes.
- A module with no subsystem connection opens no dialog and deletes normally.
- Both scope actions execute the intended plan.
- Cancel, Escape, and unmount settle without deletion before confirmation.
- Repeated Delete presses and double submission cannot create duplicate actions.
- Incomplete-resolution feedback disables only the entire-path action.

Run relevant Jest suites, TypeScript checks, ESLint, and formatting checks for
changed files. Verify QUI focus behavior with the real component in addition
to mocked component integration tests.

## 9. Requirements Alignment and Review

| Requirement | Design coverage                  |
| ----------- | -------------------------------- |
| FR-SLD-01   | Sections 2, 5, 6                 |
| FR-SLD-02   | Sections 2, 5.3, 7               |
| FR-SLD-03   | Sections 4, 5.3, 6               |
| FR-SLD-04   | Section 7, selected-items scope  |
| FR-SLD-05   | Sections 5, 7, entire-path scope |
| FR-SLD-06   | Sections 4, 5.3, 7               |
| FR-SLD-07   | Sections 4, 6                    |
| FR-SLD-08   | Sections 2, 3, 8                 |
| FR-SLD-09   | Sections 2, 7                    |

Invariant coverage: dedicated-port matching preserves I1; backend node
cascades preserve I2 and I5; module-terminal traversal preserves I3; the
confirmation lifecycle preserves I4. Incomplete-path handling is the approved
fallback when the backend/read context cannot establish an entire path.

The requirements' design questions are resolved by underlying/hierarchical
component context with explicit incomplete-resolution handling, non-atomic
execution with confirmed-result reconciliation, and preservation of existing
subsystem eligibility restrictions.

Self-review completed: no placeholders, no feature-to-feature imports, no new
persistent store, one prompt per action, explicit non-subsystem fast path, and
clear handling of incomplete paths, node cascades, stale plans, and failures.
