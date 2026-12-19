/**
 * Security violation, DevTools lockout, sneak-out termination,
 * or unsupported OS screen controller (warning.html).
 */

import { getSession } from '../core/storage-adapter.js';

function initWarningPage() {
  const params = new URLSearchParams(window.location.search);
  const reason = params.get('reason') || 'security';
  const os = params.get('os') || '';
  const trigger = params.get('trigger') || '';
  const count = params.get('count') || '';
  const meta = getSession('last_violation_meta', null);

  const titleEl = document.getElementById('warning-title');
  const subtitleEl = document.getElementById('warning-subtitle');
  const detailsListEl = document.getElementById('warning-details');
  const actionBtn = document.getElementById('warning-action-btn');

  const details = [];

  if (reason === 'unsupported_os') {
    titleEl.textContent = 'Unsupported Operating System';
    subtitleEl.textContent =
      'This exam portal only permits student access from Android or Linux devices.';
    details.push(`Detected OS: ${os || 'Unsupported Platform'}`);
    details.push('Allowed Platforms: Android, Linux');
    if (actionBtn) {
      actionBtn.textContent = 'Return to Login';
      actionBtn.href = './auth.html';
    }
  } else if (reason === 'devtools') {
    titleEl.textContent = 'Security Violation: Developer Tools Detected';
    subtitleEl.textContent =
      'Your exam session was terminated because developer tools or inspection shortcuts were triggered.';
    details.push(`Trigger: ${trigger || meta?.trigger || 'Inspection Blocked'}`);
    if (meta?.rollNumber) {
      details.push(`Student: ${meta.studentName || ''} (Roll: ${meta.rollNumber})`);
    }
    details.push(`Timestamp: ${meta?.timestamp ? new Date(meta.timestamp).toLocaleString() : new Date().toLocaleString()}`);
    details.push('Incident telemetry has been dispatched to your teacher.');
    if (actionBtn) {
      actionBtn.textContent = 'Back to Portal Home';
      actionBtn.href = './index.html';
    }
  } else if (reason === 'max_sneak_outs') {
    titleEl.textContent = 'Exam Auto-Submitted (Tab Switching Limit)';
    subtitleEl.textContent =
      'You exceeded the maximum allowed tab/app switches. Your answers so far have been graded and sent to your teacher.';
    if (count) details.push(`Recorded Switches: ${count}`);
    details.push(`Timestamp: ${new Date().toLocaleString()}`);
    if (actionBtn) {
      actionBtn.textContent = 'Back to Portal Home';
      actionBtn.href = './index.html';
    }
  } else {
    titleEl.textContent = 'Session Locked';
    subtitleEl.textContent = 'Access to the exam was halted due to a security policy.';
    details.push(`Timestamp: ${new Date().toLocaleString()}`);
  }

  detailsListEl.innerHTML = '';
  details.forEach((line) => {
    const li = document.createElement('li');
    li.textContent = line;
    detailsListEl.appendChild(li);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initWarningPage);
} else {
  initWarningPage();
}
