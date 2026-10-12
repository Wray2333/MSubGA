import { NODE_TYPES, matchesFilter, type NodeFilter } from '@msubga/core';
import { useMemo, useState } from 'react';
import type { NodeItem, Tag } from '../lib/api';
import { cn, delayTone } from '../lib/utils';
import { Button, CheckLabel, Checkbox, Field, Input, Select } from './ui';

/*
 * 「按条件筛选」和「手动勾选节点」两套选择器。
 * 订阅编辑器和规则模板的策略组共用同一份，免得两处行为走散。
 */

/**
 * 用核心库同一份 matchesFilter 计算，和服务端生成订阅时的结果一致。
 * 停用的节点生成时会被剔除，这里也不算。
 */
export function countMatches(nodes: readonly NodeItem[], filter: NodeFilter): number | null {
  try {
    return nodes.filter((node) => node.enabled && matchesFilter(node, filter)).length;
  } catch {
    // 正则写错时核心库会抛，计数没法算，交给校验器报错
    return null;
  }
}

export function NodeFilterFields({
  filter,
  tags,
  nodes,
  onChange,
  className,
}: {
  filter: NodeFilter;
  tags: readonly Tag[];
  /** 传了就在下面显示「当前匹配 N 个」 */
  nodes?: readonly NodeItem[];
  onChange: (filter: NodeFilter) => void;
  className?: string;
}) {
  const set = (changes: Partial<NodeFilter>): void => onChange({ ...filter, ...changes });
  const matched = useMemo(() => (nodes ? countMatches(nodes, filter) : null), [nodes, filter]);

  return (
    <div className={className}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="名称/地址关键词">
          <Input
            value={filter.keyword ?? ''}
            placeholder="如：香港"
            onChange={(event) => set({ keyword: event.target.value || undefined })}
          />
        </Field>
        <Field label="协议">
          <Select
            value={filter.types?.[0] ?? ''}
            onChange={(event) =>
              set({ types: event.target.value ? [event.target.value as (typeof NODE_TYPES)[number]] : undefined })
            }
          >
            <option value="">不限</option>
            {NODE_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="标签">
          <Select
            value={filter.tagIds?.[0] ?? ''}
            onChange={(event) => set({ tagIds: event.target.value ? [event.target.value] : undefined })}
          >
            <option value="">不限</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="延迟上限 (ms)" hint="没测过的节点一律不满足">
          <Input
            type="number"
            min={1}
            value={filter.maxDelayMs ?? ''}
            onChange={(event) => {
              const value = Number(event.target.value);
              set({ maxDelayMs: event.target.value && value > 0 ? Math.round(value) : undefined });
            }}
          />
        </Field>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <CheckLabel checked={filter.onlyAlive === true} onChange={(checked) => set({ onlyAlive: checked || undefined })}>
          只要最近测速成功的
        </CheckLabel>
        {matched !== null && (
          <span className={cn('ml-auto text-xs', matched === 0 ? 'text-warn' : 'text-muted')}>
            当前匹配 <span className="tabular font-mono">{matched}</span> 个节点
            {matched === 0 && '，生成时这里会是空的'}
          </span>
        )}
      </div>
    </div>
  );
}

export function NodePicker({
  nodes,
  selected,
  onChange,
  listClassName,
}: {
  nodes: readonly NodeItem[];
  selected: readonly string[];
  onChange: (ids: string[]) => void;
  listClassName?: string;
}) {
  const [keyword, setKeyword] = useState('');

  const visible = useMemo(() => {
    const needle = keyword.trim().toLowerCase();
    return needle ? nodes.filter((node) => `${node.name} ${node.server}`.toLowerCase().includes(needle)) : nodes;
  }, [nodes, keyword]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  // 被选中但已经被删掉的节点：生成时会被跳过，要让人知道
  const missing = selected.filter((id) => !nodes.some((node) => node.id === id)).length;

  const toggle = (id: string): void =>
    onChange(selectedSet.has(id) ? selected.filter((item) => item !== id) : [...selected, id]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="w-full sm:w-56"
          placeholder="搜节点"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
        />
        <Button
          size="sm"
          disabled={visible.length === 0}
          // 合并而不是覆盖：搜索后全选不该把之前选好的冲掉
          onClick={() => onChange([...new Set([...selected, ...visible.map((node) => node.id)])])}
        >
          全选当前 {visible.length} 个
        </Button>
        <Button size="sm" disabled={selected.length === 0} onClick={() => onChange([])}>
          清空
        </Button>
        <span className="ml-auto text-xs text-muted">
          已选 <span className="tabular font-mono">{selected.length - missing}</span> 个
          {missing > 0 && <span className="text-warn">（另有 {missing} 个已被删除）</span>}
        </span>
      </div>

      <div className={cn('max-h-64 overflow-y-auto rounded-md border border-border', listClassName)}>
        {visible.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted">
            {nodes.length === 0 ? '节点池里还没有节点' : '没有匹配的节点'}
          </p>
        ) : (
          visible.map((node) => (
            <label
              key={node.id}
              className="flex cursor-pointer items-center gap-2 border-b border-border px-2 py-1.5 text-xs last:border-b-0 hover:bg-surface-2/50"
            >
              <Checkbox checked={selectedSet.has(node.id)} onChange={() => toggle(node.id)} />
              <span className={cn('min-w-0 flex-1 truncate sm:w-48 sm:flex-none', !node.enabled && 'text-muted line-through')}>
                {node.name}
              </span>
              <span className="hidden w-20 text-muted sm:inline">{node.type}</span>
              <span className="hidden flex-1 truncate font-mono text-muted sm:inline">
                {node.server}:{node.port}
              </span>
              <span className={cn('shrink-0 tabular', delayTone(node.lastDelayMs, node.lastStatus))}>
                {node.lastStatus === 'ok' ? `${node.lastDelayMs} ms` : '—'}
              </span>
            </label>
          ))
        )}
      </div>
    </div>
  );
}
