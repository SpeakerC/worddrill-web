import { useCallback, useEffect, useState } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { Button, PillBadge, Switch } from '../../components/ui';
import { Icon } from '../../components/icons';
import { setNotice } from '../../data/store';
import type {
  CloudSyncManager,
  CloudSyncUiState,
  SyncOutcome,
} from '../../data/sync/cloudSync';
import type { CloudSnapshot } from '../../data/sync/cloudSnapshot';
import type { CloudSyncMeta } from '../../data/sync/cloudSyncClient';
import { normalizeSyncCode } from '../../data/sync/syncCode';
import './cloudSync.css';

type ConfirmAction = 'pull' | 'push' | 'rollback' | 'unbind';

interface ChoiceState {
  code: string;
  meta: CloudSyncMeta;
  snapshot: CloudSnapshot;
}

export interface CloudSyncSheetProps {
  open: boolean;
  onClose: () => void;
  manager: CloudSyncManager;
  state: CloudSyncUiState;
  englishUi?: boolean;
}

function formatSyncTime(ts: number, en = false): string {
  if (!ts || ts <= 0) return en ? 'Never synced' : '尚未同步';
  const now = Date.now();
  const diff = Math.max(0, now - ts);
  if (diff < 60_000) return en ? 'Just now' : '刚刚';
  if (diff < 3_600_000) return en ? `${Math.floor(diff / 60_000)}m ago` : `${Math.floor(diff / 60_000)} 分钟前`;
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  const sameDay = new Date(now).toDateString() === d.toDateString();
  if (sameDay) return en ? `Today ${pad(d.getHours())}:${pad(d.getMinutes())}` : `今天 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function statusLabel(state: CloudSyncUiState, en = false): {
  text: string;
  tone: 'neutral' | 'brand' | 'mint' | 'warm' | 'wrong';
} {
  if (!state.isConfigured) return { text: en ? 'Not configured' : '未配置', tone: 'neutral' };
  if (state.status === 'SYNCING') return { text: en ? 'Syncing' : '同步中', tone: 'brand' };
  if (state.status === 'ERROR') return { text: en ? 'Error' : '同步异常', tone: 'wrong' };
  if (state.status === 'CONFLICT_RESOLVED') return { text: en ? 'Merged' : '已合并', tone: 'warm' };
  if (state.dirty) return { text: en ? 'Pending' : '待上传', tone: 'warm' };
  if (state.status === 'SUCCESS') return { text: en ? 'Synced' : '已同步', tone: 'mint' };
  return { text: en ? 'Linked' : '已绑定', tone: 'brand' };
}

export function CloudSyncSheet({ open, onClose, manager, state, englishUi: en = false }: CloudSyncSheetProps) {
  const t = (zh: string, eng: string) => (en ? eng : zh);
  const [codeInput, setCodeInput] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<ChoiceState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);
  const [advanced, setAdvanced] = useState(false);

  useEffect(() => {
    if (open) return;
    setError(null);
    setChoice(null);
    setConfirm(null);
    setBusy(null);
    setShowCode(false);
    setAdvanced(false);
  }, [open]);

  const handleOutcome = useCallback((outcome: SyncOutcome) => {
    if (outcome.kind === 'error') {
      setError(outcome.message);
      return;
    }
    if (outcome.kind === 'success') {
      setNotice(outcome.message);
      setConfirm(null);
      return;
    }
    if (outcome.kind === 'up_to_date') setNotice('已是最新进度，无需更新');
  }, []);

  const run = useCallback(
    async (label: string, fn: () => Promise<SyncOutcome>) => {
      if (busy) return;
      setBusy(label);
      setError(null);
      try {
        const outcome = await fn();
        handleOutcome(outcome);
      } catch (err) {
        setError(err instanceof Error && err.message ? err.message : '操作失败，请稍后重试');
      } finally {
        setBusy(null);
      }
    },
    [busy, handleOutcome],
  );

  const copyCode = useCallback(async () => {
    const code = state.syncCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setNotice('同步码已复制，请妥善保存');
    } catch {
      setNotice('复制失败，请手动长按或选中同步码复制');
    }
  }, [state.syncCode]);

  const pasteCode = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        setNotice('剪贴板暂无内容');
        return;
      }
      setCodeInput(text.trim().toUpperCase());
    } catch {
      setNotice('无法读取剪贴板，请手动粘贴同步码');
    }
  }, []);

  const handleCreate = useCallback(async () => {
    if (busy) return;
    setBusy('create');
    setError(null);
    try {
      const outcome = await manager.createNewSyncSpace();
      if (outcome.kind === 'error') {
        setError(outcome.message);
      } else {
        setShowCode(true);
        setNotice('已开启云同步并上传当前数据，请妥善保存同步码');
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : '创建同步空间失败');
    } finally {
      setBusy(null);
    }
  }, [busy, manager]);

  const handleProbe = useCallback(async () => {
    if (busy) return;
    setBusy('probe');
    setError(null);
    setChoice(null);
    try {
      const raw = codeInput.trim();
      if (!normalizeSyncCode(raw)) {
        setError('同步码格式不正确，请确认以 WD 开头且包含 20 位有效字符');
        return;
      }
      const probe = await manager.probeCode(raw);
      if (probe.kind === 'error') {
        setError(probe.message);
        return;
      }
      if (probe.kind === 'not_configured') {
        setError('云同步服务尚未配置');
        return;
      }
      if (probe.kind === 'needs_choice') {
        setChoice({
          code: normalizeSyncCode(raw)!,
          meta: probe.meta,
          snapshot: probe.snapshot,
        });
        return;
      }
      setBusy('bind');
      const outcome =
        probe.kind === 'ready_pull_remote'
          ? await manager.completeBindExisting(raw, {
              mergeWithLocal: false,
              probedMeta: probe.meta,
              probedSnapshot: probe.snapshot,
            })
          : await manager.completeBindExisting(raw, { mergeWithLocal: false });
      handleOutcome(outcome);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : '检查同步码失败');
    } finally {
      setBusy(null);
    }
  }, [busy, codeInput, handleOutcome, manager]);

  const handleChoice = useCallback(
    (mergeWithLocal: boolean) => {
      if (!choice || busy) return;
      void run(mergeWithLocal ? 'merge' : 'overwrite', () =>
        manager.completeBindExisting(choice.code, {
          mergeWithLocal,
          probedMeta: choice.meta,
          probedSnapshot: choice.snapshot,
        }),
      );
    },
    [busy, choice, manager, run],
  );

  const runConfirm = useCallback(() => {
    if (!confirm || busy) return;
    if (confirm === 'pull') {
      void run('pull', () => manager.overwriteLocalFromCloud());
    } else if (confirm === 'push') {
      void run('push', () => manager.overwriteCloudFromLocal());
    } else if (confirm === 'rollback') {
      void run('rollback', () => manager.rollbackCloudAndRestoreLocal());
    } else {
      setBusy('unbind');
      setError(null);
      void manager
        .unbind()
        .then(() => {
          setConfirm(null);
          setNotice(t('已解除云同步绑定', 'Unlinked sync code'));
        })
        .catch((err: unknown) => {
          setError(err instanceof Error && err.message ? err.message : t('解除绑定失败', 'Failed to unlink'));
        })
        .finally(() => setBusy(null));
    }
  }, [busy, confirm, en, manager, run]);

  const bound = Boolean(state.syncCode);
  const status = statusLabel(state, en);
  const errText = error ?? state.lastError;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t('云同步', 'Cloud Sync')}
      subtitle={t('基于 EdgeOne 强一致云存储 · Android 与 Web 跨端互通', 'Strongly consistent EdgeOne storage · Android & Web sync')}
      ariaLabel={t('云同步设置', 'Cloud sync settings')}
      maxWidth={560}
      footer={
        <Button variant="outline" block onClick={onClose}>
          {t('完成', 'Done')}
        </Button>
      }
    >
      <div className="cloud-sync" data-testid="cloud-sync-sheet">
        {errText ? (
          <div className="cloud-alert cloud-alert--error" role="alert">
            <Icon name="errorOutline" size={18} aria-hidden />
            <span>{errText}</span>
          </div>
        ) : null}

        {!bound ? (
          <>
            {choice ? (
              <section className="cloud-section" aria-label={t('选择首次同步方式', 'Choose initial sync mode')}>
                <h3 className="cloud-section__title">{t('检测到本机与云端均有学习记录', 'Both local & cloud have progress')}</h3>
                <p className="cloud-section__desc">
                  {t(
                    `云端版本 v${choice.meta.revision} · 更新于 ${formatSyncTime(choice.meta.updatedAt, false)}，请选择首次同步方式：`,
                    `Cloud revision v${choice.meta.revision} · updated ${formatSyncTime(choice.meta.updatedAt, true)}. Choose how to sync:`,
                  )}
                </p>
                <div className="cloud-choice">
                  <button
                    type="button"
                    className="cloud-choice__btn cloud-choice__btn--primary"
                    disabled={Boolean(busy)}
                    onClick={() => handleChoice(true)}
                  >
                    <span className="cloud-choice__title">
                      {busy === 'merge' ? t('合并中…', 'Merging…') : t('智能合并两边数据（推荐）', 'Smart Merge (Recommended)')}
                    </span>
                    <span className="cloud-choice__desc">
                      {t('保留本机与云端全部词库、错题、星标与打卡，冲突记录按最新时间合并', 'Keep books, mistakes, stars, and streaks from both sides.')}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="cloud-choice__btn"
                    disabled={Boolean(busy)}
                    onClick={() => handleChoice(false)}
                  >
                    <span className="cloud-choice__title">
                      {busy === 'overwrite' ? t('恢复中…', 'Restoring…') : t('以云端覆盖本地', 'Overwrite Local with Cloud')}
                    </span>
                    <span className="cloud-choice__desc">
                      {t(`丢弃本机当前学习进度，完整恢复至云端 v${choice.meta.revision}`, `Discard local progress and restore cloud v${choice.meta.revision}.`)}
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={Boolean(busy)}
                    onClick={() => setChoice(null)}
                  >
                    {t('返回', 'Back')}
                  </Button>
                </div>
              </section>
            ) : (
              <>
                <section className="cloud-section" aria-label={t('新设备首次开启', 'Create sync space')}>
                  <h3 className="cloud-section__title">{t('新设备首次开启', 'New Device Setup')}</h3>
                  <p className="cloud-section__desc">
                    {t(
                      '系统将自动生成一把高熵专属同步码，无需注册账号；之后在另一台手机或 Web 端粘贴同一把同步码即可跨端同步。',
                      'Generate a private high-entropy sync code with no account needed. Paste it on Android or another browser to sync.',
                    )}
                  </p>
                  <Button
                    block
                    icon="cloudUpload"
                    loading={busy === 'create'}
                    disabled={Boolean(busy)}
                    onClick={() => void handleCreate()}
                  >
                    {busy === 'create' ? t('正在创建并上传…', 'Creating & uploading…') : t('创建新同步空间', 'Create New Sync Space')}
                  </Button>
                </section>

                <section className="cloud-section" aria-label={t('绑定已有同步码', 'Link existing code')}>
                  <h3 className="cloud-section__title">{t('已有同步码', 'Link Existing Code')}</h3>
                  <div className="cloud-code-input">
                    <input
                      type="text"
                      inputMode="text"
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      className="cloud-input"
                      placeholder="WD-XXXX-XXXX-XXXX-XXXX-XXXX"
                      aria-label={t('同步码', 'Sync code')}
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleProbe();
                      }}
                    />
                    <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => void pasteCode()}>
                      {t('粘贴', 'Paste')}
                    </Button>
                  </div>
                  <p className="cloud-hint">
                    {t(
                      '同步码格式：WD 开头 + 5 组 4 位字符；在 Android「我的 → 云同步」或另一台 Web 设备上生成。',
                      'Format: WD followed by 5 groups of 4 chars from Android Mine → Cloud Sync or another browser.',
                    )}
                  </p>
                  <Button
                    block
                    variant="outline"
                    icon="cloudDownload"
                    loading={busy === 'probe' || busy === 'bind'}
                    disabled={Boolean(busy) || codeInput.trim().length === 0}
                    onClick={() => void handleProbe()}
                  >
                    {busy === 'probe' || busy === 'bind' ? t('正在检查云端数据…', 'Checking cloud…') : t('绑定已有同步码', 'Link Sync Code')}
                  </Button>
                </section>
              </>
            )}
            <p className="cloud-footnote">
              {t(
                '无账号同步码 · 跨设备同步词库、复习与学习偏好。同步码即云端访问凭证，请勿分享给他人。',
                'Account-free sync code · Keep books, progress & preferences aligned across devices. Do not share your code.',
              )}
            </p>
          </>
        ) : (
          <>
            <section className="cloud-section" aria-label={t('我的同步码', 'My Sync Code')}>
              <div className="cloud-code-card">
                <div className="cloud-code-card__label">{t('我的同步码', 'My Sync Code')}</div>
                <code className="cloud-code-card__value" data-testid="cloud-sync-code">
                  {showCode ? state.syncCode : state.maskedCode}
                </code>
                <div className="cloud-code-card__actions">
                  <Button variant="ghost" size="sm" onClick={() => setShowCode((v) => !v)}>
                    {showCode ? t('隐藏', 'Hide') : t('显示', 'Show')}
                  </Button>
                  <Button variant="ghost" size="sm" icon="save" onClick={() => void copyCode()}>
                    {t('复制', 'Copy')}
                  </Button>
                </div>
              </div>
              <p className="cloud-hint">
                {t('同步码即云端访问凭证，请勿分享给他人；在 Web 端或新手机输入即可同步。', 'Keep your sync code private. Enter it on Android or Web to sync.')}
              </p>
            </section>

            <section className="cloud-section cloud-status" aria-label={t('云同步状态', 'Sync Status')}>
              <div className="cloud-status__head">
                <PillBadge tone={status.tone} icon={state.status === 'ERROR' ? 'errorOutline' : 'cloudUpload'}>
                  {status.text}
                </PillBadge>
                <span className="cloud-status__time">
                  {state.lastSyncedAt > 0
                    ? `${t('上次同步：', 'Last sync: ')}${formatSyncTime(state.lastSyncedAt, en)}`
                    : t('尚未同步', 'Never synced')}
                </span>
              </div>
              {state.lastMessage && !errText ? (
                <p className="cloud-hint">{state.lastMessage}</p>
              ) : null}
              {state.dirty ? (
                <p className="cloud-hint cloud-hint--warn">
                  {t('本机有尚未上传的改动，将自动同步。', 'Unsynced local changes will upload automatically.')}
                </p>
              ) : null}
              <Button
                block
                icon="refresh"
                loading={busy === 'sync'}
                disabled={Boolean(busy)}
                onClick={() => void run('sync', () => manager.syncNow())}
              >
                {busy === 'sync'
                  ? t('正在同步…', 'Syncing…')
                  : state.dirty
                    ? t('立即同步（有待上传改动）', 'Sync Now (Pending changes)')
                    : t('立即同步', 'Sync Now')}
              </Button>
              <div className="cloud-switch-row">
                <div className="cloud-switch-row__body">
                  <span className="cloud-switch-row__title">{t('自动云同步', 'Auto Cloud Sync')}</span>
                  <span className="cloud-switch-row__desc">
                    {t('回到前台检查更新，练习结算与修改后自动推送', 'Check on focus and auto-push after sessions or edits')}
                  </span>
                </div>
                <Switch
                  checked={state.autoSyncEnabled}
                  onChange={(v) => manager.setAutoSyncEnabled(v)}
                  label={t('自动云同步', 'Auto Cloud Sync')}
                />
              </div>
            </section>

            <section className="cloud-section" aria-label={t('高级恢复与容灾操作', 'Advanced Recovery')}>
              <button
                type="button"
                className="cloud-advanced-toggle"
                aria-expanded={advanced}
                onClick={() => setAdvanced((v) => !v)}
              >
                <span>{t('高级恢复与容灾操作', 'Advanced Recovery')}</span>
                <Icon name="chevronRight" size={16} aria-hidden />
              </button>
              {advanced ? (
                <div className="cloud-advanced">
                  {confirm ? (
                    <div className="cloud-confirm" role="alertdialog" aria-label={t('确认操作', 'Confirm action')}>
                      <p className="cloud-confirm__text">
                        {confirm === 'pull'
                          ? t('本机尚未上传的学习进度、自建词库与设置改动将被替换为云端最新版本，确定继续吗？', 'Local unsynced changes will be replaced by the latest cloud snapshot. Continue?')
                          : confirm === 'push'
                            ? t('将强制使用本机当前快照替换云端最新数据（替换前云端会自动把旧版本留存到上一版历史快照）。', 'Replace cloud data with this device snapshot. The previous cloud version is kept as backup.')
                            : confirm === 'rollback'
                              ? t('将把云端恢复为上一次同步前的快照，并同步覆盖本机数据（当前版本也会互换为新的历史备份，支持再次撤销）。', 'Restore the previous cloud snapshot onto both cloud and local.')
                              : t('解绑前请确认你已备份同步码。解绑后本机停止自动云同步，本地学习记录与云端数据均会保留。', 'Make sure you saved your sync code. Local and cloud data remain intact after unlinking.')}
                      </p>
                      <div className="cloud-confirm__actions">
                        <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => setConfirm(null)}>
                          {t('取消', 'Cancel')}
                        </Button>
                        <Button
                          variant={confirm === 'unbind' ? 'outline' : 'primary'}
                          size="sm"
                          loading={Boolean(busy)}
                          onClick={() => runConfirm()}
                        >
                          {confirm === 'pull'
                            ? t('确认覆盖本地', 'Overwrite Local')
                            : confirm === 'push'
                              ? t('确认覆盖云端', 'Overwrite Cloud')
                              : confirm === 'rollback'
                                ? t('确认回滚恢复', 'Rollback Now')
                                : t('确认解绑', 'Unlink')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="cloud-adv-row"
                        disabled={Boolean(busy)}
                        onClick={() => setConfirm('pull')}
                      >
                        <span className="cloud-adv-row__title">{t('以云端覆盖本地', 'Overwrite Local from Cloud')}</span>
                        <span className="cloud-adv-row__desc">{t('丢弃本机未同步改动，完全恢复云端最新版本', 'Discard local changes and restore latest cloud version')}</span>
                      </button>
                      <button
                        type="button"
                        className="cloud-adv-row"
                        disabled={Boolean(busy)}
                        onClick={() => setConfirm('push')}
                      >
                        <span className="cloud-adv-row__title">{t('以本地覆盖云端', 'Overwrite Cloud from Local')}</span>
                        <span className="cloud-adv-row__desc">{t('强制用本机数据覆盖云端（原云端自动留存为历史备份）', 'Force-push local data (previous cloud version saved)')}</span>
                      </button>
                      <button
                        type="button"
                        className="cloud-adv-row"
                        disabled={Boolean(busy) || !state.hasPrev}
                        onClick={() => setConfirm('rollback')}
                      >
                        <span className="cloud-adv-row__title">{t('回滚至上一版云端快照', 'Rollback to Previous Snapshot')}</span>
                        <span className="cloud-adv-row__desc">
                          {state.hasPrev
                            ? t(`上一版于 ${formatSyncTime(state.prevUpdatedAt, false)} · 防误覆盖一键恢复`, `Previous snapshot: ${formatSyncTime(state.prevUpdatedAt, true)}`)
                            : t('暂无可回滚的历史快照（产生第 2 次同步后自动保留）', 'No previous snapshot yet')}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="cloud-adv-row cloud-adv-row--danger"
                        disabled={Boolean(busy)}
                        onClick={() => setConfirm('unbind')}
                      >
                        <span className="cloud-adv-row__title">{t('解除同步码绑定', 'Unlink Sync Code')}</span>
                        <span className="cloud-adv-row__desc">{t('仅退出当前设备的云同步，不删除本地或云端数据', 'Disconnect this device without deleting data')}</span>
                      </button>
                    </>
                  )}
                </div>
              ) : null}
            </section>
          </>
        )}
      </div>
    </BottomSheet>
  );
}

export default CloudSyncSheet;
