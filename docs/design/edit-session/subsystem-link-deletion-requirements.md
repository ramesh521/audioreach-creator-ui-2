<!--
Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
SPDX-License-Identifier: BSD-3-Clause
-->

# Subsystem Link Deletion — Requirements

**Status:** Frozen, approved by the user

Design: [subsystem-link-deletion-design.md](subsystem-link-deletion-design.md)

## Context

Module-to-module connections are the logical paths users intend to manage.
Connections crossing subsystem boundaries have additional link segments and
dedicated subsystem ports. Deleting an individual segment or a connected node
can leave the remaining segments behind. Users need to choose the deletion
scope before the delete action begins.

This extends the existing graph-designer deletion flow described in
[link-and-port-design.md](link-and-port-design.md) and
[canvas-ui-mechanics-design.md](canvas-ui-mechanics-design.md).

## Definitions and Confirmed Backend Behavior

- **Path:** One module-to-module connection and its associated subsystem/meta-link
  segments. A path ends at its endpoint modules; it does not include other
  connections through those modules.
- **Segment:** An individual data or control link belonging to a path.
- **Dedicated ports:** The backend creates new subsystem ports for each new
  module-to-module connection. A subsystem/meta-link segment is never shared
  between multiple paths.
- **Node deletion:** Users select a node without needing to select its links.
  The backend deletes links attached to that node because floating links are
  unsupported, but leaves the remaining path segments.

## Functional Requirements

| ID        | Requirement                                                                                                                                                                                                           |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-SLD-01 | Before deleting a selected data or control link involving a subsystem, show a dialog offering deletion of only the selected links or their entire module-to-module paths.                                             |
| FR-SLD-02 | Show the same scope prompt when deleting a module connected through a subsystem, or an eligible subsystem whose deletion affects such paths. Users need not select incident links.                                    |
| FR-SLD-03 | Show only one scope dialog per delete action, including multi-selection and selections mixing nodes and links. Apply the chosen scope to all affected subsystem-related paths in that action.                         |
| FR-SLD-04 | Selected-items-only scope deletes the selected items. For selected nodes, backend deletion also removes directly attached links; remaining path segments are retained.                                                |
| FR-SLD-05 | Entire-path scope deletes the selected items and every segment of each affected module-to-module path, including segments outside the current subsystem view.                                                         |
| FR-SLD-06 | Identify paths before node or segment deletion removes the information needed to associate their segments. Delete overlapping selected segments and paths only once.                                                  |
| FR-SLD-07 | Canceling or dismissing the dialog leaves all selected items and their paths unchanged and starts no deletion requests.                                                                                               |
| FR-SLD-08 | Cover context-menu and keyboard deletion. Preserve existing deletion behavior without a scope prompt for actions that affect no subsystem-related paths, including deletion of a module with no subsystem connection. |
| FR-SLD-09 | Retain edit-mode, mutation, and node-deletion eligibility constraints. Reconcile confirmed backend deletions and report failures without treating undeleted items as successfully removed.                            |

## Invariants

- **I1:** A subsystem/meta-link segment belongs to exactly one module-to-module
  path; deletion must preserve unrelated paths.
- **I2:** Neither scope permits floating links attached to a deleted node.
- **I3:** The entire-path choice follows subsystem boundary segments only and
  does not traverse onward through endpoint modules into other paths.
- **I4:** No deletion begins before the user confirms the scope when a prompt
  is required.
- **I5:** Node deletion relies on the backend's incident-link cleanup; users
  are not required to manually select those links.

## Non-Functional Requirements

- Use the project's existing QUI dialog patterns and semantic styling.
- Provide standard modal keyboard and focus behavior, including Escape to
  cancel before deletion begins.
- Keep path resolution independent of rendered canvas edges so subsystem
  navigation and collapsed views do not change the deletion scope.

## Out of Scope

- Deleting other paths connected to the endpoint modules.
- Supporting shared subsystem/meta-link segments or choosing among branches.
- Changing the backend's prohibition on floating links.
- Changing existing subsystem deletion eligibility or introducing recursive
  non-empty subsystem deletion.

## Design Questions

- How are module-to-module paths resolved from the existing graph and backend
  contracts, including segments not loaded in the current usecase selection?
- How should whole-path deletion reconcile failures when several backend
  requests are necessary?
- What existing subsystem-deletion restrictions affect when its scope prompt
  is reachable?
