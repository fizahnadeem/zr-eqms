import { Label } from '@/components/ui/label'

interface FormFieldProps {
  id: string
  label: string
  /** Short guidance under the field, read with it as its description. */
  hint?: string
  error?: string
  className?: string
  children: React.ReactNode
}

export function FormField({ id, label, hint, error, className, children }: FormFieldProps) {
  return (
    <div className={className ? `space-y-1.5 ${className}` : 'space-y-1.5'}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
