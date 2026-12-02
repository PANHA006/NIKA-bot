import React, { useState, useEffect, useCallback, useRef } from 'react';
import LoginForm from './components/LoginForm.jsx';
import Sidebar from './components/Sidebar.jsx';
import DashboardPage from './components/DashboardPage.jsx';
import UsersTable from './components/UsersTable.jsx';
import UserForm from './components/UserForm.jsx';
import PaymentsTable from './components/PaymentsTable.jsx';
import BroadcastTab from './components/BroadcastTab.jsx';
import ChannelsPage from './components/ChannelsPage.jsx';
import ChannelModal from './components/ChannelModal.jsx';
import RecoveryTab from './components/RecoveryTab.jsx';
import ThumbnailsTab from './components/ThumbnailsTab.jsx';
import { apiFetch, clearStoredToken, getStoredToken } from './api.js';
import { buildPaginationQuery, getEndpointsForTab } from './utils/dashboardHelpers.js';

export default function App() {
  const [adminUser, setAdminUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [stats, setStats] = useState({
    totalUsers: 0,
    totalThumbnails: 0,
    activeUsersToday: 0,
    vipSubscribers: 0,
    bannedUsers: 0,
    totalChannels: 0,
    totalRevenue: 0,
    databaseStatus: 'Connecting...',
  });

  const [users, setUsers] = useState([]);
  const [usersPagination, setUsersPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [usersSearchInput, setUsersSearchInput] = useState('');
  const [usersSearch, setUsersSearch] = useState('');
  const [usersFilter, setUsersFilter] = useState('ALL');
  const [usersPage, setUsersPage] = useState(1);
  const [userModal, setUserModal] = useState({ open: false, mode: 'add', user: null });

  const [thumbnails, setThumbnails] = useState([]);
  const [thumbsSummary, setThumbsSummary] = useState({ totalVideos: 0, videosToday: 0 });
  const [thumbsPagination, setThumbsPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [thumbsSearchInput, setThumbsSearchInput] = useState('');
  const [thumbsSearch, setThumbsSearch] = useState('');
  const [thumbsPage, setThumbsPage] = useState(1);
  const [videoModal, setVideoModal] = useState({ open: false, mode: 'add', video: null });

  const [payments, setPayments] = useState([]);
  const [paymentsSummary, setPaymentsSummary] = useState({
    totalSuccess: 0,
    paymentsToday: 0,
    pendingToday: 0,
    failedToday: 0,
    totalRevenue: 0,
  });
  const [paymentsPagination, setPaymentsPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [paymentsSearchInput, setPaymentsSearchInput] = useState('');
  const [paymentsSearch, setPaymentsSearch] = useState('');
  const [paymentsStatus, setPaymentsStatus] = useState('ALL');
  const [paymentsPage, setPaymentsPage] = useState(1);

  const [broadcastLogs, setBroadcastLogs] = useState([]);
  const [adsSummary, setAdsSummary] = useState({
    totalCampaigns: 0,
    totalSent: 0,
    totalFailed: 0,
    campaignsToday: 0,
  });
  const [broadcastPagination, setBroadcastPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [adsSearchInput, setAdsSearchInput] = useState('');
  const [adsSearch, setAdsSearch] = useState('');
  const [adsTargetFilter, setAdsTargetFilter] = useState('ALL_GROUPS');
  const [broadcastPage, setBroadcastPage] = useState(1);
  const [sendAdsModalOpen, setSendAdsModalOpen] = useState(false);

  const [channels, setChannels] = useState([]);
  const [channelsSummary, setChannelsSummary] = useState({ totalChannels: 0, liveChannels: 0, bannedChannels: 0 });
  const [channelsSearchInput, setChannelsSearchInput] = useState('');
  const [channelsSearch, setChannelsSearch] = useState('');
  const [channelsStatusFilter, setChannelsStatusFilter] = useState('ALL');
  const [channelModal, setChannelModal] = useState({ open: false, mode: 'add', channel: null });
  const [recoveryModalOpen, setRecoveryModalOpen] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorBanner, setErrorBanner] = useState(null);
  const hasLoadedOnce = useRef(false);

  const handleUnauthorized = useCallback(() => {
    clearStoredToken();
    setAdminUser(null);
  }, []);

  const handleLogout = () => {
    clearStoredToken();
    setAdminUser(null);
  };

  const handleOpenAddUser = () => setUserModal({ open: true, mode: 'add', user: null });
  const handleOpenEditUser = (user) => setUserModal({ open: true, mode: 'edit', user });

  const handleCheckChannel = async (ch) => {
    try {
      const res = await apiFetch(`/api/channels/${ch.id}/check`, { method: 'POST' }, { onUnauthorized: handleUnauthorized });
      if (res.ok) {
        fetchData({ manual: true });
      }
    } catch {
      setErrorBanner('បរាជ័យក្នុងការពិនិត្យស្ថានភាព Channel');
    }
  };

  const handleSyncChannelVideos = async (ch) => {
    if (!window.confirm(`តើអ្នកចង់បង្ហោះវីដេអូចាស់ៗដែលខ្វះទាំងអស់ទៅ "${ch.name}" (${ch.role}) ជាជំហានៗមែនទេ?`)) return;
    try {
      const res = await apiFetch(`/api/channels/${ch.id}/sync-videos`, { method: 'POST' }, { onUnauthorized: handleUnauthorized });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setErrorBanner(null);
        window.alert(data.message || 'បានចាប់ផ្ដើមបង្ហោះវីដេអូទៅ Channel ជោគជ័យ');
        fetchData({ manual: true });
      } else {
        setErrorBanner(data?.error || 'បរាជ័យក្នុងការ Sync វីដេអូទៅ Channel');
      }
    } catch {
      setErrorBanner('បរាជ័យក្នុងការ Sync វីដេអូទៅ Channel');
    }
  };

  const handleDeleteChannel = async (ch) => {
    if (!window.confirm(`តើអ្នកពិតជាចង់លុប Channel "${ch.name}" (${ch.channelId}) មែនទេ?`)) return;
    try {
      const res = await apiFetch(`/api/channels/${ch.id}`, { method: 'DELETE' }, { onUnauthorized: handleUnauthorized });
      if (res.ok) {
        fetchData({ manual: true });
      }
    } catch {
      setErrorBanner('បរាជ័យក្នុងការលុប Channel');
    }
  };

  const handleDeleteUser = async (user) => {
    if (!window.confirm(`តើអ្នកពិតជាចង់លុប User "${user.name}" (${user.telegramId}) មែនទេ?`)) return;
    try {
      const res = await apiFetch(`/api/users/${user.id}`, { method: 'DELETE' }, { onUnauthorized: handleUnauthorized });
      if (res.ok) {
        fetchData({ manual: true });
      }
    } catch {
      setErrorBanner('បរាជ័យក្នុងការលុប User');
    }
  };

  useEffect(() => {
    const verifySession = async () => {
      const token = getStoredToken();
      if (!token) {
        setAuthChecking(false);
        return;
      }
      try {
        const res = await apiFetch('/api/auth/me', {}, { onUnauthorized: handleUnauthorized });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.success) {
          setAdminUser(data.user);
        } else {
          clearStoredToken();
        }
      } catch {
        // Keep login screen if session cannot be verified
      } finally {
        setAuthChecking(false);
      }
    };
    verifySession();
  }, [handleUnauthorized]);

  // Debounce search inputs (300ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setUsersSearch(usersSearchInput);
      setUsersPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [usersSearchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPaymentsSearch(paymentsSearchInput);
      setPaymentsPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [paymentsSearchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setThumbsSearch(thumbsSearchInput);
      setThumbsPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [thumbsSearchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAdsSearch(adsSearchInput);
      setBroadcastPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [adsSearchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setChannelsSearch(channelsSearchInput);
    }, 300);
    return () => clearTimeout(timer);
  }, [channelsSearchInput]);

  const fetchData = useCallback(async ({ manual = false } = {}) => {
    try {
      if (!hasLoadedOnce.current) {
        setInitialLoading(true);
      } else if (manual) {
        setIsRefreshing(true);
      }

      const authOpts = { onUnauthorized: handleUnauthorized };
      const targets = getEndpointsForTab(activeTab);

      const parseJson = async (url, label) => {
        const res = await apiFetch(url, {}, authOpts);
        if (!res.ok) {
          throw new Error(`${label} (HTTP ${res.status})`);
        }
        const json = await res.json();
        if (!json?.success) {
          throw new Error(json?.error || json?.message || `${label} failed`);
        }
        return json;
      };

      const requests = [];
      if (targets.includes('stats')) {
        requests.push(parseJson('/api/stats', 'Stats').then((json) => setStats(json.data)));
      }
      if (targets.includes('users')) {
        const qs = buildPaginationQuery({
          page: usersPage,
          limit: 20,
          search: usersSearch,
          filter: usersFilter,
        });
        requests.push(
          parseJson(`/api/users?${qs}`, 'Users').then((json) => {
            setUsers(json.data);
            if (json.pagination) setUsersPagination(json.pagination);
          })
        );
      }
      if (targets.includes('payments')) {
        const qs = buildPaginationQuery({
          page: paymentsPage,
          limit: 20,
          search: paymentsSearch,
          status: paymentsStatus,
        });
        requests.push(
          parseJson(`/api/payment/list?${qs}`, 'Payments').then((json) => {
            setPayments(json.data);
            if (json.pagination) setPaymentsPagination(json.pagination);
            if (json.summary) setPaymentsSummary(json.summary);
          })
        );
      }
      if (targets.includes('thumbnails')) {
        const qs = buildPaginationQuery({ page: thumbsPage, limit: 20, search: thumbsSearch });
        requests.push(
          parseJson(`/api/thumbnails?${qs}`, 'Thumbnails').then((json) => {
            setThumbnails(json.data);
            if (json.pagination) setThumbsPagination(json.pagination);
            if (json.summary) setThumbsSummary(json.summary);
          })
        );
      }
      if (targets.includes('broadcastLogs')) {
        const qs = buildPaginationQuery({
          page: broadcastPage,
          limit: 20,
          search: adsSearch,
          targetGroup: adsTargetFilter,
        });
        requests.push(
          parseJson(`/api/broadcast/logs?${qs}`, 'Broadcast Logs').then((json) => {
            setBroadcastLogs(json.data);
            if (json.pagination) setBroadcastPagination(json.pagination);
            if (json.summary) setAdsSummary(json.summary);
          })
        );
      }
      if (targets.includes('channels')) {
        const qs = buildPaginationQuery({
          page: 1,
          limit: 50,
          search: channelsSearch,
          status: channelsStatusFilter,
        });
        requests.push(
          parseJson(`/api/channels?${qs}`, 'Channels').then((json) => {
            setChannels(json.data);
            if (json.summary) setChannelsSummary(json.summary);
          })
        );
      }

      const results = await Promise.allSettled(requests);
      const failures = results.filter((r) => r.status === 'rejected').map((r) => r.reason?.message || 'API Error');

      if (failures.length > 0) {
        setErrorBanner(`មានបញ្ហាក្នុងការទាញទិន្នន័យ៖ ${failures[0]}`);
        setStats((prev) => (prev.databaseStatus === 'Connecting...' ? { ...prev, databaseStatus: 'Disconnected' } : prev));
      } else {
        setErrorBanner(null);
      }
      hasLoadedOnce.current = true;
    } catch (err) {
      setErrorBanner(err.message || 'មិនអាចភ្ជាប់ទៅកាន់ Server បានទេ');
      setStats((prev) => ({ ...prev, databaseStatus: 'Disconnected' }));
    } finally {
      setInitialLoading(false);
      setIsRefreshing(false);
    }
  }, [
    activeTab,
    handleUnauthorized,
    usersPage,
    usersSearch,
    usersFilter,
    paymentsPage,
    paymentsSearch,
    paymentsStatus,
    thumbsPage,
    thumbsSearch,
    broadcastPage,
    adsSearch,
    adsTargetFilter,
    channelsSearch,
    channelsStatusFilter,
  ]);

  useEffect(() => {
    if (!adminUser) return undefined;
    fetchData();

    const interval = setInterval(() => {
      if (!document.hidden) {
        fetchData();
      }
    }, 10000);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        fetchData();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [adminUser, fetchData]);

  if (authChecking) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-app)', color: 'var(--text-secondary)', fontWeight: 600 }}>
        កំពុងផ្ទៀងផ្ទាត់សិទ្ធិចូលប្រើប្រាស់...
      </div>
    );
  }

  if (!adminUser) {
    return <LoginForm onLoginSuccess={(user) => setAdminUser(user)} />;
  }

  return (
    <div className="dashboard-container">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        usersCount={stats.totalUsers || usersPagination.total}
        thumbnailsCount={stats.totalThumbnails || thumbsPagination.total}
        databaseStatus={stats.databaseStatus}
      />

      <main className="main-content">
        <header className="header">
          <div>
            <h1>ផ្ទាំងគ្រប់គ្រង Telegram Bot & VIP System</h1>
            <p>ប្រព័ន្ធគ្រប់គ្រងការទូទាត់ KHQR ($1/mo, $5/Lifetime), Ads Broadcast និង Channel Protection</p>
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <button className="mat-btn mat-btn-primary" onClick={() => fetchData({ manual: true })} disabled={isRefreshing}>
              <span>🔄</span>
              <span>{isRefreshing ? 'កំពុង Refresh...' : 'Refresh ទិន្នន័យ'}</span>
            </button>
            <button
              className="mat-btn"
              onClick={handleLogout}
              title={`ចាកចេញ (${adminUser.username})`}
              style={{
                backgroundColor: '#fee2e2',
                color: '#b91c1c',
                border: '1px solid #fecaca',
              }}
            >
              <span>🚪</span>
              <span>ចាកចេញ</span>
            </button>
          </div>
        </header>

        <div className="content-body">
          {errorBanner && (
            <div
              role="alert"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                padding: '12px 16px',
                borderRadius: '10px',
                marginBottom: '20px',
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#991b1b',
                fontSize: '14px',
                fontWeight: 600,
              }}
            >
              <span>⚠️ {errorBanner}</span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="mat-btn"
                  onClick={() => fetchData({ manual: true })}
                  style={{ padding: '6px 12px', backgroundColor: '#fff', border: '1px solid #fca5a5', color: '#991b1b' }}
                >
                  សាកល្បងម្ដងទៀត
                </button>
                <button
                  type="button"
                  className="mat-btn"
                  onClick={() => setErrorBanner(null)}
                  style={{ padding: '6px 10px', backgroundColor: 'transparent', color: '#991b1b' }}
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* 1. Dashboard Management */}
          {activeTab === 'dashboard' && (
            <DashboardPage
              stats={stats}
              users={users}
              payments={payments}
              paymentsSummary={paymentsSummary}
              onNavigate={(tab) => {
                if (tab === 'ads-send') {
                  setActiveTab('ads-logs');
                  setSendAdsModalOpen(true);
                } else if (tab === 'channels-recovery') {
                  setActiveTab('channels');
                  setRecoveryModalOpen(true);
                } else if (tab === 'videos-add') {
                  setActiveTab('videos');
                  setVideoModal({ open: true, mode: 'add', video: null });
                } else {
                  setActiveTab(tab);
                }
              }}
              onAddUser={handleOpenAddUser}
            />
          )}

          {/* 2. Users Management */}
          {activeTab === 'users' && (
            <UsersTable
              users={users}
              stats={stats}
              showSummary={true}
              pagination={usersPagination}
              searchInput={usersSearchInput}
              onSearchChange={setUsersSearchInput}
              userFilter={usersFilter}
              onUserFilterChange={(val) => {
                setUsersFilter(val);
                setUsersPage(1);
              }}
              onPageChange={setUsersPage}
              onAddUser={handleOpenAddUser}
              onEditUser={handleOpenEditUser}
              onDeleteUser={handleDeleteUser}
              initialLoading={initialLoading}
            />
          )}

          {/* 3. Payment Management */}
          {activeTab === 'payments' && (
            <PaymentsTable
              payments={payments}
              summary={paymentsSummary}
              showSummary={true}
              pagination={paymentsPagination}
              searchInput={paymentsSearchInput}
              onSearchChange={setPaymentsSearchInput}
              statusFilter={paymentsStatus}
              onStatusFilterChange={(val) => {
                setPaymentsStatus(val);
                setPaymentsPage(1);
              }}
              onPageChange={setPaymentsPage}
              initialLoading={initialLoading}
            />
          )}

          {/* 4. Ads Management */}
          {activeTab === 'ads-logs' && (
            <BroadcastTab
              broadcastLogs={broadcastLogs}
              summary={adsSummary}
              pagination={broadcastPagination}
              searchInput={adsSearchInput}
              onSearchChange={setAdsSearchInput}
              targetFilter={adsTargetFilter}
              onTargetFilterChange={(val) => {
                setAdsTargetFilter(val);
                setBroadcastPage(1);
              }}
              onPageChange={setBroadcastPage}
              isSendModalOpen={sendAdsModalOpen}
              onOpenSendModal={() => setSendAdsModalOpen(true)}
              onCloseSendModal={() => setSendAdsModalOpen(false)}
              initialLoading={initialLoading}
              onUnauthorized={handleUnauthorized}
              onSent={() => fetchData({ manual: true })}
            />
          )}

          {/* 5. Channel Management */}
          {activeTab === 'channels' && (
            <ChannelsPage
              channels={channels}
              summary={channelsSummary}
              searchInput={channelsSearchInput}
              onSearchChange={setChannelsSearchInput}
              statusFilter={channelsStatusFilter}
              onStatusFilterChange={setChannelsStatusFilter}
              onAddChannel={() => setChannelModal({ open: true, mode: 'add', channel: null })}
              onEditChannel={(ch) => setChannelModal({ open: true, mode: 'edit', channel: ch })}
              onCheckChannel={handleCheckChannel}
              onSyncChannelVideos={handleSyncChannelVideos}
              onDeleteChannel={handleDeleteChannel}
              onOpenRecovery={() => setRecoveryModalOpen(true)}
            />
          )}

          {/* 6. Video Management */}
          {activeTab === 'videos' && (
            <ThumbnailsTab
              thumbnails={thumbnails}
              summary={thumbsSummary}
              pagination={thumbsPagination}
              searchInput={thumbsSearchInput}
              onSearchChange={setThumbsSearchInput}
              onPageChange={setThumbsPage}
              modalState={videoModal}
              onOpenAddModal={() => setVideoModal({ open: true, mode: 'add', video: null })}
              onOpenEditModal={(video) => setVideoModal({ open: true, mode: 'edit', video })}
              onCloseModal={() => setVideoModal({ open: false, mode: 'add', video: null })}
              initialLoading={initialLoading}
              onUnauthorized={handleUnauthorized}
              onCreated={() => fetchData({ manual: true })}
            />
          )}
        </div>
      </main>

      <UserForm
        isOpen={userModal.open}
        mode={userModal.mode}
        selectedUser={userModal.user}
        onClose={() => setUserModal({ open: false, mode: 'add', user: null })}
        onUnauthorized={handleUnauthorized}
        onSaved={() => fetchData({ manual: true })}
      />

      <ChannelModal
        isOpen={channelModal.open}
        mode={channelModal.mode}
        selectedChannel={channelModal.channel}
        onClose={() => setChannelModal({ open: false, mode: 'add', channel: null })}
        onUnauthorized={handleUnauthorized}
        onSaved={() => fetchData({ manual: true })}
      />

      <RecoveryTab
        isOpen={recoveryModalOpen}
        channels={channels}
        onClose={() => setRecoveryModalOpen(false)}
        onUnauthorized={handleUnauthorized}
        onRecovered={() => fetchData({ manual: true })}
      />
    </div>
  );
}
