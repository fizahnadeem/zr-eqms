import type { SurveyLocale } from './types'

export const RESPONSE_LOCALES: { value: SurveyLocale; label: string; dir: 'ltr' | 'rtl' }[] = [
  { value: 'en', label: 'English', dir: 'ltr' },
  { value: 'ar', label: 'العربية', dir: 'rtl' },
  { value: 'ur', label: 'اردو', dir: 'rtl' },
]

// Public respondent copy. Kept separate from the staff dictionaries so respondents see only these strings.
export interface ResponseCopy {
  submit: string
  submitting: string
  thanks: string
  thanksBody: string
  closed: string
  closedBody: string
  required: string
  invalid: string
  failed: string
  busy: string
  language: string
  optional: string
  chooseOne: string
  scaleLow: string
  scaleHigh: string
  textPlaceholder: string
}

export const RESPONSE_COPY: Record<SurveyLocale, ResponseCopy> = {
  en: {
    submit: 'Submit response',
    submitting: 'Submitting',
    thanks: 'Thank you',
    thanksBody: 'Your response has been recorded.',
    closed: 'This survey is closed',
    closedBody: 'The survey is no longer accepting responses.',
    required: 'This question is required.',
    invalid: 'Please check your answers and try again.',
    failed: 'We could not submit your response. Please try again.',
    busy: 'Too many responses came from your network in a short time. Please try again in a few minutes.',
    language: 'Language',
    optional: 'Optional',
    chooseOne: 'Choose one option',
    scaleLow: '1 = Not at all',
    scaleHigh: '5 = Very well',
    textPlaceholder: 'Type your answer',
  },
  ar: {
    submit: 'إرسال الرد',
    submitting: 'جارٍ الإرسال',
    thanks: 'شكرًا لك',
    thanksBody: 'تم تسجيل ردك.',
    closed: 'هذا الاستبيان مغلق',
    closedBody: 'لم يعد الاستبيان يقبل الردود.',
    required: 'هذا السؤال مطلوب.',
    invalid: 'يرجى مراجعة إجاباتك والمحاولة مرة أخرى.',
    failed: 'تعذّر إرسال ردك. يرجى المحاولة مرة أخرى.',
    busy: 'وصلت ردود كثيرة من شبكتك خلال وقت قصير. يرجى المحاولة مرة أخرى بعد بضع دقائق.',
    language: 'اللغة',
    optional: 'اختياري',
    chooseOne: 'اختر خيارًا واحدًا',
    scaleLow: '1 = لا على الإطلاق',
    scaleHigh: '5 = ممتاز',
    textPlaceholder: 'اكتب إجابتك',
  },
  ur: {
    submit: 'جواب جمع کریں',
    submitting: 'جمع ہو رہا ہے',
    thanks: 'شکریہ',
    thanksBody: 'آپ کا جواب ریکارڈ ہو گیا ہے۔',
    closed: 'یہ سروے بند ہو چکا ہے',
    closedBody: 'اب اس سروے میں مزید جواب قبول نہیں کیے جا رہے۔',
    required: 'یہ سوال ضروری ہے۔',
    invalid: 'براہ کرم اپنے جوابات چیک کریں اور دوبارہ کوشش کریں۔',
    failed: 'آپ کا جواب جمع نہیں ہو سکا۔ براہ کرم دوبارہ کوشش کریں۔',
    busy: 'آپ کے نیٹ ورک سے مختصر وقت میں بہت زیادہ جواب آئے ہیں۔ براہ کرم چند منٹ بعد دوبارہ کوشش کریں۔',
    language: 'زبان',
    optional: 'اختیاری',
    chooseOne: 'ایک آپشن منتخب کریں',
    scaleLow: '1 = بالکل نہیں',
    scaleHigh: '5 = بہت اچھی طرح',
    textPlaceholder: 'اپنا جواب لکھیں',
  },
}
