/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {NODE_KIND, type AnyNode} from '~entities/graph';
import {showToast} from '~shared/controls/global-toaster';
import {logger} from '~shared/lib/logger';
import type {DeleteSelectionResult} from '~shared/types';

import {withMutationLock} from '../model/edit-session-slice';
import type {DeletionPlan, DeletionScope} from '../model/deletion-plan.types';
import type {Connection, UsecaseGraphData} from '../model/graph-data-slice';
import type {GraphDesignerStore} from '../model/graph-designer-store';

import {DELETE_HANDLERS_INNER} from './delete-handlers';

export function canDeleteGraphNode(
  graphData: UsecaseGraphData,
  nodeId: string,
  activeSubsystemId?: string | null,
): boolean {
  const subsystem = graphData.subsystems[nodeId];
  if (subsystem) {
    return (
      nodeId !== activeSubsystemId &&
      subsystem.childSubsystemIds.length === 0 &&
      subsystem.subgraphs.length === 0
    );
  }
  return (
    nodeId in graphData.moduleInstances ||
    nodeId in graphData.containers ||
    nodeId in graphData.subgraphs
  );
}

export function resolveNodeKind(
  graphData: UsecaseGraphData,
  nodeId: string,
): AnyNode['nodeKind'] {
  if (nodeId in graphData.moduleInstances) {
    return NODE_KIND.MODULE;
  }
  if (nodeId in graphData.containers) {
    return NODE_KIND.CONTAINER;
  }
  if (nodeId in graphData.subgraphs) {
    return NODE_KIND.SUBGRAPH;
  }
  if (nodeId in graphData.subsystems) {
    return NODE_KIND.SUBSYSTEM;
  }
  throw new Error(`Unknown graph node id: ${nodeId}`);
}

function parentOf(graphData: UsecaseGraphData, nodeId: string): string | null {
  const moduleInstance = graphData.moduleInstances[nodeId];
  if (moduleInstance) {
    return moduleInstance.containerSystemId || moduleInstance.subgraphSystemId;
  }
  const container = graphData.containers[nodeId];
  if (container) {
    return container.subgraphSystemId;
  }
  for (const subsystem of Object.values(graphData.subsystems)) {
    if (subsystem.subgraphs.includes(nodeId)) {
      return subsystem.subsystemId;
    }
    if (subsystem.childSubsystemIds.includes(nodeId)) {
      return subsystem.subsystemId;
    }
  }
  return null;
}

export function isAncestorOf(
  graphData: UsecaseGraphData,
  ancestorId: string,
  nodeId: string,
): boolean {
  let current = parentOf(graphData, nodeId);
  const visited = new Set<string>();
  while (current && !visited.has(current)) {
    visited.add(current);
    if (current === ancestorId) {
      return true;
    }
    current = parentOf(graphData, current);
  }
  return false;
}

export function filterCascadeRoots(
  graphData: UsecaseGraphData,
  selectedNodeIds: string[],
): string[] {
  const selected = new Set(selectedNodeIds);
  return selectedNodeIds.filter(
    (nodeId) =>
      ![...selected].some(
        (candidate) =>
          candidate !== nodeId && isAncestorOf(graphData, candidate, nodeId),
      ),
  );
}

function endpointCovered(
  graphData: UsecaseGraphData,
  rootIds: string[],
  nodeId: string,
): boolean {
  return rootIds.some(
    (rootId) => rootId === nodeId || isAncestorOf(graphData, rootId, nodeId),
  );
}

export function connectionTouchesNodes(
  graphData: UsecaseGraphData,
  nodeIds: string[],
  connection: Connection,
): boolean {
  return (
    endpointCovered(graphData, nodeIds, connection.sourceSystemId) ||
    endpointCovered(graphData, nodeIds, connection.destinationSystemId)
  );
}

async function attemptDeletion(
  operation: () => Promise<boolean>,
): Promise<boolean> {
  try {
    return await operation();
  } catch (error) {
    logger.warn('Selection deletion request failed', {
      action: 'delete_selection',
      component: 'multiSelectDelete',
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

export function filterEdgesCoveredByCascade(
  graphData: UsecaseGraphData,
  survivingRootIds: string[],
  selectedEdgeIds: string[],
): string[] {
  return selectedEdgeIds.filter((edgeId) => {
    const edge = graphData.connections.find((c) => c.systemId === edgeId);
    if (!edge) {
      return true;
    }
    return !connectionTouchesNodes(graphData, survivingRootIds, edge);
  });
}

export async function deleteSelection(
  get: () => GraphDesignerStore,
  selectedNodeIds: string[],
  selectedEdgeIds: string[],
  options?: {plan: DeletionPlan; scope: DeletionScope},
): Promise<DeleteSelectionResult> {
  const state = get();
  if (state.mode !== 'edit' || state.isMutating || !state.graphData) {
    return {deletedEdgeIds: [], deletedNodeIds: []};
  }
  const graphData = state.graphData;
  if (
    options &&
    (options.plan.graphData !== graphData ||
      (options.scope === 'entire-paths' && options.plan.resolutionError))
  ) {
    showToast(
      'The deletion plan is no longer available. Please try again.',
      'danger',
    );
    return {deletedEdgeIds: [], deletedNodeIds: []};
  }
  const survivingRoots = filterCascadeRoots(
    graphData,
    [...new Set(selectedNodeIds)].filter((id) =>
      canDeleteGraphNode(graphData, id, state.activeSubsystemId),
    ),
  );
  const survivingEdges = filterEdgesCoveredByCascade(
    graphData,
    survivingRoots,
    [...new Set(selectedEdgeIds)],
  );
  if (survivingRoots.length + survivingEdges.length === 0) {
    return {deletedEdgeIds: [], deletedNodeIds: []};
  }
  const {successfulEdges, successfulRoots, total} = await withMutationLock(
    get,
    async () => {
      const successfulRoots: string[] = [];
      // Snapshot-based reconciliation requires serial mutation handlers.
      for (const id of survivingRoots) {
        if (
          await attemptDeletion(() =>
            DELETE_HANDLERS_INNER[resolveNodeKind(graphData, id)](get, id, {
              suppressToast: true,
            }),
          )
        ) {
          successfulRoots.push(id);
        }
      }
      const contextPaths = options?.plan.paths ?? [];
      const paths = options?.scope === 'entire-paths' ? contextPaths : [];
      const connections = [
        ...graphData.connections,
        ...contextPaths.flatMap((path) => path.connections),
      ];
      const loadedLinkIds = new Set(
        graphData.connections.map((link) => link.systemId),
      );
      const allEdgeIds = [
        ...new Set([
          ...survivingEdges,
          ...paths.flatMap((path) =>
            path.connections.map((link) => link.systemId),
          ),
        ]),
      ];
      const coveredBySuccessfulRoot = (id: string) => {
        const link = connections.find(
          (connection) => connection.systemId === id,
        );
        return (
          link !== undefined &&
          connectionTouchesNodes(graphData, successfulRoots, link)
        );
      };
      const remainingEdgeIds = allEdgeIds.filter(
        (id) => !coveredBySuccessfulRoot(id),
      );
      const hiddenCascadeLinks = [
        ...new Map(
          connections
            .filter(
              (link) =>
                !loadedLinkIds.has(link.systemId) &&
                connectionTouchesNodes(graphData, successfulRoots, link),
            )
            .map((link) => [link.systemId, link]),
        ).values(),
      ];
      if (hiddenCascadeLinks.length > 0) {
        get().adjustSurvivingPortCounts([], hiddenCascadeLinks);
        get().pruneDeletedLinkBookkeeping(
          hiddenCascadeLinks.map((link) => link.systemId),
        );
      }
      const eligiblePathIds = new Set(
        paths
          .filter((path) =>
            path.connections.some(
              (link) =>
                selectedEdgeIds.includes(link.systemId) ||
                connectionTouchesNodes(graphData, successfulRoots, link),
            ),
          )
          .flatMap((path) => path.connections.map((link) => link.systemId)),
      );
      const successfulEdges: string[] = [];
      for (const id of remainingEdgeIds) {
        const link = connections.find(
          (connection) => connection.systemId === id,
        );
        if (
          !link ||
          (!survivingEdges.includes(id) && !eligiblePathIds.has(id))
        ) {
          continue;
        }
        if (
          await attemptDeletion(() =>
            get().deleteLinkInner(get, id, link.linkKind, {
              suppressToast: true,
            }),
          )
        ) {
          successfulEdges.push(id);
          if (!loadedLinkIds.has(id)) {
            get().adjustSurvivingPortCounts([], [link]);
          }
        }
      }
      return {
        successfulEdges,
        successfulRoots,
        total: survivingRoots.length + remainingEdgeIds.length,
      };
    },
  );
  const succeeded = successfulRoots.length + successfulEdges.length;
  const failed = total - succeeded;
  if (failed > 0) {
    logger.warn('multiSelectDelete: one or more deletes failed', {
      action: 'delete_selection',
      component: 'multiSelectDelete',
      tag: `failed=${failed};total=${total}`,
    });
  }
  if (succeeded === total) {
    showToast('Deleted selected items', 'success');
  } else if (succeeded === 0) {
    showToast('Failed to delete selected items', 'danger');
  } else {
    showToast(`${succeeded} of ${total} deletions succeeded`, 'warning');
  }

  return {
    deletedEdgeIds: selectedEdgeIds.filter((edgeId) => {
      if (successfulEdges.includes(edgeId)) {
        return true;
      }
      const edge = graphData.connections.find(
        (connection) => connection.systemId === edgeId,
      );
      return (
        edge !== undefined &&
        connectionTouchesNodes(graphData, successfulRoots, edge)
      );
    }),
    deletedNodeIds: selectedNodeIds.filter((nodeId) =>
      endpointCovered(graphData, successfulRoots, nodeId),
    ),
  };
}
