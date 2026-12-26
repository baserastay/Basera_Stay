import { CategoryPage } from '@/lib/categoryPage'

export const dynamic = 'force-dynamic'
// every stay, opened on all kinds (?type= picks one); the listing itself is app/components/StaysPage.tsx
export default function FarmhousesPage() { return <CategoryPage category="farm" /> }
