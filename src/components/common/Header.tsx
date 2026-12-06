import React, { useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useLibrary } from '../../hooks/useLibrary';
import { useInstallPrompt } from '../../hooks/useInstallPrompt';
import { syncManager } from '../../core/storage/sync-manager';
import { showToast } from '../../core/business/share';
import {
  maybeNotifyQuoteOfDay,
  setQuoteReminder,
} from '../../core/business/quote-of-day';

export const Header: React.FC = () => {
  const { isAuthenticated, user, login, logout, isMock } = useAuth();
  const { exportBackup, books } = useLibrary();
  const { canShow, promptInstall } = useInstallPrompt();
  const [syncing, setSyncing] = useState(false);

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const ok = await syncManager.syncNow();
      if (ok) showToast('Biblioteca sincronizada com o Drive ✨');
    } finally {
      setSyncing(false);
    }
  };

  // Lembrete ativo? Entrega a citação do dia como notificação, 1x por dia.
  useEffect(() => {
    if (books.length) maybeNotifyQuoteOfDay(books).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [books.length > 0]);

  const handleWipeLocal = async () => {
    const ok = window.confirm(
      'Apagar TODOS os livros, histórico e dados salvos NESTE aparelho?\n\n' +
        (isAuthenticated
          ? 'Como você está conectada, a biblioteca será baixada do Google Drive em seguida.'
          : 'Você NÃO está conectada ao Drive — os dados serão perdidos de vez.\n\nIsso não pode ser desfeito.')
    );
    if (!ok) return;
    try {
      await syncManager.resetLocalData();
      if (isAuthenticated) {
        await syncManager.pullFromDriveQuietly({ notify: true });
        showToast('Dados locais limpos — biblioteca baixada do Drive ✨');
      } else {
        showToast('Dados locais apagados.');
      }
    } catch (e) {
      console.error('Falha ao limpar dados locais:', e);
      showToast('Não foi possível limpar os dados.');
    }
  };

  const handleReminder = async () => {
    if (!('Notification' in window)) {
      alert('Seu navegador não suporta notificações.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      await setQuoteReminder(true);
      alert(
        'Lembrete ativado! ✨\n\nTodo dia, ao abrir o app, você recebe uma citação do dia tirada das que você salvou.'
      );
    } else {
      alert('Permissão para notificações não foi concedida.');
    }
  };

  return (
    <header>
      <img className="logo" src={`${import.meta.env.BASE_URL}favicon-ghost.png`} alt="Minha Biblioteca" />
      <h1>
        Minha Biblioteca <small>estante · diário · avisos · {__BUILD_STAMP__}</small>
      </h1>
      <div className="actions">
        {canShow && (
          <button className="hbtn ghost" onClick={promptInstall} title="Instalar como app">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="7" y="2" width="10" height="20" rx="2" />
              <line x1="11" y1="18" x2="13" y2="18" />
            </svg>
            <span>Instalar</span>
          </button>
        )}

        {isAuthenticated && (
          <button
            className="hbtn ghost"
            onClick={handleSyncNow}
            disabled={syncing}
            title="Baixar e enviar a biblioteca pro Google Drive agora"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
            <span>{syncing ? 'Sincronizando…' : 'Sync'}</span>
          </button>
        )}

        <button
          className="hbtn ghost"
          onClick={exportBackup}
          title="Baixar backup JSON do Google Drive"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          <span>Backup</span>
        </button>

        <button className="hbtn ghost" onClick={handleReminder} title="Lembrete diário">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          <span>Lembrete</span>
        </button>

        <button
          className="hbtn ghost"
          onClick={handleWipeLocal}
          title="Apagar todos os dados locais deste aparelho"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          </svg>
          <span>Limpar</span>
        </button>

        <a
          className="hbtn coffee"
          href="https://buymeacoffee.com/deysilopes"
          target="_blank"
          rel="noopener noreferrer"
          title="Gostou do app? Me pague um café ☕"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
            <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
            <line x1="6" x2="6" y1="2" y2="4" />
            <line x1="10" x2="10" y1="2" y2="4" />
            <line x1="14" x2="14" y1="2" y2="4" />
          </svg>
          <span>Apoie ☕</span>
        </a>

        {isAuthenticated ? (
          <button
            className="hbtn"
            onClick={logout}
            title={`Conectado como ${user?.name || user?.email} (clique para sair)`}
            style={{ borderColor: 'var(--green)' }}
          >
            {user?.picture ? (
              <img
                src={user.picture}
                alt=""
                style={{ width: 18, height: 18, borderRadius: '50%' }}
              />
            ) : (
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: 'var(--green)',
                  display: 'inline-block',
                }}
              />
            )}
            <span>{isMock ? 'Dev (Drive)' : user?.name?.split(' ')[0] || 'Conectado'}</span>
          </button>
        ) : (
          <button
            className="hbtn"
            onClick={login}
            title="Conectar com Google Drive"
            style={{ background: 'var(--accent)', color: '#17100f', border: 'none' }}
          >
            <span>Conectar Drive</span>
          </button>
        )}
      </div>
    </header>
  );
};
