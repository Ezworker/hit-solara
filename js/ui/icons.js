// Inline SVG icons. Weapons are side-on silhouettes in a 64 x 28 box, everything else is 24 x 24.
const svg = (box, body) => `<svg viewBox="0 0 ${box}" aria-hidden="true">${body}</svg>`;
const path = (d, box = '24 24') => svg(box, `<path d="${d}"/>`);
const gun = (d) => path(d, '64 28');

export const ICONS = {
  arrow: path('M16 4 6 12l10 8z'),
  eye: path('M12 5C6 5 2.5 9.5 1.5 12 2.5 14.5 6 19 12 19s9.5-4.5 10.5-7C21.5 9.5 18 5 12 5zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9zm0-2.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'),
  fire: path('M11 1h2v4.1A7 7 0 0 1 18.9 11H23v2h-4.1A7 7 0 0 1 13 18.9V23h-2v-4.1A7 7 0 0 1 5.1 13H1v-2h4.1A7 7 0 0 1 11 5.1V1zm1 6a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 3.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z'),
  aim: path('M3 3h6v2H5v4H3V3zm12 0h6v6h-2V5h-4V3zM3 15h2v4h4v2H3v-6zm16 0h2v6h-6v-2h4v-4zm-8-7h2v3h3v2h-3v3h-2v-3H8v-2h3V8z'),
  reload: path('M12 4a8 8 0 0 1 7.7 5.8L22 9l-2.8 5.5L14.5 11l2.6-.7A5.5 5.5 0 0 0 7 9.7L4.8 8.5A8 8 0 0 1 12 4zm-7.2 5.5L9.5 13l-2.6.7A5.5 5.5 0 0 0 17 14.3l2.2 1.2A8 8 0 0 1 4.3 14.2L2 15l2.8-5.5z'),
  wheel: path('M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm1 2.1V8a4 4 0 0 1 1.8.8l2.8-2.8A8 8 0 0 0 13 4.1zm-2 0A8 8 0 0 0 6.4 6l2.8 2.8A4 4 0 0 1 11 8V4.1zM4.1 11H8a4 4 0 0 1 .8-1.8L6 6.4A8 8 0 0 0 4.1 11zm0 2A8 8 0 0 0 6 17.6l2.8-2.8A4 4 0 0 1 8 13H4.1zm15.8 0H16a4 4 0 0 1-.8 1.8l2.8 2.8a8 8 0 0 0 1.9-4.6z'),
  crouch: path('M13 3a2.3 2.3 0 1 1 0 4.6A2.3 2.3 0 0 1 13 3zM9 8.5l5 .5 1.5 3.5 4 1-.5 2-5.5-1.3-.8-1.7-1.7 2.5 3.5 2.5V21h-2.3v-2.8L8 15.5 7 19H3v-2.2h2.3L7 11l2-2.5z'),
  sprint: path('M15 2a2.2 2.2 0 1 1 0 4.4A2.2 2.2 0 0 1 15 2zM9 6.5l5 .8 2.2 3.2 3.3.5-.3 2-4.5-.8-1-1.3-1.2 3.3 3 2.7-1 5.1h-2.3l.7-4-3.4-2.7L7.5 18.5 2.5 18l.3-2.2 3.2.3L8.5 9.5 6.5 10l-1 2.8-2-.7 1.5-4L9 6.5z'),
  jump: path('M12 2l6 7h-4v6h-4V9H6l6-7zM5 18h14v3H5v-3z'),
  phone: path('M6.5 2.5 10 3l1 4.5-2.2 1.8a12 12 0 0 0 5.9 5.9l1.8-2.2L21 14l.5 3.5c-.5 2-2 3.5-4 3.5C9.5 21 3 14.5 3 6.5c0-2 1.5-3.5 3.5-4z'),
  unarmed: path('M7 11V5a1.5 1.5 0 0 1 3 0v5h.7V3.5a1.5 1.5 0 0 1 3 0V10h.7V4.5a1.5 1.5 0 0 1 3 0V12h.6V8a1.4 1.4 0 0 1 2.8 0v7c0 4-2.5 7-6.5 7-3.5 0-5-1.5-6.7-4.5L3.5 13.5C3 12 5 11 6 12l1 1v-2z'),
  wrench: gun('M4 12h34c2-5 8-7 14-5l-6 5v4l6 5c-6 2-12 0-14-5H4a3 3 0 0 1 0-4z'),
  baton: gun('M4 11h50a3 3 0 0 1 0 6H22v5h-5v-5H4z'),
  pistol: gun('M14 6h36v8H34l-2 4h-6l-4 9H12l4-13-2-2z'),
  revolver: gun('M12 8h12l2-3h12v4h16v5H38l-2 5h-6l-3 8H16l3-12-7-3z'),
  shotgun: gun('M2 14l14-4h10l2-2h34v4H46v4H30l-4 2h-8L4 22z'),
  smg: gun('M4 8h6v6h4V7h32v3h12v3H46v3h-8v11h-7V16h-4l-3 7h-6l2-9h-4v3H4z'),
  rifle: gun('M2 9h12l2-2h12V4h8v3h12v2h14v3H48v3H36l2 10h-7l-3-10h-4l-3 7h-6l2-8-4-1-9 4z'),
  sniper: gun('M2 13h12l4-4h4V4h18v4h-6v2h28v3H36v3h-6v5h-5v-5h-5l-3 5h-5l1-5-9 3z'),
  grenade: path('M10 2h6l3 4-1.5 1L15 4.5V7a7.5 7.5 0 1 1-6 0V4L7 5V3l3-1z'),
  c4: path('M2 9h20v10H2V9zm5-4h10v3H7V5zm1 7v4h2v-4H8zm6 0v4h2v-4h-2z'),
};
