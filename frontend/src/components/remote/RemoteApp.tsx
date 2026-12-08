/**
 * The root of the remote (`/?remote=1`): the host's phone, behind the sign-in a host screen
 * asks for. It stands in for `App`, as `ShowApp` does.
 *
 * The sign-in takes what the host screen takes (`useShowAuth`): the studio passphrase or,
 * on a server that has one, the show passphrase a venue's host is given. A sign-in that
 * ends while the remote is open asks again in its place: nothing plays here, so there is
 * nothing to keep going behind the question, and the song on stage is the host screen's.
 */

import React from 'react';
import { useConnectionNotice } from '../../hooks/useConnectionNotice';
import { useShowAuth } from '../../hooks/useShowAuth';
import { useUpdatePrompt } from '../../hooks/useUpdatePrompt';
import { ShowSignIn } from '../show/ShowSignIn';
import { RemoteScreen } from './RemoteScreen';

export const RemoteApp: React.FC = () => {
  const auth = useShowAuth();
  useConnectionNotice();
  // The remote plays nothing and keeps nothing: a reload onto a newer build loses nothing
  useUpdatePrompt();
  if (auth.access === 'checking') return null;
  if (auth.access !== 'open') {
    return (
      <ShowSignIn
        hasShowPassphrase={auth.hasShowPassphrase}
        onSignIn={auth.signIn}
        opens="remote"
      />
    );
  }
  return <RemoteScreen session={auth.session} />;
};
