const star = "M12 2.5l2.9 6.4 7 .8-5.2 4.7 1.45 6.9L12 17.8l-6.15 3.5 1.45-6.9L2.1 9.7l7-.8z";

export const siteIcons = {
  search: '<circle cx="10.5" cy="10.5" r="6.75"/><path d="m15.5 15.5 5 5"/>',
  user: '<circle cx="12" cy="7.75" r="4"/><path d="M4.5 20.5v-1a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v1"/>',
  bell: '<path d="M6 16.75V10.5a6 6 0 0 1 12 0v6.25l1.5 1.5h-15z"/><path d="M10 21h4M12 4.5V3"/>',
  bookmark: '<path d="M6 3.75h12v16.5l-6-4.5-6 4.5z"/>',
  verified: '<path d="m12 2.6 2.5 1.8 3.1 0 .95 2.95 2.5 1.8L20.1 12l.95 2.85-2.5 1.8-.95 2.95-3.1 0L12 21.4l-2.5-1.8-3.1 0-.95-2.95-2.5-1.8L3.9 12l-.95-2.85 2.5-1.8.95-2.95 3.1 0z"/><path d="m8.6 12.2 2.3 2.3 4.5-4.7"/>',
  arrow: '<path d="M4 12h16m-5.5-5.5L20 12l-5.5 5.5"/>',
  star: `<path d="${star}"/>`,
};

export const appIcons = {
  home: '<path d="M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z"/>',
  directory: '<path d="M5 3.75h14v16.5H5zM8.75 3.75v16.5M12 8.25h3.75M12 12h3.75"/>',
  filter: '<path d="M4 7.5h8m4.5 0H20M4 16.5h3.5m4.5 0h8"/><circle cx="14.25" cy="7.5" r="2.25"/><circle cx="9.75" cy="16.5" r="2.25"/>',
  compare: '<path d="M4.5 4.5h5.25v15H4.5zM14.25 4.5h5.25v15h-5.25z"/>',
  pin: '<path d="M12 21c4-4.4 6.5-7.9 6.5-11.1a6.5 6.5 0 0 0-13 0C5.5 13.1 8 16.6 12 21z"/><circle cx="12" cy="9.9" r="2.4"/>',
  evidence: '<path d="M6 3.5h8l4.25 4.25V20.5H6z"/><path d="M13.75 3.75V8h4.25M9 14.25l2.1 2.1 4-4.2"/>',
  guardian: '<path d="M12 3.25 19 6v5.5c0 4.2-2.8 7.4-7 9.25-4.2-1.85-7-5.05-7-9.25V6z"/>',
  lock: '<path d="M5.5 10.75h13v9.5h-13zM8.25 10.5V7.75a3.75 3.75 0 0 1 7.5 0v2.75"/>',
  calendar: '<path d="M4.25 5.75h15.5v14.5H4.25zM4.25 10h15.5M8.25 3.5v3.75M15.75 3.5v3.75"/>',
  share: '<path d="M12 14.5V3.75M8 7.5l4-4 4 4M6 11.75v8.5h12v-8.5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3.25v2.5m0 12.5v2.5M3.25 12h2.5m12.5 0h2.5M5.8 5.8l1.8 1.8m8.8 8.8 1.8 1.8M5.8 18.2l1.8-1.8m8.8-8.8 1.8-1.8"/>',
  more: '<circle cx="5.5" cy="12" r=".6"/><circle cx="12" cy="12" r=".6"/><circle cx="18.5" cy="12" r=".6"/>',
  back: '<path d="M14.75 5.5 8.25 12l6.5 6.5"/>',
  forward: '<path d="M9.25 5.5 15.75 12l-6.5 6.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.25"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

export const starPath = star;
export const icon = (shapes, ink = "#0b0b0b", attributes = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ${attributes}>${shapes}</svg>`;
