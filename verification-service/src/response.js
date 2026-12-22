import { JOB_ID_PATTERN } from './job-id.js';

/** The caller's job_id, from the URL, the multipart body or the X-Job-Id header. */
export function requestJobId(req) {
  for (const v of [req.params?.jobId, req.body?.job_id, req.get('x-job-id')]) {
    const id = String(v ?? '').trim();
    if (JOB_ID_PATTERN.test(id)) return id;
  }
  return null;
}

/** Every API failure has the same JSON shape and carries the caller's job_id. */
export function failure(req, error) {
  return { success: false, job_id: requestJobId(req), status: 'FAILED', recommendation: null, error, validation_summary: [] };
}
