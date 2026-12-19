import { propertyMetadata, PropertyPage, type Props } from '@/lib/propertyPage'
import { PROPERTY_BASE } from '@/lib/urls'

export const dynamic = 'force-dynamic'
export const generateMetadata = propertyMetadata
// a hotel opened here is sent on to its /hotel/<slug> address
export default function FarmhousePage(props: Props) { return <PropertyPage {...props} base={PROPERTY_BASE} /> }
