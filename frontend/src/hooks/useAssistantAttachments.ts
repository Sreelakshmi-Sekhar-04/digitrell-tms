'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, uploadFile } from '@/lib/api';
import { ASSISTANT_ATTACH_MAX_FILES } from '@/constants/assistant.constants';
import { attachmentProblem } from '@/utils/assistant.utils';
import type { AttachmentRef, PendingAttachment } from '@/types/assistant.types';

let seq = 0;

/**
 * Files waiting in the composer: checked on the client, uploaded as soon as they are picked. Each chat has its own
 * (`scope`): only that chat's files are listed, sent and cleared.
 */
export function useAssistantAttachments(scope = 'timeline') {
  const [all, setItems] = useState<(PendingAttachment & { scope: string })[]>([]);
  const items = all.filter((a) => a.scope === scope);
  const [problems, setProblems] = useState<string[]>([]);
  const aborts = useRef(new Map<string, () => void>());
  const itemsRef = useRef<PendingAttachment[]>([]);
  itemsRef.current = items;

  const patch = useCallback((key: string, p: Partial<PendingAttachment>) => {
    setItems((all) => all.map((a) => (a.key === key ? { ...a, ...p } : a)));
  }, []);

  const add = useCallback(
    (files: File[]) => {
      const msgs: string[] = [];
      let room = ASSISTANT_ATTACH_MAX_FILES - itemsRef.current.length;
      for (const file of files) {
        const bad = attachmentProblem(file);
        if (bad) {
          msgs.push(bad);
          continue;
        }
        if (room <= 0) {
          msgs.push(`You can attach up to ${ASSISTANT_ATTACH_MAX_FILES} files to one message.`);
          break;
        }
        room--;
        const key = `att-${Date.now()}-${++seq}`;
        setItems((all) => [
          ...all,
          { key, scope, name: file.name, size: file.size, mimeType: file.type, status: 'uploading', progress: 0 },
        ]);
        const up = uploadFile<AttachmentRef>('/assistant/attachments', file, (progress) => patch(key, { progress }));
        aborts.current.set(key, up.abort);
        up.promise
          .then((r) => patch(key, { status: 'ready', progress: 100, id: r.id }))
          .catch((e) => {
            if (e instanceof DOMException) return; // removed by the person
            patch(key, {
              status: 'error',
              error: e instanceof ApiError && e.status < 500 && e.body.message ? e.body.message : 'Upload failed.',
            });
          })
          .finally(() => aborts.current.delete(key));
      }
      setProblems(msgs);
    },
    [patch, scope],
  );

  const remove = useCallback((key: string) => {
    aborts.current.get(key)?.();
    aborts.current.delete(key);
    setItems((all) => all.filter((a) => a.key !== key));
  }, []);

  const clear = useCallback(() => {
    setItems((list) => list.filter((a) => a.scope !== scope));
    setProblems([]);
  }, [scope]);
  /** Another conversation: these chats lose their files. */
  const clearScopes = useCallback((scopes: string[]) => {
    setItems((list) => list.filter((a) => !scopes.includes(a.scope)));
    setProblems([]);
  }, []);

  useEffect(() => {
    const map = aborts.current;
    return () => map.forEach((abort) => abort());
  }, []);

  return {
    items,
    problems,
    add,
    remove,
    clear,
    clearScopes,
    uploading: items.some((a) => a.status === 'uploading'),
    hasFailed: items.some((a) => a.status === 'error'),
    readyRefs: items.filter((a) => a.status === 'ready' && a.id) as (PendingAttachment & { id: string })[],
  };
}
