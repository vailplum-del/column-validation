import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { Timestamp } from 'firebase/firestore';
import {
  buildGuestUrl,
  createInviteLink,
  deleteInviteLink,
  fetchContactSettings,
  InviteLinkRecord,
  listInviteLinks,
  saveContactSettings,
  setInviteLinkStatus,
} from '../services/links';

interface AdminPanelProps {
  onNotify: (msg: string) => void;
  onContactNoteSaved: (note: string) => void;
}

function formatDateTime(ts: Timestamp | null): string {
  if (!ts) return '—';
  return ts.toDate().toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateOnly(ts: Timestamp | null): string {
  if (!ts) return '—';
  return ts.toDate().toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function AdminPanel({ onNotify, onContactNoteSaved }: AdminPanelProps) {
  const [links, setLinks] = useState<InviteLinkRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newLabel, setNewLabel] = useState('');
  const [creating, setCreating] = useState(false);

  const [contactNote, setContactNote] = useState('');
  const [savingContact, setSavingContact] = useState(false);

  const [search, setSearch] = useState('');
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [linkList, settings] = await Promise.all([
        listInviteLinks(),
        fetchContactSettings(),
      ]);
      setLinks(linkList);
      setContactNote(settings.contactNote);
    } catch {
      setError(
        'Не удалось загрузить список выделенных ссылок. Проверьте права владельца и подключение к сети.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let revokedCount = 0;
    let totalUses = 0;
    links.forEach((l) => {
      if (l.status === 'revoked') revokedCount++;
      else activeCount++;
      totalUses += l.usesCount;
    });
    return {
      total: links.length,
      activeCount,
      revokedCount,
      totalUses,
    };
  }, [links]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return links;
    return links.filter(
      (l) =>
        l.label.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q)
    );
  }, [links, search]);

  const copyAccessKey = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      onNotify(`Ключ активации скопирован: ${code}`);
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      onNotify(`Скопируйте ключ вручную: ${code}`);
    }
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    if (!label) {
      onNotify('Укажите, кому выдаётся ключ (например: Иван Петров).');
      return;
    }
    setCreating(true);
    try {
      const created = await createInviteLink(label);
      setLinks((prev) => [created, ...prev]);
      setNewLabel('');
      await copyAccessKey(created.code);
    } catch {
      onNotify('Не удалось сформировать ключ активации.');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingContact(true);
    try {
      await saveContactSettings(contactNote);
      onContactNoteSaved(contactNote.trim());
      onNotify('Контакт для запроса ссылки сохранён.');
    } catch {
      onNotify('Не удалось сохранить контакт.');
    } finally {
      setSavingContact(false);
    }
  };

  const handleToggleStatus = async (item: InviteLinkRecord) => {
    const nextStatus = item.status === 'revoked' ? 'active' : 'revoked';
    setBusyCode(item.code);
    try {
      await setInviteLinkStatus(item.code, nextStatus);
      setLinks((prev) =>
        prev.map((l) =>
          l.code === item.code ? { ...l, status: nextStatus } : l
        )
      );
      onNotify(
        nextStatus === 'revoked'
          ? `Ссылка «${item.label}» отозвана.`
          : `Ссылка «${item.label}» снова активна.`
      );
    } catch {
      onNotify('Не удалось изменить статус ссылки.');
    } finally {
      setBusyCode(null);
    }
  };

  const handleDelete = async (item: InviteLinkRecord) => {
    setBusyCode(item.code);
    try {
      await deleteInviteLink(item.code);
      setLinks((prev) => prev.filter((l) => l.code !== item.code));
      setConfirmDeleteCode(null);
      onNotify(`Ссылка «${item.label}» удалена.`);
    } catch {
      onNotify('Не удалось удалить ссылку.');
    } finally {
      setBusyCode(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1160px] px-6 py-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Пригласительная ссылка и ключи активации
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Пригласительная ссылка открывает сервис без прав на проверку. Сама проверка координат активируется только ключом, который вы выдаёте после подтверждения.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const guestUrl = buildGuestUrl();
              try {
                await navigator.clipboard.writeText(guestUrl);
                setCopiedCode('__guest__');
                onNotify('Пригласительная ссылка (без права проверки) скопирована.');
                window.setTimeout(() => setCopiedCode(null), 2000);
              } catch {
                onNotify(`Скопируйте ссылку: ${guestUrl}`);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-medium text-teal-900 hover:bg-teal-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            {copiedCode === '__guest__' ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            Пригласительная ссылка
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Обновить
          </button>
        </div>
      </div>

      {/* KPI strip */}
      <div className="mt-6 grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4">
          <div className="text-xs text-slate-500">Всего ключей</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
            {stats.total}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Активные</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-700">
            {stats.activeCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Отозваны</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-red-700">
            {stats.revokedCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Использований</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-teal-700">
            {stats.totalUses}
          </div>
        </div>
      </div>

      {/* Create link + public contact note */}
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <form
          onSubmit={handleCreateLink}
          className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Link2 className="h-4 w-4 text-teal-700" />
            Выдать ключ активации (после подтверждения)
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              maxLength={80}
              placeholder="Кому (например: Иван Петров, бригада №2)"
              className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={creating || !newLabel.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45"
            >
              {creating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Создать ключ
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            После создания ключ автоматически скопируется в буфер обмена. Отправьте его гостю — регистрация не требуется.
          </p>
        </form>

        <form
          onSubmit={handleSaveContact}
          className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-slate-900">
            Как с вами связаться за ссылкой (показывается посетителям)
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={contactNote}
              onChange={(e) => setContactNote(e.target.value)}
              maxLength={160}
              placeholder="Например: напишите в Telegram @username или позвоните в отдел"
              className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingContact}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {savingContact && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Сохранить
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Этот текст увидят пользователи, когда нажмут загрузку, правку или экспорт без выделенной ссылки.
          </p>
        </form>
      </div>

      {/* Search bar */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по получателю или коду"
            className="w-64 rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
          />
        </div>
        <span className="text-xs text-slate-500 tabular-nums">
          Показано: {filtered.length} из {links.length}
        </span>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Links table */}
      <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Загрузка выделенных ссылок…
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            Выделенных ссылок пока нет. Создайте первую выше, чтобы отправить коллегам.
          </div>
        ) : (
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 pl-4 pr-3">Получатель</th>
                <th className="py-2.5 px-3">Код</th>
                <th className="py-2.5 px-3">Статус</th>
                <th className="py-2.5 px-3 text-right">Использований</th>
                <th className="py-2.5 px-3">Создана</th>
                <th className="py-2.5 px-3">Последнее открытие</th>
                <th className="py-2.5 pl-3 pr-4 text-right">Управление</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((item) => {
                const isBusy = busyCode === item.code;
                const isCopied = copiedCode === item.code;
                return (
                  <tr
                    key={item.code}
                    className={`h-12 ${
                      item.status === 'revoked' ? 'bg-red-50/40' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="pl-4 pr-3 font-semibold text-slate-900">
                      {item.label}
                    </td>
                    <td className="px-3 font-mono text-[11px] text-slate-600">
                      {item.code}
                    </td>
                    <td
                      className={`px-3 font-medium ${
                        item.status === 'revoked' ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {item.status === 'revoked' ? 'Отозвана' : 'Активна'}
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-slate-800">
                      {item.usesCount}
                    </td>
                    <td className="px-3 font-mono text-[11px] tabular-nums text-slate-600">
                      {formatDateOnly(item.createdAt)}
                    </td>
                    <td className="px-3 font-mono text-[11px] tabular-nums text-slate-600">
                      {formatDateTime(item.lastUsedAt)}
                    </td>
                    <td className="pl-3 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyAccessKey(item.code)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          {isCopied ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Копировать ключ
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleStatus(item)}
                          className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                            item.status === 'revoked'
                              ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-700 hover:bg-red-50 hover:text-red-700'
                          }`}
                        >
                          {item.status === 'revoked' ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" />
                              Включить
                            </>
                          ) : (
                            <>
                              <Ban className="h-3 w-3" />
                              Отозвать
                            </>
                          )}
                        </button>

                        {confirmDeleteCode === item.code ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(item)}
                              className="rounded bg-red-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-700 cursor-pointer"
                            >
                              Да
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCode(null)}
                              className="rounded bg-slate-100 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-200 cursor-pointer"
                            >
                              Нет
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteCode(item.code)}
                            className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer disabled:opacity-45"
                            title="Удалить ссылку"
                            aria-label="Удалить ссылку"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
