/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {useCallback, useEffect, useRef, useState} from 'react';

import {
  deleteSelection,
  completeDeletionPlan,
  prepareDeletion,
  type DeletionPlan,
  type DeletionScope,
  type GraphDesignerStoreApi,
} from '~features/graph-designer';
import {showToast} from '~shared/controls/global-toaster';
import {logger} from '~shared/lib/logger';
import type {DeleteSelectionResult} from '~shared/types';

const EMPTY_RESULT: DeleteSelectionResult = {
  deletedEdgeIds: [],
  deletedNodeIds: [],
};

interface PendingDeletion {
  deleting: boolean;
  edgeIds: string[];
  nodeIds: string[];
  plan: DeletionPlan;
  resolve: (result: DeleteSelectionResult) => void;
}

export function useSelectionDeletion(
  store: GraphDesignerStoreApi,
  projectId?: string,
) {
  const [plan, setPlan] = useState<DeletionPlan | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const pendingRef = useRef<PendingDeletion | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pendingRef.current?.resolve(EMPTY_RESULT);
      pendingRef.current = null;
    };
  }, [store]);

  const settle = useCallback(
    (pending: PendingDeletion, result: DeleteSelectionResult) => {
      pending.resolve(result);
      if (pendingRef.current === pending) {
        pendingRef.current = null;
        if (mountedRef.current) {
          setPlan(null);
          setIsDeleting(false);
          setIsPreparing(false);
        }
      }
    },
    [],
  );

  const execute = useCallback(
    async (pending: PendingDeletion, scope?: DeletionScope) => {
      if (pending.deleting || pendingRef.current !== pending) {
        return;
      }
      const current = store.getState();
      if (
        current.mode !== 'edit' ||
        current.isMutating ||
        current.graphData !== pending.plan.graphData
      ) {
        showToast(
          'The graph changed before deletion. Please try again.',
          'danger',
        );
        settle(pending, EMPTY_RESULT);
        return;
      }
      pending.deleting = true;
      setIsDeleting(true);
      try {
        const result = scope
          ? await deleteSelection(
              store.getState,
              pending.nodeIds,
              pending.edgeIds,
              {plan: pending.plan, scope},
            )
          : await deleteSelection(
              store.getState,
              pending.nodeIds,
              pending.edgeIds,
            );
        settle(pending, result ?? EMPTY_RESULT);
      } catch (error) {
        logger.warn('Selection deletion failed', {
          action: 'delete_selection',
          component: 'GraphDesigner',
          error: error instanceof Error ? error.message : String(error),
        });
        if (mountedRef.current) {
          showToast(
            'Failed to delete selected items. Please try again.',
            'danger',
          );
        }
        settle(pending, EMPTY_RESULT);
      }
    },
    [settle, store],
  );

  const requestDeletion = useCallback(
    (nodeIds: string[], edgeIds: string[]): Promise<DeleteSelectionResult> => {
      const current = store.getState();
      if (
        !mountedRef.current ||
        pendingRef.current ||
        current.mode !== 'edit' ||
        current.isMutating ||
        !current.graphData
      ) {
        return Promise.resolve(EMPTY_RESULT);
      }
      const prepared = prepareDeletion(
        current.graphData,
        nodeIds,
        edgeIds,
        current.activeSubsystemId,
      );
      if (prepared.nodeIds.length + prepared.edgeIds.length === 0) {
        return Promise.resolve(EMPTY_RESULT);
      }
      return new Promise((resolve) => {
        const pending: PendingDeletion = {
          deleting: false,
          edgeIds,
          nodeIds,
          plan: prepared,
          resolve,
        };
        pendingRef.current = pending;
        setIsPreparing(true);
        const prepare = async () => {
          try {
            if (projectId) {
              pending.plan = await completeDeletionPlan(projectId, prepared);
            }
            if (pendingRef.current !== pending || !mountedRef.current) {
              return;
            }
            setIsPreparing(false);
            if (pending.plan.requiresPrompt) {
              setPlan(pending.plan);
            } else {
              void execute(pending);
            }
          } catch (error) {
            if (pendingRef.current === pending && mountedRef.current) {
              setIsPreparing(false);
              if (prepared.requiresPrompt) {
                pending.plan = {
                  ...prepared,
                  resolutionError:
                    'The complete path could not be loaded. You can delete selected items only.',
                };
                setPlan(pending.plan);
              } else {
                showToast(
                  error instanceof Error
                    ? error.message
                    : 'Failed to resolve paths for deletion',
                  'danger',
                );
                settle(pending, EMPTY_RESULT);
              }
            }
          }
        };
        void prepare();
      });
    },
    [execute, projectId, settle, store],
  );

  const cancel = useCallback(() => {
    const pending = pendingRef.current;
    if (pending && !pending.deleting) {
      settle(pending, EMPTY_RESULT);
    }
  }, [settle]);

  const confirm = useCallback(
    (scope: DeletionScope) => {
      const pending = pendingRef.current;
      if (
        !pending ||
        (scope === 'entire-paths' && pending.plan.resolutionError)
      ) {
        return;
      }
      void execute(pending, scope);
    },
    [execute],
  );

  return {cancel, confirm, isDeleting, isPreparing, plan, requestDeletion};
}
