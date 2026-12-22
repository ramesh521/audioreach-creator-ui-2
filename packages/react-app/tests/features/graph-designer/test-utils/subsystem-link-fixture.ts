/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {
  Connection,
  UsecaseGraphData,
} from '~features/graph-designer/model/graph-data-slice';

export function connection(
  systemId: string,
  sourceSystemId: string,
  sourcePortSystemId: string,
  destinationSystemId: string,
  destinationPortSystemId: string,
  linkKind: Connection['linkKind'] = 'data',
): Connection {
  return {
    destinationPortSystemId,
    destinationSystemId,
    linkKind,
    linkType: 'NORMAL',
    sourcePortSystemId,
    sourceSystemId,
    systemId,
  };
}

export function subsystemLinkFixture(): UsecaseGraphData {
  return {
    connections: [
      connection('inside', 'a', 'a-out', 's', 'boundary'),
      connection('outside', 's', 'boundary', 'b', 'b-in'),
      connection('main', 'a', 'a-out', 'b', 'b-in'),
    ],
    containers: {},
    moduleInstances: Object.fromEntries(
      ['a', 'b', 'c'].map((id) => [
        id,
        {
          containerSystemId: '',
          displayName: id,
          inputPorts: [],
          moduleDefinitionSystemId: id,
          moduleName: id,
          moduleType: '',
          naturalId: 1,
          outputPorts: [],
          position: {x: 0, y: 0},
          subgraphSystemId: '',
          systemId: id,
        },
      ]),
    ),
    selectedUsecases: ['uc'],
    subgraphs: {},
    subsystems: {
      s: {
        childSubsystemIds: [],
        controlPorts: [],
        dataPorts: [],
        subgraphs: [],
        subsystemId: 's',
        subsystemName: 'S',
      },
    },
  };
}
