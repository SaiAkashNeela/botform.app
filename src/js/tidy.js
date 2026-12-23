// Runs before anything else on the stop page. Its address can stop someone's email, so it leaves the address bar,
// the browser's history and analytics as soon as the page has it. The buttons carry their own copy.
if (location.search) history.replaceState(null, '', location.pathname);
