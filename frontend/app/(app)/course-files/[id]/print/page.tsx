import { CourseFilePrint } from '@/features/course-files/components/course-file-print'

/** CRS-1 export: the course file as a printable page. The browser's print dialog saves it as PDF. */
export default async function CourseFilePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <CourseFilePrint courseId={id} />
}
