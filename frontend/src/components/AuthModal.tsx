/**
 * Authentication Modal Component
 *
 * The studio access gate: shared passphrase plus a nickname. It sits above every other
 * layer. While a passphrase is required and nobody is signed in it cannot be dismissed (no
 * close button, Escape and backdrop clicks ignored); opened from the profile button to switch
 * nickname it can be closed, and when the server has no passphrase it only asks for the
 * nickname. Opened that way on a server with a passphrase it also signs this browser out,
 * and on any server it says how many achievements the nickname has, with the way to them.
 *
 * The passphrase can be shown (Show, beside the field): it is a word somebody else chose,
 * typed once, and a wrong try counts against the address.
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { AlertCircle } from 'lucide-react';
import { apiFetch, getAuthUser, setAuthToken, setAuthUser } from '../api';
import { Dialog } from './ui/Dialog';
import { Button } from './ui/Button';
import { TEXT_LIMITS } from '../utils/textLimits';
import { ACHIEVEMENTS } from '../utils/achievements';
import { readAchievements } from '../utils/achievementLog';
import type { RequestBody } from '../apiSchema';
import { fieldFocus } from './ui/variants';
import { signInRefusal } from '../utils/signInRefusal';

interface AuthModalProps {
  isOpen: boolean;
  onSuccess: (username: string, token: string) => void;
  onClose?: () => void;
  /** Switching profile while signed in: Escape, a backdrop click or Cancel close it. */
  dismissable?: boolean;
  /** False when the server has no passphrase (APP_PASSWORD unset): nickname only. */
  requirePassword?: boolean;
  /** Signs this browser out. Offered while switching profile on a server with a passphrase. */
  onSignOut?: () => Promise<void> | void;
  /** Opens the list of achievements. Offered while switching profile. */
  onOpenAchievements?: () => void;
}

const inputCls = `w-full min-h-[44px] border border-theme-border bg-transparent px-3.5 py-2.5 text-base text-theme-text placeholder:text-theme-text-muted ${fieldFocus} mouse:text-sm`;
const labelCls = 'block text-sm font-semibold text-theme-text';

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onSuccess,
  onClose,
  dismissable = false,
  requirePassword = true,
  onSignOut,
  onOpenAchievements,
}) => {
  const canDismiss = dismissable && Boolean(onClose);
  // The signed-in nickname's achievements, read each time the dialog opens
  const showAchievements = isOpen && canDismiss && Boolean(onOpenAchievements);
  const earnedCount = useMemo(
    () => (showAchievements ? Object.keys(readAchievements().earned).length : 0),
    [showAchievements]
  );
  // Only someone signed in to a studio with a passphrase has anything to sign out of
  const canSignOut = canDismiss && requirePassword && Boolean(onSignOut);
  const [signingOut, setSigningOut] = useState(false);
  const [password, setPassword] = useState('');
  // The passphrase is somebody else's word, typed once, often on a phone: it can be shown
  const [shown, setShown] = useState(false);
  const [username, setUsername] = useState(() => (getAuthUser() === 'Friend' ? '' : getAuthUser()));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const usernameInputRef = useRef<HTMLInputElement>(null);

  // Fresh fields each time it opens, and when it turns from switching profile into the gate
  // (signing out leaves it open): the last person's nickname must not be waiting in it
  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setShown(false);
      setError(null);
      const savedUser = getAuthUser();
      setUsername(savedUser === 'Friend' ? '' : savedUser);
    }
  }, [isOpen, canDismiss]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await onSignOut?.();
    } finally {
      setSigningOut(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPassword = password.trim();
    const trimmedUsername = username.trim();

    if (requirePassword && !trimmedPassword) {
      setError('Please enter the studio passphrase');
      passwordInputRef.current?.focus();
      return;
    }

    if (!trimmedUsername) {
      setError('Please enter a username / nickname');
      usernameInputRef.current?.focus();
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          password: trimmedPassword,
          username: trimmedUsername,
        } satisfies RequestBody<'/api/auth/login', 'post'>),
      });

      if (!res.ok) {
        // Only a 401 is about the passphrase: a proxy's error page while the server
        // restarts must not read as a wrong one
        throw new Error(await signInRefusal(res, 'Incorrect passphrase. Please try again.'));
      }

      const data = await res.json();
      const confirmedUser = (data.username || trimmedUsername).trim();
      const token = data.token || trimmedPassword;

      setAuthToken(token);
      setAuthUser(confirmedUser);
      setPassword('');

      onSuccess(confirmedUser, token);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  // What the button is dimmed for, in the order the fields are in
  const needsPassphrase = requirePassword && !password.trim();
  const needsNickname = !username.trim();
  const toDo = canDismiss ? 'switch' : 'enter';
  const waitingFor =
    needsPassphrase && needsNickname
      ? `Type the passphrase and a nickname to ${toDo}.`
      : needsPassphrase
        ? `Type the passphrase to ${toDo}.`
        : needsNickname
          ? `Type a nickname to ${toDo}.`
          : null;

  return (
    <Dialog
      open={isOpen}
      onClose={canDismiss ? onClose : undefined}
      titleId="auth-modal-title"
      descriptionId="auth-modal-desc"
      size="md"
      layer="gate"
      dismissOnBackdrop={canDismiss}
      dismissOnEscape={canDismiss}
      showDragHandle
      initialFocusRef={requirePassword ? passwordInputRef : usernameInputRef}
      overlayClassName="bg-theme-overlay/90"
    >
      <div className="space-y-5 sm:space-y-6">
        <div className="space-y-3 border-b-2 border-theme-border pb-4">
          <h2
            id="auth-modal-title"
            className="ks-display text-[36px] font-black leading-[0.9] text-theme-text sm:text-[44px]"
          >
            {canDismiss ? 'Switch Profile' : 'Welcome to Karaoke Studio'}
          </h2>
          <p id="auth-modal-desc" className="text-base text-theme-text-muted">
            {requirePassword
              ? 'Enter the passphrase you were given and pick a name for your songs.'
              : 'Choose the nickname your new tracks are tagged with.'}
          </p>
        </div>

        {error && (
          <div
            className="flex items-start gap-2 text-sm font-semibold text-theme-danger"
            role="alert"
            aria-live="assertive"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {requirePassword && (
            <div className="space-y-1.5">
              <label htmlFor="auth-password" className={labelCls}>
                Studio passphrase
              </label>
              <div className="flex items-stretch gap-2">
                <input
                  ref={passwordInputRef}
                  id="auth-password"
                  name="password"
                  type={shown ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  required
                  className={`${inputCls} min-w-0 flex-1`}
                />
                {/* Named by what it shows, with the rest for a screen reader: a label of its
                    own would make this a second "passphrase" control for a password manager */}
                <Button
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => setShown((was) => !was)}
                  data-testid="auth-show-passphrase"
                >
                  {shown ? 'Hide' : 'Show'}
                  <span className="sr-only"> passphrase</span>
                </Button>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="auth-username" className={labelCls}>
              Your nickname
            </label>
            <input
              ref={usernameInputRef}
              id="auth-username"
              name="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={TEXT_LIMITS.singer}
              required
              className={inputCls}
            />
            <p className="text-sm text-theme-text-muted">
              Songs you make are listed under this name.
            </p>
          </div>

          <Button
            type="submit"
            variant="primary"
            fullWidth
            disabled={Boolean(waitingFor)}
            aria-describedby={waitingFor ? 'auth-waiting-for' : undefined}
            loading={loading}
          >
            {canDismiss ? 'Switch Profile' : 'Enter Studio'}
          </Button>
          {/* A dimmed button says nothing by itself: this says what it waits for */}
          {waitingFor && (
            <p id="auth-waiting-for" className="text-sm text-theme-text-muted">
              {waitingFor}
            </p>
          )}
          {canDismiss && (
            <Button variant="ghost" fullWidth onClick={onClose}>
              Cancel
            </Button>
          )}
        </form>

        {showAchievements && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t-2 border-theme-border pt-4">
            <p className="text-sm text-theme-text-muted">
              <span className="tabular-nums">
                {earnedCount} of {ACHIEVEMENTS.length}
              </span>{' '}
              achievements earned under {getAuthUser()}.
            </p>
            <Button
              variant="secondary"
              onClick={onOpenAchievements}
              data-testid="open-achievements"
            >
              Achievements
            </Button>
          </div>
        )}

        {canSignOut && (
          <div className="space-y-3 border-t-2 border-theme-border pt-4">
            <p className="text-sm text-theme-text-muted">
              On a computer other people use, sign out when you are done. The passphrase and a
              nickname are asked for the next time the studio is opened here.
            </p>
            <Button
              variant="secondary"
              fullWidth
              onClick={() => void handleSignOut()}
              loading={signingOut}
              data-testid="sign-out"
            >
              Sign out
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
};
