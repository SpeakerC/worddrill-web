import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const ICON_DIR = join(process.cwd(), 'design', 'WordDrill-v2-DesignSystem', 'icons');
const OUT = join(process.cwd(), 'src', 'components', 'icons.tsx');
const SKIP = new Set(['ic_logo.xml', 'ic_launcher_background.xml', 'ic_launcher_foreground.xml', 'ic_launcher_monochrome.xml', 'ic_check_badge.xml']);

function attr(xml, name) {
  const m = xml.match(new RegExp(`android:${name}="([^"]*)"`));
  return m ? m[1] : undefined;
}

function decode(s) {
  return s
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'");
}

function pathToJsx(xml) {
  const data = attr(xml, 'pathData');
  if (!data) return '';
  const fill = attr(xml, 'fillColor');
  const stroke = attr(xml, 'strokeColor');
  const strokeWidth = attr(xml, 'strokeWidth');
  const strokeCap = attr(xml, 'strokeLineCap');
  const strokeJoin = attr(xml, 'strokeLineJoin');
  const fillType = attr(xml, 'fillType');
  const parts = [`d="${escapeAttr(data)}"`];
  const isTintable = (v) => v === undefined || v === '#FF000000' || v === '#FFFFFF' || v === '@android:color/white' || v === '#00000000';
  if (fill && fill !== '#00000000') {
    parts.push(`fill={${isTintable(fill) ? "'currentColor'" : JSON.stringify(fill)}}`);
  }
  if (!fill && !stroke) parts.push('fill="currentColor"');
  if (stroke) {
    parts.push(`stroke={${isTintable(stroke) ? "'currentColor'" : JSON.stringify(stroke)}}`);
    if (strokeWidth) parts.push(`strokeWidth="${escapeAttr(strokeWidth)}"`);
    if (strokeCap) parts.push(`strokeLinecap="${escapeAttr(strokeCap)}"`);
    if (strokeJoin) parts.push(`strokeLinejoin="${escapeAttr(strokeJoin)}"`);
  }
  if (fillType === 'evenOdd') parts.push('fillRule="evenodd"');
  return `<path ${parts.join(' ')} />`;
}

function escapeAttr(s) {
  return s.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}

function groupTransform(xml) {
  const pivotX = Number(attr(xml, 'pivotX') ?? 0);
  const pivotY = Number(attr(xml, 'pivotY') ?? 0);
  const rotation = Number(attr(xml, 'rotation') ?? 0);
  const scaleX = Number(attr(xml, 'scaleX') ?? 1);
  const scaleY = Number(attr(xml, 'scaleY') ?? 1);
  const tx = Number(attr(xml, 'translateX') ?? 0);
  const ty = Number(attr(xml, 'translateY') ?? 0);
  const transforms = [];
  if (tx || ty) transforms.push(`translate(${tx} ${ty})`);
  if (rotation) transforms.push(`rotate(${rotation} ${pivotX} ${pivotY})`);
  if (scaleX !== 1 || scaleY !== 1) transforms.push(`translate(${pivotX} ${pivotY}) scale(${scaleX} ${scaleY}) translate(${-pivotX} ${-pivotY})`);
  return transforms.join(' ');
}

function convert(name, raw) {
  const viewportW = attr(raw, 'viewportWidth') ?? '24';
  const viewportH = attr(raw, 'viewportHeight') ?? '24';
  const content = [];
  // top-level <path ... /> (not inside group)
  const groupRe = /<group\b[^>]*>([\s\S]*?)<\/group>/g;
  let rest = raw;
  let gm;
  while ((gm = groupRe.exec(raw))) {
    const groupOpen = gm[0].slice(0, gm[0].indexOf('>') + 1);
    const transform = groupTransform(groupOpen);
    const inner = [];
    const pathRe = /<path\b[^>]*\/>/g;
    let pm;
    while ((pm = pathRe.exec(gm[1]))) inner.push(pathToJsx(pm[0]));
    if (inner.length) {
      content.push(transform ? `<g transform="${transform}">${inner.join('')}</g>` : inner.join(''));
    }
    rest = rest.replace(gm[0], '');
  }
  const pathRe = /<path\b[^>]*\/>/g;
  let pm;
  while ((pm = pathRe.exec(rest))) content.push(pathToJsx(pm[0]));

  const compName = name
    .replace(/^ic_/, '')
    .replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
  const safeName = RESERVED.has(compName) ? `${compName}Icon` : compName;
  return { compName: safeName, viewportW, viewportH, content: content.join('') };
}

const RESERVED = new Set([
  'delete', 'default', 'class', 'function', 'var', 'let', 'const', 'return', 'new', 'switch',
  'case', 'break', 'continue', 'do', 'else', 'for', 'if', 'in', 'instanceof', 'typeof', 'void',
  'while', 'with', 'yield', 'await', 'async', 'this', 'super', 'import', 'export', 'from', 'as',
]);

const files = readdirSync(ICON_DIR).filter((f) => f.endsWith('.xml') && !SKIP.has(f)).sort();
const entries = files.map((file) => {
  const raw = readFileSync(join(ICON_DIR, file), 'utf8');
  return { file, ...convert(basename(file, '.xml'), raw) };
});

const manual = `
  // 品牌 Logo：渐变圆角方块 + 叠放练习卡 + 金色掌握徽章
  logo: (props: IconProps) => (
    <svg {...baseProps(props)} viewBox="0 0 108 108" aria-hidden={props['aria-hidden'] ?? true}>
      <defs>
        <linearGradient id="wd-logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4A63E4" />
          <stop offset="1" stopColor="#2A3A96" />
        </linearGradient>
      </defs>
      <path d="M24,0 h60 a24,24 0 0 1 24,24 v60 a24,24 0 0 1 -24,24 h-60 a24,24 0 0 1 -24,-24 v-60 a24,24 0 0 1 24,-24 z" fill="url(#wd-logo-bg)" />
      <g transform="rotate(8 54 54)">
        <path d="M42,33 h22 a8,8 0 0 1 8,8 v13 a8,8 0 0 1 -8,8 h-22 a8,8 0 0 1 -8,-8 v-13 a8,8 0 0 1 8,-8 z" fill="#73FFFFFF" />
        <path d="M38,40 h32 a8,8 0 0 1 8,8 v14 a8,8 0 0 1 -8,8 h-32 a8,8 0 0 1 -8,-8 v-14 a8,8 0 0 1 8,-8 z" fill="#FFFFFF" />
        <path d="M38,51 L58,51" fill="none" stroke="#3F5BD9" strokeLinecap="round" strokeWidth="3.6" />
        <path d="M38,59 L52,59" fill="none" stroke="#3F5BD9" strokeLinecap="round" strokeWidth="3.6" />
        <path d="M67,54 a9,9 0 1 1 0,18 a9,9 0 1 1 0,-18 z" fill="#F2A03D" />
        <path d="M61.5,63 L64.6,66.1 L70.4,60.2" fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.2" />
      </g>
    </svg>
  ),
  // 弹层功能点小圆勾：品牌圆底 + 表面色对勾
  checkBadge: (props: IconProps) => (
    <svg {...baseProps(props)} viewBox="0 0 24 24" aria-hidden={props['aria-hidden'] ?? true}>
      <circle cx="12" cy="12" r="9" fill="var(--brand, #2846A8)" />
      <path d="M8.2,12.3L10.7,14.8L15.9,9.4" fill="none" stroke="var(--surface, #ffffff)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.9" />
    </svg>
  ),
`;

const out = `/* 自动生成：由 design-system/icons 的 Android VectorDrawable 转换而来。
 * 运行 npm run icons 重新生成（保留手动维护的 logo / checkBadge）。
 */
import type { SVGProps, ReactElement } from 'react';

export type IconProps = Omit<SVGProps<SVGSVGElement>, 'name'> & {
  size?: number | string;
};

function baseProps({ size = 24, ...rest }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    focusable: false,
    ...rest,
  } as SVGProps<SVGSVGElement>;
}

${entries
  .map(
    (e) => `// ${e.file}
const ${e.compName} = (props: IconProps) => (
  <svg {...baseProps(props)} viewBox="0 0 ${e.viewportW} ${e.viewportH}" aria-hidden={props['aria-hidden'] ?? true}>
    ${e.content}
  </svg>
);`,
  )
  .join('\n\n')}

export const Icons = {
${entries.map((e) => `  ${e.compName},`).join('\n')}
${manual}
} as const;

export type IconName = keyof typeof Icons;

export function Icon({ name, ...props }: { name: IconName } & IconProps): ReactElement {
  const Component = Icons[name];
  return <Component {...props} />;
}
`;

mkdirSync(join(process.cwd(), 'src', 'components'), { recursive: true });
writeFileSync(OUT, out, 'utf8');
console.log(`Generated ${entries.length + 2} icons -> ${OUT}`);
