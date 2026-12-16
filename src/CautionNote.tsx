export const CAUTION_TEXT =
  'Caution: For research purpose only. No buy/sell recommendation. Do your own research'

// Shown inline after a page's "data as of" date.
export default function CautionNote() {
  return (
    <>
      {' · '}
      <span className="caution-note" role="note">
        {CAUTION_TEXT}
      </span>
    </>
  )
}
