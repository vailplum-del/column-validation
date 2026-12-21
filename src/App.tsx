import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  MainTab,
  MAX_COORDINATE_PAIRS,
  PolePoint,
  RESTRICTED_CATEGORIES,
  RestrictedCategory,
  RestrictedPlace,
  SidebarTab,
  TARGET_DISTANCE_METERS,
} from './types/geo';
import {
  alignPointsToTargetSpacing,
  analyzePoles,
  createDemoPoints,
} from './utils/geodesy';
import {
  applyRestrictedAnalysis,
  BoundingBox,
  computeClusterBboxes,
  computePointsBbox,
  enrichPointPlacesWithEnclosingPolygons,
  fetchRestrictedPlacesByNameFromOSM,
  fetchRestrictedPlacesFromOSM,
  getRestrictedCategoryLabel,
  isBboxContained,
} from './utils/restricted';
import { PoleMap } from './components/PoleMap';
import { Sidebar } from './components/Sidebar';
import { ImportModal } from './components/ImportModal';
import { DataTableView } from './components/DataTableView';
import { ReportView } from './components/ReportView';
import { AdminPanel } from './components/AdminPanel';
import { LinkRequiredModal } from './components/LinkRequiredModal';
import { parseCoordinatesInput } from './utils/parser';
import { auth, googleProvider, isVerifiedOwnerEmail } from './firebase';
import { checkIsAdminRecord } from './services/users';
import {
  buildGuestUrl,
  createInviteLink,
  extractInviteCode,
  fetchContactSettings,
  InviteLinkRecord,
  recordInviteUsage,
  verifyInviteLink,
} from './services/links';

const STORAGE_KEY = 'geoopora-points-v1';
const TOLERANCE_KEY = 'geoopora-tolerance-v1';
const MANUAL_RESTRICTED_KEY = 'geoopora-manual-restricted-v1';
const INVITE_CODE_KEY = 'geoopora-invite-code-v1';

const ALL_CATEGORIES_ON: Record<RestrictedCategory, boolean> = {
  education: true,
  kindergarten: true,
  child_center: true,
  playground: true,
  sports_ground: true,
  memorial_cemetery: true,
  law_enforcement: true,
  medical_social: true,
  religious: true,
};

function loadInitialPoints(): PolePoint[] {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.has('guest') || params.has('clean')) {
      return [];
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const hasOnlyDemo = parsed.every(
          (item) => typeof item?.id === 'string' && item.id.startsWith('demo-')
        );
        if (hasOnlyDemo) return [];
        return parsed.slice(0, MAX_COORDINATE_PAIRS);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [];
}

function loadInitialTolerance(): number {
  try {
    const raw = localStorage.getItem(TOLERANCE_KEY);
    if (raw) {
      const val = Number(raw);
      if (Number.isFinite(val) && val > 0 && val <= 2) return val;
    }
  } catch {
    // Ignore
  }
  return 0.05;
}

function loadManualRestricted(): RestrictedPlace[] {
  try {
    const raw = localStorage.getItem(MANUAL_RESTRICTED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore
  }
  return [];
}

function getInitialInviteCandidate(): { code: string; fromUrl: boolean } | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = extractInviteCode(window.location.search);
    if (fromUrl) return { code: fromUrl, fromUrl: true };
    // Invite link (?guest=1 / ?clean=1) opens WITHOUT coordinate-check access until key is activated
    if (params.has('guest') || params.has('clean')) {
      return null;
    }
    const stored = localStorage.getItem(INVITE_CODE_KEY);
    if (stored && /^[a-zA-Z0-9_-]{12,64}$/.test(stored)) {
      return { code: stored, fromUrl: false };
    }
  } catch {
    // Ignore
  }
  return null;
}

function isGuestOnlyView(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.has('guest') || params.has('clean')) return true;
    if (/\.github\.io$/i.test(window.location.hostname)) return true;
  } catch {
    // Ignore
  }
  return false;
}

export default function App() {
  const showOwnerControls = useMemo(() => !isGuestOnlyView(), []);

  // Optional owner auth (visitors do NOT need to sign in)
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  // Dedicated invite-link access state
  const [activeInvite, setActiveInvite] = useState<InviteLinkRecord | null>(null);
  const [contactNote, setContactNote] = useState('');
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [guestAccessModalOpen, setGuestAccessModalOpen] = useState(false);
  const [guestKeyLabel, setGuestKeyLabel] = useState('');
  const [generatingGuestLink, setGeneratingGuestLink] = useState(false);
  const [generatedKey, setGeneratedKey] = useState<{
    code: string;
    label: string;
  } | null>(null);
  const [copiedQuickKey, setCopiedQuickKey] = useState<'key' | 'guest' | null>(null);
  const usageRecordedRef = useRef<string | null>(null);

  const [points, setPoints] = useState<PolePoint[]>(loadInitialPoints);
  const [tolerance, setTolerance] = useState<number>(loadInitialTolerance);
  const [mainTab, setMainTab] = useState<MainTab>('map');
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('points');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addMode, setAddMode] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [fitAllSignal, setFitAllSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [pasteDraft, setPasteDraft] = useState<{ text: string; seq: number } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Restricted places state (live OSM Overpass + manually added)
  const [osmRestricted, setOsmRestricted] = useState<RestrictedPlace[]>([]);
  const [manualRestricted, setManualRestricted] =
    useState<RestrictedPlace[]>(loadManualRestricted);
  const [enabledCategories, setEnabledCategories] =
    useState<Record<RestrictedCategory, boolean>>(ALL_CATEGORIES_ON);
  const [restrictedLoading, setRestrictedLoading] = useState(false);
  const [restrictedError, setRestrictedError] = useState<string | null>(null);
  const [scanNonce, setScanNonce] = useState(0);

  const [addRestrictedMode, setAddRestrictedMode] = useState(false);
  const [addRestrictedCategory, setAddRestrictedCategory] =
    useState<RestrictedCategory>('child_center');
  const [addRestrictedName, setAddRestrictedName] = useState('');

  const cachedBboxRef = useRef<BoundingBox | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const lastManualScanRef = useRef(0);

  const [focusRequest, setFocusRequest] = useState<{
    lat: number;
    lon: number;
    zoom?: number;
    bounds?: L.LatLngBoundsExpression;
    seq: number;
  } | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  const hasFullAccess = isAdmin || Boolean(activeInvite && activeInvite.status === 'active');

  const ensureAccess = useCallback((): boolean => {
    if (hasFullAccess) return true;
    setLinkModalOpen(true);
    return false;
  }, [hasFullAccess]);

  // Listen to optional owner Firebase Auth session (only in owner workspace)
  useEffect(() => {
    if (!showOwnerControls) {
      setIsAdmin(false);
      setAuthUser(null);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (!user) {
        setIsAdmin(false);
        setMainTab((prev) => (prev === 'admin' ? 'map' : prev));
        return;
      }
      const ownerByEmail = isVerifiedOwnerEmail(user.email, user.emailVerified);
      const ownerByDoc = ownerByEmail ? true : await checkIsAdminRecord(user.uid);
      if (ownerByEmail || ownerByDoc) {
        setIsAdmin(true);
      } else {
        setIsAdmin(false);
        await signOut(auth);
        notify('Панель управления доступна только владельцу сервиса.');
      }
    });
    return unsub;
  }, [showOwnerControls, notify]);

  // Load public contact note & validate any invite link in URL or localStorage
  useEffect(() => {
    let cancelled = false;

    void fetchContactSettings().then((settings) => {
      if (!cancelled) setContactNote(settings.contactNote);
    });

    const candidate = getInitialInviteCandidate();
    if (!candidate) return;

    void verifyInviteLink(candidate.code)
      .then((rec) => {
        if (cancelled) return;
        if (rec && rec.status === 'active') {
          setActiveInvite(rec);
          try {
            localStorage.setItem(INVITE_CODE_KEY, rec.code);
          } catch {
            // Ignore
          }
          if (usageRecordedRef.current !== rec.code) {
            usageRecordedRef.current = rec.code;
            void recordInviteUsage(rec.code);
          }
          if (candidate.fromUrl) {
            notify(`Доступ активирован по выделенной ссылке: «${rec.label}».`);
          }
        } else {
          setActiveInvite(null);
          try {
            localStorage.removeItem(INVITE_CODE_KEY);
          } catch {
            // Ignore
          }
          if (candidate.fromUrl) {
            notify('Эта выделенная ссылка недействительна или отозвана владельцем.');
          }
        }
      })
      .catch(() => {
        // Keep demo view open on network errors
      });

    return () => {
      cancelled = true;
    };
  }, [notify]);

  const handleActivateInviteCode = useCallback(
    async (code: string): Promise<{ ok: boolean; message?: string }> => {
      try {
        const rec = await verifyInviteLink(code);
        if (!rec) {
          return { ok: false, message: 'Ссылка не найдена. Проверьте код или запросите новую у владельца.' };
        }
        if (rec.status !== 'active') {
          return { ok: false, message: 'Эта ссылка была отозвана владельцем сервиса.' };
        }
        setActiveInvite(rec);
        try {
          localStorage.setItem(INVITE_CODE_KEY, rec.code);
          const params = new URLSearchParams(window.location.search);
          if (params.has('guest') || params.has('clean')) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        } catch {
          // Ignore
        }
        usageRecordedRef.current = rec.code;
        void recordInviteUsage(rec.code);
        notify(`Ключ активирован: «${rec.label}». Проверка координат доступна.`);
        return { ok: true };
      } catch {
        return { ok: false, message: 'Ошибка проверки ключа. Попробуйте позже.' };
      }
    },
    [notify]
  );

  const recordCheckUsage = useCallback(() => {
    if (!isAdmin && activeInvite && activeInvite.status === 'active') {
      void recordInviteUsage(activeInvite.code);
    }
  }, [isAdmin, activeInvite]);

  const handleOwnerSignIn = useCallback(
    async (openAdminTab = true): Promise<boolean> => {
      try {
        const cred = await signInWithPopup(auth, googleProvider);
        const user = cred.user;
        const ownerByEmail = isVerifiedOwnerEmail(user.email, user.emailVerified);
        const ownerByDoc = ownerByEmail ? true : await checkIsAdminRecord(user.uid);
        if (ownerByEmail || ownerByDoc) {
          setIsAdmin(true);
          if (openAdminTab) setMainTab('admin');
          return true;
        }
        await signOut(auth);
        notify('Панель управления доступна только владельцу сервиса.');
        return false;
      } catch (err) {
        const fbErr = err as { code?: string };
        if (fbErr?.code === 'auth/popup-closed-by-user') return false;
        notify('Не удалось выполнить вход владельца.');
        return false;
      }
    },
    [notify]
  );

  const copyQuickValue = useCallback(
    async (value: string, key: 'key' | 'guest', successMessage: string) => {
      try {
        await navigator.clipboard.writeText(value);
        setCopiedQuickKey(key);
        notify(successMessage);
        window.setTimeout(() => setCopiedQuickKey(null), 2000);
      } catch {
        notify('Скопируйте значение из открывшегося окна.');
      }
    },
    [notify]
  );

  const handleGenerateAccessKey = useCallback(async () => {
    if (generatingGuestLink) return;
    let verifiedOwner = isAdmin;
    if (!verifiedOwner) {
      verifiedOwner = await handleOwnerSignIn(false);
      if (!verifiedOwner) return;
    }

    setGeneratingGuestLink(true);
    try {
      const stamp = new Date().toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
      const label = guestKeyLabel.trim() || `Гость (${stamp})`;
      const rec = await createInviteLink(label);
      setGeneratedKey({ code: rec.code, label: rec.label });
      setGuestKeyLabel('');
      await copyQuickValue(
        rec.code,
        'key',
        `Ключ активации создан и скопирован: ${rec.code}`
      );
    } catch {
      notify('Не удалось сформировать ключ активации. Проверьте подключение к сети.');
    } finally {
      setGeneratingGuestLink(false);
    }
  }, [generatingGuestLink, isAdmin, handleOwnerSignIn, guestKeyLabel, copyQuickValue, notify]);

  const handleSignOut = async () => {
    await signOut(auth);
    setMainTab('map');
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(points));
    } catch {
      // Ignore quota errors
    }
  }, [points]);

  useEffect(() => {
    try {
      localStorage.setItem(TOLERANCE_KEY, String(tolerance));
    } catch {
      // Ignore
    }
  }, [tolerance]);

  useEffect(() => {
    try {
      localStorage.setItem(MANUAL_RESTRICTED_KEY, JSON.stringify(manualRestricted));
    } catch {
      // Ignore
    }
  }, [manualRestricted]);

  // Automatic debounced OpenStreetMap Overpass scan (requires active access key or owner)
  useEffect(() => {
    if (!hasFullAccess || points.length === 0) {
      if (scanAbortRef.current) {
        scanAbortRef.current.abort();
        scanAbortRef.current = null;
      }
      setOsmRestricted([]);
      setRestrictedError(null);
      setRestrictedLoading(false);
      cachedBboxRef.current = null;
      return;
    }

    const isManual = scanNonce !== lastManualScanRef.current;
    if (isManual) {
      lastManualScanRef.current = scanNonce;
    }

    const neededBbox = computePointsBbox(points, 70);
    if (!neededBbox) return;

    if (
      !isManual &&
      cachedBboxRef.current &&
      isBboxContained(neededBbox, cachedBboxRef.current)
    ) {
      return;
    }

    const clusterBboxes = computeClusterBboxes(points, 180, 320);
    if (clusterBboxes.length === 0) return;

    const timer = window.setTimeout(async () => {
      if (scanAbortRef.current) {
        scanAbortRef.current.abort();
      }
      const controller = new AbortController();
      scanAbortRef.current = controller;

      setRestrictedLoading(true);
      setRestrictedError(null);

      try {
        const places = await fetchRestrictedPlacesFromOSM(clusterBboxes, controller.signal);
        if (controller.signal.aborted || scanAbortRef.current !== controller) return;
        setOsmRestricted(places);
        cachedBboxRef.current = computePointsBbox(points, 220);

        // Stop the loading spinner right away once main tagged objects are rendered
        setRestrictedLoading(false);

        if (isManual) {
          notify(`Обновлено. Найдено запретных объектов рядом: ${places.length}.`);
        }

        // Upgrade any point-only icons (kindergartens, playgrounds, sports grounds, schools)
        // to their full bordered territory polygons in OSM
        void enrichPointPlacesWithEnclosingPolygons(places, controller.signal)
          .then((upgraded) => {
            if (controller.signal.aborted || scanAbortRef.current !== controller) return;
            if (upgraded !== places) {
              setOsmRestricted((prev) => {
                const byId = new Map(upgraded.map((u) => [u.id, u]));
                return prev.map((item) => byId.get(item.id) ?? item);
              });
            }
          })
          .catch(() => {
            // Best-effort boundary enrichment
          });

        // Non-blocking best-effort search for objects identified only by Russian name
        void fetchRestrictedPlacesByNameFromOSM(clusterBboxes, controller.signal)
          .then(async (extra) => {
            if (controller.signal.aborted || scanAbortRef.current !== controller || extra.length === 0) {
              return;
            }
            let enrichedExtra = extra;
            try {
              enrichedExtra = await enrichPointPlacesWithEnclosingPolygons(extra, controller.signal);
            } catch {
              // Keep raw extra items if boundary lookup fails
            }
            if (controller.signal.aborted || scanAbortRef.current !== controller) return;
            setOsmRestricted((prev) => {
              const seen = new Set(prev.map((p) => p.id));
              const merged = [...prev];
              for (const item of enrichedExtra) {
                if (!seen.has(item.id)) {
                  seen.add(item.id);
                  merged.push(item);
                }
              }
              return merged.length === prev.length ? prev : merged;
            });
          })
          .catch(() => {
            // Silently ignore if the optional name-regex pass times out
          });
      } catch (err) {
        if (controller.signal.aborted || scanAbortRef.current !== controller) return;
        const msg = err instanceof Error ? err.message : 'Сервер открытых карт временно недоступен';
        setRestrictedError(msg);
        setRestrictedLoading(false);
        notify(`Ошибка поиска запретных мест: ${msg}`);
      }
    }, isManual ? 0 : 750);

    return () => {
      window.clearTimeout(timer);
    };
  }, [hasFullAccess, points, scanNonce, notify]);

  const allRestrictedPlaces = useMemo(
    () => [...manualRestricted, ...osmRestricted],
    [manualRestricted, osmRestricted]
  );

  const baseAnalysis = useMemo(
    () => analyzePoles(points, tolerance),
    [points, tolerance]
  );

  const analysis = useMemo(
    () =>
      applyRestrictedAnalysis(
        baseAnalysis,
        points,
        allRestrictedPlaces,
        enabledCategories
      ),
    [baseAnalysis, points, allRestrictedPlaces, enabledCategories]
  );

  // Global Ctrl+V / Cmd+V listener
  useEffect(() => {
    const onGlobalPaste = (e: ClipboardEvent) => {
      if (importOpen || linkModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const text = e.clipboardData?.getData('text');
      if (!text || !text.trim()) return;
      const parsed = parseCoordinatesInput(text);
      if (parsed.totalValidFound > 0) {
        e.preventDefault();
        if (!ensureAccess()) return;
        setMainTab('map');
        setSidebarOpen(true);
        setSidebarTab('points');
        setPasteDraft((prev) => ({ text, seq: (prev?.seq ?? 0) + 1 }));
      }
    };
    window.addEventListener('paste', onGlobalPaste);
    return () => window.removeEventListener('paste', onGlobalPaste);
  }, [importOpen, linkModalOpen, ensureAccess]);

  const handlePasteDraftConsumed = useCallback(() => {
    setPasteDraft(null);
  }, []);

  const addPoint = useCallback(
    (lat: number, lon: number, name?: string) => {
      if (!ensureAccess()) return;
      setPoints((prev) => {
        if (prev.length >= MAX_COORDINATE_PAIRS) {
          notify(`Лимит достигнут: не более ${MAX_COORDINATE_PAIRS} пар координат.`);
          setAddMode(false);
          return prev;
        }
        const nextNum = prev.length + 1;
        const newPoint: PolePoint = {
          id: `pt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: name || `Опора ${nextNum}`,
          lat: Number(lat.toFixed(7)),
          lon: Number(lon.toFixed(7)),
        };
        if (nextNum === MAX_COORDINATE_PAIRS) {
          setAddMode(false);
          notify(`Добавлена последняя точка (${MAX_COORDINATE_PAIRS} / ${MAX_COORDINATE_PAIRS}).`);
        }
        return [...prev, newPoint];
      });
    },
    [ensureAccess, notify]
  );

  const handleMapAddRestricted = useCallback(
    (lat: number, lon: number) => {
      if (!ensureAccess()) return;
      const catLabel = getRestrictedCategoryLabel(addRestrictedCategory);
      const name = addRestrictedName.trim() || catLabel;
      const newPlace: RestrictedPlace = {
        id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category: addRestrictedCategory,
        name,
        source: 'manual',
        center: [Number(lat.toFixed(7)), Number(lon.toFixed(7))],
        geometryType: 'point',
        rings: [[[Number(lat.toFixed(7)), Number(lon.toFixed(7))]]],
      };
      setManualRestricted((prev) => [newPlace, ...prev]);
      setEnabledCategories((prev) => ({ ...prev, [addRestrictedCategory]: true }));
      setAddRestrictedName('');
      setAddRestrictedMode(false);
      notify(`Добавлен запретный объект: «${name}».`);
    },
    [ensureAccess, addRestrictedCategory, addRestrictedName, notify]
  );

  const handleDeleteManualRestricted = useCallback(
    (id: string) => {
      if (!ensureAccess()) return;
      setManualRestricted((prev) => prev.filter((p) => p.id !== id));
      notify('Объект удалён.');
    },
    [ensureAccess, notify]
  );

  const handleToggleCategory = useCallback((cat: RestrictedCategory) => {
    setEnabledCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  }, []);

  const handleRefreshRestricted = useCallback(() => {
    if (!ensureAccess()) return;
    cachedBboxRef.current = null;
    setScanNonce((n) => n + 1);
    recordCheckUsage();
  }, [ensureAccess, recordCheckUsage]);

  const movePoint = useCallback(
    (id: string, lat: number, lon: number) => {
      if (!ensureAccess()) {
        // Trigger clean marker snap-back to original coordinates
        setPoints((prev) => [...prev]);
        return;
      }
      setPoints((prev) =>
        prev.map((p) => (p.id === id ? { ...p, lat, lon } : p))
      );
    },
    [ensureAccess]
  );

  const updatePoint = useCallback(
    (id: string, patch: Partial<Pick<PolePoint, 'name' | 'lat' | 'lon'>>) => {
      if (!ensureAccess()) return;
      setPoints((prev) =>
        prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
      );
    },
    [ensureAccess]
  );

  const deletePoint = useCallback(
    (id: string) => {
      if (!ensureAccess()) return;
      setPoints((prev) => prev.filter((p) => p.id !== id));
      setSelectedId((prev) => (prev === id ? null : prev));
    },
    [ensureAccess]
  );

  const reorderPoint = useCallback(
    (index: number, direction: -1 | 1) => {
      if (!ensureAccess()) return;
      setPoints((prev) => {
        const target = index + direction;
        if (target < 0 || target >= prev.length) return prev;
        const copy = [...prev];
        const [item] = copy.splice(index, 1);
        copy.splice(target, 0, item);
        return copy;
      });
    },
    [ensureAccess]
  );

  const handleAlign26 = useCallback(() => {
    if (!ensureAccess()) return;
    setPoints((prev) => {
      if (prev.length < 2) return prev;
      return alignPointsToTargetSpacing(prev, TARGET_DISTANCE_METERS);
    });
    setFitAllSignal((s) => s + 1);
    recordCheckUsage();
    notify('Точки выровнены: шаг между соседними столбами строго 26,00 м.');
  }, [ensureAccess, recordCheckUsage, notify]);

  const handleImport = useCallback(
    (incoming: PolePoint[], mode: 'replace' | 'append') => {
      if (!ensureAccess()) return;
      if (mode === 'replace') {
        const sliced = incoming.slice(0, MAX_COORDINATE_PAIRS);
        setPoints(sliced);
        setSelectedId(null);
        cachedBboxRef.current = null;
        setFitAllSignal((s) => s + 1);
        notify(`Загружено точек: ${sliced.length}.`);
      } else {
        setPoints((prev) => {
          const slots = Math.max(0, MAX_COORDINATE_PAIRS - prev.length);
          const toAdd = incoming.slice(0, slots).map((p, i) => ({
            ...p,
            name: p.name || `Опора ${prev.length + i + 1}`,
          }));
          notify(`Добавлено точек: ${toAdd.length}.`);
          return [...prev, ...toAdd];
        });
        setFitAllSignal((s) => s + 1);
      }
      setMainTab('map');
      recordCheckUsage();
    },
    [ensureAccess, notify, recordCheckUsage]
  );

  const handleLoadDemo = useCallback(() => {
    if (!ensureAccess()) return;
    setPoints(createDemoPoints());
    setSelectedId(null);
    cachedBboxRef.current = null;
    setMainTab('map');
    setFitAllSignal((s) => s + 1);
    recordCheckUsage();
    notify('Загружен демонстрационный набор (7 опор).');
  }, [ensureAccess, recordCheckUsage, notify]);

  const handleClearAll = useCallback(() => {
    if (!ensureAccess()) return;
    setPoints([]);
    setSelectedId(null);
    setAddMode(false);
    cachedBboxRef.current = null;
    notify('Список координат очищен.');
  }, [ensureAccess, notify]);

  const handleOpenImport = useCallback(() => {
    if (!ensureAccess()) return;
    setImportOpen(true);
  }, [ensureAccess]);

  const handleSelectPoint = useCallback(
    (id: string) => {
      setSelectedId(id);
      const pt = points.find((p) => p.id === id);
      if (pt) {
        setFocusRequest((prev) => ({
          lat: pt.lat,
          lon: pt.lon,
          zoom: 18,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [points]
  );

  const handleSelectSegment = useCallback(
    (id: string) => {
      setSelectedId(id);
      setSidebarTab('segments');
      const seg =
        analysis.segments.find((s) => s.id === id) ||
        analysis.allPairs.find((s) => s.id === id);
      if (seg) {
        setFocusRequest((prev) => ({
          lat: seg.midpoint[0],
          lon: seg.midpoint[1],
          bounds: [seg.from, seg.to],
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [analysis.segments, analysis.allPairs]
  );

  const handleSelectIntersection = useCallback(
    (id: string) => {
      setSelectedId(id);
      setSidebarTab('zones');
      const item = analysis.intersections.find((x) => x.id === id);
      if (item) {
        setFocusRequest((prev) => ({
          lat: item.centroid[0],
          lon: item.centroid[1],
          bounds: L.latLngBounds(item.polygon),
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [analysis.intersections]
  );

  const handleSelectRestrictedConflict = useCallback(
    (id: string) => {
      setSelectedId(id);
      setSidebarTab('restricted');
      const c = analysis.restrictedConflicts.find((x) => x.id === id);
      if (c) {
        setFocusRequest((prev) => ({
          lat: c.midpoint[0],
          lon: c.midpoint[1],
          bounds: c.isInside
            ? undefined
            : L.latLngBounds([c.poleCoord, c.nearestCoord]),
          zoom: 19,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [analysis.restrictedConflicts]
  );

  const handleFocusRestrictedPlace = useCallback((place: RestrictedPlace) => {
    setFocusRequest((prev) => ({
      lat: place.center[0],
      lon: place.center[1],
      zoom: 18,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const handleFocusFromTable = useCallback(
    (id: string) => {
      setMainTab('map');
      setSelectedId(id);
      const pt = points.find((p) => p.id === id);
      if (pt) {
        setTimeout(() => {
          setFocusRequest((prev) => ({
            lat: pt.lat,
            lon: pt.lon,
            zoom: 18,
            seq: (prev?.seq ?? 0) + 1,
          }));
        }, 50);
      }
    },
    [points]
  );

  const addRestrictedCategoryLabel =
    RESTRICTED_CATEGORIES.find((c) => c.id === addRestrictedCategory)?.shortLabel ||
    'Объект';

  const navItems: Array<[MainTab, string]> = [
    ['map', 'Карта'],
    ['table', 'Таблица'],
    ['report', 'Отчёт'],
    ['admin', 'Управление'],
  ];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900">
      {/* Clean 3-Zone Top Bar */}
      <header className="no-print flex h-14 shrink-0 items-center justify-between gap-6 border-b border-slate-200 bg-white px-5">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setMainTab('map');
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          ГеоОпора
        </a>

        <nav
          className="flex items-center gap-6 text-sm font-medium text-slate-600"
          aria-label="Основная навигация"
        >
          {navItems.map(([key, label]) => {
            if (key === 'admin') {
              const isActive = mainTab === 'admin';
              return (
                <div key={key} className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={restrictedLoading || points.length === 0}
                    onClick={handleRefreshRestricted}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-700 bg-red-600 px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-red-700 active:bg-red-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Обновить проверку запретных мест на карте"
                  >
                    {restrictedLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    Обновить
                  </button>

                  {showOwnerControls && (
                    <>
                      <button
                        type="button"
                        onClick={() => setGuestAccessModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-700 bg-blue-600 px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 active:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        title="Пригласительная ссылка и выдача ключа активации"
                      >
                        <Link2 className="h-4 w-4" />
                        Гостям
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isAdmin) {
                            setMainTab('admin');
                          } else {
                            void handleOwnerSignIn();
                          }
                        }}
                        className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isActive
                            ? 'bg-emerald-600 ring-2 ring-emerald-300'
                            : 'bg-emerald-500 hover:bg-emerald-600'
                        }`}
                      >
                        {label}
                      </button>
                    </>
                  )}
                </div>
              );
            }

            return (
              <button
                key={key}
                type="button"
                onClick={() => setMainTab(key)}
                className={`relative py-4 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mainTab === key
                    ? 'text-slate-900 font-semibold'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {label}
                {mainTab === key && (
                  <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-teal-700" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {!hasFullAccess && (
            <button
              type="button"
              onClick={() => setLinkModalOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-medium text-teal-900 hover:bg-teal-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Активировать ключ
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenImport}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            Импорт
          </button>

          {showOwnerControls && (
            isAdmin && authUser ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Выйти из режима владельца"
                aria-label="Выйти из режима владельца"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Выйти</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleOwnerSignIn(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Вход для владельца сервиса"
                aria-label="Вход для владельца сервиса"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Владелец</span>
              </button>
            )
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="relative flex flex-1 min-h-0 overflow-hidden print-only-full">
        {mainTab === 'map' && (
          <div className="flex h-full w-full flex-col-reverse lg:flex-row min-h-0">
            {sidebarOpen && (
              <div className="h-[44%] lg:h-full w-full lg:w-auto shrink-0 min-h-0">
                <Sidebar
                  points={points}
                  analysis={analysis}
                  restrictedPlaces={allRestrictedPlaces}
                  enabledCategories={enabledCategories}
                  onToggleCategory={handleToggleCategory}
                  restrictedLoading={restrictedLoading}
                  restrictedError={restrictedError}
                  onRefreshRestricted={handleRefreshRestricted}
                  addRestrictedMode={addRestrictedMode}
                  addRestrictedCategory={addRestrictedCategory}
                  addRestrictedName={addRestrictedName}
                  onAddRestrictedCategoryChange={setAddRestrictedCategory}
                  onAddRestrictedNameChange={setAddRestrictedName}
                  onToggleAddRestrictedMode={() => {
                    if (!ensureAccess()) return;
                    setAddMode(false);
                    setAddRestrictedMode((v) => !v);
                  }}
                  onDeleteManualRestricted={handleDeleteManualRestricted}
                  onSelectRestrictedConflict={handleSelectRestrictedConflict}
                  onFocusRestrictedPlace={handleFocusRestrictedPlace}
                  selectedId={selectedId}
                  activeTab={sidebarTab}
                  onTabChange={setSidebarTab}
                  addMode={addMode}
                  onToggleAddMode={() => {
                    if (!ensureAccess()) return;
                    setAddRestrictedMode(false);
                    setAddMode((v) => !v);
                  }}
                  onAlignTo26m={handleAlign26}
                  onClearAll={handleClearAll}
                  onAddPoint={addPoint}
                  onBulkImport={handleImport}
                  onUpdatePoint={updatePoint}
                  onDeletePoint={deletePoint}
                  onReorderPoint={reorderPoint}
                  onSelectPoint={handleSelectPoint}
                  onSelectSegment={handleSelectSegment}
                  onSelectIntersection={handleSelectIntersection}
                  onOpenImport={handleOpenImport}
                  pasteDraft={pasteDraft}
                  onPasteDraftConsumed={handlePasteDraftConsumed}
                  onGuardAction={ensureAccess}
                />
              </div>
            )}

            <div className="relative flex-1 min-h-0 min-w-0">
              <PoleMap
                points={points}
                analysis={analysis}
                restrictedPlaces={allRestrictedPlaces}
                enabledCategories={enabledCategories}
                selectedId={selectedId}
                focusRequest={focusRequest}
                addMode={addMode}
                onExitAddMode={() => setAddMode(false)}
                onMapAddPoint={(lat, lon) => addPoint(lat, lon)}
                addRestrictedMode={addRestrictedMode}
                addRestrictedCategoryLabel={addRestrictedCategoryLabel}
                onExitAddRestrictedMode={() => setAddRestrictedMode(false)}
                onMapAddRestricted={handleMapAddRestricted}
                onMovePoint={movePoint}
                onSelectPoint={handleSelectPoint}
                onSelectSegment={handleSelectSegment}
                onSelectIntersection={handleSelectIntersection}
                onSelectRestrictedConflict={handleSelectRestrictedConflict}
                tolerance={tolerance}
                onToleranceChange={setTolerance}
                fitAllSignal={fitAllSignal}
              />

              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                className="no-print absolute top-[10px] left-[54px] z-[900] inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 shadow-sm hover:bg-slate-100 transition-colors cursor-pointer"
                title={sidebarOpen ? 'Скрыть панель' : 'Показать панель'}
                aria-label={sidebarOpen ? 'Скрыть панель' : 'Показать панель'}
              >
                {sidebarOpen ? (
                  <PanelLeftClose className="h-4 w-4" />
                ) : (
                  <PanelLeftOpen className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        )}

        {mainTab === 'table' && (
          <div className="h-full w-full overflow-y-auto custom-scroll bg-slate-50">
            <DataTableView
              points={points}
              analysis={analysis}
              onUpdatePoint={updatePoint}
              onDeletePoint={deletePoint}
              onFocusOnMap={handleFocusFromTable}
              onOpenImport={handleOpenImport}
            />
          </div>
        )}

        {mainTab === 'report' && (
          <div className="h-full w-full overflow-y-auto custom-scroll bg-slate-50 print-only-full">
            <ReportView
              points={points}
              analysis={analysis}
              tolerance={tolerance}
              onGuardAction={() => {
                if (!ensureAccess()) return false;
                recordCheckUsage();
                return true;
              }}
            />
          </div>
        )}

        {mainTab === 'admin' && showOwnerControls && isAdmin && (
          <div className="h-full w-full overflow-y-auto custom-scroll bg-slate-50">
            <AdminPanel
              onNotify={notify}
              onContactNoteSaved={setContactNote}
            />
          </div>
        )}
      </main>

      <ImportModal
        open={importOpen}
        existingCount={points.length}
        onClose={() => setImportOpen(false)}
        onImport={handleImport}
        onLoadDemo={handleLoadDemo}
      />

      <LinkRequiredModal
        open={linkModalOpen}
        contactNote={contactNote}
        hideOwnerLogin={!showOwnerControls}
        onClose={() => setLinkModalOpen(false)}
        onActivateCode={handleActivateInviteCode}
        onOwnerSignIn={() => handleOwnerSignIn(true)}
      />

      {showOwnerControls && guestAccessModalOpen && (
        <div
          className="no-print fixed inset-0 z-[2050] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
          onClick={() => setGuestAccessModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Ссылка и ключ активации
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Ссылка открывает сервис без регистрации, но проверка координат заблокирована, пока вы не выдадите ключ активации после подтверждения.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGuestAccessModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="Закрыть"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Step 1: Invite link without verification rights */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="text-xs font-semibold text-slate-900">
                  1. Пригласительная ссылка (без права проверки)
                </div>
                <p className="mt-1 text-[11px] leading-snug text-slate-600">
                  Откройте тем, кого хотите пригласить. Загрузка координат, проверка на карте и выгрузка отчётов не работают до активации ключа.
                </p>
                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={buildGuestUrl()}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[11px] text-slate-800 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void copyQuickValue(
                        buildGuestUrl(),
                        'guest',
                        'Пригласительная ссылка (без права проверки) скопирована.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                  >
                    {copiedQuickKey === 'guest' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    Копировать
                  </button>
                </div>
              </div>

              {/* Step 2: Owner-issued activation key after confirmation */}
              <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5">
                <div className="text-xs font-semibold text-slate-900">
                  2. Ключ активации (выдаётся после подтверждения)
                </div>
                <p className="mt-1 text-[11px] leading-snug text-slate-600">
                  Сформируйте ключ и отдайте его только после подтверждения. Гость нажмёт «Активировать ключ» и получит доступ к проверке координат.
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={guestKeyLabel}
                    onChange={(e) => setGuestKeyLabel(e.target.value)}
                    maxLength={80}
                    placeholder="Кому (например: Иван Петров)"
                    className="flex-1 min-w-[180px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={generatingGuestLink}
                    onClick={() => void handleGenerateAccessKey()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors shrink-0 cursor-pointer disabled:opacity-55"
                  >
                    {generatingGuestLink ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" />
                    )}
                    Создать ключ
                  </button>
                </div>

                {generatedKey && (
                  <div className="mt-3 rounded-lg border border-blue-300 bg-white p-3">
                    <div className="text-[11px] text-slate-500">
                      Ключ активации для «{generatedKey.label}»:
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={generatedKey.code}
                        onFocus={(e) => e.currentTarget.select()}
                        className="flex-1 min-w-0 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm font-bold tracking-wider text-slate-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void copyQuickValue(
                            generatedKey.code,
                            'key',
                            `Ключ активации скопирован: ${generatedKey.code}`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100 transition-colors shrink-0 cursor-pointer"
                      >
                        {copiedQuickKey === 'key' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        Копировать ключ
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setGuestAccessModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="no-print fixed bottom-5 left-1/2 z-[2100] -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
