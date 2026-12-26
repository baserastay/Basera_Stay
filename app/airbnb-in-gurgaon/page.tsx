import { CategoryPage } from '@/lib/categoryPage'
import { categoryMetadata } from '@/lib/categoryPage'

export const dynamic = 'force-dynamic'
export const generateMetadata = () => categoryMetadata('airbnb')
export default function Page() { return <CategoryPage category="airbnb" /> }
