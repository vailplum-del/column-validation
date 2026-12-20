import { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { Loader2, Lock } from 'lucide-react';
import {
  auth,
  googleProvider,
  isValidLogin,
  loginToEmail,
  normalizeLogin,
} from '../firebase';
import { createUserProfile } from '../services/users';

type AuthMode = 'login' | 'register';

interface AuthGateProps {
  onSuccess: () => void;
}

function mapFirebaseAuthError(code: string | undefined, message: string): string {
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Способ входа по логину и паролю ещё не включён в настройках базы данных. Владельцу нужно включить «Электронная почта и пароль» в разделе «Аутентификация → Способы входа» (вход владельца через Google уже работает).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Неверный логин или пароль.';
    case 'auth/email-already-in-use':
      return 'Этот логин уже занят. Выберите другой или войдите.';
    case 'auth/weak-password':
      return 'Слишком простой пароль (минимум 6 символов).';
    case 'auth/too-many-requests':
      return 'Слишком много попыток. Подождите минуту и попробуйте снова.';
    case 'auth/popup-closed-by-user':
      return 'Окно входа через аккаунт Google было закрыто.';
    case 'auth/network-request-failed':
      return 'Ошибка сети. Проверьте подключение к интернету.';
    default:
      if (message.includes('insufficient permissions') || message.includes('PERMISSION_DENIED')) {
        return 'Регистрация новых пользователей временно закрыта владельцем сервиса.';
      }
      return 'Не удалось выполнить вход. Проверьте данные и повторите попытку.';
  }
}

function isInviteUrl(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'register' || params.has('invite');
  } catch {
    return false;
  }
}

export function AuthGate({ onSuccess }: AuthGateProps) {
  const [invited] = useState<boolean>(isInviteUrl);
  const [mode, setMode] = useState<AuthMode>(() => (isInviteUrl() ? 'register' : 'login'));
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalized = normalizeLogin(login);
    if (!isValidLogin(normalized)) {
      setError(
        'Логин должен содержать 3–32 символа: латинские буквы, цифры, точку, дефис или подчёркивание.'
      );
      return;
    }

    if (password.length < 6) {
      setError('Пароль должен быть не короче 6 символов.');
      return;
    }

    setLoading(true);
    const email = loginToEmail(normalized);

    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email, password);
        onSuccess();
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        try {
          await createUserProfile(cred.user, normalized);
          onSuccess();
        } catch (profileErr) {
          // Roll back newly created Auth user if registration is closed by Firestore rules
          try {
            await deleteUser(cred.user);
          } catch {
            // Ignore cleanup failure
          }
          const msg = profileErr instanceof Error ? profileErr.message : String(profileErr);
          setError(mapFirebaseAuthError(undefined, msg));
        }
      }
    } catch (err) {
      const fbErr = err as { code?: string; message?: string };
      setError(mapFirebaseAuthError(fbErr?.code, fbErr?.message || ''));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onSuccess();
    } catch (err) {
      const fbErr = err as { code?: string; message?: string };
      setError(mapFirebaseAuthError(fbErr?.code, fbErr?.message || ''));
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white mb-3">
            <Lock className="h-4.5 w-4.5" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            ГеоОпора
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {invited
              ? 'Вас пригласили в сервис проверки координат столбов — задайте логин и пароль'
              : 'Доступ к сервису проверки координат столбов'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          {/* Segmented mode switch */}
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Вход
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Регистрация
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="auth-login"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Логин
              </label>
              <input
                id="auth-login"
                type="text"
                autoComplete="username"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder="например: ivan_01"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 placeholder:font-sans focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Пароль
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="минимум 6 символов"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15"
              />
            </div>

            {mode === 'register' && (
              <p className="text-[11px] leading-snug text-slate-500">
                Дополнительные данные не требуются — только логин (латиница, цифры, ., _, -) и пароль.
              </p>
            )}

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-snug text-red-800">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || googleLoading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === 'login' ? 'Войти' : 'Создать аккаунт'}
            </button>
          </form>

          <div className="my-4 flex items-center gap-3">
            <span className="h-px flex-1 bg-slate-200" />
            <span className="text-[11px] text-slate-400">или</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>

          <button
            type="button"
            disabled={loading || googleLoading}
            onClick={handleGoogleSignIn}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            {googleLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Вход владельца через Google
          </button>
        </div>
      </div>
    </div>
  );
}
