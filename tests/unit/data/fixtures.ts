import type { LoadedAssets, RawWord } from '../../../src/data/assets';
import type { PhraseGroup, RareMeaningEntry } from '../../../src/domain';

export const raw3500: RawWord[] = [
  { w: 'abandon', pos: 'v.', m: '放弃；遗弃', us: 'əˈbændən', uk: 'əˈbænd(ə)n', ex: 'Never abandon hope.||永远不要放弃希望。', ph: 'with abandon=恣意地' },
  { w: 'ability', pos: 'n.', m: '能力；才能', us: 'əˈbɪləti', uk: 'əˈbɪləti', ex: 'She has the ability to succeed.||她有成功的能力。' },
  { w: 'absent', pos: 'adj.', m: '缺席的' },
  { w: 'absorb', pos: 'v.', m: '吸收', ex: 'Plants absorb water.||植物吸收水分。' },
  { w: 'child', pos: 'n.', m: '孩子', ex: 'The child is reading.||孩子正在读书。' },
  { w: 'adapt', pos: 'v.', m: '适应' },
];

export const rawCet4: RawWord[] = [
  { w: 'address', pos: 'n.', m: '地址', ex: 'What is your address?||你的地址是什么？' },
  { w: 'adopt', pos: 'v.', m: '采纳；收养' },
  { w: 'ban', pos: 'v.', m: '禁止' },
];

export const phraseGroups: PhraseGroup[] = [
  {
    head: 'turn',
    items: [
      { en: 'turn down', zh: '拒绝；调小', exEn: 'She ____ the invitation politely.', exZh: '她礼貌地拒绝了邀请。' },
      { en: 'turn up', zh: '出现；调大', exEn: 'He did not ____ until late.', exZh: '他很晚才出现。' },
      { en: 'turn off', zh: '关掉', exEn: 'Please ____ the lights.', exZh: '请关灯。' },
      { en: 'turn on', zh: '打开', exEn: '____ the radio, please.', exZh: '请打开收音机。' },
    ],
  },
  {
    head: 'take',
    items: [
      { en: 'take off', zh: '起飞；脱下', exEn: 'The plane will ____ soon.', exZh: '飞机很快起飞。' },
      { en: 'take up', zh: '开始从事；占用', exEn: 'She decided to ____ painting.', exZh: '她决定开始学画画。' },
      { en: 'take in', zh: '吸收；理解', exEn: 'It is hard to ____ so much information.', exZh: '很难吸收这么多信息。' },
      { en: 'take over', zh: '接管', exEn: 'He will ____ the company.', exZh: '他将接管这家公司。' },
    ],
  },
];

export const rareMeanings: RareMeaningEntry[] = [
  { word: 'address', common: 'n. 地址', rarePos: 'v.', rareZh: '演讲；处理，解决', rareWithPos: 'v. 演讲；处理，解决', exEn: 'The mayor will address the issue at the forum.', exZh: '市长将在论坛上解决这一问题。' },
  { word: 'abandon', common: 'v. 放弃', rarePos: 'n.', rareZh: '放纵；放任', rareWithPos: 'n. 放纵；放任', exEn: 'He danced with abandon.', exZh: '他尽情地跳舞。' },
  { word: 'absorb', common: 'v. 吸收', rarePos: 'v.', rareZh: '理解；使全神贯注', rareWithPos: 'v. 理解；使全神贯注', exEn: 'She was absorbed in the book.', exZh: '她全神贯注地看书。' },
];

export function makeAssets(): LoadedAssets {
  return {
    words3500: raw3500,
    wordsCet4: rawCet4,
    phraseGroups,
    rareMeanings,
    renames: { colour: 'color' },
    aboutText: '名称 = 单词练习\n版本 = 2.0.0-rc5\n',
    privacyMd: '# 隐私政策\n数据保存在本机。',
    licenseMd: '# GPLv3',
  };
}
