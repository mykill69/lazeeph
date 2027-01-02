/**
 * Privacy notices shown to riders before their documents and face are processed (Data Privacy Act of 2012, RA 10173).
 * When the wording changes, change CONSENT_VERSION here and trike.face.consent_version on the server together:
 * the server records which version each rider agreed to.
 */
import { LegalLink } from './LegalSheet'

export const CONSENT_VERSION = '2027-01-02'

/** Before the live face check (and before the camera permission is asked). */
export function FacePrivacyNotice() {
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      <Item title="Why we do this">
        Only to verify that you are the person on your driver's licence, and that one person has only one rider account.
        It keeps customers safe. It is not used for advertising, marketing or anything else.
      </Item>
      <Item title="What we collect">
        Pictures from your front camera during the 15-second check, and your face data (a set of numbers that describes
        your face, made from those pictures).
      </Item>
      <Item title="What we keep">
        One photo from the check and your face data, both encrypted so only LazeePH's system can open them. The other
        pictures are checked and deleted at once. Your face is checked on LazeePH's own server; it is not sent to any other
        company.
      </Item>
      <Item title="Who can see it">
        Only authorised LazeePH staff, for safety reviews. Never customers, stores or other riders. We don't sell or share
        it, unless the law requires it.
      </Item>
      <Item title="How long">
        While your rider account is open. When you delete your account, the photo and your face data are deleted. If your
        account was suspended for safety, your face data (without photos) is kept for one year only, to stop the account
        from being opened again under another number.
      </Item>
      <Item title="Your rights">
        You can ask to see, correct or delete your data, withdraw your consent (you then can't take rider jobs), and
        complain to the National Privacy Commission (privacy.gov.ph). Contact LazeePH support in the app
        or delete your account in the app.
      </Item>
    </div>
  )
}

/** On the rider application form, before the licence and OR/CR photos are sent. */
export function DocumentsPrivacyNotice() {
  return (
    <div className="text-xs leading-relaxed text-night-mute">
      LazeePH uses your licence, OR and CR photos only to check that they are real LTO documents and not expired, and to
      verify your identity. They are stored encrypted, seen only by authorised LazeePH staff, and deleted when you delete your
      account. You can ask to see, correct or delete your data, or complain to the National Privacy Commission.
      {' '}Read the full <LegalLink doc="privacy" className="font-semibold text-white underline underline-offset-2" /> and
      the <LegalLink doc="terms" className="font-semibold text-white underline underline-offset-2" /> for riders.
    </div>
  )
}

function Item({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="font-semibold text-white">{title}</p>
      <p className="text-night-mute">{children}</p>
    </div>
  )
}
