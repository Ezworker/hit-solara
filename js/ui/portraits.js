// Stylised portrait badges for the crew and their contacts.
const LOOKS = {
  mathew: { skin: '#c48f68', hair: '#3a2a1e', top: '#4a6f9c', back: '#2b3b50', style: 'short' },
  ellie: { skin: '#d9a883', hair: '#6b4427', top: '#5b6742', back: '#37402c', style: 'tail' },
  ray: { skin: '#7a4f35', hair: '#a7a9ab', top: '#26385c', back: '#33302b', style: 'beard' },
  lou: { skin: '#cf9a72', hair: '#2b2b2b', top: '#7a3b2a', back: '#42342a', style: 'cap' },
};
const HAIR = {
  short: (c) => `<path d="M15 21c-1-9 4-12 9-12s10 3 9 12l-2-5-4-2H20l-3 2z" fill="${c}"/>`,
  tail: (c) => `<path d="M14 24c-2-11 4-15 10-15s12 4 10 15l-3-7-8-3-6 3z" fill="${c}"/><path d="M33 14c6 1 7 9 4 17-2-3-2-9-5-12z" fill="${c}"/>`,
  beard: (c) => `<path d="M15 20c-1-8 4-11 9-11s10 3 9 11l-2-4-4-2H20l-3 2z" fill="${c}"/><path d="M16 26c0 7 4 10 8 10s8-3 8-10l-3 2h-10z" fill="${c}"/>`,
  cap: (c) => `<path d="M14 19c0-8 4-11 10-11s10 3 10 11z" fill="#a5312a"/><path d="M13 18h26v3H13z" fill="#7c211c"/><path d="M19 29c2-2 8-2 10 0v2H19z" fill="${c}"/>`,
};

export function portrait(id) {
  const { skin, hair, top, back, style } = LOOKS[id];
  return `<svg class="portrait" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="${back}"/>
    <path d="M6 48c1-9 8-12 18-12s17 3 18 12z" fill="${top}"/><path d="M20 30h8v8l-4 3-4-3z" fill="${skin}"/>
    <path d="M16 19c0-6 3-9 8-9s8 3 8 9c0 9-4 14-8 14s-8-5-8-14z" fill="${skin}"/>
    <path d="M19 21.5h3.5M25.5 21.5H29" stroke="#1b1b1b" stroke-width="1.6"/>${HAIR[style](hair)}</svg>`;
}
