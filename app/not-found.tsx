import { BackLink, PageBar } from '@/components/page-bar'

export default function NotFound() {
  return (
    <>
      <PageBar>
        <BackLink href="/">Library</BackLink>
      </PageBar>
      <main className="wrap narrow">
        <h1>Page unavailable</h1>
        <p>Check the address or search the library to find the item.</p>
      </main>
    </>
  )
}
