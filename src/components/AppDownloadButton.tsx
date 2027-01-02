/**
 * 首页顶部醒目的最新版 Android App 下载引导按钮（方案 A）。
 *
 * - 启动时自动静默拉取官方更新清单（Cloudflare Pages `v2/update.json`，含 CORS）；
 * - 拉取成功即实时展示最新版本号与直链 APK，失败或离线时优雅回退到内置最新稳定版直链；
 * - 模块级缓存单次请求，切页 / 切换标准与 Next 模式不会重复发请求。
 */

import { useEffect, useState } from 'react';
import { Icon } from './icons';

export interface AppReleaseInfo {
  versionName: string;
  url: string;
}

const UPDATE_MANIFEST_URL = 'https://worddrill-update.pages.dev/v2/update.json';
const FALLBACK_RELEASE: AppReleaseInfo = {
  versionName: '2.2.7',
  url: 'https://gitee.com/MTeaCase/worddrill/releases/download/v2.2.7/WordDrill-2.2.7.apk',
};

let cachedRelease: AppReleaseInfo | null = null;
let inflightPromise: Promise<AppReleaseInfo> | null = null;

function fetchLatestRelease(): Promise<AppReleaseInfo> {
  if (cachedRelease) return Promise.resolve(cachedRelease);
  if (inflightPromise) return inflightPromise;
  inflightPromise = fetch(UPDATE_MANIFEST_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return FALLBACK_RELEASE;
      const data = (await res.json()) as Partial<AppReleaseInfo>;
      if (
        typeof data.versionName === 'string' &&
        data.versionName.trim().length > 0 &&
        typeof data.url === 'string' &&
        /^https?:\/\//i.test(data.url.trim())
      ) {
        return {
          versionName: data.versionName.trim(),
          url: data.url.trim(),
        };
      }
      return FALLBACK_RELEASE;
    })
    .catch(() => FALLBACK_RELEASE)
    .then((info) => {
      cachedRelease = info;
      return info;
    });
  return inflightPromise;
}

export interface AppDownloadButtonProps {
  englishUi?: boolean;
  compact?: boolean;
}

export function AppDownloadButton({ englishUi = false, compact = false }: AppDownloadButtonProps) {
  const [release, setRelease] = useState<AppReleaseInfo>(() => cachedRelease ?? FALLBACK_RELEASE);

  useEffect(() => {
    let active = true;
    void fetchLatestRelease().then((info) => {
      if (active) setRelease(info);
    });
    return () => {
      active = false;
    };
  }, []);

  const label = englishUi
    ? compact
      ? 'Get App'
      : 'Download App'
    : compact
      ? '下载 App'
      : '下载最新版 App';
  const title = englishUi
    ? `Download WordDrill Android v${release.versionName} (offline TTS, home widgets & cloud sync)`
    : `下载 WordDrill 安卓最新版 v${release.versionName}（支持离线语音包、桌面小组件与云同步）`;

  return (
    <a
      className="app-dl-btn"
      href={release.url}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      aria-label={title}
    >
      <Icon name="cloudDownload" size={15} aria-hidden />
      <span>{label}</span>
      <span className="app-dl-btn__ver tabular">v{release.versionName}</span>
    </a>
  );
}
