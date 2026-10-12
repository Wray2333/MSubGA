/*
 * 规则模板的结构化编辑操作。
 *
 * 策略组之间、规则和策略组之间都是靠 key 互相引用的。
 * 删一个组、改一个 key，如果只动那一个组本身，别处的引用就全部悬空，
 * 校验器报一堆错、配置生成不出来。这些操作必须连带处理引用方，
 * 所以放在这里做成纯函数，前端调用、这里单测。
 */
import { BUILTIN_OUTBOUNDS, type RuleProfileDefinition } from '../types.js';

type Definition = RuleProfileDefinition;

/** 删组之后，原本指向它的规则统一改走这里 */
export const FALLBACK_TARGET = 'DIRECT';

export interface RemoveGroupResult {
  definition: Definition;
  /** 被改成直连的规则条数 */
  retargetedRules: number;
  /** 把它从成员里移除了的组（显示名） */
  detachedFrom: string[];
  /** 因为唯一的成员被删、为了不变成空组而补了 DIRECT 的组（显示名） */
  backfilled: string[];
}

/**
 * 删除一个策略组，并连带处理所有引用：
 * - 其他组的成员里移除它
 * - 指向它的规则改为 DIRECT
 * - 如果某个组因此一个成员都不剩，给它补一个 DIRECT，否则 Clash 拒绝加载整份配置
 */
export function removeGroup(definition: Definition, key: string): RemoveGroupResult {
  const detachedFrom: string[] = [];
  const backfilled: string[] = [];

  const groups = definition.groups
    .filter((group) => group.key !== key)
    .map((group) => {
      if (!group.include.includes(key)) return group;
      detachedFrom.push(group.name);
      const include = group.include.filter((ref) => ref !== key);
      const next = { ...group, include };
      // 只看「静态上能确定为空」的情况：不含节点 + 没有其他引用 + 没有内置出口
      if (group.nodes.mode === 'none' && include.length === 0 && group.extra.length === 0) {
        backfilled.push(group.name);
        return { ...next, extra: [FALLBACK_TARGET] as typeof group.extra };
      }
      return next;
    });

  let retargetedRules = 0;
  const rules = definition.rules.map((rule) => {
    if (rule.target !== key) return rule;
    retargetedRules += 1;
    return { ...rule, target: FALLBACK_TARGET };
  });

  return { definition: { ...definition, groups, rules }, retargetedRules, detachedFrom, backfilled };
}

/** 新 key 合法就返回 null，否则返回给人看的原因 */
export function checkGroupKey(definition: Definition, oldKey: string, newKey: string): string | null {
  const key = newKey.trim();
  if (!key) return '引用键不能为空';
  if (/[,\s]/.test(key)) return '引用键不能含空格或逗号';
  if ((BUILTIN_OUTBOUNDS as readonly string[]).includes(key)) return `${key} 是 Clash 内置出口名，不能用`;
  if (key !== oldKey && definition.groups.some((group) => group.key === key)) {
    return `已经有一个组叫 ${key} 了`;
  }
  return null;
}

/**
 * 改一个组的 key，并把所有指向旧 key 的成员引用和规则一起改过去。
 *
 * 必须先过 checkGroupKey。以前是每敲一个字就改一次：
 * 中途要是敲出了另一个组的 key，下一个字会把那个组的规则也一并改走——
 * 数据被悄悄串到别的组上。
 */
export function renameGroupKey(definition: Definition, oldKey: string, newKey: string): Definition {
  const key = newKey.trim();
  const problem = checkGroupKey(definition, oldKey, key);
  if (problem) throw new Error(problem);
  if (key === oldKey) return definition;

  const groups = definition.groups.map((group) =>
    group.key === oldKey
      ? { ...group, key }
      : { ...group, include: group.include.map((ref) => (ref === oldKey ? key : ref)) },
  );
  const rules = definition.rules.map((rule) => (rule.target === oldKey ? { ...rule, target: key } : rule));
  return { ...definition, groups, rules };
}

/** 新建组时取一个没被占用的 key。不能用「组数 + 1」，删过组之后会撞号 */
export function nextGroupKey(definition: Definition, prefix = 'GROUP'): string {
  const taken = new Set(definition.groups.map((group) => group.key));
  for (let n = definition.groups.length + 1; ; n++) {
    const key = `${prefix}${n}`;
    if (!taken.has(key)) return key;
  }
}

/**
 * 如果让 from 组把 to 组加为成员，会不会形成循环引用。
 * 用于把会成环的选项直接置灰，而不是让用户勾完了再看报错。
 */
export function wouldCreateCycle(definition: Definition, from: string, to: string): boolean {
  if (from === to) return true;
  const includes = new Map(definition.groups.map((group) => [group.key, group.include]));
  // 从 to 出发沿着成员关系走，能走回 from 就是环
  const stack = [to];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === from) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const next of includes.get(current) ?? []) stack.push(next);
  }
  return false;
}
