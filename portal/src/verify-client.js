import { config } from './config.js';
import { base32Encode } from './base32.js';

export async function sendToVerification(participant, idBuffer, degreeBuffer, jobId) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.requestTimeoutMs);
  const registration = {
    name: participant.full_name,
    email: participant.email,
    mobile: participant.mobile,
    college_name: participant.college_name,
    university_name: participant.university_name || '',
    gender: participant.gender || '',
    category: participant.category || '',
    qualification: participant.qualification || '',
    designation: participant.designation || '',
    id_type: participant.id_type || '',
    date_of_birth: participant.date_of_birth || '',
    domain: participant.domain || ''
  };
  try {
    const form = new FormData();
    form.set('job_id', jobId);
    form.set('registration', JSON.stringify(registration));
    form.set('id_document_base32', base32Encode(idBuffer));
    form.set('degree_certificate_base32', base32Encode(degreeBuffer));
    const response = await fetch(`${config.verifyApiUrl}/api/v1/verify`, {
      method: 'POST',
      headers: { 'x-api-key': config.verifyApiKey, 'x-job-id': jobId },
      body: form,
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `ProofLattice AI returned HTTP ${response.status}`);
    if (data.job_id !== jobId) throw new Error('ProofLattice AI response job_id does not match the submitted job_id');
    return data;
  } finally { clearTimeout(timer); }
}
