"use client";

import { useMemo, useState } from 'react';
import styles from '../workspace/supplier-review/supplier-review.module.css';

type Reviewer = { id: string; firstName?: string; lastName?: string; email?: string };
type Supplier = { id: string; legalName?: string; tradingName?: string; registrationNumber?: string };
type ReviewCase = {
  id: string;
  caseNumber: string;
  status: string;
  decisionSource?: string;
  openedAt?: string;
  supplier?: Supplier | null;
  assignedReviewer?: Reviewer | null;
};
type OcrField = { certificate?: string | null; qr?: string | null; match?: boolean; note?: string | null };
type OcrResult = {
  comparison?: string;
  decision?: string;
  durationMs?: number;
  fields?: Record<string, OcrField>;
  reasons?: string[];
  notes?: string[];
};
type Certificate = { id: string; documentType: string; status: string; createdAt?: string; ocrResult?: OcrResult | null };
type CaseDetail = { verificationCase: ReviewCase; documents: Certificate[] };
type Filter = 'all' | 'waiting' | 'in_review';

function supplierName(item: ReviewCase) {
  return item.supplier?.tradingName || item.supplier?.legalName || 'Supplier';
}

function reviewerName(reviewer?: Reviewer | null) {
  return reviewer ? [reviewer.firstName, reviewer.lastName].filter(Boolean).join(' ') || reviewer.email || 'Assigned reviewer' : '';
}

function formatDate(value?: string) {
  if (!value) return 'Unknown';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
}

export default function PlatformReviewQueue({ initialCases, reviewerId }: { initialCases: ReviewCase[]; reviewerId?: string }) {
  const [cases, setCases] = useState(initialCases);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<CaseDetail | null>(null);
  const [reviewerNote, setReviewerNote] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);

  const visibleCases = useMemo(() => cases.filter((item) =>
    filter === 'all' || (filter === 'waiting' ? item.status === 'open' : item.status === 'in_progress'),
  ), [cases, filter]);
  const waitingCount = cases.filter((item) => item.status === 'open').length;
  const inReviewCount = cases.filter((item) => item.status === 'in_progress').length;

  async function loadQueue() {
    const response = await fetch('/api/supplier-review?queue=1', { cache: 'no-store' });
    const data = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(data)) throw new Error(data?.message || 'Could not refresh the queue.');
    setCases(data as ReviewCase[]);
  }

  async function openCase(caseId: string) {
    setPending(true);
    setMessage('');
    try {
      const response = await fetch(`/api/supplier-review?caseId=${encodeURIComponent(caseId)}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.message || 'Could not open this case.');
      setSelected(data as CaseDetail);
      setReviewerNote('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not open this case.');
    } finally {
      setPending(false);
    }
  }

  async function sendAction(body: Record<string, unknown>) {
    setPending(true);
    setMessage('');
    try {
      const response = await fetch('/api/supplier-review', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.message || 'The review action could not be completed.');
      return data;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The review action could not be completed.');
      return null;
    } finally {
      setPending(false);
    }
  }

  async function takeCase() {
    if (!selected) return;
    const result = await sendAction({ action: 'take', caseId: selected.verificationCase.id });
    if (!result) return;
    await loadQueue();
    await openCase(selected.verificationCase.id);
    setMessage('Case assigned to you. Review the certificate and record a decision.');
  }

  async function decide(reviewDecision: 'approved' | 'rejected' | 'requires_changes') {
    if (!selected) return;
    if (reviewDecision === 'requires_changes' && !reviewerNote.trim()) {
      setMessage('Add a note explaining what the supplier needs to correct.');
      return;
    }
    const result = await sendAction({
      action: 'decision', caseId: selected.verificationCase.id, reviewDecision, reviewerNote: reviewerNote.trim(),
    });
    if (!result) return;
    const completedName = supplierName(selected.verificationCase);
    setSelected(null);
    setReviewerNote('');
    await loadQueue();
    setMessage(`${completedName}: ${reviewDecision === 'requires_changes' ? 'changes requested' : reviewDecision}. Decision recorded.`);
  }

  const activeReviewer = selected?.verificationCase.assignedReviewer;
  const mayDecide = selected?.verificationCase.status === 'in_progress' && activeReviewer?.id === reviewerId;
  const certificate = selected?.documents.find((doc) => /\bcac\b/i.test(doc.documentType));
  const ocr = certificate?.ocrResult;

  return <div className={styles.stack}>
    <div className={styles.stats}>
      <article><span>Needs review</span><strong>{waitingCount}</strong></article>
      <article><span>In review</span><strong>{inReviewCount}</strong></article>
      <article><span>Completed by OCR</span><strong>Automatic</strong></article>
    </div>

    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div><h2>Manual review queue</h2><p>OCR matches and mismatches are decided automatically. Only uncertain cases appear here.</p></div>
        <button className={styles.secondaryButton} type="button" disabled={pending} onClick={() => void loadQueue()}>Refresh queue</button>
      </div>
      <div className={styles.filters} role="tablist" aria-label="Filter verification cases">
        {([['all', 'All cases'], ['waiting', 'Needs review'], ['in_review', 'In review']] as const).map(([value, label]) =>
          <button key={value} type="button" role="tab" aria-selected={filter === value} className={filter === value ? styles.activeTab : ''} onClick={() => setFilter(value)}>{label}</button>,
        )}
      </div>
      {visibleCases.length === 0 ? <div className={styles.empty}><strong>No cases in this view</strong><p>Unreadable or uncertain certificate checks will appear here.</p></div> :
        <div className={styles.queueList}>
          {visibleCases.map((item) => <article key={item.id} className={styles.queueRow}>
            <div><strong>{supplierName(item)}</strong><small>{item.supplier?.registrationNumber || item.caseNumber}</small></div>
            <div><span className={`${styles.badge} ${item.status === 'open' ? styles.badgeWaiting : styles.badgeReview}`}>{item.status === 'open' ? 'Needs review' : `In review · ${reviewerName(item.assignedReviewer)}`}</span><small>Submitted {formatDate(item.openedAt)}</small></div>
            <button className={styles.primaryButton} type="button" disabled={pending} onClick={() => void openCase(item.id)}>Open case</button>
          </article>)}
        </div>}
    </section>

    {selected && <section className={styles.panel} aria-labelledby="review-case-title">
      <div className={styles.panelHeader}>
        <div><p className={styles.eyebrow}>Case {selected.verificationCase.caseNumber}</p><h2 id="review-case-title">{supplierName(selected.verificationCase)}</h2><p>{selected.verificationCase.supplier?.registrationNumber || 'Registration number not provided'}</p></div>
        <span className={`${styles.badge} ${mayDecide ? styles.badgeReview : styles.badgeWaiting}`}>{mayDecide ? 'Assigned to you' : activeReviewer ? `Taken by ${reviewerName(activeReviewer)}` : 'Waiting to be taken'}</span>
      </div>
      <div className={styles.reviewGrid}>
        <div className={styles.certificatePanel}>
          <h3>Uploaded CAC certificate</h3>
          {certificate ? <>
            <iframe title="Uploaded supplier certificate" src={`/api/supplier-review/cases/${selected.verificationCase.id}/documents/${certificate.id}/file`} />
            <a href={`/api/supplier-review/cases/${selected.verificationCase.id}/documents/${certificate.id}/file`} target="_blank" rel="noreferrer">Open full document</a>
          </> : <p>No CAC certificate is attached to this case.</p>}
        </div>
        <div className={styles.comparisonPanel}>
          <h3>OCR comparison</h3>
          {ocr?.fields && Object.keys(ocr.fields).length ? <div className={styles.comparisonTable}>
            {Object.entries(ocr.fields).map(([field, values]) => <div key={field} className={styles.comparisonRow}>
              <strong>{field.replace(/_/g, ' ')}</strong>
              <span><small>Printed certificate</small>{values.certificate || 'Not read'}</span>
              <span><small>QR code</small>{values.qr || 'Not readable'}</span>
              <b className={values.match ? styles.match : styles.unreadable}>{values.match ? 'Match' : values.note || 'Review'}</b>
            </div>)}
          </div> : <p>OCR details are unavailable. Inspect the uploaded certificate manually.</p>}
          {(ocr?.reasons ?? []).map((reason, index) => <p key={`${index}-${reason}`} className={styles.reason}>{reason}</p>)}
          {typeof ocr?.durationMs === 'number' && <small>Automated check completed in {(ocr.durationMs / 1000).toFixed(1)} seconds.</small>}
        </div>
      </div>

      {!mayDecide && !activeReviewer && <button className={styles.primaryButton} type="button" disabled={pending} onClick={() => void takeCase()}>{pending ? 'Taking case…' : 'Take case'}</button>}
      {!mayDecide && activeReviewer && activeReviewer.id !== reviewerId && <p className={styles.notice}>This case is assigned to another reviewer. You can view it, but only that reviewer can decide it.</p>}
      {mayDecide && <div className={styles.decisionArea}>
        <label htmlFor="reviewer-note">Reviewer note <span>(required when requesting changes)</span></label>
        <textarea id="reviewer-note" value={reviewerNote} maxLength={2000} onChange={(event) => setReviewerNote(event.target.value)} placeholder="Record the reason for your decision or tell the supplier what to correct." />
        <div className={styles.actions}>
          <button className={styles.primaryButton} type="button" disabled={pending} onClick={() => void decide('approved')}>Approve</button>
          <button className={styles.rejectButton} type="button" disabled={pending} onClick={() => void decide('rejected')}>Reject</button>
          <button className={styles.secondaryButton} type="button" disabled={pending || !reviewerNote.trim()} onClick={() => void decide('requires_changes')}>Request clearer certificate</button>
        </div>
      </div>}
    </section>}

    {message && <p className={styles.message} role="status">{message}</p>}
  </div>;
}
