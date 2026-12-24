/**
 * A short note to the person who runs this server: feedback, or a problem. The technical
 * context that will be sent is shown first, and nothing personal is included.
 */

import React, { useEffect, useId, useState } from 'react';
import { Button } from '../ui/Button';
import { Dialog, DialogFooter, DialogHeader } from '../ui/Dialog';
import { Field, Textarea } from '../ui/Field';
import {
  reportContext,
  sendFeedback,
  type FeedbackKind,
  type ReportContext,
} from '../../utils/clientReports';
import { screenWords, type PageScreen } from '../../utils/pageScreen';

export interface FeedbackDialogProps {
  open: boolean;
  onClose: () => void;
  screen?: PageScreen;
  /** Prefills a problem report, e.g. from a failed song. */
  kind?: FeedbackKind;
  note?: string;
  joinCode?: string;
  /** Guest pages say the result in their own live region. */
  onSent?: (words: string) => void;
}

export const FeedbackDialog: React.FC<FeedbackDialogProps> = ({
  open,
  onClose,
  screen,
  kind: initialKind = 'feedback',
  note,
  joinCode,
  onSent,
}) => {
  const titleId = useId();
  const descId = useId();
  const noteId = useId();
  const [kind, setKind] = useState<FeedbackKind>(initialKind);
  const [message, setMessage] = useState('');
  const [context, setContext] = useState<ReportContext | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKind(initialKind);
    setMessage('');
    setError('');
    setSent(false);
    setBusy(false);
    void reportContext(screen, note).then(setContext);
  }, [open, initialKind, screen, note]);

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      await sendFeedback({ kind, message, screen, note, joinCode });
      const words = 'Thanks. The person who runs this will see it.';
      setSent(true);
      onSent?.(words);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The note could not be sent. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      titleId={titleId}
      descriptionId={descId}
      size="md"
      dataModal="feedback"
      testId="feedback-dialog"
    >
      <DialogHeader
        title="Send feedback"
        titleId={titleId}
        description="A note for the person who runs this server. It stays on that server."
        descriptionId={descId}
        onClose={onClose}
        closeLabel="Close feedback"
      />

      {sent ? (
        <p role="status" className="text-base text-theme-text">
          Thanks. The person who runs this will see it.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button
              variant={kind === 'feedback' ? 'secondary' : 'ghost'}
              aria-pressed={kind === 'feedback'}
              onClick={() => setKind('feedback')}
            >
              Feedback
            </Button>
            <Button
              variant={kind === 'problem' ? 'secondary' : 'ghost'}
              aria-pressed={kind === 'problem'}
              onClick={() => setKind('problem')}
            >
              A problem
            </Button>
          </div>
          <Field label="Your note" htmlFor={noteId}>
            <Textarea
              id={noteId}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={4}
              maxLength={2000}
            />
          </Field>
          {context && (
            <div className="space-y-1 text-sm text-theme-text-muted">
              <p>This will be sent with the note:</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {context.version && <li>Karaoke Studio {context.version}</li>}
                <li>From {screenWords(context.screen)}</li>
                <li>{context.browser}</li>
                {context.note && <li>The last error: {context.note}</li>}
              </ul>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-theme-danger">
              {error}
            </p>
          )}
        </div>
      )}

      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          {sent ? 'Close' : 'Cancel'}
        </Button>
        {!sent && (
          <Button
            variant="secondary"
            loading={busy}
            loadingLabel="Sending"
            onClick={() => void send()}
          >
            Send
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  );
};
