/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {useRef} from 'react';

import {Button} from '@qualcomm-ui/react/button';
import {Dialog} from '@qualcomm-ui/react/dialog';

import type {DeletionPlan, DeletionScope} from '~features/graph-designer';

interface DeleteScopeDialogProps {
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: (scope: DeletionScope) => void;
  plan: DeletionPlan | null;
}

export function DeleteScopeDialog({
  isDeleting,
  onCancel,
  onConfirm,
  plan,
}: DeleteScopeDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog.Root
      closeOnEscape={!isDeleting}
      closeOnInteractOutside={false}
      emphasis="danger"
      initialFocusEl={() => cancelRef.current}
      onOpenChange={(open) => {
        if (!open) {
          onCancel();
        }
      }}
      open={plan !== null}
      placement="center"
      size="md"
    >
      <Dialog.FloatingPortal>
        {plan && (
          <>
            <Dialog.Body aria-busy={isDeleting}>
              <Dialog.Heading>Choose deletion scope</Dialog.Heading>
              <Dialog.Description>
                The selected items affect connections through subsystems. Choose
                whether to delete only the selected items or their entire
                module-to-module paths.
              </Dialog.Description>
              {plan.nodeIds.length > 0 && (
                <p className="text-neutral-secondary mt-2 text-sm">
                  Deleting a node also removes its attached links. Other path
                  segments remain unless you delete entire paths.
                </p>
              )}
              {plan.resolutionError && (
                <p className="text-support-danger mt-2 text-sm" role="status">
                  {plan.resolutionError}
                </p>
              )}
              {isDeleting && (
                <p
                  className="text-neutral-secondary mt-2 text-sm"
                  role="status"
                >
                  Deleting selected items…
                </p>
              )}
            </Dialog.Body>
            <Dialog.Footer className="flex-wrap">
              <Button
                ref={cancelRef}
                disabled={isDeleting}
                emphasis="neutral"
                onClick={onCancel}
                size="sm"
                variant="outline"
              >
                Cancel
              </Button>
              <Button
                disabled={isDeleting}
                emphasis="danger"
                onClick={() => onConfirm('selected-items')}
                size="sm"
                variant="outline"
              >
                Delete selected items only
              </Button>
              <Button
                disabled={isDeleting || plan.resolutionError !== null}
                emphasis="danger"
                onClick={() => onConfirm('entire-paths')}
                size="sm"
                variant="fill"
              >
                Delete entire module-to-module paths
              </Button>
            </Dialog.Footer>
          </>
        )}
      </Dialog.FloatingPortal>
    </Dialog.Root>
  );
}
