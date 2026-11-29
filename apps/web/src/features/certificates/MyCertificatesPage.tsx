import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Download, FileBadge } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import { errorText } from '../../utils/format';
import {
  certificateListQueryKey,
  certificateQueryKey,
  type CourseCertificate,
} from './certificates';

const pagePath = '/learning/certificates';
const endpoint = '/me/certificates';
const certificateDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

function DownloadCertificate({
  certificate,
  detailed,
  token,
}: {
  certificate: CourseCertificate;
  detailed: boolean;
  token: string;
}) {
  const { captureSession } = useAuth();
  const pending = useRef<AbortController | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  useLayoutEffect(() => () => pending.current?.abort(), []);

  const download = async () => {
    if (pending.current) return;
    const sessionCurrent = captureSession();
    const controller = new AbortController();
    pending.current = controller;
    setDownloading(true);
    setError('');
    try {
      const pdf = await request(
        `${endpoint}/${encodeURIComponent(certificate.id)}/pdf`,
        token,
        {
          responseType: 'blob',
          headers: { Accept: 'application/pdf' },
          signal: controller.signal,
          cache: 'no-store',
        },
      );
      if (controller.signal.aborted || !sessionCurrent()) return;
      if (pdf.type !== 'application/pdf')
        throw new Error(
          'The certificate PDF could not be prepared. Try downloading it again.',
        );
      const objectUrl = URL.createObjectURL(pdf);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `CodeNest-${certificate.certificateCode}.pdf`;
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
      }
    } catch (caught) {
      if (!controller.signal.aborted && sessionCurrent())
        setError(errorText(caught));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setDownloading(false);
    }
  };

  const label = downloading ? 'Preparing PDF…' : 'Download PDF';
  return (
    <>
      <button
        className={detailed ? 'button' : 'button secondary'}
        type="button"
        aria-label={
          detailed
            ? undefined
            : `${label} for ${certificate.courseTitleSnapshot}`
        }
        disabled={downloading}
        onClick={() => void download()}
      >
        <Download size={17} aria-hidden="true" /> {label}
      </button>
      {downloading && (
        <span className="certificate-download-status" role="status">
          Preparing your download.
        </span>
      )}
      {error && <Alert>{error}</Alert>}
    </>
  );
}

function CertificateCard({
  certificate,
  detailed,
  token,
}: {
  certificate: CourseCertificate;
  detailed: boolean;
  token: string;
}) {
  return (
    <article
      className={`course-card certificate-card${detailed ? ' certificate-detail' : ''}`}
    >
      <p className="certificate-type">
        <FileBadge size={20} aria-hidden="true" />
        Certificate of Completion
      </p>
      <h2>{certificate.courseTitleSnapshot}</h2>
      {detailed ? (
        <dl className="certificate-metadata">
          <div>
            <dt>Recipient</dt>
            <dd>{certificate.learnerNameSnapshot}</dd>
          </div>
          <div>
            <dt>Issuer</dt>
            <dd>{certificate.issuerSnapshot.name}</dd>
          </div>
          {certificate.issuerSnapshot.tutorName && (
            <div>
              <dt>Course instructor</dt>
              <dd>{certificate.issuerSnapshot.tutorName}</dd>
            </div>
          )}
          <div>
            <dt>Lessons completed</dt>
            <dd>
              {certificate.completionBasis.completedLessons} of{' '}
              {certificate.completionBasis.totalLessons}
            </dd>
          </div>
          <div>
            <dt>Course completed</dt>
            <dd>
              <time dateTime={certificate.completedAt}>
                {certificateDate.format(new Date(certificate.completedAt))}
              </time>
            </dd>
          </div>
          <div>
            <dt>Issued</dt>
            <dd>
              <time dateTime={certificate.issuedAt}>
                {certificateDate.format(new Date(certificate.issuedAt))}
              </time>
            </dd>
          </div>
          <div>
            <dt>Certificate code</dt>
            <dd>{certificate.certificateCode}</dd>
          </div>
        </dl>
      ) : (
        <p>
          Issued{' '}
          <time dateTime={certificate.issuedAt}>
            {certificateDate.format(new Date(certificate.issuedAt))}
          </time>
        </p>
      )}
      <div className="action-row">
        {!detailed && (
          <Link
            className="button"
            to={`${pagePath}/${encodeURIComponent(certificate.id)}`}
            aria-label={`View details for ${certificate.courseTitleSnapshot}`}
          >
            View details
          </Link>
        )}
        <DownloadCertificate
          certificate={certificate}
          detailed={detailed}
          token={token}
        />
      </div>
    </article>
  );
}

function Certificates({
  certificateId,
  ownerId,
  token,
}: {
  certificateId?: string;
  ownerId: string;
  token: string;
}) {
  const certificates = useQuery({
    queryKey: certificateId
      ? [...certificateQueryKey(ownerId), 'detail', certificateId]
      : certificateListQueryKey(ownerId),
    queryFn: async ({ signal }) => {
      if (certificateId)
        return [
          await request<CourseCertificate>(
            `${endpoint}/${encodeURIComponent(certificateId)}`,
            token,
            { signal, cache: 'no-store' },
          ),
        ];
      const { items } = await request<{ items: CourseCertificate[] }>(
        endpoint,
        token,
        {
          signal,
          cache: 'no-store',
        },
      );
      return items;
    },
    staleTime: 60_000,
    retry: false,
    networkMode: 'always',
  });

  if (certificates.isPending) return <Loading />;
  if (certificates.error)
    return (
      <div className="certificate-error">
        <Alert>{errorText(certificates.error)}</Alert>
        <button
          className="button secondary"
          type="button"
          onClick={() => void certificates.refetch()}
          disabled={certificates.isFetching}
        >
          {certificates.isFetching ? 'Retrying…' : 'Retry certificates'}
        </button>
      </div>
    );
  if (!certificates.data?.length)
    return (
      <EmptyState
        icon={<FileBadge />}
        title="You haven't earned any certificates yet."
      >
        Complete a course to receive one.
      </EmptyState>
    );
  return (
    <div className={certificateId ? undefined : 'course-grid'}>
      {certificates.data.map((certificate) => (
        <CertificateCard
          key={certificate.id}
          certificate={certificate}
          detailed={Boolean(certificateId)}
          token={token}
        />
      ))}
    </div>
  );
}

export function MyCertificatesPage() {
  const { certificateId } = useParams();
  const { token, user } = useAuth();

  return (
    <Page>
      <div className="page-heading">
        <h1>{certificateId ? 'Certificate details' : 'My Certificates'}</h1>
        <Link
          className="button secondary"
          to={certificateId ? pagePath : '/learning'}
        >
          <ArrowLeft size={17} aria-hidden="true" />
          {certificateId ? 'Back to My Certificates' : 'Back to My Learning'}
        </Link>
      </div>
      {token && user && (
        <Certificates
          key={JSON.stringify([user.id, user.role, certificateId])}
          ownerId={user.id}
          token={token}
          certificateId={certificateId}
        />
      )}
    </Page>
  );
}
