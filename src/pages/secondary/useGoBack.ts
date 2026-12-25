import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * 二级页面返回：优先回退浏览器历史（保持来源页状态），
 * 若当前是直接打开/刷新进入（history state 为 default），则回退到指定一级页面。
 */
export function useGoBack(fallback: string): () => void {
  const navigate = useNavigate();
  const location = useLocation();
  return useCallback(() => {
    const hasInAppHistory = location.key !== 'default' && window.history.length > 1;
    if (hasInAppHistory) navigate(-1);
    else navigate(fallback, { replace: true });
  }, [fallback, location.key, navigate]);
}