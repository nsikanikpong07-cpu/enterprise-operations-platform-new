"use client";

import { useState, type FormEvent } from 'react';
import styles from '../supplier-workspace/business-profile/business-profile.module.css';

type SupplierDocument = {
  id: string;
  documentType: string;
  documentNumber?: string | null;
  issuedAt?: string | null;
  expiresAt?: string | null;
  status: 'pending' | 'valid' | 'expired' | 'rejected' | string;
  createdAt: string;
};

type VerificationSummary = {
  status?: string;
  decisionSource?: string | null;
  reviewerNote?: string | null;
  ocr?: { decision?: string; durationMs?: number; reasons?: string[] } | null;
};

function statusLabel(status: string) {
  return ({ pending: 'Under review', valid: 'Valid', expired: 'Expired', rejected: 'Changes requested' } as Record<string, string>)[status] ?? status;
}

export default function SupplierVerificationDocuments({ initialDocuments, initialStatus, initialVerification }: {
  initialDocuments: SupplierDocument[];
  initialStatus: string;
  initialVerification?: VerificationSummary | null;
}) {
  const [documents, setDocuments] = useState(initialDocuments);
  const [verificationStatus, setVerificationStatus] = useState(initialStatus);
  const [verification, setVerification] = useState<VerificationSummary | null>(initialVerification ?? null);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('file');
    if (!(file instanceof File) || file.size === 0) { setMessage('Choose a CAC certificate first.'); return; }
    if (file.size > 15 * 1024 * 1024) { setMessage('The certificate must be 15 MB or smaller.'); return; }
    setPending(true);
    setMessage('Uploading the certificate and checking its QR code. The automated check usually takes about 10–30 seconds.');
    try {
      const ticketResponse = await fetch('/api/supplier-workspace/documents/upload-ticket', { method: 'POST', cache: 'no-store' });
      const ticketData = await ticketResponse.json();
      if (!ticketResponse.ok || typeof ticketData?.ticket !== 'string' || typeof ticketData?.uploadUrl !== 'string') {
        throw Error(ticketData?.message ?? 'Could not prepare a secure certificate upload.');
      }
      const data = new FormData(); data.append('file', file, file.name);
      const response = await fetch(ticketData.uploadUrl, {
        method: 'POST',
        headers: { 'X-Supplier-Upload-Ticket': ticketData.ticket },
        body: data,
      });
      const result = await response.json();
      if (!response.ok) throw Error(result?.message ?? 'Certificate upload failed.');
      const refresh = await fetch('/api/supplier-workspace/documents', { cache: 'no-store' });
      const items = await refresh.json();
      if (refresh.ok && Array.isArray(items)) setDocuments(items);
      const summary: VerificationSummary | null = result?.verification && typeof result.verification === 'object'
        ? result.verification as VerificationSummary
        : null;
      const nextStatus = summary?.status ?? 'under_review';
      setVerificationStatus(nextStatus);
      setVerification(summary);
      form.reset();
      const elapsed = typeof summary?.ocr?.durationMs === 'number'
        ? ` Automated check completed in ${(summary.ocr.durationMs / 1000).toFixed(1)} seconds.`
        : '';
      setMessage(nextStatus === 'verified'
        ? `The company name and registration number matched. Your supplier profile is now eligible for the Vendor Hub.${elapsed}`
        : nextStatus === 'rejected'
          ? `The QR details did not match the printed certificate. The certificate was rejected.${elapsed}`
          : nextStatus === 'changes_requested'
            ? 'A reviewer requested a clearer or corrected certificate. See the reviewer note below.'
            : `The QR code could not be read confidently. A platform reviewer will review the certificate within 1 business day.${elapsed}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Certificate upload failed.');
    } finally { setPending(false); }
  }

  return <div className={styles.panelStack}>
    <section className={styles.panel}>
      <h2>Overall status</h2>
      <p>Your business becomes verified when all required checks are complete.</p>
      <span className={styles.statusPill}>{({ verified: 'Passed', rejected: 'Failed', under_review: 'Waiting for manual review', changes_requested: 'Changes requested' } as Record<string, string>)[verificationStatus] ?? verificationStatus.replace(/_/g, ' ')}</span>
      {verificationStatus === 'verified' && <p>The company name and registration number matched. Your supplier profile is eligible to appear in the Vendor Hub.</p>}
      {verificationStatus === 'rejected' && <p>The QR details did not match the printed certificate. Upload a corrected certificate if you believe this result is wrong.</p>}
      {verificationStatus === 'under_review' && <p>Estimated manual review time: within 1 business day. We’ll update this page when a reviewer completes the check.</p>}
      {verificationStatus === 'changes_requested' && <p>A platform reviewer needs a clearer or corrected certificate. {verification?.reviewerNote || 'Upload a clearer or corrected copy below.'}</p>}
      {verification?.ocr?.reasons?.map((reason, index) => <p key={`${index}-${reason}`}>{reason}</p>)}
    </section>
    <section className={styles.panel}>
      <h2>Your certificates</h2>
      {documents.length ? <ul className={styles.documentList}>{documents.map((document) => <li key={document.id}>
        <div><strong>{document.documentType}</strong><span>{statusLabel(document.status)}</span></div>
        <small>Submitted {new Date(document.createdAt).toLocaleDateString()}</small>
        {document.status === 'rejected' && <p>Changes were requested. Upload a clearer or corrected copy below.</p>}
      </li>)}</ul> : <p>No certificates have been submitted yet.</p>}
    </section>
    <section className={styles.panel}>
      <h2>{documents[0]?.status === 'rejected' ? 'Upload a replacement' : 'Upload CAC certificate'}</h2>
      <form className={styles.documentForm} onSubmit={upload}>
        <label>PDF, JPG or PNG · Maximum 15 MB<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required disabled={pending} /></label>
        <p>For best results, upload the original PDF or a clear scan.</p>
        <div className={styles.notice}>Automated OCR usually takes about 10–30 seconds on a clear certificate. If the QR code cannot be read, manual review is estimated within 1 business day. OCR compares the printed company name and registration number with the QR details.</div>
        <button type="submit" disabled={pending}>{pending ? 'Uploading and checking…' : 'Upload and verify'}</button>
      </form>
      {message && <p role="status">{message}</p>}
    </section>
  </div>;
}
