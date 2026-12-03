export function showToast(message, isError = false, duration = 4500) {
  const existing = document.querySelector('.lbc-ai-toast');
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.className = `lbc-ai-toast ${isError ? 'lbc-ai-toast--error' : ''}`;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), duration);
}
