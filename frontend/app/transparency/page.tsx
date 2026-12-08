import { redirect } from 'next/navigation'

/**
 * The old single transparency page showed no university and read sample frameworks. Each university now has its
 * own page at /transparency/{slug}, switched on by its administrator (GOV-1); this address goes to the plans.
 */
export default function TransparencyPage() {
  redirect('/pricing')
}
