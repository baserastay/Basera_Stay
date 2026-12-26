import { CategoryPage } from '@/lib/categoryPage'
import { categoryMetadata } from '@/lib/categoryPage'

export const dynamic = 'force-dynamic'
export const generateMetadata = () => categoryMetadata('hotel')
export default function Page() { return <CategoryPage category="hotel" /> }
