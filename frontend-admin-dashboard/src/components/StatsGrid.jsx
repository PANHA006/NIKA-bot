import React from 'react';
import { formatAmount } from '../utils/dashboardHelpers.js';

export default function StatsGrid({ stats }) {
  const cards = [
    { icon: '👥', color: 'indigo', label: 'Total Users', value: stats.totalUsers },
    { icon: '💎', color: 'amber', label: 'VIP Members', value: stats.vipSubscribers },
    { icon: '💰', color: 'emerald', label: 'Revenue', value: `$${formatAmount(stats.totalRevenue)}` },
    { icon: '⚡', color: 'sky', label: 'Active (24h)', value: stats.activeUsersToday },
    { icon: '📡', color: 'indigo', label: 'Channels', value: stats.totalChannels ?? 0 },
    { icon: '🎬', color: 'amber', label: 'Videos', value: stats.totalThumbnails ?? 0 },
  ];

  return (
    <section className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
      {cards.map((card) => (
        <div className="mat-card" key={card.label}>
          <div className="stat-card-inner">
            <div className={`stat-icon ${card.color}`}>{card.icon}</div>
            <div className="stat-info">
              <h3>{card.label}</h3>
              <p>{card.value}</p>
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}
