import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, ClipboardPaste, FileText, Upload, X } from 'lucide-react';
import { MAX_COORDINATE_PAIRS, PolePoint } from '../types/geo';
import { parseCoordinatesInput } from '../utils/parser';

interface ImportModalProps {
  open: boolean;
  existingCount: number;
  onClose: () => void;
  onImport: (points: PolePoint[], mode: 'replace' | 'append') => void;
  onLoadDemo: () => void;
}

const EXAMPLE_TEXT = `Опора 1; 55.792450; 37.675400
Опора 2; 55.792594; 37.675726
Опора 3; 55.792696; 37.675957
Опора 4; 55.792820; 37.676309`;

export function ImportModal({
  open,
  existingCount,
  onClose,
  onImport,
  onLoadDemo,
}: ImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [clipboardError, setClipboardError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handlePasteFromClipboard = async () => {
    setClipboardError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setClipboardError('Буфер обмена пуст.');
        return;
      }
      setFileName(null);
      setRawText(text);
    } catch {
      setClipboardError('Нет доступа к буферу — нажмите Ctrl+V в поле ниже.');
    }
  };

  const parseResult = useMemo(
    () => parseCoordinatesInput(rawText, 1),
    [rawText]
  );

  if (!open) return null;

  const remainingSlots = Math.max(0, MAX_COORDINATE_PAIRS - existingCount);

  const handleFile = (file: File) => {
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
      }
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  const handleConfirm = (mode: 'replace' | 'append') => {
    if (parseResult.points.length === 0) return;
    onImport(parseResult.points, mode);
    setRawText('');
    setFileName(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-modal-title"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="import-modal-title" className="text-base font-semibold text-slate-900">
              Загрузка координат столбов
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Поддерживаются таблицы и геоданные (.csv, .txt, .tsv, .json, .geojson) · максимум {MAX_COORDINATE_PAIRS} пар координат
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
            aria-label="Закрыть"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          {/* File Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-4 py-5 text-center transition-colors ${
              isDragging
                ? 'border-teal-600 bg-teal-50'
                : 'border-slate-300 bg-slate-50 hover:border-slate-400 hover:bg-slate-100/70'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt,.tsv,.json,.geojson"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
                e.target.value = '';
              }}
            />
            {fileName ? (
              <div className="flex items-center gap-2 text-sm font-medium text-teal-800">
                <FileText className="h-4 w-4" />
                <span>{fileName}</span>
              </div>
            ) : (
              <>
                <Upload className="h-5 w-5 text-slate-500" />
                <p className="mt-2 text-sm font-medium text-slate-800">
                  Перетащите файл сюда или нажмите для выбора
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Форматы файлов: .csv, .txt, .tsv, .json, .geojson (кодировка UTF-8)
                </p>
              </>
            )}
          </div>

          {/* Textarea input */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label htmlFor="coords-textarea" className="text-xs font-medium text-slate-700">
                Или вставьте список координат (по несколько пар, макс. {MAX_COORDINATE_PAIRS})
              </label>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  Из буфера
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileName(null);
                    setClipboardError(null);
                    setRawText(EXAMPLE_TEXT);
                  }}
                  className="text-xs font-medium text-teal-700 hover:text-teal-900 underline underline-offset-2 cursor-pointer"
                >
                  Пример
                </button>
              </div>
            </div>
            <textarea
              id="coords-textarea"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={6}
              placeholder={`55.792450, 37.675400\n55.792594; 37.675726\n(55.792696, 37.675957) (55.792820, 37.676309)\nОпора 5: 55.792910, 37.676520`}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15"
            />
            {clipboardError && (
              <p className="mt-1 text-[11px] text-amber-800">{clipboardError}</p>
            )}
          </div>

          {/* Live validation summary */}
          {rawText.trim().length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-800">
                  Распознано корректных точек:{' '}
                  <span className="font-mono tabular-nums text-slate-900">
                    {parseResult.totalValidFound}
                  </span>
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  К импорту: {parseResult.points.length} / {MAX_COORDINATE_PAIRS}
                </span>
              </div>

              {parseResult.truncatedCount > 0 && (
                <div className="flex items-start gap-2 text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  <span>
                    Превышен лимит в {MAX_COORDINATE_PAIRS} пар координат: лишние{' '}
                    {parseResult.truncatedCount} шт. будут пропущены.
                  </span>
                </div>
              )}

              {parseResult.errors.length > 0 && (
                <div className="max-h-24 overflow-y-auto text-red-700 space-y-0.5 custom-scroll">
                  {parseResult.errors.slice(0, 8).map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                  {parseResult.errors.length > 8 && (
                    <div>И ещё ошибок: {parseResult.errors.length - 8}</div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5 rounded-b-xl">
          <button
            type="button"
            onClick={() => {
              onLoadDemo();
              onClose();
            }}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 whitespace-nowrap cursor-pointer"
          >
            Загрузить демо-набор (7 опор)
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              Отмена
            </button>
            {existingCount > 0 && remainingSlots > 0 && (
              <button
                type="button"
                disabled={parseResult.points.length === 0}
                onClick={() => handleConfirm('append')}
                className="rounded-lg border border-teal-700 bg-white px-4 py-2 text-xs font-medium text-teal-800 hover:bg-teal-50 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Добавить (макс. {remainingSlots})
              </button>
            )}
            <button
              type="button"
              disabled={parseResult.points.length === 0}
              onClick={() => handleConfirm('replace')}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Заменить список
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
