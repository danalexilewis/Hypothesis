const paths = {
  right: 'M5 12h14m-6-6 6 6-6 6',
  left: 'M19 12H5m6-6-6 6 6 6',
  next: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  plus: 'M5 12h14M12 5v14',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5.5 5 5',
  close: 'm6 6 12 12M18 6 6 18',
  check: 'm4 12 5 5L20 6',
  quote: 'M4 12h6V5H3v7c0 4 1 6 4 7m8-7h6V5h-7v7c0 4 1 6 4 7',
  external: 'M14 4h6v6m0-6L10 14m0-9H5v14h14v-5',
  sort: 'M4 6h16M4 12h11M4 18h6',
}
export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}

export function Book() {
  return (
    <svg aria-hidden="true" width="36" height="36" viewBox="0 0 40 40" fill="currentColor">
      <path d="M2 8q8 0 16 6v21Q11 30 2 30ZM38 8q-8 0-16 6v21q7-5 16-5Z" />
      <path d="M7 4q7 1 13 7 6-6 13-7" stroke="currentColor" strokeWidth="2.4" fill="none" />
      <path
        d="M6 14q5 0 9 3m-9 2q5 0 9 3m-9 2q5 0 9 3m19-13q-5 0-9 3m9 2q-5 0-9 3m9 2q-5 0-9 3"
        fill="none"
        stroke="#faf9f4"
        strokeWidth="1.35"
      />
    </svg>
  )
}
