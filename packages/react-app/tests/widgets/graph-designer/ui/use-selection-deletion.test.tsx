/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');
jest.mock('~shared/controls/global-toaster', () => ({showToast: jest.fn()}));
jest.mock('~features/graph-designer/lib/multi-select-delete', () => ({
  ...jest.requireActual<typeof SelectionDeleteModule>(
    '~features/graph-designer/lib/multi-select-delete',
  ),
  deleteSelection: jest
    .fn()
    .mockResolvedValue({deletedEdgeIds: [], deletedNodeIds: []}),
}));

import {act, renderHook} from '@testing-library/react';
import {createStore} from 'zustand';

import {deleteSelection} from '~features/graph-designer';
import type * as SelectionDeleteModule from '~features/graph-designer/lib/multi-select-delete';
import type {GraphDesignerStore} from '~features/graph-designer/model/graph-designer-store';
import {useSelectionDeletion} from '~widgets/graph-designer/ui/use-selection-deletion';

import {subsystemLinkFixture} from '../../../features/graph-designer/test-utils/subsystem-link-fixture';

const mockDeleteSelection = jest.mocked(deleteSelection);

function makeStore() {
  return createStore<GraphDesignerStore>(
    () =>
      ({
        graphData: subsystemLinkFixture(),
        isMutating: false,
        mode: 'edit',
      }) as GraphDesignerStore,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('shared selection deletion', () => {
  it('resolves a module-to-parent link from full graph data rather than the current level view', async () => {
    const store = makeStore();
    const data = subsystemLinkFixture();
    data.connections = data.connections.filter(
      (link) => link.systemId !== 'main',
    );
    data.moduleInstances.a.subgraphSystemId = 'sg-a';
    data.subgraphs['sg-a'] = {
      containers: [],
      kvVectors: [],
      naturalId: 1,
      subgraphName: 'Inside S',
      subgraphType: '',
      systemId: 'sg-a',
    };
    data.subsystems.s.subgraphs = ['sg-a'];
    store.setState({
      activeSubsystemId: 's',
      graphData: data,
      levelView: {dataLinks: [], levelId: 's'},
    });
    const {result} = renderHook(() => useSelectionDeletion(store, 'project'));
    let deletion: ReturnType<typeof result.current.requestDeletion>;
    await act(async () => {
      deletion = result.current.requestDeletion([], ['inside']);
    });
    expect(result.current.plan?.graphData).toBe(data);
    expect(result.current.plan?.resolutionError).toBeNull();
    expect(
      result.current.plan?.paths[0].connections
        .map((link) => link.systemId)
        .sort(),
    ).toEqual(['inside', 'outside']);
    await act(async () => {
      result.current.confirm('entire-paths');
      await deletion;
    });
    expect(mockDeleteSelection).toHaveBeenCalledWith(
      store.getState,
      [],
      ['inside'],
      expect.objectContaining({scope: 'entire-paths'}),
    );
  });

  it('opens one prompt for mixed selection and executes the chosen scope once', async () => {
    const store = makeStore();
    const {result} = renderHook(() => useSelectionDeletion(store));
    let deletion: ReturnType<typeof result.current.requestDeletion>;
    act(() => {
      deletion = result.current.requestDeletion(['a'], ['inside', 'main']);
    });
    expect(result.current.plan?.paths).toHaveLength(1);
    expect(mockDeleteSelection).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.requestDeletion(['b'], []);
      result.current.confirm('entire-paths');
      result.current.confirm('entire-paths');
      await deletion;
    });
    expect(mockDeleteSelection).toHaveBeenCalledTimes(1);
    expect(mockDeleteSelection).toHaveBeenCalledWith(
      store.getState,
      ['a'],
      ['inside', 'main'],
      expect.objectContaining({scope: 'entire-paths'}),
    );
    expect(result.current.plan).toBeNull();
  });

  it('deletes an ordinary module without opening a dialog', async () => {
    const store = makeStore();
    const {result} = renderHook(() => useSelectionDeletion(store));
    await act(async () => {
      await result.current.requestDeletion(['c'], []);
    });
    expect(result.current.plan).toBeNull();
    expect(mockDeleteSelection).toHaveBeenCalledWith(store.getState, ['c'], []);
  });

  it('settles cancellation without a deletion request', async () => {
    const {result} = renderHook(() => useSelectionDeletion(makeStore()));
    let deletion: ReturnType<typeof result.current.requestDeletion>;
    act(() => {
      deletion = result.current.requestDeletion([], ['inside']);
    });
    await act(async () => {
      result.current.cancel();
      expect(await deletion).toEqual({deletedEdgeIds: [], deletedNodeIds: []});
    });
    expect(mockDeleteSelection).not.toHaveBeenCalled();
  });

  it('settles a waiting request on unmount', async () => {
    const store = makeStore();
    const {result, unmount} = renderHook(() => useSelectionDeletion(store));
    let deletion: ReturnType<typeof result.current.requestDeletion>;
    act(() => {
      deletion = result.current.requestDeletion(['a'], []);
    });
    unmount();
    expect(await deletion!).toEqual({deletedEdgeIds: [], deletedNodeIds: []});
    expect(mockDeleteSelection).not.toHaveBeenCalled();
  });

  it('does not execute an incomplete path or stale confirmation', async () => {
    const store = makeStore();
    const {result} = renderHook(() => useSelectionDeletion(store));
    let deletion: ReturnType<typeof result.current.requestDeletion>;
    act(() => {
      deletion = result.current.requestDeletion(['a'], []);
    });
    store.setState({graphData: subsystemLinkFixture()});
    await act(async () => {
      result.current.confirm('selected-items');
      await deletion;
    });
    expect(mockDeleteSelection).not.toHaveBeenCalled();
    const data = subsystemLinkFixture();
    data.connections = [data.connections[0]];
    store.setState({graphData: data});
    act(() => {
      deletion = result.current.requestDeletion([], ['inside']);
    });
    act(() => {
      result.current.confirm('entire-paths');
    });
    expect(result.current.plan?.resolutionError).not.toBeNull();
    expect(mockDeleteSelection).not.toHaveBeenCalled();
    await act(async () => {
      result.current.cancel();
      await deletion;
    });
  });
});
