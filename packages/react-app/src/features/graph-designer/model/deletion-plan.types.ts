/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {Connection, UsecaseGraphData} from './graph-data-slice';

export type DeletionScope = 'selected-items' | 'entire-paths';

export interface SubsystemLinkPath {
  complete: boolean;
  connections: Connection[];
}

export interface DeletionPlan {
  edgeIds: string[];
  graphData: UsecaseGraphData;
  nodeIds: string[];
  paths: SubsystemLinkPath[];
  requiresPrompt: boolean;
  resolutionError: string | null;
}
