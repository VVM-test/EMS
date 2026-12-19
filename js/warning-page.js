/**
 * Security violation, DevTools lockout, sneak-out termination,
 * or unsupported OS screen controller (warning.html).
 */
import { initTheme } from './extras.js';

function initWarningPage() {
  initTheme();

  const params = new URLSearchParams(window.location.search);
  const reason = params.get('reason') || 'security';
  const os = params.get('os') || '';
  const trigger = params.get('trigger') || '';
  const count = params.get('count') || '';

  let meta = null;
  try {
    const raw = window.sessionStorage.getItem('last_violation_meta');
    meta = raw ? JSON.parse(raw) : null;
  } catch {
    meta = null;
  }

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
      actionBtn.textContent = 'Return to Portal Login';
      actionBtn.href = './index.html';
    }
  } else if (reason === 'devtools') {
    titleEl.textContent = 'Security Violation: Developer Tools Detected';
    subtitleEl.textContent =
      'Your exam session was halted because developer tools or inspection shortcuts were detected.';
    details.push(`Trigger: ${trigger || meta?.trigger || 'Inspection Blocked'}`);
    if (meta?.rollNumber) {
      details.push(`Student: ${meta.studentName || ''} (Roll: ${meta.rollNumber})`);
    }
    if (meta?.contactEmail) {
      details.push(`Contact Email: ${meta.contactEmail}`);
    }
    details.push(
      `Timestamp: ${
        meta?.timestamp
          ? new Date(meta.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
          : new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
      } IST`,
    );
    if (actionBtn) {
      actionBtn.textContent = 'Back to Portal Home';
      actionBtn.href = './index.html';
    }
  } else if (reason === 'max_sneak_outs') {
    titleEl.textContent = 'Exam Auto-Submitted (Tab Switching Limit)';
    subtitleEl.textContent =
      'You exceeded the maximum allowed tab/app switches. Your answers so far have been recorded.';
    if (count) details.push(`Recorded Switches: ${count}`);
    details.push(
      `Timestamp: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
    );
    if (actionBtn) {
      actionBtn.textContent = 'Back to Portal Home';
      actionBtn.href = './index.html';
    }
  } else {
    titleEl.textContent = 'Session Locked';
    subtitleEl.textContent = 'Access to the exam was halted due to a security policy.';
    details.push(
      `Timestamp: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
    );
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
