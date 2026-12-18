import React from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutRow {
  keys: React.ReactNode;
  action: string;
}

const kbdClass =
  'inline-block font-mono text-[11px] leading-none px-1.5 py-1 bg-[#FCFBF8] dark:bg-[#171411] border border-[#DDD6CA] dark:border-[#3D352B] rounded text-[#26231F] dark:text-[#F1EAE0] shadow-[0_1px_0_rgba(38,35,31,0.06)] whitespace-nowrap';

const SHORTCUTS: ShortcutRow[] = [
  {
    keys: <span className="text-[11.5px] font-medium text-[#26231F] dark:text-[#F1EAE0]">Type any character</span>,
    action: 'Automatically types into the search box',
  },
  {
    keys: <kbd className={kbdClass}>Enter</kbd>,
    action: 'Submits the search box regardless of current focus',
  },
  {
    keys: <kbd className={kbdClass}>Esc</kbd>,
    action: 'Focuses the search box and clears it',
  },
  {
    keys: (
      <span className="inline-flex items-center gap-1">
        <kbd className={kbdClass}>Esc</kbd>
        <span className="text-[11px] text-[#6E655B] dark:text-[#9E9487]">twice</span>
      </span>
    ),
    action: 'Clears the screen',
  },
  {
    keys: (
      <span className="inline-flex items-center flex-wrap gap-1">
        <kbd className={kbdClass}>Ctrl+V</kbd>
        <span className="text-[11px] text-[#6E655B] dark:text-[#9E9487]">/</span>
        <kbd className={kbdClass}>Cmd+V</kbd>
      </span>
    ),
    action: 'Automatically pastes into the search box regardless of focus',
  },
  {
    keys: (
      <span className="inline-flex items-center flex-wrap gap-1">
        <kbd className={kbdClass}>Alt + ←</kbd>
        <span className="text-[11px] text-[#6E655B] dark:text-[#9E9487]">/</span>
        <kbd className={kbdClass}>Alt + →</kbd>
      </span>
    ),
    action: 'Navigate Back / Forward across word & mode history',
  },
  {
    keys: (
      <span className="inline-flex items-center flex-wrap gap-1">
        <kbd className={kbdClass}>↑</kbd>
        <kbd className={kbdClass}>↓</kbd>
        <kbd className={kbdClass}>Tab</kbd>
      </span>
    ),
    action: 'Navigate and accept autocomplete suggestions',
  },
];

export const ShortcutsDialog: React.FC<ShortcutsDialogProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 bg-[#26231F]/20 dark:bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-dialog-title"
        className="w-full max-w-md bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] rounded-2xl shadow-lg p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#783B25] dark:text-[#E3A48A]" />
            <h2
              id="shortcuts-dialog-title"
              className="font-serif text-lg font-semibold tracking-tight text-[#26231F] dark:text-[#F1EAE0]"
            >
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts dialog"
            title="Close"
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#6E655B] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0] hover:bg-[#F2EFE9] dark:hover:bg-[#2E2822] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <dl className="divide-y divide-[#F2EFE9] dark:divide-[#2E2822] text-xs">
          {SHORTCUTS.map((item, idx) => (
            <div
              key={idx}
              className="py-2.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
            >
              <dt className="shrink-0">{item.keys}</dt>
              <dd className="text-right text-[#433D36] dark:text-[#D6CDC0] leading-snug">
                {item.action}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
};
