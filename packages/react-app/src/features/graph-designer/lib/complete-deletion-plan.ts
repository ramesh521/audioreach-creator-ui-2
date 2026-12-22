/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {
  getSpfModuleControlLinksWithUsecases,
  getSpfModuleDataLinksWithUsecases,
  getUsecaseComponentsFilteredBySubsystem,
} from '~entities/usecases';
import type {
  ControlLinkDto,
  DataLinkDto,
  SubsystemDto,
} from '~entities/usecases/model/usecase-component.dto';
import {getIssueMessage, hasBlockingIssues} from '~shared/api';

import type {DeletionPlan} from '../model/deletion-plan.types';
import {toConnection} from '../model/graph-data-slice';

import {prepareDeletion} from './prepare-deletion';
import {
  resolveSubsystemLinkPaths,
  type SubsystemPathGraph,
} from './subsystem-link-paths';

interface PathComponentCollection {
  controlLinks: ControlLinkDto[];
  dataLinks: DataLinkDto[];
  spfModules: {systemId: string}[];
  subsystems?: SubsystemDto[];
}

/** Completes missing path context without replacing the edit-session graph. */
export async function completeDeletionPlan(
  projectId: string,
  plan: DeletionPlan,
): Promise<DeletionPlan> {
  const {graphData} = plan;
  const selectedModules = plan.nodeIds.flatMap((id) =>
    graphData.moduleInstances[id] ? [graphData.moduleInstances[id]] : [],
  );
  const ports = selectedModules.flatMap((module) =>
    [...module.inputPorts, ...module.outputPorts]
      .filter((port) => port.totalLinksAtPort > port.activeLinks)
      .map((port) => ({moduleId: module.systemId, port})),
  );
  const needsBoundaryContext =
    !plan.requiresPrompt &&
    (plan.edgeIds.length > 0 ||
      selectedModules.some((module) =>
        graphData.connections.some(
          (link) =>
            link.sourceSystemId === module.systemId ||
            link.destinationSystemId === module.systemId,
        ),
      ));
  if (!plan.resolutionError && !needsBoundaryContext && ports.length === 0) {
    return plan;
  }

  const usecaseIds = new Set(graphData.selectedUsecases);
  for (const {moduleId, port} of ports) {
    const fetchLinks =
      port.portType === 'control'
        ? getSpfModuleControlLinksWithUsecases
        : getSpfModuleDataLinksWithUsecases;
    const result = await fetchLinks(projectId, moduleId, port.portSystemId);
    if (hasBlockingIssues(result) || !result.data) {
      throw new Error(
        getIssueMessage(result, 'Failed to resolve connections for deletion'),
      );
    }
    for (const {usecases} of result.data) {
      for (const usecase of usecases) {
        usecaseIds.add(usecase.systemId);
      }
    }
  }
  if (usecaseIds.size === 0) {
    return plan;
  }
  const result = await getUsecaseComponentsFilteredBySubsystem(projectId, [
    ...usecaseIds,
  ]);
  if (hasBlockingIssues(result) || !result.data) {
    throw new Error(
      getIssueMessage(result, 'Failed to resolve paths for deletion'),
    );
  }

  const context: SubsystemPathGraph = {
    connections: [],
    moduleInstances: {...graphData.moduleInstances},
    subsystems: {...graphData.subsystems},
  };
  const pending: PathComponentCollection[] = [result.data];
  const visitedSubsystems = new Set<string>();
  while (pending.length > 0) {
    const collection = pending.pop();
    if (!collection) {
      continue;
    }
    context.connections.push(
      ...collection.dataLinks.map((link) => toConnection(link, 'data')),
      ...collection.controlLinks.map((link) => toConnection(link, 'control')),
    );
    for (const module of collection.spfModules) {
      context.moduleInstances[module.systemId] = module;
    }
    for (const subsystem of collection.subsystems ?? []) {
      context.subsystems[subsystem.systemId] = subsystem;
      if (!visitedSubsystems.has(subsystem.systemId) && subsystem.children) {
        visitedSubsystems.add(subsystem.systemId);
        pending.push(subsystem.children);
      }
    }
  }
  context.connections = [
    ...new Map(
      [...context.connections, ...graphData.connections].map((link) => [
        link.systemId,
        link,
      ]),
    ).values(),
  ];
  return prepareDeletion(
    graphData,
    plan.nodeIds,
    plan.edgeIds,
    undefined,
    resolveSubsystemLinkPaths(context),
  );
}
