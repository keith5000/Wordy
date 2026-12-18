import React, { useEffect, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';

interface AboutDialogProps {
  isOpen: boolean;
  onClose: () => void;
  buildTimestamp: string;
  hasActiveApiKey: boolean;
  onClearApiKey: () => void;
}

function formatBuildTimestamp(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return iso;
  }
}

export const AboutDialog: React.FC<AboutDialogProps> = ({
  isOpen,
  onClose,
  buildTimestamp,
  hasActiveApiKey,
  onClearApiKey,
}) => {
  const [isConfirmingClear, setIsConfirmingClear] = useState(false);
  const [justCleared, setJustCleared] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setIsConfirmingClear(false);
      setJustCleared(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const formattedBuild = formatBuildTimestamp(buildTimestamp);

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
        aria-labelledby="about-dialog-title"
        className="w-full max-w-xs bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] rounded-2xl shadow-lg p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="about-dialog-title"
            className="font-serif text-xl font-semibold tracking-tight text-[#26231F] dark:text-[#F1EAE0]"
          >
            Wordy
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close about dialog"
            title="Close"
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#6E655B] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0] hover:bg-[#F2EFE9] dark:hover:bg-[#2E2822] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <dl className="divide-y divide-[#F2EFE9] dark:divide-[#2E2822] text-xs">
          <div className="py-2 flex items-center justify-between gap-3">
            <dt className="text-[#6E655B] dark:text-[#9E9487]">Author</dt>
            <dd>
              <a
                href="https://keithvile.substack.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#783B25] dark:text-[#E3A48A] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70] rounded"
              >
                <span>Keith Vile</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            </dd>
          </div>
          <div className="py-2 flex items-center justify-between gap-3">
            <dt className="text-[#6E655B] dark:text-[#9E9487]">Codebase</dt>
            <dd>
              <a
                href="https://github.com/keith5000/Wordy"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#783B25] dark:text-[#E3A48A] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70] rounded"
              >
                <span>GitHub</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            </dd>
          </div>
          <div className="pt-2 flex items-center justify-between gap-3">
            <dt className="text-[#6E655B] dark:text-[#9E9487]">Built</dt>
            <dd className="font-mono text-[11px] tabular-nums text-[#5C5349] dark:text-[#D6CDC0]">
              {formattedBuild}
            </dd>
          </div>
        </dl>

        <div className="pt-3 border-t border-[#F2EFE9] dark:border-[#2E2822]">
          {isConfirmingClear ? (
            <div className="space-y-2.5">
              <p className="text-xs text-[#433D36] dark:text-[#D6CDC0] leading-relaxed">
                Clear the active Google API key? You will be prompted to enter a key the next time AI results are needed.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsConfirmingClear(false)}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium text-[#5C5349] dark:text-[#D6CDC0] bg-[#F2EFE9] dark:bg-[#2A241E] hover:bg-[#EAE5DC] dark:hover:bg-[#332C24] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearApiKey();
                    setIsConfirmingClear(false);
                    setJustCleared(true);
                  }}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium bg-[#B43C2E] dark:bg-[#C94A3B] text-white hover:bg-[#992F23] dark:hover:bg-[#B43C2E] transition-colors cursor-pointer"
                >
                  Confirm
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={!hasActiveApiKey}
                onClick={() => {
                  setJustCleared(false);
                  setIsConfirmingClear(true);
                }}
                className="px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-[#1B1713] border border-[#DDD6CA] dark:border-[#3D352B] text-[#5C5349] dark:text-[#D6CDC0] hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A] disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
              >
                Clear API Key
              </button>
              {justCleared ? (
                <span className="text-[11px] text-[#3F624D] dark:text-[#7FB092]">
                  Cleared
                </span>
              ) : !hasActiveApiKey ? (
                <span className="text-[11px] text-[#6E655B] dark:text-[#9E9487]">
                  No key set
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

