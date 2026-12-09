'use client';

import { isCurrentWorkspace } from '@nebulr-group/bridge-auth-core';
import type { MessageOverrides, Workspace } from '@nebulr-group/bridge-auth-core';
import type { HTMLAttributes, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { getBridgeAuth, useBridgeStore } from '../../../core/bridge-instance';
import { Alert } from './shared/Alert';
import { Spinner } from './shared/Spinner';
import { getTranslator } from '../../../i18n';
import { authErrorMessage } from './shared/auth-error';

interface Props extends Omit<HTMLAttributes<HTMLDivElement>, 'onError'> {
  onSwitch?: () => void;
  onError?: (error: Error) => void;
  workspaceItem?: (ctx: {
    workspace: Workspace;
    isActive: boolean;
    isLoading: boolean;
    onSelect: () => void;
  }) => ReactNode;
  /** Per-key copy overrides for this component only (TBP-630). */
  messages?: MessageOverrides;
}

export function WorkspaceSelector({
  onSwitch,
  onError,
  workspaceItem,
  messages,
  className,
  style,
  ...rest
}: Props) {
  const t = getTranslator(messages);
  const profile = useBridgeStore((s) => s.profile);

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const ws = await (getBridgeAuth() as any).getWorkspaces();
        if (mounted) setWorkspaces(ws);
      } catch (err: any) {
        if (mounted) setLoadError(authErrorMessage(err, t, 'workspace.error.load'));
      } finally {
        if (mounted) setLoadingList(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  async function handleSelect(workspace: Workspace) {
    if (switchingId) return;
    setSwitchError(null);
    setSwitchingId(workspace.id);
    try {
      await (getBridgeAuth() as any).switchWorkspace(workspace.id);
      onSwitch?.();
    } catch (err: any) {
      setSwitchError(authErrorMessage(err, t, 'workspace.error.switch'));
      onError?.(err);
    } finally {
      setSwitchingId(null);
    }
  }

  return (
    <div
      className={className}
      style={style}
      data-bridge-workspace-selector
      data-loading-list={loadingList}
      {...rest}
    >
      {(loadError || switchError) && (
        <Alert variant="error">{loadError ?? switchError}</Alert>
      )}

      {loadingList ? (
        <div data-bridge-workspace-loading>
          <Spinner size={24} />
        </div>
      ) : (
        <div data-bridge-workspace-list>
          {workspaces.map((ws) => {
            // TBP-918: matched by workspace id where both sides know it.
            const isActive = isCurrentWorkspace(ws, profile);
            const isLoading = switchingId === ws.id;
            const onSelect = () => handleSelect(ws);

            if (workspaceItem) {
              return (
                <div key={ws.id}>
                  {workspaceItem({ workspace: ws, isActive, isLoading, onSelect })}
                </div>
              );
            }

            return (
              <button
                key={ws.id}
                type="button"
                data-bridge-workspace-item
                data-tenant-id={ws.tenant.id}
                data-active={isActive}
                data-loading={isLoading}
                disabled={!!switchingId}
                onClick={onSelect}
              >
                <span data-bridge-workspace-avatar>
                  {ws.tenant.logo ? (
                    <img src={ws.tenant.logo} alt={ws.tenant.name} />
                  ) : (
                    ws.tenant.name.charAt(0).toUpperCase()
                  )}
                </span>
                <span data-bridge-workspace-info>
                  <span data-bridge-workspace-name>{ws.tenant.name}</span>
                  <span data-bridge-workspace-user>{ws.fullName}</span>
                </span>
                {isLoading && <Spinner size={18} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default WorkspaceSelector;
