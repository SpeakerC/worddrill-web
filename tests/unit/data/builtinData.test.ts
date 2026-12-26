import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const readJson = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(resolve(ROOT, 'public/data', name), 'utf8')) as T;

interface RawWord {
  w: string;
  pos?: string;
  m: string;
  us?: string;
  uk?: string;
  ex?: string;
  ph?: string;
}

describe('内置词库 rc5 勘误（审计 F-10/F-15/F-16）', () => {
  const w3500 = readJson<RawWord[]>('words3500.json');
  const cet4 = readJson<RawWord[]>('words_cet4.json');
  const byWord = (list: RawWord[], word: string): RawWord | undefined => list.find((x) => x.w === word);

  it('词库规模与 Android rc5 一致（3846 / 4542，cigaret 已清理）', () => {
    expect(w3500).toHaveLength(3846);
    expect(cet4).toHaveLength(4542);
    expect(byWord(cet4, 'cigaret')).toBeUndefined();
    expect(byWord(cet4, 'cigarette')).toBeDefined();
  });

  it('已修正所有已核实的 P1 词条（错义 / 错词头 / 错词性 / 反转例句）', () => {
    expect(byWord(w3500, 'accuse')).toMatchObject({ pos: 'v.', m: '指责；控告' });
    expect(byWord(w3500, 'statue')).toMatchObject({ pos: 'n.', m: '塑像，雕像' });
    expect(byWord(w3500, 'acut')).toBeUndefined();
    expect(byWord(w3500, 'acute')).toMatchObject({ pos: 'adj.', m: '十分严重的,（病）急性的' });

    expect(byWord(w3500, 'abortion')).toMatchObject({ pos: 'n.', m: '人工流产，堕胎' });
    expect(byWord(w3500, 'diverse')).toMatchObject({ pos: 'adj.' });
    expect(byWord(w3500, 'fighter')).toMatchObject({ pos: 'n.', m: '战士；斗士' });
    expect(byWord(w3500, 'twentieth')).toMatchObject({ pos: 'num.', m: '第二十' });

    // 例句中英反转 / 双语皆中文已修正
    const gesture = byWord(cet4, 'gesture')!;
    const [gEn, gZh] = (gesture.ex ?? '').split('||');
    expect(gEn).toContain('Sarah made a menacing gesture');
    expect(gZh).toContain('萨拉');
    const honourable = byWord(cet4, 'honourable')!;
    const [hEn, hZh] = (honourable.ex ?? '').split('||');
    expect(hEn).toContain('long and honourable political career');
    expect(hZh).toContain('长期而光荣');
    expect(hEn).not.toBe(hZh);
  });

  it('词形映射 word_renames 覆盖 acut→acute 与 cigaret→cigarette', () => {
    const renames = readJson<Record<string, string>>('word_renames.json');
    expect(Object.keys(renames).length).toBe(40);
    expect(renames.acut).toBe('acute');
    expect(renames.cigaret).toBe('cigarette');
  });

  it('P2 数据清洗：词性前缀拆分、音标次重音、重复分号释义与括号配对', () => {
    // 四级词性空缺从 366 降到 20，且混入 m 的词性前缀已拆分
    const empty3500 = w3500.filter((x) => !(x.pos ?? '').trim());
    const emptyCet4 = cet4.filter((x) => !(x.pos ?? '').trim());
    expect(empty3500.length).toBeLessThanOrEqual(39);
    expect(emptyCet4.length).toBeLessThanOrEqual(20);
    expect(byWord(cet4, 'cherish')).toMatchObject({ pos: 'vt.', m: '珍爱； 怀有' });
    expect(byWord(cet4, 'cigar')).toMatchObject({ pos: 'n.', m: '雪茄烟' });

    // 音标次重音已用 ˌ；仅剩少量「, 」分隔的合法异读（如 absurd: əbˈsɚd, -ˈzɚd），不再是首字符逗号。
    for (const list of [w3500, cet4]) {
      for (const x of list) {
        for (const ipa of [x.us ?? '', x.uk ?? '']) {
          if (!ipa.includes(',')) continue;
          expect(ipa).toMatch(/^[^,]+,\s/);
          expect(ipa.startsWith(',')).toBe(false);
        }
      }
    }
    expect(w3500.filter((x) => (x.us ?? '').includes(',')).length + cet4.filter((x) => (x.us ?? '').includes(',')).length).toBeLessThanOrEqual(25);

    // 重复分号释义 / 末尾残留标点已清理
    expect(byWord(cet4, 'attack')?.m).toBe('攻击，进攻');
    expect(byWord(cet4, 'control')?.m).toBe('控制；克制');
    expect(byWord(cet4, 'fussy')?.m.endsWith('；')).toBe(false);
    expect(byWord(w3500, 'accessible')?.m).toBe('可到达的，可接受的，易相处的');
    expect(byWord(w3500, 'nursing')?.m).toBe('（职业性的）保育，护理');
  });

  it('题库 rc5 更新：词组 60 组（in the result → as a result of）、僻义 207 条（game/ring/sharp 词性）', () => {
    const groups = readJson<Array<{ head: string; items: Array<{ en: string; zh: string }> }>>('phrase_groups.json');
    expect(groups).toHaveLength(60);
    const resultGroup = groups.find((g) => g.head === 'result')!;
    expect(resultGroup.items.map((i) => i.en)).toContain('as a result of');
    expect(resultGroup.items.map((i) => i.en)).not.toContain('in the result');
    const callGroup = groups.find((g) => g.head === 'call')!;
    expect(callGroup.items[2]).toMatchObject({ en: 'call on', zh: '拜访（某人）；号召；点名（请……发言）' });

    const rare = readJson<Array<{ w: string; rarePos: string; rareZh: string }>>('rare_meanings.json');
    expect(rare).toHaveLength(207);
    expect(rare.find((r) => r.w === 'game')).toMatchObject({ rarePos: 'n./adj.' });
    expect(rare.find((r) => r.w === 'ring')).toMatchObject({ rarePos: 'v./n.' });
    expect(rare.find((r) => r.w === 'sharp')).toMatchObject({ rarePos: 'adv./adj.' });
  });

  it('P2 数据仍存在的问题规模已大幅收敛（记录基线，便于后续 v2.0.x）', () => {
    // 346 → 20 条空词性；其余数据瑕疵不再有 77 条重复分号 / 7 条尾标点。
    expect(cet4.filter((x) => !(x.pos ?? '').trim())).toHaveLength(20);
    expect(cet4.filter((x) => / 学习$/.test(x.m))).toHaveLength(0);
    // 所有词条均有非空词头与释义
    for (const x of [...w3500, ...cet4]) {
      expect(x.w.trim().length).toBeGreaterThan(0);
      expect(x.m.trim().length).toBeGreaterThan(0);
    }
  });
});
