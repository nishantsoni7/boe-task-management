import ProjectDetail from '@/components/portfolio/ProjectDetail'

export default async function PortfolioProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <ProjectDetail id={id} />
}
