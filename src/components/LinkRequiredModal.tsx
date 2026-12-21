import { useState } from 'react';
import { KeyRound, Loader2, X } from 'lucide-react';
import { extractInviteCode } from '../services/links';

interface LinkRequiredModalProps {
  open: boolean;
  contactNote: string;
  hideOwnerLogin?: boolean;
  onClose: () => void;
  onActivateCode: (code: string) => Promise<{ ok: boolean; message?: string }>;
  onOwnerSignIn: () => void;
}

export function LinkRequiredModal({
  open,
  contactNote,
  hideOwnerLogin = false,
  onClose,
  onActivateCode,
  onOwnerSignIn,
}: LinkRequiredModalProps) {
  const [input, setInput] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const code = extractInviteCode(input);
    if (!code) {
      setError('Введите ключ активации, полученный от владельца сервиса после подтверждения.');
      return;
    }

    setChecking(true);
    const result = await onActivateCode(code);
    setChecking(false);

    if (!result.ok) {
      setError(result.message || 'Ключ активации недействителен или отозван владельцем.');
      return;
    }

    setInput('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[2200] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="link-required-title"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 id="link-required-title" className="text-base font-semibold text-slate-900">
                Требуется активация ключа
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Без регистрации и пароля
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
            aria-label="Закрыть"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          <p className="text-sm leading-relaxed text-slate-700">
            Сервис открыт по пригласительной ссылке, но проверка координат, загрузка данных и выгрузка отчётов недоступны без ключа активации. Ключ выдаётся владельцем после подтверждения — регистрация не требуется.
          </p>

          {contactNote.trim().length > 0 && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs text-teal-950">
              <div className="font-semibold text-teal-900">Как получить подтверждение и ключ</div>
              <div className="mt-0.5 leading-snug break-words">{contactNote}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3 pt-1">
            <div>
              <label
                htmlFor="invite-code-input"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Введите ключ активации
              </label>
              <input
                id="invite-code-input"
                type="text"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  setError(null);
                }}
                placeholder="Вставьте 16-значный ключ активации"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Закрыть
              </button>
              <button
                type="submit"
                disabled={checking || !input.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-45"
              >
                {checking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Активировать
              </button>
            </div>
          </form>

          {!hideOwnerLogin && (
            <div className="border-t border-slate-100 pt-3 flex items-center justify-between text-[11px] text-slate-500">
              <span>Вы владелец сервиса?</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOwnerSignIn();
                }}
                className="font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
              >
                Войти в управление
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
