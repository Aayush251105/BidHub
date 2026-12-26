import { AlertIcon, ArrowIcon } from './icons.tsx'

/** The big dark button with the arrow, used to send every form. */
export function SubmitButton({ label, disabled }: { label: string; disabled?: boolean }) {
  return (
    <button className="primary-button" disabled={disabled}>
      <span>{label}</span>
      <span className="button-arrow">
        <ArrowIcon />
      </span>
    </button>
  )
}

/** The server's reason a form was refused. Shows nothing when there is none. */
export function FormError({ message }: { message: string }) {
  if (!message) return null
  return (
    <p className="alert bad" role="alert">
      <AlertIcon />
      {message}
    </p>
  )
}
