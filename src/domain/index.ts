/**
 * WordDrill Web 领域层统一出口（barrel）。
 *
 * 纯函数/纯类，不依赖 DOM、IndexedDB、网络或 Node API；可同时在浏览器与 Vitest 中使用。
 * 命名与 Android handoff 的 domain 层一一对应；类型契约见 `docs/architecture.md` §3。
 */

export * from './models';
export * from './dates';
export * from './streak';
export * from './scheduler';
export * from './text';
export * from './confusable';
export * from './quizEngine';
export * from './wordForms';
export * from './queue';
export * from './specialPractice';
export * from './markdown';
export * from './achievements';
export * from './next/nextModels';
export * from './next/nextCatalog';
export * from './next/nextStudyEngine';
