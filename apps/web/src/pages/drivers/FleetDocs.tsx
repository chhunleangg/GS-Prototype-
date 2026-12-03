import { useState } from 'react';
import {
  DRIVER_DOC_TYPES,
  FLEET_DOC_LABEL,
  VEHICLE_DOC_TYPES,
  type FleetDocType,
} from '@gs/shared';
import { useDeleteFleetDoc, useFleetDocs, useUploadFleetDoc } from '../../features/fleet';
import { ErrorBanner } from '../../components/ui';
import { FilePicker } from '../../components/FilePicker';
import { useToast } from '../../components/Toast';
import { downloadFile, fetchFile } from '../../lib/files';
import { fmtDate, fmtFileSize } from '../../lib/format';
import { expiryText, expiryTone } from './fleetUi';
import d from './Drivers.module.css';
import { confirmDialog } from '../../components/Dialog';

/** A driver's or a truck's files (ID card, licence, registration, insurance…), with expiry. */
export function FleetDocs({
  driverId,
  vehicleId,
  editable,
}: {
  driverId?: string;
  vehicleId?: string;
  editable: boolean;
}) {
  const toast = useToast();
  const docs = useFleetDocs({ driverId, vehicleId });
  const upload = useUploadFleetDoc();
  const del = useDeleteFleetDoc();
  const types = driverId ? DRIVER_DOC_TYPES : VEHICLE_DOC_TYPES;
  const [file, setFile] = useState<File | null>(null);
  const [docType, setDocType] = useState<FleetDocType>(types[0]!);
  const [title, setTitle] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const tooBig = !!file && file.size > 10 * 1024 * 1024;

  const send = () =>
    upload.mutate(
      {
        file: file!,
        docType,
        title,
        expiryDate,
        ...(driverId ? { driverId } : { vehicleId: vehicleId! }),
      },
      {
        onSuccess: () => {
          toast('File added.');
          setFile(null);
          setTitle('');
          setExpiryDate('');
        },
      },
    );
  const view = async (id: string) => {
    const { blob } = await fetchFile(`/fleet/documents/${id}/download`, { inline: '1' });
    window.open(URL.createObjectURL(blob), '_blank', 'noopener');
  };

  return (
    <div className={d.docs}>
      <ErrorBanner error={docs.error ?? upload.error ?? del.error} />
      {docs.data?.length === 0 && <div className={d.empty}>No files yet.</div>}
      {docs.data?.map((f) => {
        const tone = expiryTone(f.expiryDate);
        return (
          <div key={f.id} className={d.doc}>
            <div>
              <span className={d.strong}>{FLEET_DOC_LABEL[f.docType]}</span> · {f.title}
              <div className={d.sub}>
                {f.originalName} · {fmtFileSize(f.sizeBytes)} · {fmtDate(f.createdAt)}
                {f.uploadedBy ? ` · ${f.uploadedBy}` : ''}
              </div>
            </div>
            {f.expiryDate && (
              <span
                className={tone === 'exception' ? d.bad : tone === 'pending' ? d.warn : d.muted}
                title={`Expires ${fmtDate(f.expiryDate)}`}
              >
                {fmtDate(f.expiryDate)} · {expiryText(f.expiryDate)}
              </span>
            )}
            <button type="button" className={d.linkBtn} onClick={() => void view(f.id)}>
              View
            </button>
            <button
              type="button"
              className={d.linkBtn}
              onClick={() => void downloadFile(`/fleet/documents/${f.id}/download`)}
            >
              Download
            </button>
            {editable && (
              <button
                type="button"
                className={d.linkBtn}
                data-danger="true"
                onClick={async () => {
                  if (await confirmDialog(`Delete ${f.title}?`)) del.mutate(f.id);
                }}
              >
                Delete
              </button>
            )}
          </div>
        );
      })}
      {editable && (
        <div className={d.docUpload}>
          <FilePicker
            id={`fleet-file-${driverId ?? vehicleId}`}
            accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.doc"
            hint="PDF, photo or Word · up to 10 MB"
            file={file}
            onChange={(f) => {
              setFile(f);
              if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ''));
            }}
          />
          <div className="form-field-group">
            <label htmlFor="fd-type">Type</label>
            <select
              id="fd-type"
              className="form-select-box"
              value={docType}
              onChange={(e) => setDocType(e.target.value as FleetDocType)}
            >
              {types.map((t) => (
                <option key={t} value={t}>
                  {FLEET_DOC_LABEL[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field-group">
            <label htmlFor="fd-title">Title</label>
            <input
              id="fd-title"
              className="form-field-box"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="form-field-group">
            <label htmlFor="fd-exp">Expiry date</label>
            <input
              id="fd-exp"
              type="date"
              className="form-field-box"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
            />
          </div>
          <div style={{ gridColumn: '1 / -1', textAlign: 'right' }}>
            {tooBig && <span className={d.bad}>This file is larger than 10 MB. </span>}
            <button
              type="button"
              className="btn-create-submit"
              disabled={!file || tooBig || upload.isPending}
              onClick={send}
            >
              {upload.isPending ? 'Uploading…' : 'Add file'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
