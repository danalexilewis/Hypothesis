const paths = {
  library: 'M3 4h4v16H3zM10 4h4v16h-4zM16 5l3-1 4 15-3 1zM3 8h4m3 8h4',
  folder: 'M2 7V5a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7Zm0 3h20',
  note: 'M5 3h14v13l-5 5H5zM14 21v-5h5M9 8h6m-6 4h5',
  menu: 'M3 6h18M3 12h18M3 18h18',
  graph:
    'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM21 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM15 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM9 6h6m-8 3 4 6m6-6-4 6',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6Zm0 0v14',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2',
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
  settings: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4',
  share: 'M18 8a3 3 0 1 0-2.8-4M6 15a3 3 0 1 0 0-6m12 11a3 3 0 1 0-2.8-4M8.8 10.6l6.4-3.2M8.8 13.4l6.4 3.2',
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
