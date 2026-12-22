/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');

import {resolveSubsystemLinkPaths} from '~features/graph-designer/lib/subsystem-link-paths';
import {prepareDeletion} from '~features/graph-designer/lib/prepare-deletion';

import {
  connection,
  subsystemLinkFixture,
} from '../test-utils/subsystem-link-fixture';

describe('subsystem path deletion planning', () => {
  it('includes the main link and its dedicated boundary segments', () => {
    const paths = resolveSubsystemLinkPaths(subsystemLinkFixture());
    expect(paths).toHaveLength(1);
    expect(paths[0].complete).toBe(true);
    expect(paths[0].connections.map((link) => link.systemId).sort()).toEqual([
      'inside',
      'main',
      'outside',
    ]);
  });

  it('keeps separate dedicated ports and control paths independent', () => {
    const data = subsystemLinkFixture();
    data.connections.push(
      connection('other-in', 'a', 'other-out', 's', 'other-boundary'),
      connection('other-out', 's', 'other-boundary', 'c', 'c-in'),
      connection('other-main', 'a', 'other-out', 'c', 'c-in'),
      connection('control-in', 'a', 'ctl', 's', 'boundary', 'control'),
      connection('control-out', 's', 'boundary', 'c', 'ctl', 'control'),
      connection('control-main', 'c', 'ctl', 'a', 'ctl', 'control'),
    );
    const plan = prepareDeletion(data, [], ['inside', 'main']);
    expect(plan.paths).toHaveLength(1);
    expect(
      plan.paths[0].connections.map((link) => link.systemId).sort(),
    ).toEqual(['inside', 'main', 'outside']);
    expect(resolveSubsystemLinkPaths(data)).toHaveLength(3);
    expect(resolveSubsystemLinkPaths(data).every((path) => path.complete)).toBe(
      true,
    );
  });

  it('resolves nested subsystem boundaries and stops at modules', () => {
    const data = subsystemLinkFixture();
    data.subsystems.t = {...data.subsystems.s, subsystemId: 't'};
    data.connections = [
      connection('first', 'a', 'a-out', 's', 'p'),
      connection('bridge', 's', 'p', 't', 'q'),
      connection('last', 't', 'q', 'b', 'b-in'),
      connection('main', 'a', 'a-out', 'b', 'b-in'),
      connection('onward', 'b', 'b-out', 'c', 'c-in'),
    ];
    const plan = prepareDeletion(data, [], ['main']);
    expect(plan.requiresPrompt).toBe(true);
    expect(
      plan.paths[0].connections.map((link) => link.systemId).sort(),
    ).toEqual(['bridge', 'first', 'last', 'main']);
  });

  it('collects paths for node-only and mixed selections once', () => {
    const data = subsystemLinkFixture();
    expect(prepareDeletion(data, ['a'], []).requiresPrompt).toBe(true);
    expect(prepareDeletion(data, ['s'], []).requiresPrompt).toBe(true);
    const plan = prepareDeletion(
      data,
      ['a', 'a'],
      ['inside', 'main', 'inside'],
    );
    expect(plan.paths).toHaveLength(1);
    expect(plan.nodeIds).toEqual(['a']);
    expect(plan.edgeIds).toEqual(['inside', 'main']);
  });

  it('does not prompt for an ordinary module, even inside a subsystem', () => {
    const data = subsystemLinkFixture();
    data.subsystems.s.subgraphs = ['sg'];
    data.subgraphs.sg = {
      containers: [],
      kvVectors: [],
      naturalId: 1,
      subgraphName: '',
      subgraphType: '',
      systemId: 'sg',
    };
    data.moduleInstances.c.subgraphSystemId = 'sg';
    data.connections.push(connection('ordinary', 'b', 'x', 'c', 'y'));
    expect(prepareDeletion(data, ['c'], []).requiresPrompt).toBe(false);
    expect(prepareDeletion(data, [], ['ordinary']).requiresPrompt).toBe(false);
  });

  it('reports missing continuations without expanding into unrelated links', () => {
    const data = subsystemLinkFixture();
    data.connections = [data.connections[0]];
    const plan = prepareDeletion(data, [], ['inside']);
    expect(plan.requiresPrompt).toBe(true);
    expect(plan.resolutionError).not.toBeNull();
    expect(plan.paths[0].complete).toBe(false);
  });

  it('resolves a module-to-parent path represented only by its segments', () => {
    const data = subsystemLinkFixture();
    data.connections = data.connections.filter(
      (link) => link.systemId !== 'main',
    );
    const plan = prepareDeletion(data, [], ['inside']);
    expect(plan.graphData).toBe(data);
    expect(plan.requiresPrompt).toBe(true);
    expect(plan.resolutionError).toBeNull();
    expect(
      plan.paths[0].connections.map((link) => link.systemId).sort(),
    ).toEqual(['inside', 'outside']);
  });

  it.each(['data', 'control'] as const)(
    'resolves a nested %s path without an extra direct link',
    (kind) => {
      const data = subsystemLinkFixture();
      data.subsystems.t = {...data.subsystems.s, subsystemId: 't'};
      data.connections = [
        connection('inside', 'a', 'a-out', 's', 'p', kind),
        connection('between', 's', 'p', 't', 'q', kind),
        kind === 'control'
          ? connection('outside', 'b', 'b-in', 't', 'q', kind)
          : connection('outside', 't', 'q', 'b', 'b-in', kind),
        connection('unrelated', 'b', 'b-out', 'c', 'c-in', kind),
      ];
      const plan = prepareDeletion(data, [], ['inside']);
      expect(plan.resolutionError).toBeNull();
      expect(
        plan.paths[0].connections.map((link) => link.systemId).sort(),
      ).toEqual(['between', 'inside', 'outside']);
    },
  );

  it('prompts for a main link whose boundary chain is incomplete', () => {
    const data = subsystemLinkFixture();
    data.connections = data.connections.filter(
      (link) => link.systemId !== 'outside',
    );
    const plan = prepareDeletion(data, [], ['main']);
    expect(plan.requiresPrompt).toBe(true);
    expect(plan.resolutionError).not.toBeNull();
  });

  it('terminates malformed cycles and excludes ineligible subsystems', () => {
    const data = subsystemLinkFixture();
    data.connections = [connection('cycle', 's', 'boundary', 's', 'boundary')];
    expect(resolveSubsystemLinkPaths(data)[0].complete).toBe(false);
    expect(prepareDeletion(data, ['s'], [], 's').nodeIds).toEqual([]);
    data.subsystems.s.childSubsystemIds = ['t'];
    expect(prepareDeletion(data, ['s'], []).nodeIds).toEqual([]);
  });
});
