/** Copies text. Falls back to a selection for browsers and embeds that block the clipboard API. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.className = 'offscreen';
    area.setAttribute('readonly', '');
    document.body.append(area);
    area.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch { /* Reported as false. */ }
    area.remove();
    return done;
  }
}

/** Copies and says so on the button itself. */
export async function copyFrom(button, text) {
  const label = button.dataset.label ??= button.textContent;
  button.textContent = await copyText(text) ? 'Copied' : 'Couldn’t copy';
  clearTimeout(button.timer);
  button.timer = setTimeout(() => { button.textContent = label; }, 1800);
}
