// Prepared once, then served from the cache, like the Order page: it reads its data in the browser.
export function generateStaticParams() {
  return []
}

export default function PackagingRecordLayout({ children }: { children: React.ReactNode }) {
  return children
}
