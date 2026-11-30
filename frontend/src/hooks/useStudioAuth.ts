/**
 * Studio Authentication & Profile Hook
 *
 * Manages passphrase-protected workspace authentication status,
 * current user profile, and automatic prompting on unauthorized API events. `signOut`
 * forgets this browser's sign-in (for a computer other people use), after which the
 * passphrase is asked for again.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  apiFetch,
  getAuthToken,
  setAuthToken as saveAuthToken,
  clearAuth,
  clearAuthToken,
  getAuthUser,
  setAuthUser,
  setShowToken,
  AUTH_UNAUTHORIZED_EVENT,
} from '../api';
import { clearAdminToken } from '../utils/adminSession';
import { clearWatchedSongs } from '../utils/readyNotice';

export function useStudioAuth() {
  const [authRequired, setAuthRequired] = useState(false);
  // Whether the server has an owner who can change its settings (it has an admin passphrase)
  const [adminEnabled, setAdminEnabled] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(() => Boolean(getAuthToken()));
  const [internalShowAuthModal, setInternalShowAuthModal] = useState(false);
  const [currentUser, setCurrentUser] = useState(() => getAuthUser());
  const [authToken, setAuthToken] = useState(() => getAuthToken() || '');

  // Check server auth requirement on load
  useEffect(() => {
    apiFetch('/api/auth/status')
      .then((res) => res.json())
      .then((data) => {
        setAdminEnabled(data.admin === true);
        if (data.auth_required) {
          setAuthRequired(true);
          if (!data.authenticated) {
            clearAuthToken();
            setAuthToken('');
            setIsAuthenticated(false);
            setInternalShowAuthModal(true);
          } else {
            setIsAuthenticated(true);
            if (typeof data.username === 'string' && data.username.trim()) {
              const serverUser = data.username.trim();
              if (getAuthUser() === 'Friend') {
                setAuthUser(serverUser);
                setCurrentUser(serverUser);
              }
            }
          }
        } else {
          setAuthRequired(false);
          setIsAuthenticated(true);
          setInternalShowAuthModal(false);
        }
      })
      .catch(() => {});

    const handleUnauthorized = () => {
      clearAuthToken();
      setAuthRequired(true);
      setIsAuthenticated(false);
      setAuthToken('');
      setInternalShowAuthModal(true);
    };
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
  }, []);

  const isAuthLocked = authRequired && !isAuthenticated;
  const showAuthModal = internalShowAuthModal || isAuthLocked;

  const setShowAuthModal = useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      setInternalShowAuthModal((prev) => {
        const next = typeof value === 'function' ? value(prev) : value;
        if (!next && authRequired && !isAuthenticated) {
          return true;
        }
        return next;
      });
    },
    [authRequired, isAuthenticated]
  );

  const handleAuthSuccess = useCallback((username: string, token: string) => {
    const cleanUser = username.trim() || 'Friend';
    setCurrentUser(cleanUser);
    setAuthUser(cleanUser);
    setAuthToken(token);
    saveAuthToken(token);
    setIsAuthenticated(true);
    setInternalShowAuthModal(false);
  }, []);

  // Signing out of a studio that has a passphrase: the server drops its cookies, and this
  // browser forgets every token it holds (the studio's, a show's, the owner's) and the
  // nickname. The gate then asks for the passphrase. A server that cannot be reached still
  // signs this browser out: its tokens are what it would have sent.
  const signOut = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Offline: the cookies go with the next sign-in
    }
    clearAuth();
    setShowToken(null);
    clearAdminToken();
    clearWatchedSongs();
    setCurrentUser(getAuthUser());
    setAuthToken('');
    setIsAuthenticated(false);
    setInternalShowAuthModal(true);
  }, []);

  return {
    authRequired,
    adminEnabled,
    isAuthenticated,
    isAuthLocked,
    showAuthModal,
    setShowAuthModal,
    currentUser,
    setCurrentUser,
    authToken,
    setAuthToken,
    handleAuthSuccess,
    signOut,
  };
}
