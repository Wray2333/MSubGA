import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES, BUILTIN_RULESETS } from '../presets/index.js';
import type { RuleProfileDefinition } from '../types.js';
import {
  checkGroupKey,
  nextGroupKey,
  removeGroup,
  renameGroupKey,
  wouldCreateCycle,
} from './profileEdit.js';
import { validateProfile } from './validate.js';

const rulesetIds = new Set(BUILTIN_RULESETS.map((r) => r.id));
const base = (): RuleProfileDefinition => structuredClone(BUILTIN_PROFILES[0]!.definition);
const errorsOf = (def: RuleProfileDefinition) =>
  validateProfile(def, { rulesetIds }).filter((i) => i.level === 'error');

describe('removeGroup', () => {
  it('删掉被引用的组之后，模板仍然校验通过', () => {
    const def = base();
    // 内置「规则分流」里 AUTO 被 PROXY 引用，也有规则指向它
    const target = def.groups.find((g) => def.groups.some((o) => o.include.includes(g.key)))!;
    const { definition } = removeGroup(def, target.key);
    expect(errorsOf(definition)).toEqual([]);
  });

  it('其他组的成员里不再有它', () => {
    const def = base();
    const target = def.groups.find((g) => def.groups.some((o) => o.include.includes(g.key)))!;
    const { definition, detachedFrom } = removeGroup(def, target.key);
    expect(detachedFrom.length).toBeGreaterThan(0);
    expect(definition.groups.some((g) => g.include.includes(target.key))).toBe(false);
  });

  it('指向它的规则改为 DIRECT，其余规则不动', () => {
    const def = base();
    const target = def.rules.find((r) => def.groups.some((g) => g.key === r.target))!.target;
    const pointing = def.rules.filter((r) => r.target === target).length;
    const { definition, retargetedRules } = removeGroup(def, target);

    expect(retargetedRules).toBe(pointing);
    def.rules.forEach((rule, i) => {
      expect(definition.rules[i]!.target).toBe(rule.target === target ? 'DIRECT' : rule.target);
    });
  });

  it('某个组唯一的成员被删时补上 DIRECT，不留空组', () => {
    const def: RuleProfileDefinition = {
      ...base(),
      groups: [
        { key: 'A', name: 'A', type: 'select', nodes: { mode: 'all' }, include: [], extra: [] },
        { key: 'B', name: 'B', type: 'select', nodes: { mode: 'none' }, include: ['A'], extra: [] },
      ],
      rules: [{ type: 'match', target: 'B' }],
    };
    const { definition, backfilled } = removeGroup(def, 'A');
    expect(backfilled).toEqual(['B']);
    expect(definition.groups[0]!.extra).toEqual(['DIRECT']);
    expect(errorsOf(definition)).toEqual([]);
  });
});

describe('renameGroupKey', () => {
  it('连带改掉成员引用和规则', () => {
    const def = base();
    const old = def.groups.find((g) => def.groups.some((o) => o.include.includes(g.key)))!.key;
    const next = renameGroupKey(def, old, 'RENAMED');

    expect(next.groups.some((g) => g.key === old)).toBe(false);
    expect(next.groups.some((g) => g.include.includes(old))).toBe(false);
    expect(next.rules.some((r) => r.target === old)).toBe(false);
    expect(errorsOf(next)).toEqual([]);
  });

  /*
   * 回归：以前每敲一个字就改一次 key。把 B 改成 A 的过程中一旦敲出 "A"，
   * 两个组 key 相同，下一个字会把 A 的规则也一并改走——数据悄悄串组。
   */
  it('撞上已有 key 时拒绝，而不是把别的组的引用一起改走', () => {
    const def = base();
    const [a, b] = def.groups;
    expect(() => renameGroupKey(def, b!.key, a!.key)).toThrow(/已经有/);
  });

  it('拒绝空 key、内置出口名、带空格逗号', () => {
    const def = base();
    const k = def.groups[0]!.key;
    expect(checkGroupKey(def, k, '  ')).toMatch(/不能为空/);
    expect(checkGroupKey(def, k, 'DIRECT')).toMatch(/内置出口/);
    expect(checkGroupKey(def, k, 'A B')).toMatch(/空格或逗号/);
    expect(checkGroupKey(def, k, 'A,B')).toMatch(/空格或逗号/);
    expect(checkGroupKey(def, k, k)).toBeNull();
  });
});

describe('nextGroupKey', () => {
  it('删过组之后不会撞号', () => {
    const def: RuleProfileDefinition = {
      ...base(),
      groups: ['GROUP1', 'GROUP3'].map((key) => ({
        key, name: key, type: 'select' as const, nodes: { mode: 'all' as const }, include: [], extra: [],
      })),
    };
    // 以前是 `GROUP${length + 1}` = GROUP3，和现有的撞了
    expect(nextGroupKey(def)).toBe('GROUP4');
  });
});

describe('wouldCreateCycle', () => {
  const def: RuleProfileDefinition = {
    ...base(),
    groups: [
      { key: 'A', name: 'A', type: 'select', nodes: { mode: 'all' }, include: ['B'], extra: [] },
      { key: 'B', name: 'B', type: 'select', nodes: { mode: 'all' }, include: ['C'], extra: [] },
      { key: 'C', name: 'C', type: 'select', nodes: { mode: 'all' }, include: [], extra: [] },
    ],
  };

  it('间接成环也能识别', () => {
    expect(wouldCreateCycle(def, 'C', 'A')).toBe(true); // C -> A -> B -> C
    expect(wouldCreateCycle(def, 'B', 'A')).toBe(true);
  });

  it('不成环的照常允许', () => {
    expect(wouldCreateCycle(def, 'A', 'C')).toBe(false);
    expect(wouldCreateCycle(def, 'C', 'C')).toBe(true); // 自己引用自己
  });
});
