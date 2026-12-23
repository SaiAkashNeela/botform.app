// Line icons for the builder, one per question type plus a few controls. 20 × 20, drawn with the current colour.
const PATHS = {
  text: '<path d="M3.500 10h8M15.500 5v10M13.500 5h4M13.500 15h4"/>',
  long: '<path d="M3.500 5.500h13M3.500 10h13M3.500 14.500h7.500"/>',
  email: '<path d="M3 5h14v10H3zM3.500 5.500 10 11l6.500-5.500"/>',
  phone: '<path d="M6.300 3.500 8 7.200 6.300 8.800a9.500 9.500 0 0 0 4.900 4.900l1.600-1.700 3.700 1.700v2c0 .5-.4.900-.9.900C9 16.400 3.600 11 3.400 4.400c0-.5.400-.9.900-.9z"/>',
  number: '<path d="M8 3.500 6.500 16.500M13.500 3.500 12 16.500M4 7.500h12.500M3.500 12.500H16"/>',
  url: '<path d="M8.500 11.500a3 3 0 0 0 4.300 0l2.700-2.700a3 3 0 0 0-4.300-4.300l-1 1M11.500 8.500a3 3 0 0 0-4.300 0l-2.700 2.700a3 3 0 0 0 4.300 4.300l1-1"/>',
  choice: '<circle cx="10" cy="10" r="6.500"/><circle cx="10" cy="10" r="2.200" fill="currentColor"/>',
  multi: '<path d="M3.500 3.500h13v13h-13zM6.800 10.200l2.300 2.300 4.300-4.800"/>',
  yesno: '<path d="M2.500 10.500 5 13l4.500-5.500M12.500 7.700l5 5M17.500 7.700l-5 5"/>',
  rating: '<path d="m10 3 2.100 4.500 4.900.6-3.600 3.400.9 4.900L10 14l-4.300 2.400.9-4.900L3 8.100l4.900-.6z"/>',
  nps: '<path d="M3.500 14.500a7.500 7.500 0 1 1 13 0M10 13l3-4.500"/>',
  date: '<path d="M3.500 5h13v11.500h-13zM3.500 9h13M7 3v3.500M13 3v3.500"/>',
  say: '<path d="M3 4.500h14v9H9.500L6 16.500v-3H3z"/>',
  grip: '<path d="M7.500 5v.01M12.500 5v.01M7.500 10v.01M12.500 10v.01M7.500 15v.01M12.500 15v.01" stroke-width="2.600"/>',
  open: '<path d="m5.500 8 4.500 4.500L14.500 8"/>',
  plus: '<path d="M10 4v12M4 10h12"/>',
  cross: '<path d="m5.500 5.500 9 9M14.500 5.500l-9 9"/>',
};

export const icon = (name) => `<svg class="ico" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;
