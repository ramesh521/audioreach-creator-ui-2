/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {
  DeletionPlan,
  SubsystemLinkPath,
} from '../model/deletion-plan.types';
import type {UsecaseGraphData} from '../model/graph-data-slice';

import {
  canDeleteGraphNode,
  connectionTouchesNodes,
} from './multi-select-delete';
import {resolveSubsystemLinkPaths} from './subsystem-link-paths';

/** Captures all affected paths before backend node cascades remove their links. */
export function prepareDeletion(
  graphData: UsecaseGraphData,
  selectedNodeIds: string[],
  selectedEdgeIds: string[],
  activeSubsystemId?: string | null,
  resolvedPaths?: SubsystemLinkPath[],
): DeletionPlan {
  const nodeIds = [...new Set(selectedNodeIds)].filter((id) =>
    canDeleteGraphNode(graphData, id, activeSubsystemId),
  );
  const edgeIds = [...new Set(selectedEdgeIds)].filter((id) =>
    graphData.connections.some((link) => link.systemId === id),
  );
  const paths = (resolvedPaths ?? resolveSubsystemLinkPaths(graphData)).filter(
    (path) =>
      path.connections.some(
        (link) =>
          edgeIds.includes(link.systemId) ||
          connectionTouchesNodes(graphData, nodeIds, link),
      ),
  );
  return {
    edgeIds,
    graphData,
    nodeIds,
    paths,
    requiresPrompt: paths.length > 0,
    resolutionError: paths.some((path) => !path.complete)
      ? 'The complete module-to-module path could not be resolved. You can delete selected items only.'
      : null,
  };
}
