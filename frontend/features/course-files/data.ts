// Course files, checklists and outcome attainment are sample data for demonstration only.
import type { CourseFile } from './types'

export const COURSE_FILES_SEED: CourseFile[] = [
  {
    id: 'CS210',
    code: 'CS 210',
    title: 'Data Structures',
    program: 'Computer Science',
    instructor: 'Dr. Sara Ahmed',
    checklist: [
      { id: 'CS210-1', label: 'Syllabus approved', required: true, done: true },
      { id: 'CS210-2', label: 'Marks uploaded', required: true, done: true },
      { id: 'CS210-3', label: 'Assessment samples archived', required: true, done: false },
      { id: 'CS210-4', label: 'Improvement actions written', required: true, done: false },
      { id: 'CS210-5', label: 'Student survey summary', required: false, done: true },
    ],
    outcomes: [
      { code: 'CLO1', description: 'Implement core data structures', attainment: 78 },
      { code: 'CLO2', description: 'Analyse algorithm complexity', attainment: 64 },
      { code: 'CLO3', description: 'Apply trees and graphs', attainment: 81 },
    ],
    report: { status: 'empty', narrative: '', sources: [] },
  },
  {
    id: 'EE305',
    code: 'EE 305',
    title: 'Power Systems',
    program: 'Electrical Engineering',
    instructor: 'Dr. Lina Haddad',
    checklist: [
      { id: 'EE305-1', label: 'Syllabus approved', required: true, done: true },
      { id: 'EE305-2', label: 'Marks uploaded', required: true, done: true },
      { id: 'EE305-3', label: 'Assessment samples archived', required: true, done: true },
      { id: 'EE305-4', label: 'Improvement actions written', required: true, done: true },
      { id: 'EE305-5', label: 'Student survey summary', required: false, done: false },
    ],
    outcomes: [
      { code: 'CLO1', description: 'Model power networks', attainment: 72 },
      { code: 'CLO2', description: 'Analyse fault currents', attainment: 69 },
    ],
    report: { status: 'empty', narrative: '', sources: [] },
  },
  {
    id: 'BA201',
    code: 'BA 201',
    title: 'Marketing Principles',
    program: 'Business Administration',
    instructor: 'Dr. Yusuf Karim',
    checklist: [
      { id: 'BA201-1', label: 'Syllabus approved', required: true, done: true },
      { id: 'BA201-2', label: 'Marks uploaded', required: true, done: true },
      { id: 'BA201-3', label: 'Assessment samples archived', required: true, done: true },
      { id: 'BA201-4', label: 'Improvement actions written', required: true, done: true },
    ],
    outcomes: [
      { code: 'CLO1', description: 'Explain the marketing mix', attainment: 75 },
      { code: 'CLO2', description: 'Evaluate campaign performance', attainment: 88 },
    ],
    report: {
      status: 'approved',
      narrative: 'CLO1: 75% (target 70%)\nCLO2: 88% (target 70%)',
      sources: ['CLO1', 'CLO2'],
    },
  },
]
