/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');
jest.mock('~shared/controls/global-toaster', () => ({showToast: jest.fn()}));

import {showToast} from '~shared/controls/global-toaster';
import {
  deleteSelection,
  filterCascadeRoots,
  filterEdgesCoveredByCascade,
  isAncestorOf,
  resolveNodeKind,
} from '~features/graph-designer/lib/multi-select-delete';
import type {UsecaseGraphData} from '~features/graph-designer/model/graph-data-slice';
import type {GraphDesignerStore} from '~features/graph-designer/model/graph-designer-store';
import {prepareDeletion} from '~features/graph-designer/lib/prepare-deletion';
import {resolveSubsystemLinkPaths} from '~features/graph-designer/lib/subsystem-link-paths';

import {subsystemLinkFixture} from '../test-utils/subsystem-link-fixture';

const mockShowToast = jest.mocked(showToast);

function graphData(): UsecaseGraphData {
  return {
    connections: [
      {
        destinationPortSystemId: 'in-1',
        destinationSystemId: 'mod-2',
        linkKind: 'data',
        linkType: 'NORMAL',
        sourcePortSystemId: 'out-1',
        sourceSystemId: 'mod-1',
        systemId: 'link-in-c1',
      },
      {
        destinationPortSystemId: 'ctl-2',
        destinationSystemId: 'mod-4',
        linkKind: 'control',
        linkType: 'NORMAL',
        sourcePortSystemId: 'ctl-1',
        sourceSystemId: 'mod-3',
        systemId: 'link-independent',
      },
    ],
    containers: {
      'cnt-1': {
        containerSystemId: 'cnt-1',
        moduleInstances: ['mod-1', 'mod-2'],
        subgraphSystemId: 'sg-1',
      },
      'cnt-2': {
        containerSystemId: 'cnt-2',
        moduleInstances: ['mod-3'],
        subgraphSystemId: 'sg-2',
      },
      'cnt-3': {
        containerSystemId: 'cnt-3',
        moduleInstances: ['mod-4'],
        subgraphSystemId: 'sg-3',
      },
    },
    moduleInstances: {
      'mod-1': {
        containerSystemId: 'cnt-1',
        displayName: 'M1',
        inputPorts: [],
        moduleId: 'def-1',
        moduleName: 'M1',
        moduleType: 'COPP',
        outputPorts: [],
        position: {x: 0, y: 0},
        subgraphSystemId: 'sg-1',
        systemId: 'mod-1',
      },
      'mod-2': {
        containerSystemId: 'cnt-1',
        displayName: 'M2',
        inputPorts: [],
        moduleId: 'def-2',
        moduleName: 'M2',
        moduleType: 'COPP',
        outputPorts: [],
        position: {x: 0, y: 0},
        subgraphSystemId: 'sg-1',
        systemId: 'mod-2',
      },
      'mod-3': {
        containerSystemId: 'cnt-2',
        displayName: 'M3',
        inputPorts: [],
        moduleId: 'def-3',
        moduleName: 'M3',
        moduleType: 'COPP',
        outputPorts: [],
        position: {x: 0, y: 0},
        subgraphSystemId: 'sg-2',
        systemId: 'mod-3',
      },
      'mod-4': {
        containerSystemId: 'cnt-3',
        displayName: 'M4',
        inputPorts: [],
        moduleId: 'def-4',
        moduleName: 'M4',
        moduleType: 'COPP',
        outputPorts: [],
        position: {x: 0, y: 0},
        subgraphSystemId: 'sg-3',
        systemId: 'mod-4',
      },
    },
    selectedUsecases: ['uc-1'],
    subgraphs: {
      'sg-1': {
        containers: ['cnt-1'],
        subgraphName: 'SG1',
        subgraphSystemId: 'sg-1',
        subgraphType: '',
      },
      'sg-2': {
        containers: ['cnt-2'],
        subgraphName: 'SG2',
        subgraphSystemId: 'sg-2',
        subgraphType: '',
      },
      'sg-3': {
        containers: ['cnt-3'],
        subgraphName: 'SG3',
        subgraphSystemId: 'sg-3',
        subgraphType: '',
      },
    },
    subsystems: {
      'ss-1': {
        childSubsystemIds: [],
        controlPorts: [],
        dataPorts: [],
        subgraphs: ['sg-1'],
        subsystemId: 'ss-1',
        subsystemName: 'SS1',
      },
    },
  };
}

function makeStore(
  overrides: Partial<GraphDesignerStore> = {},
): GraphDesignerStore {
  return {
    adjustSurvivingPortCounts: jest.fn(),
    beginMutation: jest.fn(),
    deleteContainerInner: jest.fn().mockResolvedValue(true),
    deleteLinkInner: jest.fn().mockResolvedValue(true),
    deleteModuleInstanceInner: jest.fn().mockResolvedValue(true),
    deleteSubgraphInner: jest.fn().mockResolvedValue(true),
    deleteSubsystemInner: jest.fn().mockResolvedValue(true),
    endMutation: jest.fn(),
    graphData: graphData(),
    isMutating: false,
    mode: 'edit',
    pruneDeletedLinkBookkeeping: jest.fn(),
    ...overrides,
  } as unknown as GraphDesignerStore;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('multi-select-delete pure helpers', () => {
  it('resolves ancestry across containers, subgraphs, and subsystems', () => {
    const data = graphData();
    expect(isAncestorOf(data, 'cnt-1', 'mod-1')).toBe(true);
    expect(isAncestorOf(data, 'sg-1', 'mod-1')).toBe(true);
    expect(isAncestorOf(data, 'ss-1', 'mod-1')).toBe(true);
    expect(isAncestorOf(data, 'cnt-2', 'mod-1')).toBe(false);
  });

  it('filters selected descendants when their ancestor is selected', () => {
    expect(
      filterCascadeRoots(graphData(), ['cnt-1', 'mod-1', 'mod-3']),
    ).toEqual(['cnt-1', 'mod-3']);
  });

  it('resolves graph-data node kinds', () => {
    const data = graphData();
    expect(resolveNodeKind(data, 'cnt-1')).toBe('container');
    expect(resolveNodeKind(data, 'mod-1')).toBe('module');
    expect(resolveNodeKind(data, 'sg-1')).toBe('subgraph');
    expect(resolveNodeKind(data, 'ss-1')).toBe('subsystem');
  });

  it('filters edges already covered by selected cascade roots', () => {
    expect(
      filterEdgesCoveredByCascade(
        graphData(),
        ['cnt-1'],
        ['link-in-c1', 'link-independent'],
      ),
    ).toEqual(['link-independent']);
  });
});

describe('deleteSelection', () => {
  it('deletes a complete boundary chain without a separate direct module link', async () => {
    const data = subsystemLinkFixture();
    data.connections = data.connections.filter(
      (link) => link.systemId !== 'main',
    );
    const store = makeStore({graphData: data});
    const result = await deleteSelection(() => store, [], ['inside'], {
      plan: prepareDeletion(data, [], ['inside']),
      scope: 'entire-paths',
    });
    expect(
      jest
        .mocked(store.deleteLinkInner)
        .mock.calls.map((call) => call[1])
        .sort(),
    ).toEqual(['inside', 'outside']);
    expect(result.deletedEdgeIds).toEqual(['inside']);
  });

  it('waits for reconciliation before submitting the next link deletion', async () => {
    const data = subsystemLinkFixture();
    let finish: (succeeded: boolean) => void = () => undefined;
    const pending = new Promise<boolean>((resolve) => {
      finish = resolve;
    });
    const store = makeStore({
      deleteLinkInner: jest
        .fn()
        .mockResolvedValue(true)
        .mockImplementationOnce(() => pending),
      graphData: data,
    });
    const deletion = deleteSelection(() => store, [], ['inside'], {
      plan: prepareDeletion(data, [], ['inside']),
      scope: 'entire-paths',
    });
    expect(store.deleteLinkInner).toHaveBeenCalledTimes(1);
    finish(true);
    await deletion;
    expect(store.deleteLinkInner).toHaveBeenCalledTimes(3);
  });

  it('reconciles hidden link endpoints discovered during preparation', async () => {
    const full = subsystemLinkFixture();
    const data = {...full, connections: [full.connections[2]]};
    const store = makeStore({graphData: data});
    const plan = prepareDeletion(
      data,
      ['a'],
      [],
      undefined,
      resolveSubsystemLinkPaths(full),
    );
    await deleteSelection(() => store, ['a'], [], {
      plan,
      scope: 'entire-paths',
    });
    expect(store.adjustSurvivingPortCounts).toHaveBeenCalledWith(
      [],
      [full.connections[0]],
    );
    expect(store.adjustSurvivingPortCounts).toHaveBeenCalledWith(
      [],
      [full.connections[1]],
    );
    expect(store.pruneDeletedLinkBookkeeping).toHaveBeenCalledWith(['inside']);
    expect(store.deleteLinkInner).toHaveBeenCalledTimes(1);
  });

  it('deletes remaining path segments after the backend node cascade', async () => {
    const data = subsystemLinkFixture();
    const store = makeStore({graphData: data});
    store.deleteModuleInstanceInner = jest.fn(async () => {
      store.graphData = {
        ...data,
        connections: data.connections.filter(
          (link) => link.sourceSystemId !== 'a',
        ),
      };
      return true;
    });
    const result = await deleteSelection(() => store, ['a'], [], {
      plan: prepareDeletion(data, ['a'], []),
      scope: 'entire-paths',
    });
    expect(store.deleteLinkInner).toHaveBeenCalledTimes(1);
    expect(store.deleteLinkInner).toHaveBeenCalledWith(
      expect.any(Function),
      'outside',
      'data',
      {suppressToast: true},
    );
    expect(result.deletedNodeIds).toEqual(['a']);
    expect(mockShowToast).toHaveBeenCalledTimes(1);
  });

  it('retains remaining segments for selected-only node deletion', async () => {
    const data = subsystemLinkFixture();
    const store = makeStore({graphData: data});
    await deleteSelection(() => store, ['a'], [], {
      plan: prepareDeletion(data, ['a'], []),
      scope: 'selected-items',
    });
    expect(store.deleteLinkInner).not.toHaveBeenCalled();
  });

  it('does not clean up paths when their selected node failed to delete', async () => {
    const data = subsystemLinkFixture();
    const store = makeStore({
      deleteModuleInstanceInner: jest.fn().mockResolvedValue(false),
      graphData: data,
    });
    await deleteSelection(() => store, ['a'], [], {
      plan: prepareDeletion(data, ['a'], []),
      scope: 'entire-paths',
    });
    expect(store.deleteLinkInner).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      'Failed to delete selected items',
      'danger',
    );
  });

  it('deduplicates selected path segments and reports partial failures', async () => {
    const data = subsystemLinkFixture();
    const store = makeStore({
      deleteLinkInner: jest
        .fn()
        .mockImplementation(async (_get, id: string) => id !== 'outside'),
      graphData: data,
    });
    const result = await deleteSelection(() => store, [], ['inside', 'main'], {
      plan: prepareDeletion(data, [], ['inside', 'main']),
      scope: 'entire-paths',
    });
    expect(store.deleteLinkInner).toHaveBeenCalledTimes(3);
    expect(result.deletedEdgeIds).toEqual(['inside', 'main']);
    expect(mockShowToast).toHaveBeenCalledWith(
      '2 of 3 deletions succeeded',
      'warning',
    );
  });

  it('rejects stale snapshots and incomplete entire-path requests before mutation', async () => {
    const data = subsystemLinkFixture();
    const store = makeStore({graphData: {...data}});
    await deleteSelection(() => store, [], ['inside'], {
      plan: prepareDeletion(data, [], ['inside']),
      scope: 'entire-paths',
    });
    expect(store.beginMutation).not.toHaveBeenCalled();
    data.connections = [data.connections[0]];
    store.graphData = data;
    await deleteSelection(() => store, [], ['inside'], {
      plan: prepareDeletion(data, [], ['inside']),
      scope: 'entire-paths',
    });
    expect(store.deleteLinkInner).not.toHaveBeenCalled();
  });

  it('returns silently outside edit mode', async () => {
    const store = makeStore({mode: 'view'});
    await deleteSelection(() => store, ['mod-1'], ['link-independent']);
    expect(store.deleteModuleInstanceInner).not.toHaveBeenCalled();
    expect(store.deleteLinkInner).not.toHaveBeenCalled();
  });

  it('passes suppressToast to inner operations and emits one summary toast', async () => {
    const store = makeStore({
      deleteContainerInner: jest.fn().mockResolvedValue(true),
      deleteLinkInner: jest.fn().mockResolvedValue(false),
    });
    const result = await deleteSelection(
      () => store,
      ['cnt-1'],
      ['link-independent'],
    );
    expect(store.deleteContainerInner).toHaveBeenCalledWith(
      expect.any(Function),
      'cnt-1',
      {suppressToast: true},
    );
    expect(store.deleteLinkInner).toHaveBeenCalledWith(
      expect.any(Function),
      'link-independent',
      'control',
      {suppressToast: true},
    );
    expect(mockShowToast).toHaveBeenCalledTimes(1);
    expect(mockShowToast).toHaveBeenCalledWith(
      '1 of 2 deletions succeeded',
      'warning',
    );
    expect(result).toEqual({
      deletedEdgeIds: [],
      deletedNodeIds: ['cnt-1'],
    });
  });

  it('reports selected descendants covered by a successful cascade delete', async () => {
    const store = makeStore();

    const result = await deleteSelection(() => store, ['cnt-1', 'mod-1'], []);

    expect(result).toEqual({
      deletedEdgeIds: [],
      deletedNodeIds: ['cnt-1', 'mod-1'],
    });
    expect(store.deleteContainerInner).toHaveBeenCalledTimes(1);
    expect(store.deleteModuleInstanceInner).not.toHaveBeenCalled();
  });
});
