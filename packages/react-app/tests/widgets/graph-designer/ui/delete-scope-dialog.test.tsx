/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');
jest.unmock('@qualcomm-ui/react/button');

import {render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {prepareDeletion} from '~features/graph-designer/lib/prepare-deletion';
import {DeleteScopeDialog} from '~widgets/graph-designer/ui/delete-scope-dialog';

import {subsystemLinkFixture} from '../../../features/graph-designer/test-utils/subsystem-link-fixture';

describe('deletion scope dialog with QUI', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('focuses Cancel and cancels with Escape', async () => {
    // jsdom has no layout; focus trapping needs visible element rectangles.
    jest
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue(
        Object.assign([new DOMRect(0, 0, 100, 30)], {item: () => null}),
      );
    const onCancel = jest.fn();
    render(
      <DeleteScopeDialog
        isDeleting={false}
        onCancel={onCancel}
        onConfirm={jest.fn()}
        plan={prepareDeletion(subsystemLinkFixture(), ['a'], [])}
      />,
    );
    expect(
      await screen.findByRole('dialog', {name: 'Choose deletion scope'}),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', {name: 'Cancel'})).toHaveFocus();
    });
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('keeps selected-only deletion available when the entire path is unresolved', async () => {
    const data = subsystemLinkFixture();
    data.connections = [data.connections[0]];
    const onConfirm = jest.fn();
    render(
      <DeleteScopeDialog
        isDeleting={false}
        onCancel={jest.fn()}
        onConfirm={onConfirm}
        plan={prepareDeletion(data, [], ['inside'])}
      />,
    );
    expect(
      await screen.findByRole('button', {
        name: 'Delete entire module-to-module paths',
      }),
    ).toBeDisabled();
    await userEvent.click(
      screen.getByRole('button', {name: 'Delete selected items only'}),
    );
    expect(onConfirm).toHaveBeenCalledWith('selected-items');
  });
});
