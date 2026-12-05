import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, Field, Input, Modal } from '../components/ui';
import { api, type NodeItem } from '../lib/api';

const TEST_URL_PRESETS: { label: string; url: string }[] = [
  { label: '国内/家宽（华为 204）', url: 'http://connectivitycheck.platform.hicloud.com/generate_204' },
  { label: '国内（小米 204）', url: 'http://connect.rom.miui.com/generate_204' },
  { label: '国际（Gstatic 204）', url: 'https://www.gstatic.com/generate_204' },
];

export function NodeEditDialog({
  node,
  globalTestUrl,
  onClose,
}: {
  node: NodeItem | null;
  globalTestUrl?: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [testUrl, setTestUrl] = useState('');
  const [remark, setRemark] = useState('');

  useEffect(() => {
    if (!node) return;
    setName(node.name);
    setTestUrl(node.testUrl ?? '');
    setRemark(node.remark ?? '');
  }, [node]);

  const save = useMutation({
    mutationFn: () => {
      if (!node) throw new Error('未选择节点');
      const trimmedName = name.trim();
      if (!trimmedName) throw new Error('节点名称不能为空');
      return api.nodes.update(node.id, {
        name: trimmedName,
        testUrl: testUrl.trim() || null,
        remark: remark.trim() || null,
      });
    },
    onSuccess: () => {
      toast.success('节点设置已保存');
      void queryClient.invalidateQueries({ queryKey: ['nodes'] });
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <Modal
      open={node !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="md"
      title={node ? `编辑节点 · ${node.name}` : '编辑节点'}
      description={node ? `${node.type} · ${node.server}:${node.port}` : undefined}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" loading={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>
            保存
          </Button>
        </>
      }
    >
      <div className="space-y-3.5">
        <Field label="节点名称">
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>

        <Field
          label="自定义测速 URL"
          hint="留空则沿用全局设置；家宽/回国节点可单独设为国内 204 地址，避免测速超时。"
        >
          <Input
            value={testUrl}
            placeholder={globalTestUrl ? `沿用全局：${globalTestUrl}` : '留空则沿用全局测速 URL'}
            className="font-mono text-xs"
            onChange={(event) => setTestUrl(event.target.value)}
          />
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {TEST_URL_PRESETS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => setTestUrl(preset.url)}
                className="rounded-md border border-border bg-surface px-2 py-0.5 text-2xs text-muted transition hover:border-accent/50 hover:text-foreground"
              >
                {preset.label}
              </button>
            ))}
            {testUrl.trim() !== '' && (
              <button
                type="button"
                onClick={() => setTestUrl('')}
                className="rounded-md border border-border bg-surface px-2 py-0.5 text-2xs text-muted transition hover:border-danger/50 hover:text-danger"
              >
                恢复全局默认
              </button>
            )}
          </div>
        </Field>

        <Field label="备注">
          <Input
            value={remark}
            placeholder="可选备注信息"
            onChange={(event) => setRemark(event.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}
