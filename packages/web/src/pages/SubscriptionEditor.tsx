import type { NodeSelection, SubFormat, SubscriptionOptions } from '@msubga/core';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { NodeFilterFields, NodePicker } from '../components/NodeSelectors';
import { Button, Checkbox, Field, Input, Modal, Select } from '../components/ui';
import { api, type NodeItem, type RuleProfile, type Tag } from '../lib/api';

export interface SubscriptionDraft {
  id: string | null;
  name: string;
  format: SubFormat;
  profileId: string | null;
  selection: NodeSelection;
  options: SubscriptionOptions;
  enabled: boolean;
}

export function SubscriptionEditor({
  draft,
  profiles,
  nodes,
  tags,
  onChange,
  onClose,
  onSaved,
}: {
  draft: SubscriptionDraft;
  profiles: RuleProfile[];
  nodes: NodeItem[];
  tags: Tag[];
  onChange: (draft: SubscriptionDraft) => void;
  onClose: () => void;
  onSaved: () => void;
}) {

  const save = useMutation({
    mutationFn: async (): Promise<void> => {
      const payload = {
        name: draft.name,
        format: draft.format,
        profileId: draft.format === 'base64' ? null : draft.profileId,
        selection: draft.selection,
        options: draft.options,
        enabled: draft.enabled,
      };
      if (draft.id) await api.subscriptions.update(draft.id, payload);
      else await api.subscriptions.create(payload);
    },
    onSuccess: () => {
      toast.success('已保存');
      onSaved();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const setOptions = (changes: Partial<SubscriptionOptions>): void =>
    onChange({ ...draft, options: { ...draft.options, ...changes } });

  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="lg"
      title={draft.id ? '编辑订阅' : '新建订阅'}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button
            variant="primary"
            loading={save.isPending}
            disabled={!draft.name.trim()}
            onClick={() => save.mutate()}
          >
            保存
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="订阅名称">
            <Input value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} />
          </Field>
          <Field label="输出格式" hint="自动判断时按客户端 UA 决定给 YAML 还是 base64">
            <Select
              value={draft.format}
              onChange={(event) => onChange({ ...draft, format: event.target.value as SubFormat })}
            >
              <option value="auto">自动判断</option>
              <option value="clash">Clash YAML</option>
              <option value="base64">Base64 链接列表</option>
            </Select>
          </Field>
          <Field
            label="规则模板"
            hint={draft.format === 'base64' ? 'base64 格式没有规则，这项不生效' : undefined}
          >
            <Select
              disabled={draft.format === 'base64'}
              value={draft.profileId ?? ''}
              onChange={(event) => onChange({ ...draft, profileId: event.target.value || null })}
            >
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="rounded-lg border border-border p-3">
          <div className="mb-2 flex items-center gap-3">
            <h3 className="text-sm font-medium">包含哪些节点</h3>
            <Select
              className="w-full sm:w-auto"
              value={draft.selection.mode}
              onChange={(event) =>
                onChange({
                  ...draft,
                  selection:
                    event.target.value === 'manual'
                      ? { mode: 'manual', nodeIds: [] }
                      : { mode: 'filter', filter: { tagMode: 'any' } },
                })
              }
            >
              <option value="manual">手动勾选</option>
              <option value="filter">按条件动态筛选</option>
            </Select>
            <span className="text-xs text-muted">
              {draft.selection.mode === 'manual'
                ? '固定这批节点，之后新导入的不会自动进来'
                : '每次被拉取时实时求值，新节点满足条件就自动进来'}
            </span>
          </div>

          {draft.selection.mode === 'manual' ? (
            <NodePicker
              nodes={nodes}
              selected={draft.selection.nodeIds}
              onChange={(nodeIds) => onChange({ ...draft, selection: { mode: 'manual', nodeIds } })}
            />
          ) : (
            <NodeFilterFields
              filter={draft.selection.filter}
              tags={tags}
              nodes={nodes}
              onChange={(filter) => onChange({ ...draft, selection: { mode: 'filter', filter } })}
            />
          )}
        </div>

        <div className="rounded-lg border border-border p-3">
          <h3 className="mb-2 text-sm font-medium">输出选项</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="节点名前缀（可选）">
              <Input
                value={draft.options.namePrefix ?? ''}
                onChange={(event) => setOptions({ namePrefix: event.target.value || undefined })}
              />
            </Field>
            <Field label="建议更新间隔（小时）" hint="写进响应头，客户端据此决定多久拉一次">
              <Input
                type="number"
                min={1}
                value={draft.options.updateIntervalHours}
                onChange={(event) => setOptions({ updateIntervalHours: Number(event.target.value) || 24 })}
              />
            </Field>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
            <label className="flex cursor-pointer items-center gap-1.5">
              <Checkbox
                checked={draft.options.sortByDelay}
                onChange={(event) => setOptions({ sortByDelay: event.target.checked })}
              />
              按最近延迟升序排列
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <Checkbox
                checked={draft.options.forceUdp}
                onChange={(event) => setOptions({ forceUdp: event.target.checked })}
              />
              强制开启 UDP
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <Checkbox
                checked={draft.options.forceSkipCertVerify}
                onChange={(event) => setOptions({ forceSkipCertVerify: event.target.checked })}
              />
              强制跳过证书校验（自签证书才需要）
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <Checkbox
                checked={draft.enabled}
                onChange={(event) => onChange({ ...draft, enabled: event.target.checked })}
              />
              启用这条订阅
            </label>
          </div>
        </div>
      </div>
    </Modal>
  );
}
