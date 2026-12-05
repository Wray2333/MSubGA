import { json } from '@codemirror/lang-json';
import CodeMirror from '@uiw/react-codemirror';
import {
  BUILTIN_OUTBOUNDS,
  BUILTIN_PROFILES,
  PROXY_GROUP_TYPES,
  checkGroupKey,
  nextGroupKey,
  removeGroup,
  renameGroupKey,
  ruleProfileDefinitionSchema,
  wouldCreateCycle,
  type RuleEntry,
  type RuleProfileDefinition,
} from '@msubga/core';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Lock,
  Plus,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { NodeFilterFields, NodePicker } from '../components/NodeSelectors';
import { SortableList, moveItem } from '../components/SortableList';
import {
  Button,
  CheckLabel,
  Chip,
  Field,
  Input,
  SectionTitle,
  Select,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../components/ui';
import { useEditorTheme } from '../lib/editorTheme';
import { api, type NodeItem, type Ruleset, type Tag, type ValidationIssue } from '../lib/api';
import { cn } from '../lib/utils';
import { RuleDialog, describeRule, type RuleTarget } from './RuleDialog';

type Definition = RuleProfileDefinition;
type Group = Definition['groups'][number];
type TabKey = 'rules' | 'groups' | 'raw';

const NODE_SOURCE_LABEL: Record<Group['nodes']['mode'], string> = {
  all: '全部节点',
  none: '不含节点',
  filter: '按条件筛选',
  nodeIds: '指定节点',
};

/** 测速类策略组的默认参数，切换类型时预填，免得一切过去就报「没填测试 URL」 */
const DEFAULT_TEST_URL = 'https://www.gstatic.com/generate_204';
const DEFAULT_INTERVAL = 300;

interface Draft {
  id: string | null;
  name: string;
  description: string;
  definition: Definition;
}

const snapshot = (draft: Draft): string =>
  JSON.stringify({ name: draft.name, description: draft.description, definition: draft.definition });

/**
 * 规则模板编辑器。
 *
 * 这里是一个独立路由而不是模态框：它带标签页、可拖拽列表，还要再开「添加规则」的对话框。
 * 模态框里套模态框在桌面上别扭，在手机上基本没法用。
 */
export function ProfileEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isNew = id === 'new';

  const { data: profileData, isLoading } = useQuery({
    queryKey: ['profile', id],
    queryFn: () => api.profiles.get(id!),
    enabled: !isNew && Boolean(id),
  });
  const { data: rulesetData } = useQuery({ queryKey: ['rulesets'], queryFn: api.rulesets.list });
  // 策略组的「按条件筛选 / 指定节点」要用到节点和标签
  const { data: nodeData } = useQuery({ queryKey: ['nodes'], queryFn: api.nodes.list });
  const { data: tagData } = useQuery({ queryKey: ['tags'], queryFn: api.tags.list });

  const [draft, setDraft] = useState<Draft | null>(null);
  /** 打开时的样子，用来判断有没有未保存的改动 */
  const [initial, setInitial] = useState('');
  // 内置模板不能改，但要能看——之前直接点不开，等于藏了内置分流规则
  const readOnly = profileData?.profile.builtin === true;

  // 切换到另一个模板（比如复制后跳转）时清掉旧草稿，让下面的 effect 重新灌数据
  useEffect(() => {
    setDraft(null);
  }, [id]);

  useEffect(() => {
    if (draft) return;
    let next: Draft | null = null;
    if (isNew) {
      next = {
        id: null,
        name: '',
        description: '',
        // 拿内置的「规则分流」当起点，比从空白开始好用得多
        definition: structuredClone(BUILTIN_PROFILES[0]!.definition),
      };
    } else if (profileData) {
      next = {
        id: profileData.profile.id,
        name: profileData.profile.name,
        description: profileData.profile.description ?? '',
        definition: profileData.profile.definition,
      };
    }
    if (next) {
      setDraft(next);
      setInitial(snapshot(next));
    }
  }, [isNew, profileData, draft]);

  if (isLoading || !draft) return <Spinner />;

  return (
    <ProfileEditorForm
      draft={draft}
      dirty={!readOnly && snapshot(draft) !== initial}
      rulesets={rulesetData?.rulesets ?? []}
      nodes={nodeData?.nodes ?? []}
      tags={tagData?.tags ?? []}
      readOnly={readOnly}
      onChange={setDraft}
      onDone={() => navigate('/profiles')}
      onDuplicate={async () => {
        const { profile } = await api.profiles.duplicate(draft.id!);
        navigate(`/profiles/${profile.id}`, { replace: true });
      }}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*                               校验结果的定位                                  */
/* -------------------------------------------------------------------------- */

/**
 * 把校验器给的 `groups[2]` / `rules[5]` 翻译成人话，并告诉调用方该跳到哪个标签页。
 * 以前直接显示原始路径，用户还得自己数是第几个。
 */
function locateIssue(path: string, definition: Definition): { tab: TabKey; where: string } {
  const group = /^groups\[(\d+)\]/.exec(path);
  if (group) {
    const g = definition.groups[Number(group[1])];
    // 名字为空正是常见的报错原因之一，这时候显示「策略组「」」没法定位，退回用序号
    return {
      tab: 'groups',
      where: g?.name.trim() ? `策略组「${g.name}」` : `第 ${Number(group[1]) + 1} 个策略组`,
    };
  }
  const rule = /^rules\[(\d+)\]/.exec(path);
  if (rule) return { tab: 'rules', where: `第 ${Number(rule[1]) + 1} 条规则` };
  if (path.startsWith('rules')) return { tab: 'rules', where: '规则' };
  if (path.startsWith('groups')) return { tab: 'groups', where: '策略组' };
  return { tab: 'raw', where: path };
}

/** zod 的默认文案是英文的（Required / Expected array...），翻成人话 */
function describeZodIssue(issue: {
  code: string;
  message: string;
  received?: unknown;
  expected?: unknown;
  options?: unknown;
}): string {
  if (issue.code === 'invalid_type') {
    if (issue.received === 'undefined') return '缺少这个字段';
    return `应该是 ${String(issue.expected)}，实际是 ${String(issue.received)}`;
  }
  if (issue.code === 'invalid_enum_value' && Array.isArray(issue.options)) {
    return `只能是 ${issue.options.join(' / ')} 之一`;
  }
  if (issue.code === 'invalid_union_discriminator' && Array.isArray(issue.options)) {
    return `类型只能是 ${issue.options.join(' / ')} 之一`;
  }
  if (issue.code === 'too_small') return '不能为空';
  return issue.message;
}

/* -------------------------------------------------------------------------- */
/*                                   表单                                      */
/* -------------------------------------------------------------------------- */

function ProfileEditorForm({
  draft,
  dirty,
  rulesets,
  nodes,
  tags,
  readOnly = false,
  onChange,
  onDone,
  onDuplicate,
}: {
  draft: Draft;
  dirty: boolean;
  rulesets: Ruleset[];
  nodes: NodeItem[];
  tags: Tag[];
  readOnly?: boolean;
  onChange: (draft: Draft) => void;
  onDone: () => void;
  onDuplicate?: () => void;
}) {
  const editorTheme = useEditorTheme();
  const [tab, setTab] = useState<TabKey>('rules');
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [rawText, setRawText] = useState(() => JSON.stringify(draft.definition, null, 2));
  const [rawError, setRawError] = useState<string | null>(null);
  const [editingRule, setEditingRule] = useState<{ index: number | null; rule: RuleEntry } | null>(null);

  const definition = draft.definition;
  const rulesetById = useMemo(() => new Map(rulesets.map((item) => [item.id, item])), [rulesets]);

  const targets: RuleTarget[] = useMemo(
    () => [
      ...definition.groups.map((group) => ({ key: group.key, label: group.name })),
      ...BUILTIN_OUTBOUNDS.map((name) => ({ key: name, label: name })),
    ],
    [definition.groups],
  );

  // 每次改动都拿服务端校验一遍，错误当场显示，不用等保存
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      api.profiles
        .validate(definition)
        .then((result) => {
          if (!cancelled) setIssues(result.issues);
        })
        .catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [definition]);

  // 有改动没保存时，关标签页 / 刷新要拦一下
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  /** 可视化编辑的唯一入口：同时把高级页的 JSON 刷新成最新 */
  const setDefinition = (next: Definition): void => {
    onChange({ ...draft, definition: next });
    setRawText(JSON.stringify(next, null, 2));
    setRawError(null);
  };

  /**
   * 高级页的 JSON 失焦时应用。
   * 光 JSON.parse 不够：语法对但结构不对（比如少了 groups），
   * 可视化那边一渲染就是 undefined.map，整页白屏。所以要过一遍 schema。
   */
  const applyRaw = (): void => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (error) {
      setRawError(`JSON 语法错误：${(error as Error).message}`);
      return;
    }
    const result = ruleProfileDefinitionSchema.safeParse(parsed);
    if (!result.success) {
      const first = result.error.issues[0];
      const where = first?.path.length ? first.path.join('.') : '根';
      setRawError(`结构不对（${where}）：${first ? describeZodIssue(first) : '未知错误'}`);
      return;
    }
    setRawError(null);
    onChange({ ...draft, definition: result.data });
  };

  const leave = (): void => {
    if (dirty && !window.confirm('有改动还没保存，确定离开？')) return;
    onDone();
  };

  const save = useMutation({
    mutationFn: async (): Promise<void> => {
      const payload = { name: draft.name.trim(), description: draft.description.trim() || null, definition };
      if (draft.id) await api.profiles.update(draft.id, payload);
      else await api.profiles.create(payload);
    },
    onSuccess: () => {
      toast.success('模板已保存');
      onDone();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const errors = issues.filter((issue) => issue.level === 'error');
  const warnings = issues.filter((issue) => issue.level === 'warning');
  const hasMatch = definition.rules.some((rule) => rule.type === 'match');
  const located = issues.map((issue) => ({ issue, ...locateIssue(issue.path, definition) }));
  const errorsIn = (key: TabKey) => located.filter((item) => item.tab === key && item.issue.level === 'error').length;

  const blockReason = !draft.name.trim()
    ? '先给模板起个名字'
    : rawError
      ? '高级页的 JSON 有错，还没生效'
      : errors.length > 0
        ? `还有 ${errors.length} 个错误`
        : null;

  const commitRule = (rule: RuleEntry): void => {
    if (!editingRule) return;
    const rules = [...definition.rules];
    if (editingRule.index === null) {
      // 新规则插在 MATCH 前面，否则一加就违反「MATCH 必须最后」
      const at = rule.type === 'match' ? rules.length : rules.findIndex((item) => item.type === 'match');
      rules.splice(at === -1 ? rules.length : at, 0, rule);
    } else {
      rules[editingRule.index] = rule;
    }
    setDefinition({ ...definition, rules });
    setEditingRule(null);
  };

  const addGroup = (): void => {
    // 不能用「组数 + 1」：删过组之后会撞上已有的 key
    const key = nextGroupKey(definition);
    setDefinition({
      ...definition,
      groups: [
        ...definition.groups,
        { key, name: key, type: 'select', nodes: { mode: 'all' }, include: [], extra: [] },
      ],
    });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        <Button variant="ghost" onClick={leave} className="-ml-2 px-2">
          <ArrowLeft className="size-4" />
          返回模板列表
        </Button>

        {readOnly && (
          <div className="flex flex-wrap items-center gap-2 border border-accent/30 bg-accent/8 px-3 py-2.5 text-xs">
            <Lock className="size-3.5 shrink-0 text-accent" />
            <span className="text-fg-2">这是内置模板，只能查看。想改的话先复制一份。</span>
            {onDuplicate && (
              <Button size="sm" variant="primary" className="ml-auto" onClick={onDuplicate}>
                <Copy className="size-3" />
                复制后编辑
              </Button>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="模板名称">
            <Input
              value={draft.name}
              disabled={readOnly}
              placeholder="例如：家里的分流"
              onChange={(event) => onChange({ ...draft, name: event.target.value })}
            />
          </Field>
          <Field label="说明（可选）">
            <Input
              value={draft.description}
              disabled={readOnly}
              onChange={(event) => onChange({ ...draft, description: event.target.value })}
            />
          </Field>
        </div>

        {located.length > 0 && (
          <ul className="space-y-1 rounded-lg border border-border bg-surface px-3 py-2.5 text-xs">
            {located.map(({ issue, tab: issueTab, where }, index) => (
              <li key={`${issue.path}-${index}`}>
                {/* 点一下跳到出问题的那个标签页 */}
                <button
                  type="button"
                  onClick={() => setTab(issueTab)}
                  className={cn(
                    'flex w-full gap-1.5 rounded px-1 py-0.5 text-left transition hover:bg-surface-2',
                    issue.level === 'error' ? 'text-danger' : 'text-warn',
                  )}
                >
                  {issue.level === 'error' ? (
                    <AlertCircle className="mt-0.5 size-3 shrink-0" />
                  ) : (
                    <TriangleAlert className="mt-0.5 size-3 shrink-0" />
                  )}
                  <span className="shrink-0 text-muted">{where}</span>
                  <span>{issue.message}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <Tabs value={tab} onValueChange={(value) => setTab(value as TabKey)}>
          <TabsList>
            <TabsTrigger value="rules">
              规则 <TabCount n={definition.rules.length} errors={errorsIn('rules')} />
            </TabsTrigger>
            <TabsTrigger value="groups">
              策略组 <TabCount n={definition.groups.length} errors={errorsIn('groups')} />
            </TabsTrigger>
            <TabsTrigger value="raw">
              高级 {rawError && <span className="ml-1 inline-block size-1.5 rounded-full bg-danger align-middle" />}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="rules" className="pt-3">
            <SectionTitle
              title="分流规则"
              hint={readOnly ? '从上往下匹配，第一条命中的生效' : '拖动左侧手柄调整顺序，点一行即可编辑'}
            >
              {!readOnly && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() =>
                    setEditingRule({
                      index: null,
                      rule: {
                        type: 'literal',
                        matcher: 'DOMAIN-SUFFIX',
                        payload: '',
                        target: definition.groups[0]?.key ?? 'DIRECT',
                      },
                    })
                  }
                >
                  <Plus className="size-3" />
                  添加规则
                </Button>
              )}
            </SectionTitle>

            {definition.rules.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border py-8 text-center text-xs text-muted">
                还没有规则。至少要有一条兜底 MATCH，否则配置加载不了。
              </p>
            ) : (
              <SortableList
                items={definition.rules}
                disabled={readOnly}
                getId={(_rule, index) => `rule-${index}`}
                onReorder={(from, to) =>
                  setDefinition({ ...definition, rules: moveItem(definition.rules, from, to) })
                }
                renderItem={(rule, index) => (
                  <RuleRow
                    rule={rule}
                    targets={targets}
                    rulesetById={rulesetById}
                    readOnly={readOnly}
                    onEdit={() => !readOnly && setEditingRule({ index, rule })}
                    onDelete={() =>
                      setDefinition({
                        ...definition,
                        rules: definition.rules.filter((_, i) => i !== index),
                      })
                    }
                  />
                )}
              />
            )}
          </TabsContent>

          <TabsContent value="groups" className="pt-3">
            <SectionTitle title="策略组" hint="成员列表里的第一项是客户端默认选中的">
              {!readOnly && (
                <Button size="sm" onClick={addGroup}>
                  <Plus className="size-3" />
                  加一组
                </Button>
              )}
            </SectionTitle>

            <SortableList
              items={definition.groups}
              disabled={readOnly}
              /*
               * 用位置当 id，不能用 group.key：key 是可编辑的，
               * 拿它当 id 的话每改一个字卡片就整个重新挂载，输入框直接丢焦点。
               */
              getId={(_group, index) => `group-${index}`}
              onReorder={(from, to) =>
                setDefinition({ ...definition, groups: moveItem(definition.groups, from, to) })
              }
              renderItem={(group, index) => (
                <GroupCard
                  group={group}
                  index={index}
                  definition={definition}
                  nodes={nodes}
                  tags={tags}
                  readOnly={readOnly}
                  setDefinition={setDefinition}
                />
              )}
            />
          </TabsContent>

          <TabsContent value="raw" className="space-y-2 pt-3">
            <p className="text-xs text-muted">
              直接改底层结构，失焦即生效。JSON 写错或结构不对时不会覆盖可视化里的内容。
              AND / OR / NOT 这类复合规则只能在这里写。
            </p>
            <div className={cn('overflow-hidden rounded-lg border', rawError ? 'border-danger/60' : 'border-border')}>
              <CodeMirror
                value={rawText}
                height="420px"
                theme={editorTheme}
                extensions={[json()]}
                editable={!readOnly}
                readOnly={readOnly}
                onChange={(value) => setRawText(value)}
                onBlur={() => !readOnly && applyRaw()}
              />
            </div>
            {rawError && (
              <p className="flex items-start gap-1.5 text-xs text-danger">
                <AlertCircle className="mt-0.5 size-3 shrink-0" />
                <span>
                  {rawError}
                  <span className="text-muted">　可视化里仍是改之前的内容，保存也会被拦住。</span>
                </span>
              </p>
            )}
          </TabsContent>
        </Tabs>
      </div>

      {/* 操作条钉在底部：编辑器很长，滚到哪都能保存 */}
      <div className="sticky bottom-0 flex items-center gap-2 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur sm:px-6">
        <span className="mr-auto flex min-w-0 items-center gap-1.5 text-xs">
          {errors.length > 0 || rawError ? (
            <>
              <AlertCircle className="size-3.5 shrink-0 text-danger" />
              <span className="truncate text-danger">{blockReason}</span>
            </>
          ) : warnings.length > 0 ? (
            <>
              <TriangleAlert className="size-3.5 shrink-0 text-warn" />
              <span className="text-warn">{warnings.length} 个提醒</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="size-3.5 shrink-0 text-ok" />
              <span className="text-muted">{dirty ? '校验通过 · 有未保存的改动' : '校验通过'}</span>
            </>
          )}
        </span>
        <Button onClick={leave}>{readOnly ? '返回' : '取消'}</Button>
        {!readOnly && (
          <Button
            variant="primary"
            loading={save.isPending}
            disabled={blockReason !== null}
            title={blockReason ?? undefined}
            onClick={() => save.mutate()}
          >
            保存
          </Button>
        )}
      </div>

      {editingRule && (
        <RuleDialog
          rule={editingRule.rule}
          isNew={editingRule.index === null}
          targets={targets}
          rulesets={rulesets}
          hasMatchAlready={hasMatch && editingRule.rule.type !== 'match'}
          onSave={commitRule}
          onClose={() => setEditingRule(null)}
        />
      )}
    </div>
  );
}

/** 标签页上的数量和错误角标 */
function TabCount({ n, errors }: { n: number; errors: number }) {
  return (
    <span className="ml-1 font-mono tabular opacity-70">
      {n}
      {errors > 0 && (
        <span className="ml-1 rounded-sm bg-danger px-1 text-[10px] font-semibold text-bg opacity-100">
          {errors}
        </span>
      )}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*                                  规则一行                                   */
/* -------------------------------------------------------------------------- */

function RuleRow({
  rule,
  targets,
  rulesetById,
  readOnly = false,
  onEdit,
  onDelete,
}: {
  rule: RuleEntry;
  targets: RuleTarget[];
  rulesetById: Map<string, Ruleset>;
  readOnly?: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { kind, body, missing } = describeRule(rule, rulesetById);
  const target = targets.find((item) => item.key === rule.target);
  // 去向不存在（比如在高级页手改坏了），这一行要标红，不能装作没事
  const broken = missing || !target;
  const isMatch = rule.type === 'match';

  return (
    <div
      className={cn(
        'group flex items-center gap-2.5 rounded-lg border bg-surface px-2.5 py-2 transition',
        broken ? 'border-danger/45' : 'border-border hover:border-border-strong',
      )}
    >
      {/*
        窄屏下这一行放不开：固定宽的类型 chip 和目标组会把内容挤成一个字。
        手机上改成两行——第一行是类型和内容，第二行是去向。
      */}
      <button
        type="button"
        onClick={onEdit}
        disabled={readOnly}
        className="flex min-w-0 flex-1 flex-col gap-1 text-left disabled:cursor-default sm:flex-row sm:items-center sm:gap-2.5"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Chip tone={isMatch ? 'warn' : 'accent'} className="shrink-0 justify-center sm:w-16">
            {kind}
          </Chip>
          <span
            className={cn(
              'min-w-0 flex-1 truncate font-mono text-xs',
              missing ? 'text-danger' : isMatch ? 'text-muted' : 'text-fg-2',
            )}
          >
            {body}
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5 sm:contents">
          <span className="shrink-0 text-2xs text-muted">走</span>
          <span className={cn('min-w-0 truncate text-xs sm:w-32 sm:shrink-0', !target && 'text-danger')}>
            {target?.label ?? `${rule.target}（不存在）`}
          </span>
        </span>
      </button>

      {/* MATCH 是必需的，不给删；只读模式下所有规则都不给删 */}
      {isMatch || readOnly ? (
        <span className="w-6 shrink-0" />
      ) : (
        <button
          type="button"
          title="删除这条规则"
          onClick={onDelete}
          className="hover-reveal w-6 shrink-0 rounded p-1 text-muted opacity-0 transition group-hover:opacity-100 hover:bg-danger/12 hover:text-danger focus-visible:opacity-100"
        >
          <Trash2 className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 策略组卡片                                   */
/* -------------------------------------------------------------------------- */

function GroupCard({
  group,
  index,
  definition,
  nodes,
  tags,
  readOnly,
  setDefinition,
}: {
  group: Group;
  index: number;
  definition: Definition;
  nodes: NodeItem[];
  tags: Tag[];
  readOnly: boolean;
  setDefinition: (next: Definition) => void;
}) {
  /*
   * 引用键先存在本地，失焦 / 回车才提交。
   * 以前每敲一个字就改一次 key 并连带改引用：敲到中途撞上别的组的 key，
   * 下一个字会把那个组的规则也一起改走——数据悄悄串到别的组上。
   */
  const [keyDraft, setKeyDraft] = useState(group.key);
  // 卡片按位置复用，删除 / 排序后同一个位置会换成别的组，要跟着换
  useEffect(() => setKeyDraft(group.key), [group.key]);
  const keyProblem = keyDraft === group.key ? null : checkGroupKey(definition, group.key, keyDraft);

  const patch = (changes: Partial<Group>): void => {
    const groups = [...definition.groups];
    groups[index] = { ...group, ...changes } as Group;
    setDefinition({ ...definition, groups });
  };

  const commitKey = (): void => {
    const next = keyDraft.trim();
    if (next === group.key) {
      setKeyDraft(group.key);
      return;
    }
    const problem = checkGroupKey(definition, group.key, next);
    if (problem) {
      // 不合法就退回原值，别留一个「看着改了其实没生效」的输入框
      toast.error(`引用键没改：${problem}`);
      setKeyDraft(group.key);
      return;
    }
    setDefinition(renameGroupKey(definition, group.key, next));
  };

  const remove = (): void => {
    const result = removeGroup(definition, group.key);
    const effects: string[] = [];
    if (result.detachedFrom.length > 0) {
      effects.push(`从「${result.detachedFrom.join('」「')}」的成员里移除`);
    }
    if (result.retargetedRules > 0) effects.push(`${result.retargetedRules} 条指向它的规则改为直连 DIRECT`);
    if (result.backfilled.length > 0) {
      effects.push(`「${result.backfilled.join('」「')}」因此没有成员了，补上 DIRECT`);
    }
    if (effects.length > 0 && !window.confirm(`删除策略组「${group.name}」？\n\n会同时：\n· ${effects.join('\n· ')}`)) {
      return;
    }
    setDefinition(result.definition);
    toast.success(
      effects.length > 0 ? `已删除「${group.name}」：${effects.join('；')}` : `已删除「${group.name}」`,
    );
  };

  const changeType = (type: Group['type']): void => {
    const testable = type === 'url-test' || type === 'fallback' || type === 'load-balance';
    patch({
      type,
      // 切到测速类时把测试 URL 和间隔预填上，否则一切过去就是一条警告
      ...(testable ? { url: group.url ?? DEFAULT_TEST_URL, interval: group.interval ?? DEFAULT_INTERVAL } : {}),
    });
  };

  const others = definition.groups.filter((other) => other.key !== group.key);
  const enabledNodes = nodes.filter((node) => node.enabled).length;
  const testable = group.type === 'url-test' || group.type === 'fallback' || group.type === 'load-balance';

  return (
    <fieldset disabled={readOnly} className="min-w-0 rounded-lg border border-border bg-surface p-3">
      <div className="grid grid-cols-2 items-start gap-2 lg:grid-cols-[1fr_9rem_8rem_9rem_auto]">
        <Field label="显示名">
          <Input value={group.name} onChange={(event) => patch({ name: event.target.value })} />
        </Field>
        <Field label="引用键" error={keyProblem}>
          <Input
            value={keyDraft}
            className={cn('font-mono text-xs', keyProblem && 'border-danger focus:border-danger focus:ring-danger/15')}
            onChange={(event) => setKeyDraft(event.target.value)}
            onBlur={commitKey}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') {
                setKeyDraft(group.key);
                // 先还原再失焦，免得 blur 又去提交
                requestAnimationFrame(() => (event.target as HTMLInputElement).blur());
              }
            }}
          />
        </Field>
        <Field label="类型">
          <Select value={group.type} onChange={(event) => changeType(event.target.value as Group['type'])}>
            {PROXY_GROUP_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="包含节点">
          <Select
            value={group.nodes.mode}
            onChange={(event) => {
              const mode = event.target.value as Group['nodes']['mode'];
              patch({
                nodes:
                  mode === 'filter'
                    ? { mode: 'filter', filter: { tagMode: 'any' } }
                    : mode === 'nodeIds'
                      ? { mode: 'nodeIds', ids: [] }
                      : { mode },
              });
            }}
          >
            {Object.entries(NODE_SOURCE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        {!readOnly && (
          <button
            type="button"
            title="删除这一组"
            onClick={remove}
            className="mt-6 justify-self-start rounded p-1.5 text-muted transition hover:bg-danger/12 hover:text-danger"
          >
            <Trash2 className="size-3.5" />
          </button>
        )}
      </div>

      {/* select 也支持可选测试 URL（如家宽/回国组填国内 204），客户端在该组测速时会按此 URL 测 */}
      {group.type === 'select' && (
        <div className="mt-2.5 border-t border-border/60 pt-2.5">
          <Field
            label="测速 URL（可选）"
            hint="留空用客户端默认；家宽/回国组可填国内 204 地址（如 http://connectivitycheck.platform.hicloud.com/generate_204）"
          >
            <Input
              value={group.url ?? ''}
              placeholder="留空则使用客户端默认测速 URL"
              className="font-mono text-xs"
              onChange={(event) => patch({ url: event.target.value || undefined })}
            />
          </Field>
        </div>
      )}

      {/* 测速类组的参数。以前没有入口，只能去高级页手写 */}
      {testable && (
        <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-border/60 pt-2.5 sm:grid-cols-[1fr_7rem_7rem]">
          <Field label="测试 URL" className="col-span-2 sm:col-span-1">
            <Input
              value={group.url ?? ''}
              placeholder={DEFAULT_TEST_URL}
              className="font-mono text-xs"
              onChange={(event) => patch({ url: event.target.value || undefined })}
            />
          </Field>
          <Field label="间隔 (秒)">
            <Input
              type="number"
              min={1}
              value={group.interval ?? ''}
              onChange={(event) => {
                const value = Number(event.target.value);
                patch({ interval: event.target.value && value > 0 ? Math.round(value) : undefined });
              }}
            />
          </Field>
          {group.type === 'url-test' && (
            <Field label="容差 (ms)" hint="差距在这以内不切换">
              <Input
                type="number"
                min={1}
                value={group.tolerance ?? ''}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  patch({ tolerance: event.target.value && value > 0 ? Math.round(value) : undefined });
                }}
              />
            </Field>
          )}
          {group.type === 'load-balance' && (
            <Field label="均衡策略">
              <Select
                value={group.strategy ?? ''}
                onChange={(event) =>
                  patch({ strategy: (event.target.value || undefined) as Group['strategy'] })
                }
              >
                <option value="">默认</option>
                <option value="consistent-hashing">一致性哈希</option>
                <option value="round-robin">轮询</option>
                <option value="sticky-sessions">粘性会话</option>
              </Select>
            </Field>
          )}
        </div>
      )}

      {/* 节点来源。以前「按条件筛选」「指定节点」能选但没有任何地方可以配 */}
      {group.nodes.mode === 'filter' && (
        <NodeFilterFields
          className="mt-2.5 border-t border-border/60 pt-2.5"
          filter={group.nodes.filter}
          tags={tags}
          nodes={nodes}
          onChange={(filter) => patch({ nodes: { mode: 'filter', filter } })}
        />
      )}
      {group.nodes.mode === 'nodeIds' && (
        <div className="mt-2.5 border-t border-border/60 pt-2.5">
          <NodePicker
            nodes={nodes}
            selected={group.nodes.ids}
            listClassName="max-h-52"
            onChange={(ids) => patch({ nodes: { mode: 'nodeIds', ids } })}
          />
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-t border-border/60 pt-2.5">
        <span className="text-2xs text-muted">
          {group.nodes.mode === 'all'
            ? `含全部 ${enabledNodes} 个节点，另外还包含`
            : group.nodes.mode === 'none'
              ? '不含节点，成员只有'
              : '另外还包含'}
        </span>
        {others.length === 0 && <span className="text-2xs text-muted">（没有其他策略组）</span>}
        {others.map((other) => {
          const checked = group.include.includes(other.key);
          // 会成环的直接置灰；已经勾上的（多半是高级页手写的）照样能取消
          const cyclic = !checked && wouldCreateCycle(definition, group.key, other.key);
          return (
            <CheckLabel
              key={other.key}
              checked={checked}
              disabled={cyclic}
              title={cyclic ? `「${other.name}」已经（直接或间接）包含了这个组，再勾就成环了` : undefined}
              onChange={(next) =>
                patch({
                  include: next ? [...group.include, other.key] : group.include.filter((ref) => ref !== other.key),
                })
              }
            >
              {other.name}
            </CheckLabel>
          );
        })}
        {(['DIRECT', 'REJECT'] as const).map((outbound) => (
          <CheckLabel
            key={outbound}
            checked={group.extra.includes(outbound)}
            onChange={(checked) => {
              const extra = checked ? [...group.extra, outbound] : group.extra.filter((item) => item !== outbound);
              // 出口全取消了，「排到最前」就没意义了，一并清掉，免得留下看不见的旧状态
              patch(extra.length === 0 ? { extra, extraFirst: undefined } : { extra });
            }}
          >
            <span className="font-mono">{outbound}</span>
          </CheckLabel>
        ))}
        {group.extra.length > 0 && (
          <CheckLabel
            checked={group.extraFirst === true}
            onChange={(checked) => patch({ extraFirst: checked || undefined })}
            className="text-muted"
          >
            排到最前（直连组要勾，否则默认走代理）
          </CheckLabel>
        )}
      </div>
    </fieldset>
  );
}
