import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Eye, EyeOff, KeyRound, X } from 'lucide-react';

interface ApiKeyDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveKey: (apiKey: string) => void;
}

export const ApiKeyDialog: React.FC<ApiKeyDialogProps> = ({
  isOpen,
  onClose,
  onSaveKey,
}) => {
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setKeyInput('');
      setShowKey(false);
      setValidationError(null);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = keyInput.trim().replace(/^["']+|["']+$/g, '').trim();
    if (!cleaned) {
      setValidationError('Please paste a Google AI (Gemini) API key.');
      inputRef.current?.focus();
      return;
    }
    if (/\s/.test(cleaned)) {
      setValidationError('API keys cannot contain spaces or line breaks.');
      inputRef.current?.focus();
      return;
    }
    if (/^https?:\/\//i.test(cleaned)) {
      setValidationError('Please paste the API key itself, not a URL.');
      inputRef.current?.focus();
      return;
    }
    if (!/^[\x21-\x7E]+$/.test(cleaned)) {
      setValidationError('API key contains invalid characters.');
      inputRef.current?.focus();
      return;
    }
    if (cleaned.length < 20) {
      setValidationError('This API key looks too short or incomplete.');
      inputRef.current?.focus();
      return;
    }
    if (cleaned.length > 256) {
      setValidationError('This API key looks too long. Make sure no extra text was pasted.');
      inputRef.current?.focus();
      return;
    }
    onSaveKey(cleaned);
  };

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
        aria-labelledby="api-key-dialog-title"
        className="w-full max-w-md bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] rounded-2xl shadow-lg p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#783B25] dark:text-[#E3A48A]" />
            <h2
              id="api-key-dialog-title"
              className="font-serif text-lg font-semibold tracking-tight text-[#26231F] dark:text-[#F1EAE0]"
            >
              Google Gemini API Key Required
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close API key dialog"
            title="Close"
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#6E655B] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0] hover:bg-[#F2EFE9] dark:hover:bg-[#2E2822] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#433D36] dark:text-[#D6CDC0] leading-relaxed">
          For AI results to work, Wordy uses your own free Google API key. The key will be stored safely in your browser and used only when requesting Gemini results.
        </p>

        <div className="rounded-xl bg-[#FCFBF8] dark:bg-[#1B1713] border border-[#EAE5DC] dark:border-[#2E2822] p-3.5 space-y-2 text-xs text-[#433D36] dark:text-[#D6CDC0]">
          <p className="font-semibold text-[#26231F] dark:text-[#F1EAE0]">
            How to get a free key:
          </p>
          <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
            <li>
              Open{' '}
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 font-medium text-[#783B25] dark:text-[#E3A48A] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70] rounded"
              >
                <span>Google AI Studio API Keys</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>{' '}
              and sign in with your Google account.
            </li>
            <li>
              Click <span className="font-medium text-[#26231F] dark:text-[#F1EAE0]">Create API key</span> (free tier works with no billing required). Keep the key&apos;s default values unless you care.
            </li>
            <li>Copy the generated key and paste it below.</li>
          </ol>
          <p className="pt-0.5 text-[11px] text-[#6E655B] dark:text-[#9E9487]">
            Need help? See Google&apos;s{' '}
            <a
              href="https://ai.google.dev/gemini-api/docs/api-key"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-[#783B25] dark:text-[#E3A48A] hover:underline"
            >
              <span>Gemini API key guide</span>
              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
            </a>
            .
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor="byok-gemini-input"
              className="block text-xs font-medium text-[#26231F] dark:text-[#F1EAE0]"
            >
              Google AI API Key
            </label>
            <div className="relative flex items-center">
              <input
                ref={inputRef}
                id="byok-gemini-input"
                type={showKey ? 'text' : 'password'}
                value={keyInput}
                onChange={(e) => {
                  setKeyInput(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="AIza..."
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full h-9 pl-3 pr-9 bg-white dark:bg-[#171411] border border-[#DDD6CA] dark:border-[#3D352B] rounded-lg text-xs font-mono text-[#26231F] dark:text-[#F1EAE0] placeholder:text-[#9B9082] dark:placeholder:text-[#786F63] focus:outline-none focus:border-[#8C4A32] dark:focus:border-[#D68D70] focus:ring-2 focus:ring-[#8C4A32]/15 dark:focus:ring-[#D68D70]/20"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                title={showKey ? 'Hide API key' : 'Show API key'}
                className="absolute right-1.5 inline-flex items-center justify-center w-6 h-6 rounded-md text-[#6E655B] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0] hover:bg-[#F2EFE9] dark:hover:bg-[#2E2822] transition-colors"
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            {validationError && (
              <p className="text-[11px] text-[#B43C2E] dark:text-[#E57B6E]">
                {validationError}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#5C5349] dark:text-[#D6CDC0] bg-[#F2EFE9] dark:bg-[#2A241E] hover:bg-[#EAE5DC] dark:hover:bg-[#332C24] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#783B25] dark:bg-[#8C4A32] text-[#FCFBF8] hover:bg-[#5B2A1A] dark:hover:bg-[#A1583E] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
            >
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
