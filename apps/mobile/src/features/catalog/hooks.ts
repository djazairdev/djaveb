import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorkflowTemplateCatalogResponse } from '@djaveb/api-client';

import { createLatestRequestGuard } from '../../lib/request-guards';
import { getWorkflowTemplateCatalog } from './api';

export type WorkflowTemplateCatalogState =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'error' }>
  | Readonly<{ status: 'ready'; catalog: WorkflowTemplateCatalogResponse }>;

export const useWorkflowTemplateCatalog = () => {
  const requestGuard = useRef(createLatestRequestGuard()).current;
  const requestController = useRef<AbortController | null>(null);
  const [state, setState] = useState<WorkflowTemplateCatalogState>({ status: 'loading' });

  const retry = useCallback(() => {
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setState({ status: 'loading' });
    void requestGuard.run(
      () => getWorkflowTemplateCatalog(controller.signal),
      (catalog) => setState({ status: 'ready', catalog }),
      () => setState({ status: 'error' }),
    );
  }, [requestGuard]);

  useEffect(() => {
    retry();
    return () => {
      requestGuard.invalidate();
      requestController.current?.abort();
    };
  }, [requestGuard, retry]);

  return { retry, state };
};
