/**
 * FileUp — Reusable Drag-and-Drop & File Picker helper.
 */

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function bindFileUpZone({
  zoneEl,
  inputEl,
  acceptExtensions = [],
  onFileLoaded,
  onError
}) {
  if (!zoneEl || !inputEl) return;

  const processFile = async (file) => {
    if (!file) return;
    if (acceptExtensions.length > 0) {
      const lowerName = file.name.toLowerCase();
      const valid = acceptExtensions.some((ext) => lowerName.endsWith(ext.toLowerCase()));
      if (!valid) {
        onError?.(`Unsupported file type "${file.name}". Expected: ${acceptExtensions.join(', ')}`);
        return;
      }
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        onError?.(`File "${file.name}" is empty.`);
        return;
      }
      onFileLoaded?.(text, file);
    } catch (err) {
      onError?.(err.message || `Failed to read "${file.name}".`);
    }
  };

  inputEl.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
  });

  zoneEl.addEventListener('dragenter', (e) => {
    e.preventDefault();
    zoneEl.classList.add('is-dragover');
  });

  zoneEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    zoneEl.classList.add('is-dragover');
  });

  zoneEl.addEventListener('dragleave', () => {
    zoneEl.classList.remove('is-dragover');
  });

  zoneEl.addEventListener('drop', (e) => {
    e.preventDefault();
    zoneEl.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) processFile(file);
  });
}
