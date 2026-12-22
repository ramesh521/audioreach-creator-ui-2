/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {SubsystemLinkPath} from '../model/deletion-plan.types';
import type {Connection} from '../model/graph-data-slice';

export interface SubsystemPathGraph {
  connections: Connection[];
  moduleInstances: Record<string, unknown>;
  subsystems: Record<string, unknown>;
}

function endpointKeys(connection: Connection): [string, string] {
  return [
    JSON.stringify([connection.sourceSystemId, connection.sourcePortSystemId]),
    JSON.stringify([
      connection.destinationSystemId,
      connection.destinationPortSystemId,
    ]),
  ];
}

function boundaryKeys(
  connection: Connection,
  graphData: SubsystemPathGraph,
): string[] {
  const keys = endpointKeys(connection);
  return [
    ...(connection.sourceSystemId in graphData.subsystems
      ? [JSON.stringify([connection.linkKind, keys[0]])]
      : []),
    ...(connection.destinationSystemId in graphData.subsystems
      ? [JSON.stringify([connection.linkKind, keys[1]])]
      : []),
  ];
}

/** Resolves dedicated subsystem-port chains without traversing endpoint modules. */
export function resolveSubsystemLinkPaths(
  graphData: SubsystemPathGraph,
): SubsystemLinkPath[] {
  const boundaryLinks = graphData.connections.filter(
    (link) => boundaryKeys(link, graphData).length > 0,
  );
  const linksByBoundary = new Map<string, Connection[]>();
  for (const link of boundaryLinks) {
    for (const key of boundaryKeys(link, graphData)) {
      const links = linksByBoundary.get(key) ?? [];
      links.push(link);
      linksByBoundary.set(key, links);
    }
  }

  const visited = new Set<string>();
  const paths: SubsystemLinkPath[] = [];
  for (const first of boundaryLinks) {
    if (visited.has(first.systemId)) {
      continue;
    }
    const pending = [first];
    const connections: Connection[] = [];
    const terminals = new Set<string>();
    const sourceTerminals = new Set<string>();
    const destinationTerminals = new Set<string>();
    let complete = true;
    while (pending.length > 0) {
      const link = pending.pop();
      if (!link || visited.has(link.systemId)) {
        continue;
      }
      visited.add(link.systemId);
      connections.push(link);
      const keys = endpointKeys(link);
      for (const [id, key, terminalSide] of [
        [link.sourceSystemId, keys[0], sourceTerminals],
        [link.destinationSystemId, keys[1], destinationTerminals],
      ] as const) {
        if (id in graphData.moduleInstances) {
          terminals.add(key);
          terminalSide.add(key);
        } else if (!(id in graphData.subsystems)) {
          complete = false;
        }
      }
      for (const key of boundaryKeys(link, graphData)) {
        const neighbors = linksByBoundary.get(key) ?? [];
        if (
          neighbors.length !== 2 ||
          new Set(neighbors.map((neighbor) => neighbor.systemId)).size !== 2
        ) {
          complete = false;
        }
        pending.push(
          ...neighbors.filter((neighbor) => !visited.has(neighbor.systemId)),
        );
      }
    }
    complete &&= terminals.size === 2;
    if (first.linkKind === 'data') {
      complete &&=
        sourceTerminals.size === 1 && destinationTerminals.size === 1;
    }
    const mainLinks = graphData.connections.filter((link) => {
      if (
        link.linkKind !== first.linkKind ||
        boundaryKeys(link, graphData).length > 0
      ) {
        return false;
      }
      const [source, destination] = endpointKeys(link);
      // Partial chains identify prompt candidates, never whole-path deletion.
      if (terminals.size === 1) {
        return terminals.has(source) || terminals.has(destination);
      }
      return (
        source !== destination &&
        terminals.has(source) &&
        terminals.has(destination) &&
        (link.linkKind === 'control' ||
          (sourceTerminals.has(source) &&
            destinationTerminals.has(destination)))
      );
    });
    // Boundary segments can represent the whole logical module-to-module path.
    complete &&= mainLinks.length <= 1;
    paths.push({complete, connections: [...connections, ...mainLinks]});
  }
  return paths;
}
