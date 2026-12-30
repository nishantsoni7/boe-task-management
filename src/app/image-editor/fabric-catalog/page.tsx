'use client'

// Fabric Catalog Images: a small swatch photo becomes a catalogue picture of the size you choose. Anyone who may
// open the Image Editor may use it: it runs on their own computer and spends nothing.

import { LoadingScreen } from '@/components/ui/atoms'
import { ImageEditorLayout } from '@/components/layout/ImageEditorLayout'
import { useCatalogSession } from '@/app/catalog-manager/hotel/useCatalogSession'
import { FabricCatalogTool } from './FabricCatalogTool'

export default function FabricCatalogPage() {
  const { profile, signOut } = useCatalogSession()
  if (!profile) return <LoadingScreen message="Loading Fabric Catalog Images..." />
  return (
    <ImageEditorLayout profile={profile} title="Fabric Catalog Images" subtitle="A swatch photo becomes a catalog picture of the real fabric" onSignOut={signOut}>
      <FabricCatalogTool userId={profile.id} />
    </ImageEditorLayout>
  )
}
