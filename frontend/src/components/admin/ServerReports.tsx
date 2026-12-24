/**
 * Feedback people sent and browser errors the pages reported, on the Server stats page.
 * The owner can dismiss a note that has been dealt with, and clear the error rollup.
 */

import React, { useState } from 'react';
import { apiFetch, readApiError } from '../../api';
import { adminHeaders } from '../../utils/adminSession';
import {
  asReports,
  reportKindWords,
  type ClientErrorSample,
  type FeedbackReport,
  type ServerReports as Reports,
} from '../../utils/serverStats';
import { momentWords, plural } from '../../utils/statsFormat';
import { Button } from '../ui/Button';
import { NOTE, Section } from './statsSection';

export interface ServerReportsProps {
  reports: unknown;
  onChanged: () => void;
}

const FeedbackRow: React.FC<{
  item: FeedbackReport;
  busy: boolean;
  onDismiss: (id: string) => void;
}> = ({ item, busy, onDismiss }) => (
  <li className="space-y-1 py-3">
    <p className="text-base text-theme-text">{item.message}</p>
    <p className={NOTE}>
      {reportKindWords(item.kind)} from {item.screen}
      {item.browser ? ` · ${item.browser}` : ''}
      {item.version ? ` · ${item.version}` : ''}
      {` · ${momentWords(item.at)}`}
    </p>
    {item.note && <p className={NOTE}>The last error: {item.note}</p>}
    <Button
      variant="ghost"
      size="sm"
      disabled={busy}
      onClick={() => onDismiss(item.id)}
      aria-label={`Dismiss: ${item.message}`}
    >
      Dismiss
    </Button>
  </li>
);

const ErrorRow: React.FC<{ sample: ClientErrorSample }> = ({ sample }) => (
  <li className="py-3">
    <p className="text-base text-theme-text">{sample.message}</p>
    <p className={NOTE}>
      {reportKindWords(sample.kind)} on {sample.screen}
      {` · ${plural(sample.count, 'time', 'times')}`}
      {` · last ${momentWords(sample.last_at)}`}
    </p>
  </li>
);

export const ServerReports: React.FC<ServerReportsProps> = ({ reports, onChanged }) => {
  const parsed = asReports(reports);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!parsed) return null;

  const dismiss = async (id: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(`/api/admin/feedback/${id}`, {
        method: 'DELETE',
        headers: adminHeaders(),
      });
      if (!res.ok) throw new Error(await readApiError(res, 'That note could not be dismissed.'));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That note could not be dismissed.');
    } finally {
      setBusy(false);
    }
  };

  const clearErrors = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/admin/client-errors', {
        method: 'DELETE',
        headers: adminHeaders(),
      });
      if (!res.ok) throw new Error(await readApiError(res, 'The errors could not be cleared.'));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The errors could not be cleared.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section id="reports" title="Feedback and browser errors">
      {parsed.feedback.length === 0 ? (
        <p className={NOTE}>Nobody has sent a note.</p>
      ) : (
        <ul className="divide-y divide-theme-border-subtle">
          {parsed.feedback.map((item) => (
            <FeedbackRow
              key={item.id}
              item={item}
              busy={busy}
              onDismiss={(id) => void dismiss(id)}
            />
          ))}
        </ul>
      )}

      <h4 className="mt-5 text-sm font-semibold text-theme-text">Browser errors</h4>
      {parsed.errors.total === 0 ? (
        <p className={`mt-2 ${NOTE}`}>No browser errors have been reported.</p>
      ) : (
        <>
          <p className={`mt-2 ${NOTE}`}>
            {plural(parsed.errors.total, 'report', 'reports')} kept, counted when the same error
            came again.
          </p>
          <ul className="divide-y divide-theme-border-subtle">
            {parsed.errors.samples.map((sample) => (
              <ErrorRow key={`${sample.kind}|${sample.screen}|${sample.message}`} sample={sample} />
            ))}
          </ul>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2"
            disabled={busy}
            onClick={() => void clearErrors()}
          >
            Clear browser errors
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-theme-danger">
          {error}
        </p>
      )}
    </Section>
  );
};

export type { Reports };
