import { Link } from 'react-router-dom';
import { Button, GlassCard } from '../components/ui';
import { Icon } from '../components/icons';

export default function NotFoundPage() {
  return (
    <main className="page">
      <div className="page-inner page-inner--narrow" style={{ display: 'grid', placeItems: 'center', minHeight: '70dvh' }}>
        <GlassCard padded style={{ maxWidth: 460, textAlign: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
            <span className="empty-state__icon">
              <Icon name="helpOutline" size={26} aria-hidden />
            </span>
            <h1 style={{ fontSize: 22, fontWeight: 800 }}>这个页面走丢了</h1>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
              你访问的地址不存在，或者链接已经失效。词库与学习进度都安全地保存在本机。
            </p>
            <Link to="/practice" style={{ textDecoration: 'none' }}>
              <Button icon="arrowBack">回到练习首页</Button>
            </Link>
          </div>
        </GlassCard>
      </div>
    </main>
  );
}