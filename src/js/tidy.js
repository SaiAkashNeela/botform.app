// Runs before anything else on the stop page. Its address can stop someone's email, so it leaves the address bar and
// the browser's history as soon as the page has it. The buttons carry their own copy.
if (location.search) {
  history.replaceState(null, '', location.pathname);
  // Page-speed analytics reads the first address from here, whatever the address bar says now.
  const [visit] = performance.getEntriesByType('navigation');
  if (visit) {
    Object.defineProperty(visit, 'name', { value: location.href });
    window.visit = visit; // Kept, or the browser could drop this copy and make a fresh one.
  }
}
