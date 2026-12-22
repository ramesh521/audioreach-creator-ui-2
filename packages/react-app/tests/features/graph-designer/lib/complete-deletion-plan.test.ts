/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');
jest.mock('~entities/usecases', () => ({
  ...jest.requireActual<typeof UsecasesApi>('~entities/usecases'),
  getSpfModuleControlLinksWithUsecases: jest.fn(),
  getSpfModuleDataLinksWithUsecases: jest.fn(),
  getUsecaseComponentsFilteredBySubsystem: jest.fn(),
}));

import type * as UsecasesApi from '~entities/usecases';
import {
  getSpfModuleDataLinksWithUsecases,
  getUsecaseComponentsFilteredBySubsystem,
  type UsecaseDto,
} from '~entities/usecases';
import {completeDeletionPlan} from '~features/graph-designer/lib/complete-deletion-plan';
import {prepareDeletion} from '~features/graph-designer/lib/prepare-deletion';

import {subsystemLinkFixture} from '../test-utils/subsystem-link-fixture';

describe('deletion context lookup', () => {
  it('discovers additional usecases for module connections absent from the selection', async () => {
    const data = subsystemLinkFixture();
    data.moduleInstances.a.outputPorts = [
      {
        activeLinks: 1,
        direction: 'output',
        isStatic: false,
        portId: '1',
        portName: '',
        portSystemId: 'a-out',
        portType: 'data',
        totalLinksAtPort: 2,
      },
    ];
    jest.mocked(getSpfModuleDataLinksWithUsecases).mockResolvedValueOnce({
      data: [
        {
          link: data.connections[2],
          usecases: [{systemId: 'hidden'} as UsecaseDto],
        },
      ],
    });
    jest.mocked(getUsecaseComponentsFilteredBySubsystem).mockResolvedValueOnce({
      data: {controlLinks: [], dataLinks: data.connections, spfModules: []},
    });
    const plan = await completeDeletionPlan(
      'project',
      prepareDeletion(data, ['a'], []),
    );
    expect(plan.graphData).toBe(data);
    expect(getSpfModuleDataLinksWithUsecases).toHaveBeenCalledWith(
      'project',
      'a',
      'a-out',
    );
    expect(getUsecaseComponentsFilteredBySubsystem).toHaveBeenCalledWith(
      'project',
      ['uc', 'hidden'],
    );
  });

  it('resolves hidden nested segments without replacing the active snapshot', async () => {
    const full = subsystemLinkFixture();
    const snapshot = {
      ...full,
      connections: [full.connections[2]],
      subsystems: {},
    };
    jest.mocked(getUsecaseComponentsFilteredBySubsystem).mockResolvedValueOnce({
      data: {
        controlLinks: [],
        dataLinks: [full.connections[1], full.connections[2]],
        spfModules: [],
        subsystems: [
          {
            children: {
              controlLinks: [],
              dataLinks: [full.connections[0]],
              spfModules: [],
            },
            controlPorts: [],
            dataPorts: [],
            filteredKeys: [],
            naturalId: 1,
            systemId: 's',
          },
        ],
      },
    });
    const plan = await completeDeletionPlan(
      'project',
      prepareDeletion(snapshot, [], ['main']),
    );
    expect(plan.graphData).toBe(snapshot);
    expect(snapshot.connections).toHaveLength(1);
    expect(plan.requiresPrompt).toBe(true);
    expect(plan.resolutionError).toBeNull();
    expect(
      plan.paths[0].connections.map((link) => link.systemId).sort(),
    ).toEqual(['inside', 'main', 'outside']);
  });

  it('does not fetch context for a module without connections', async () => {
    jest.clearAllMocks();
    const plan = prepareDeletion(subsystemLinkFixture(), ['c'], []);
    expect(await completeDeletionPlan('project', plan)).toBe(plan);
    expect(getUsecaseComponentsFilteredBySubsystem).not.toHaveBeenCalled();
  });

  it('rejects a failed lookup before deletion can begin', async () => {
    const data = subsystemLinkFixture();
    data.connections = [data.connections[0]];
    jest
      .mocked(getUsecaseComponentsFilteredBySubsystem)
      .mockResolvedValueOnce({message: 'Lookup failed', success: false});
    await expect(
      completeDeletionPlan('project', prepareDeletion(data, ['a'], [])),
    ).rejects.toThrow('Failed to resolve paths for deletion');
  });
});
