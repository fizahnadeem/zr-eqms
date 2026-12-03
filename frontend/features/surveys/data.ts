// Sample survey definitions, responses, AI theme output and delivery counts. Labelled as sample data in the UI.
import type { DistributionStat, Survey, SurveyResponse, ThemeInsight } from './types'

export const SURVEYS: Survey[] = [
  {
    id: 'sv-grad-2026',
    token: 'grad-exit-2026',
    title: {
      en: 'Graduating student exit survey',
      ar: 'استبيان الطلبة الخريجين',
      ur: 'فارغ التحصیل طلبہ کا اخراجی سروے',
    },
    audience: 'students',
    status: 'open',
    closesOn: '2026-12-20',
    questions: [
      {
        id: 'q-prepared',
        type: 'rating',
        prompt: {
          en: 'How well did the program prepare you for your career?',
          ar: 'إلى أي مدى أعدّك البرنامج لمسيرتك المهنية؟',
          ur: 'پروگرام نے آپ کو عملی زندگی کے لیے کس حد تک تیار کیا؟',
        },
        options: [],
        required: true,
      },
      {
        id: 'q-next-step',
        type: 'single',
        prompt: {
          en: 'What is your next step after graduation?',
          ar: 'ما خطوتك التالية بعد التخرج؟',
          ur: 'گریجویشن کے بعد آپ کا اگلا قدم کیا ہے؟',
        },
        options: [
          { value: 'employment', label: { en: 'Employment', ar: 'العمل', ur: 'ملازمت' } },
          { value: 'postgraduate', label: { en: 'Postgraduate study', ar: 'دراسات عليا', ur: 'اعلیٰ تعلیم' } },
          { value: 'searching', label: { en: 'Still searching', ar: 'ما زلت أبحث', ur: 'ابھی تلاش جاری ہے' } },
        ],
        required: true,
      },
      {
        id: 'q-change',
        type: 'text',
        prompt: {
          en: 'What should the program change first?',
          ar: 'ما أول ما يجب أن يتغير في البرنامج؟',
          ur: 'پروگرام میں سب سے پہلے کیا تبدیلی ہونی چاہیے؟',
        },
        options: [],
        required: false,
      },
    ],
  },
  {
    id: 'sv-alumni-2026',
    token: 'alumni-outcomes-2026',
    title: { en: 'Alumni outcomes survey', ar: 'استبيان نتائج الخريجين', ur: 'سابق طلبہ کے نتائج کا سروے' },
    audience: 'alumni',
    status: 'draft',
    closesOn: '2027-03-31',
    questions: [
      {
        id: 'q-relevance',
        type: 'rating',
        prompt: {
          en: 'How relevant is your current job to your degree?',
          ar: 'ما مدى صلة وظيفتك الحالية بتخصصك؟',
          ur: 'آپ کی موجودہ ملازمت کا آپ کی ڈگری سے کتنا تعلق ہے؟',
        },
        options: [],
        required: true,
      },
    ],
  },
  {
    id: 'sv-employer-2025',
    token: 'employer-satisfaction-2025',
    title: { en: 'Employer satisfaction survey', ar: 'استبيان رضا جهات التوظيف', ur: 'آجرین کا اطمینان سروے' },
    audience: 'employers',
    status: 'closed',
    closesOn: '2025-11-30',
    questions: [
      {
        id: 'q-skills',
        type: 'rating',
        prompt: {
          en: 'How well do graduates meet the skills you need?',
          ar: 'إلى أي مدى يلبي الخريجون المهارات التي تحتاجها؟',
          ur: 'گریجویٹس آپ کی ضروری مہارتیں کس حد تک پوری کرتے ہیں؟',
        },
        options: [],
        required: true,
      },
    ],
  },
]

export const SURVEY_RESPONSES: SurveyResponse[] = [
  { id: 'r-01', surveyId: 'sv-grad-2026', submittedAt: '2026-11-04', answers: { 'q-prepared': 4, 'q-next-step': 'employment', 'q-change': 'More lab time in the final year.' } },
  { id: 'r-02', surveyId: 'sv-grad-2026', submittedAt: '2026-11-06', answers: { 'q-prepared': 5, 'q-next-step': 'postgraduate', 'q-change': 'Clearer capstone expectations.' } },
  { id: 'r-03', surveyId: 'sv-grad-2026', submittedAt: '2026-11-09', answers: { 'q-prepared': 3, 'q-next-step': 'searching', 'q-change': 'Career support came too late in the program.' } },
  { id: 'r-04', surveyId: 'sv-grad-2026', submittedAt: '2026-11-12', answers: { 'q-prepared': 4, 'q-next-step': 'employment', 'q-change': 'More industry projects.' } },
  { id: 'r-05', surveyId: 'sv-grad-2026', submittedAt: '2026-11-15', answers: { 'q-prepared': 2, 'q-next-step': 'searching', 'q-change': 'Internship placement was difficult to find.' } },
  { id: 'r-06', surveyId: 'sv-grad-2026', submittedAt: '2026-11-18', answers: { 'q-prepared': 5, 'q-next-step': 'employment', 'q-change': 'Good faculty access. Keep the office hours.' } },
]

export const THEME_INSIGHTS: ThemeInsight[] = [
  { surveyId: 'sv-grad-2026', theme: 'Industry projects', mentions: 2, sentiment: 'positive', quote: 'More industry projects.' },
  { surveyId: 'sv-grad-2026', theme: 'Career support timing', mentions: 2, sentiment: 'negative', quote: 'Career support came too late in the program.' },
  { surveyId: 'sv-grad-2026', theme: 'Lab and practical time', mentions: 1, sentiment: 'neutral', quote: 'More lab time in the final year.' },
  { surveyId: 'sv-grad-2026', theme: 'Faculty access', mentions: 1, sentiment: 'positive', quote: 'Good faculty access. Keep the office hours.' },
  { surveyId: 'sv-grad-2026', theme: 'Capstone clarity', mentions: 1, sentiment: 'neutral', quote: 'Clearer capstone expectations.' },
]

export const DISTRIBUTION_STATS: DistributionStat[] = [
  { surveyId: 'sv-grad-2026', channel: 'email', sent: 142, opened: 61, completed: 38 },
  { surveyId: 'sv-grad-2026', channel: 'whatsapp', sent: 96, opened: 74, completed: 29 },
]
